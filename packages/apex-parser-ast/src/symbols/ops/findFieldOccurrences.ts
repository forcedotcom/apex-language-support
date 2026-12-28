/*
 * Copyright (c) 2026, salesforce.com, inc.
 * All rights reserved.
 * Licensed under the BSD 3-Clause license.
 * For full license text, see LICENSE.txt file in the
 * repo root or https://opensource.org/licenses/BSD-3-Clause
 */

import type { TypeInfo } from '../../types/typeInfo';
import { indexedAccessResultType } from '../../utils/indexedAccess';
import { SymbolTable, TypeSymbol, ApexSymbol } from '../../types/symbol';
import { SymbolReference, ReferenceContext } from '../../types/symbolReference';
import { calculateFQN } from '../../utils/FQNUtils';
import {
  findOccurrencesInFile,
  OccurrenceMatch,
} from './findOccurrencesInFile';

/**
 * A candidate that was neither kept as an occurrence nor safely dismissed.
 */
export interface FieldOccurrenceCandidateNote {
  uri: string;
  identifierRange: OccurrenceMatch['identifierRange'];
  reason: string;
}

/**
 * Field occurrences, plus two disjoint sets of non-occurrences:
 *
 * - `skipped` — candidates treated as unrelated to the target field: a bare
 *   implicit-this access in a type that declares no superclass (cannot inherit),
 *   a local-variable shadow, or a qualified receiver whose resolved type is a
 *   distinct type that is NOT a provable subtype of the declaring type (a
 *   locally-declared type with no superclass, or a distinct type whose hierarchy
 *   isn't visible here). Safe to omit while still renaming the declaration; this
 *   is what keeps an unrelated `Other.total` from forcing the whole rename to
 *   decline.
 * - `unsafe` — candidates that MIGHT be the target field but cannot be proven so
 *   from this single-file standalone parse: a `this`/`super`/bare (implicit-this)
 *   field access inside a type that is not the declaring type (a possible
 *   INHERITED reference), a field access whose receiver type is unresolvable, OR
 *   — per W-23631086 review finding #1 — a qualified receiver whose resolved type
 *   is a DIFFERENT, LOCALLY-DECLARED type that itself declares a superclass (so
 *   this parse cannot rule out that it is a subtype in the target's cone, e.g.
 *   `Child c; c.total` with `Child extends Base` while renaming `Base.total`).
 *   Renaming the declaration while silently omitting these would emit a broken
 *   partial edit (dangling references), so the caller MUST decline the whole
 *   rename when `unsafe` is non-empty rather than apply a partial WorkspaceEdit.
 *   (Establishing the actual inheritance relationship needs the cross-file
 *   graph, which this op does not have — hence decline.)
 */
export interface FieldOccurrenceResult {
  occurrences: OccurrenceMatch[];
  skipped: FieldOccurrenceCandidateNote[];
  unsafe: FieldOccurrenceCandidateNote[];
}

const isVariableLike = (symbol: ApexSymbol): boolean =>
  symbol.kind === 'variable' ||
  symbol.kind === 'parameter' ||
  symbol.kind === 'field' ||
  symbol.kind === 'property';

/**
 * Normalize an FQN for case-insensitive, block-artifact-insensitive comparison.
 *
 * Two producers of FQNs must agree here (W-23631086 review finding #2):
 *  - the request-pool producer sends the field's declaring-type FQN. That value
 *    comes from the symbol graph's `.fqn`, which for a NESTED type carries a
 *    block-scope name duplication (e.g. `outerone.outerone.inner`) because the
 *    graph builds FQNs WITHOUT excluding block symbols.
 *  - this op computes an enclosing/receiver type's FQN from the STANDALONE table
 *    with block symbols excluded (e.g. `outerone.inner`).
 *
 * Collapsing consecutive duplicate segments neutralizes that block-name
 * duplication so the two forms compare equal, while still distinguishing
 * `outerone.inner` from `outertwo.inner` (the nested-type collision this fix
 * exists to catch). Apex forbids a nested type sharing its immediate outer's
 * name, so consecutive duplicate segments only ever arise from the block
 * artifact — collapsing them is safe.
 */
function normalizeFqn(fqn: string): string {
  const segments = fqn.toLowerCase().split('.');
  const collapsed: string[] = [];
  for (const seg of segments) {
    if (collapsed.length === 0 || collapsed[collapsed.length - 1] !== seg) {
      collapsed.push(seg);
    }
  }
  return collapsed.join('.');
}

/**
 * Compute a normalized, block-artifact-free FQN for a type symbol from the
 * standalone table (walks parentId via the table's own symbol lookup).
 */
function computeTypeFqn(table: SymbolTable, type: TypeSymbol): string {
  const fqn = calculateFQN(
    type,
    { excludeBlockSymbols: true, normalizeCase: true },
    (parentId) => table.getSymbolById(parentId) ?? null,
  );
  return normalizeFqn(fqn);
}

/**
 * Disambiguate field occurrences by receiver declared type (W-23631084 /
 * W-23631086 review).
 *
 * `findOccurrencesInFile` matches by name + context only: a candidate `total`
 * could be `acct.total` (rename it) or `other.total` (skip it). This layer
 * filters by receiver: for each candidate FIELD_ACCESS, resolve its receiver's
 * declared type FQN and keep the occurrence ONLY when it FQN-matches the field's
 * declaring type (case-insensitive, block-artifact-insensitive).
 *
 * Correctness-over-completeness: when a candidate MIGHT be the target field but
 * cannot be proven so standalone (possible inherited access, unresolvable
 * receiver, or a different receiver type whose subtype relationship can't be
 * ruled out), it is classified `unsafe` so the caller declines the whole rename
 * rather than emitting a broken partial edit.
 *
 * @param table Candidate file's parsed SymbolTable (full detail, standalone).
 * @param fileUri Candidate file URI (echoed onto occurrences + notes).
 * @param target Target field name and kind.
 * @param declaringTypeFqn The field's declaring type FQN (case-insensitive,
 *   block-artifact-insensitive match; see {@link normalizeFqn}).
 * @param declaringTypeExtendable Whether the declaring type can be extended or
 *   implemented (`virtual`, `abstract`, or an interface). Defaults to `true`
 *   (the conservative answer). When `false`, nothing can inherit the field, so
 *   a receiver of ANY other type is a proven non-occurrence (W-25371142).
 * @returns Genuine occurrences + skipped + unsafe candidates.
 */
export function findFieldOccurrences(
  table: SymbolTable,
  fileUri: string,
  target: { name: string; kind?: string },
  declaringTypeFqn: string,
  declaringTypeExtendable = true,
): FieldOccurrenceResult {
  const candidates = findOccurrencesInFile(table, fileUri, target);

  const occurrences: OccurrenceMatch[] = [];
  const skipped: FieldOccurrenceResult['skipped'] = [];
  const unsafe: FieldOccurrenceResult['unsafe'] = [];

  const declaringTypeNorm = normalizeFqn(declaringTypeFqn);

  // --- Finding #6: precompute per-file indexes ONCE ------------------------
  // (a) receiver refs (VARIABLE_USAGE) indexed by start position for O(1)
  //     colocated lookup, instead of scanning ALL references per candidate.
  // (b) the file's type symbols (with a body range) collected once for the
  //     enclosing-type lookup, instead of scanning ALL symbols per candidate.
  // (c) the set of start positions that carry a FIELD_ACCESS ref for the target
  //     field. A qualified/static/`this`/chained access (`x.total`, `Type.total`,
  //     `this.total`, `a.b.total`) emits a FIELD_ACCESS at the field token; a
  //     bare implicit-this / local `total` never does (it is a lone
  //     VARIABLE_USAGE). This is the dedup-order- and text-independent signal for
  //     "does this candidate have a receiver" — see the per-candidate gate below
  //     (W-23631084 re-review P1). It cannot use the candidate's post-dedup
  //     context, because at a chained final field (`a.total.total`) a
  //     same-position VARIABLE_USAGE and FIELD_ACCESS co-exist and dedup may
  //     surface either.
  // (d) the set of start positions that are the LEAF of a MULTI-HOP member-access
  //     chain (`a.b.total`, `a.getX().total`, `this.b.total`, deep `a.b.c.total`).
  //     The parser emits a whole-expression reference whose `chainNodes` array
  //     lists every hop (root … leaf); a multi-hop chain has length ≥ 3 (root +
  //     ≥1 intermediate + the field leaf), while a simple qualified access
  //     (`a.total`) has length 2 and a bare access has none. This is the
  //     form-INDEPENDENT chain signal (W-23631084 re-review P1, second finding).
  //     Assignment chains now preserve each hop at its own token range; legacy
  //     flat writes may instead carry multiple co-located receiver references.
  //     Reads may co-locate only the root (or nothing for `this.`), so counting
  //     alone would mis-classify the leaf by its root receiver. Keying off the
  //     leaf of a length-≥3 chainNodes array catches every access form.
  const targetLeaf = target.name.includes('.')
    ? target.name.slice(target.name.lastIndexOf('.') + 1)
    : target.name;
  const targetLeafLower = targetLeaf.toLowerCase();
  const receiverRefsByStartPos = new Map<string, SymbolReference[]>();
  const fieldAccessStartPos = new Set<string>();
  const multiHopChainLeafPos = new Set<string>();
  // (f) co-located STATIC TYPE QUALIFIERs indexed by field-access start position.
  //     When a static class qualifier resolves WITHIN this standalone-parsed file,
  //     the parser emits it as a CLASS_REFERENCE (NOT a VARIABLE_USAGE) stamped at
  //     the field-access start position — the qualifier `Account` in
  //     `Account.total` sits at the SAME start position as the `total`
  //     FIELD_ACCESS, exactly like the flat co-located VARIABLE_USAGE receiver of
  //     an instance access. The VARIABLE_USAGE receiver index (a) therefore never
  //     captures it, so without this index an in-file-resolvable `Type.field`
  //     access has no apparent receiver and falls through to Case 2 (bare
  //     implicit-`this`), where it is mis-classified by the ENCLOSING type —
  //     silently dropped (declaring type unrelated to the enclosing type) or, when
  //     the enclosing type IS the declaring type, an UNRELATED sibling's static
  //     field is wrongly renamed (W-23631084 P1 fix). A CROSS-FILE / unknown
  //     qualifier is instead emitted as a VARIABLE_USAGE and stays on the receiver
  //     path (Case 1), so this index only ever holds in-file-resolvable qualifiers.
  const staticQualifierByStartPos = new Map<string, SymbolReference>();
  // (e) the set of start positions that are the leaf of ANY member-access chain
  //     (`chainNodes.length >= 2`) whose leaf is the target field. This is a
  //     superset of (d): length 2 is a SINGLE-hop qualified access whose receiver
  //     is a NON-VARIABLE expression — a method/constructor result or cast
  //     (`getAccount().total`, `new Account().total`, `((Account)o).total`). In
  //     the READ form the parser emits ONLY this whole-expression chain ref (no
  //     top-level FIELD_ACCESS and no co-located VARIABLE_USAGE at the leaf), so
  //     such a candidate would otherwise fall through to the bare/implicit-`this`
  //     branch and be dropped (unrelated enclosing type) or corrupted (enclosing
  //     type IS the declaring type). The receiver's declared type cannot be
  //     established from a standalone parse, so we decline (W-23631084 review).
  const chainLeafPos = new Set<string>();
  // Start positions of METHOD_CALL refs: a chain base that is a method call is
  // a method-RESULT receiver, never a static type qualifier.
  const methodCallStartPos = new Set<string>();
  // Assignment chains keep receivers at their own token ranges, not co-located
  // with the field. Index the structural receiver by its single-hop field leaf.
  // Include intermediate read prefixes of assignment chains only. Legacy read
  // chains can represent method/cast results as ambiguous identifiers.
  const chainReceiverByLeafPos = new Map<string, SymbolReference>();
  // Read-form chains stamp the receiver reference at the receiver's OWN token
  // (W-25371142), no longer co-located with the field token. Map each chain
  // leaf to the start key of its base node so receiver / static-qualifier
  // refs can be looked up at the real receiver position.
  const chainBaseKeyByLeafKey = new Map<string, string>();
  const chainNodesByBaseKey = new Map<string, string>();
  // Chain bases that are an INDEXED receiver (`ts[0].cnt`): the receiver's type
  // is the ELEMENT type of the variable's declared collection (W-25371142).
  const indexedBaseKeys = new Set<string>();
  const assignmentMemberPos = new Set<string>();
  for (const ref of table.getAllReferences()) {
    const chain = ref.chainNodes;
    const leaf = chain?.[chain.length - 1];
    if (leaf?.access !== 'write' && leaf?.access !== 'readwrite') continue;
    for (const member of chain!.slice(1)) {
      const range = member.location.identifierRange;
      assignmentMemberPos.add(`${range.startLine}:${range.startColumn}`);
    }
  }
  for (const ref of table.getAllReferences()) {
    // (d)/(e) record chain leaves regardless of this ref's own context — the
    // chain lives on the whole-expression ref, whose leaf chainNode carries the
    // field token's position and FIELD_ACCESS context.
    const chain = ref.chainNodes;
    if (chain && chain.length >= 2) {
      const leaf = chain[chain.length - 1];
      const lir = leaf?.location?.identifierRange;
      if (
        lir &&
        leaf.context === ReferenceContext.FIELD_ACCESS &&
        leaf.name.toLowerCase() === targetLeafLower
      ) {
        const leafKey = `${lir.startLine}:${lir.startColumn}`;
        chainLeafPos.add(leafKey);
        const bir = chain[0]?.location?.identifierRange;
        if (bir && !chainBaseKeyByLeafKey.has(leafKey)) {
          const baseKeyStr = `${bir.startLine}:${bir.startColumn}`;
          chainBaseKeyByLeafKey.set(leafKey, baseKeyStr);
          chainNodesByBaseKey.set(baseKeyStr, chain[0].name);
          if (chain[0].semanticContext?.indexedAccess) {
            indexedBaseKeys.add(baseKeyStr);
          }
        }
        if (chain.length >= 3) multiHopChainLeafPos.add(leafKey);
        else if (
          leaf.access === 'write' ||
          leaf.access === 'readwrite' ||
          assignmentMemberPos.has(leafKey)
        ) {
          chainReceiverByLeafPos.set(leafKey, chain[0]);
        }
      }
    }
    const ir = ref.location?.identifierRange;
    if (!ir) continue;
    const key = `${ir.startLine}:${ir.startColumn}`;
    if (ref.context === ReferenceContext.VARIABLE_USAGE) {
      const bucket = receiverRefsByStartPos.get(key);
      if (bucket) bucket.push(ref);
      else receiverRefsByStartPos.set(key, [ref]);
    } else if (
      ref.context === ReferenceContext.FIELD_ACCESS &&
      ref.name.toLowerCase() === targetLeafLower
    ) {
      fieldAccessStartPos.add(key);
    } else if (ref.context === ReferenceContext.METHOD_CALL) {
      methodCallStartPos.add(key);
    } else if (ref.context === ReferenceContext.CLASS_REFERENCE) {
      // A static TYPE qualifier co-located with a field access (see index (f)).
      // `this`/`super` are also emitted as CLASS_REFERENCE but at the RECEIVER
      // token position (not the field token) and are keyword receivers handled by
      // the VARIABLE_USAGE path, so exclude them — this index is only for concrete
      // type qualifiers. First-writer-wins (a simple `Type.field` emits one).
      const nameLower = ref.name.toLowerCase();
      if (
        nameLower !== 'this' &&
        nameLower !== 'super' &&
        !staticQualifierByStartPos.has(key)
      ) {
        staticQualifierByStartPos.set(key, ref);
      }
    }
  }
  const typeSymbols: TypeSymbol[] = [];
  for (const sym of table.getAllSymbols()) {
    if (
      (sym.kind === 'class' || sym.kind === 'interface') &&
      sym.location?.symbolRange
    ) {
      typeSymbols.push(sym as TypeSymbol);
    }
  }

  for (const candidate of candidates) {
    // Look for co-located receivers: VARIABLE_USAGE references at the SAME start
    // position (assignment/read/arg forms all emit this flat structure).
    // Only a qualified/static/`this`/chained access (`receiver.total`,
    // `Type.total`, `this.total`, `a.b.total`) has co-located receiver
    // VARIABLE_USAGEs — and each such access emits a FIELD_ACCESS at the field
    // token. A bare implicit-this / local `total` is itself a lone VARIABLE_USAGE
    // at this position (no FIELD_ACCESS), so its OWN entry would sit in the
    // receiver bucket. Gating on "is there a FIELD_ACCESS here" (rather than the
    // candidate's post-dedup context or field-name text) keeps that
    // self-reference out WITHOUT collapsing a genuine `a.total.total` chain whose
    // immediate receiver is also named `total` — at that chained final field a
    // same-position VARIABLE_USAGE and FIELD_ACCESS co-exist and dedup may
    // surface either as the candidate (W-23631084 re-review P1).
    const startKey = `${candidate.identifierRange.startLine}:${candidate.identifierRange.startColumn}`;
    const baseKey = chainBaseKeyByLeafKey.get(startKey);
    const colocatedReceiverRefs = fieldAccessStartPos.has(startKey)
      ? findColocatedReceiverRefs(
          receiverRefsByStartPos,
          candidate.identifierRange,
        )
      : [];
    // Read-form receiver sits at its own token; fall back to it when nothing
    // is co-located with the field token.
    const receiverRefs =
      colocatedReceiverRefs.length > 0 ||
      !baseKey ||
      baseKey === startKey ||
      (!fieldAccessStartPos.has(startKey) &&
        !(baseKey && indexedBaseKeys.has(baseKey)))
        ? colocatedReceiverRefs
        : (receiverRefsByStartPos.get(baseKey) ?? [])
            .filter(
              (r) =>
                r.name.toLowerCase() ===
                (chainNodesByBaseKey.get(baseKey) ?? '').toLowerCase(),
            )
            // Several listeners stamp the SAME receiver at the same token;
            // a single position is one receiver, not a chain.
            .slice(0, 1);

    if (receiverRefs.length >= 2 || multiHopChainLeafPos.has(startKey)) {
      // Case 0: CHAINED access (`a.inner.total`). This is the target field
      // reached through a MULTI-HOP member access, whose immediate receiver's
      // declared type cannot be reliably attributed from this standalone parse.
      // Classifying by the root (or by any single collapsed receiver) would treat
      // a real inherited/target reference as unrelated (e.g. `Container a;
      // a.inner.total` where `inner` is the declaring type) and silently drop it
      // — or, when the root happens to BE the declaring type, rename an unrelated
      // `inner.total` — while the declaration renames. So decline.
      //
      // Two complementary parser-owned signals detect the chain across ALL access
      // forms (W-23631084 re-review P1):
      //  - `multiHopChainLeafPos`: the candidate is the leaf of a length-≥3
      //    `chainNodes` array. This is form-INDEPENDENT and is the signal for
      //    READ / argument / return / condition / `this.`-rooted chains, where
      //    the parser stamps only the root (or nothing) as a co-located receiver.
      //  - `receiverRefs.length >= 2`: an assignment-LHS write stamps one
      //    co-located receiver VARIABLE_USAGE per hop at the field token in the
      //    legacy flat representation, so the raw co-located count
      //    (no name-dedup, no field-name exclusion — see findColocatedReceiverRefs)
      //    is what catches `a.a.total` / `a.total.total` write forms.
      const chainDesc =
        receiverRefs.length >= 2
          ? receiverRefs.map((r) => r.name).join('.')
          : 'multi-hop-member-access';
      unsafe.push({
        uri: fileUri,
        identifierRange: candidate.identifierRange,
        reason: `chained-receiver-unprovable:${chainDesc}`,
      });
      continue;
    }

    const chainReceiver = chainReceiverByLeafPos.get(startKey);
    const chainReceiverIsIdentifier =
      chainReceiver &&
      (chainReceiver.context === ReferenceContext.VARIABLE_USAGE ||
        chainReceiver.context === ReferenceContext.CLASS_REFERENCE);
    // Only concrete local type qualifiers use the static branch. Unknown types
    // retain the receiver path's conservative cross-file subtype classification.
    const chainStaticQualifier =
      chainReceiver?.context === ReferenceContext.CLASS_REFERENCE &&
      chainReceiver.name.toLowerCase() !== 'this' &&
      chainReceiver.name.toLowerCase() !== 'super' &&
      resolveStaticQualifierType(chainReceiver, table, typeSymbols) !== null
        ? chainReceiver
        : undefined;
    let qualifierRef =
      chainStaticQualifier ??
      // A qualifier co-located with the field token only exists for a
      // qualified access (a FIELD_ACCESS sits there). Without one the
      // candidate is itself a bare identifier, and a CLASS_REFERENCE on its
      // own token is not a qualifier OF it (W-25371142).
      (fieldAccessStartPos.has(startKey)
        ? staticQualifierByStartPos.get(startKey)
        : undefined) ??
      (baseKey && !methodCallStartPos.has(baseKey)
        ? staticQualifierByStartPos.get(baseKey)
        : undefined);
    let receiverRef = chainReceiver
      ? chainReceiverIsIdentifier && !chainStaticQualifier
        ? chainReceiver
        : null
      : (receiverRefs[0] ?? null);
    // A qualifier that does not resolve to an in-file type (cross-file type)
    // is classified on the receiver path (subtype-unprovable), exactly like the
    // VARIABLE_USAGE receiver it was before the receiver moved onto its own
    // token and was deduplicated into a single CLASS_REFERENCE.
    if (
      !receiverRef &&
      qualifierRef &&
      !chainStaticQualifier &&
      resolveStaticQualifierType(qualifierRef, table, typeSymbols) === null
    ) {
      receiverRef = qualifierRef;
      qualifierRef = undefined;
    }

    if (receiverRef) {
      // Case 1: Qualified field access (`receiver.field`).
      const receiverType = resolveReceiverType(
        receiverRef,
        table,
        typeSymbols,
        !!receiverRef.semanticContext?.indexedAccess ||
          !!(baseKey && indexedBaseKeys.has(baseKey)),
      );

      if (receiverType === null) {
        // Unresolvable receiver → UNSAFE, not a safe skip: this could be a
        // receiver of the declaring type (e.g. a cross-file-typed variable, or
        // `super`/`this` in a subclass we can't relate here). Omitting it while
        // renaming the declaration would leave a dangling reference, so the
        // caller must decline the whole rename.
        unsafe.push({
          uri: fileUri,
          identifierRange: candidate.identifierRange,
          reason: 'unresolvable-receiver',
        });
        continue;
      }

      // Keep the occurrence only when the receiver type FQN-matches the
      // declaring type. A matching name covers both an instance receiver
      // (`acct.total`) and a static access (`Type.total`, finding #4).
      if (normalizeFqn(receiverType) === declaringTypeNorm) {
        occurrences.push(candidate);
      } else {
        // Receiver resolves to a DIFFERENT type. The danger (W-23631086 review
        // finding #1): if that type is a SUBTYPE of the declaring type, then
        // `receiver.field` is an INHERITED reference to the target field and
        // must NOT be silently dropped while the declaration renames (e.g.
        // `Child c; c.total` where `Child extends Base`, renaming `Base.total`).
        //
        // A mismatched receiver is a PROVEN non-occurrence (safe `skipped`) ONLY
        // when we can prove it is outside the declaring type's subtype cone.
        // Standalone, that proof exists in exactly one case: the receiver type is
        // declared IN THIS candidate file AND declares no superclass, so it
        // cannot inherit anything and cannot be a subtype. Every other case is
        // UNPROVABLE here and therefore `unsafe` → decline:
        //  - receiver type NOT declared in this file → its supertype chain is
        //    cross-file and unknown; a plain caller `Child c; c.total` (with
        //    `Child extends Base` in Child.cls) lands here, and dropping it while
        //    renaming `Base.total` would dangle `c.total`. Proving the cone needs
        //    the data-owner graph this op does not have — so decline.
        //  - receiver type declared locally WITH a superclass → its chain could
        //    reach the declaring type; this parse can't refute it → decline.
        // This trades some cross-hierarchy renames (which now report "cannot
        // safely rename") for never emitting a broken partial edit.
        const receiverTypeSym = findLocalType(table, typeSymbols, receiverType);
        // The proof needs a receiver that is plainly ANOTHER type. A receiver
        // sharing the declaring type's simple name may be the same type spelled
        // differently (namespace-qualified, nested), so it stays conservative.
        const sameSimpleName =
          simpleTypeName(receiverType) === simpleTypeName(declaringTypeNorm);
        if (!declaringTypeExtendable && !sameSimpleName) {
          // The declaring type is neither virtual nor abstract (nor an
          // interface), so no type can extend it and inherit the field. A
          // receiver of any other type — declared in this file or not — cannot
          // reach it: a proven non-occurrence from parser-owned modifiers
          // (W-25371142, e.g. `address.street` vs `private static String STREET`).
          skipped.push({
            uri: fileUri,
            identifierRange: candidate.identifierRange,
            reason: `receiver-type-mismatch-non-extendable-declaring-type:${receiverType}`,
          });
        } else if (receiverTypeSym && !receiverTypeSym.superClass) {
          skipped.push({
            uri: fileUri,
            identifierRange: candidate.identifierRange,
            reason: `receiver-type-mismatch:${receiverType}`,
          });
        } else {
          unsafe.push({
            uri: fileUri,
            identifierRange: candidate.identifierRange,
            reason: `receiver-subtype-unprovable:${receiverType}`,
          });
        }
      }
    } else if (qualifierRef) {
      // Case 1c: STATIC field access through an IN-FILE-RESOLVABLE type qualifier
      // (`Account.total`), where the qualifier `Account` resolves to a type
      // declared in THIS standalone file. The parser emits that qualifier as a
      // CLASS_REFERENCE in the assignment chain or co-located at the field-access
      // start position (index (f)),
      // NOT a VARIABLE_USAGE, so there is no co-located receiver here and it would
      // otherwise fall through to the bare implicit-`this` Case 2 and be
      // mis-classified by the enclosing type. Chain detection (Case 0) and the
      // variable-receiver path (Case 1) have already run, so reaching here means a
      // single-hop static qualifier with no variable receiver — resolve the
      // qualifier to its type FQN and compare to the declaring type, using the SAME
      // computeTypeFqn/normalizeFqn machinery the receiver path uses.
      const qualifierType = resolveStaticQualifierType(
        qualifierRef,
        table,
        typeSymbols,
      );
      if (qualifierType === null) {
        // The qualifier did not resolve to a concrete in-file type (e.g. an
        // unresolved CLASS_REFERENCE). Treat it as an unprovable receiver → UNSAFE
        // (decline), matching how other unprovable receivers are handled: it MIGHT
        // be the target type, and dropping it while renaming the declaration would
        // dangle the reference.
        unsafe.push({
          uri: fileUri,
          identifierRange: candidate.identifierRange,
          reason: 'static-qualifier-unresolvable',
        });
      } else if (normalizeFqn(qualifierType) === declaringTypeNorm) {
        // Qualifier IS the declaring type → a genuine static access of the target
        // field (Manifestation A / same-type self-reference).
        occurrences.push(candidate);
      } else {
        // Qualifier resolves in-file to a DIFFERENT concrete type. Unlike an
        // instance receiver, a static qualifier names the type EXACTLY — a static
        // field access binds to the qualifier type itself, and Apex resolves a
        // static member on the named type, so this provably targets that other
        // type's static field, NOT the declaring type's. Safe to SKIP (never
        // rename it, never decline the whole rename) — this is what keeps an
        // unrelated sibling `Root.Account.total` from corrupting a `Root.Foo.total`
        // rename (Manifestation B).
        skipped.push({
          uri: fileUri,
          identifierRange: candidate.identifierRange,
          reason: `static-qualifier-unrelated-type:${qualifierType}`,
        });
      }
      continue;
    } else if (
      chainLeafPos.has(startKey) &&
      (chainReceiver || !fieldAccessStartPos.has(startKey))
    ) {
      // Case 1b: QUALIFIED access whose immediate receiver is a NON-VARIABLE
      // expression — a method/constructor result or cast (`getAccount().total`,
      // `new Account().total`, `((Account)o).total`). The parser represents these
      // as a whole-expression chain ref (this candidate is its leaf), with
      // no identifier receiver; legacy reads also lack a top-level FIELD_ACCESS
      // and co-located VARIABLE_USAGE receiver — so
      // it is NOT a bare implicit-`this` access and must not fall through to Case
      // 2. Its receiver's declared type cannot be established from this standalone
      // parse (the result type of a method/constructor, or a cast target that may
      // itself be a subtype), so it MIGHT be the target field. Silently treating
      // it as implicit-`this` would drop the reference (unrelated enclosing type)
      // or rewrite an unrelated token (enclosing type IS the declaring type).
      // Classify UNSAFE → decline (W-23631084 review: getAccount().total).
      unsafe.push({
        uri: fileUri,
        identifierRange: candidate.identifierRange,
        reason: 'non-variable-receiver-unprovable',
      });
      continue;
    } else if (
      fieldAccessStartPos.has(startKey) &&
      !chainLeafPos.has(startKey)
    ) {
      // Case 1d: a QUALIFIED access (a FIELD_ACCESS sits on the field token,
      // but no member-access chain ends in it — `this.f` has one)
      // whose receiver the parser did not expose — e.g. `coll.get(i).f`, whose
      // chain ends at the call. It is not a bare implicit-this access, so
      // classifying it by the enclosing type could drop or rewrite the wrong
      // member. Its receiver type is unprovable → decline (W-25371142).
      unsafe.push({
        uri: fileUri,
        identifierRange: candidate.identifierRange,
        reason: 'qualified-receiver-unprovable',
      });
      continue;
    } else {
      // Case 2: Unqualified usage (bare `field`, implicit-this).
      // GUARD (critical): a bare `total` may be a LOCAL variable or parameter
      // that shadows the field, NOT an implicit-this field access — and
      // findOccurrencesInFile matches VARIABLE_USAGE for the `field` kind, so it
      // surfaces local-var usages too. Renaming those would corrupt unrelated
      // local code. Resolve the identifier scope-aware at its own position: if
      // it binds to a local variable/parameter (an innermost declaration that is
      // NOT the field), skip it. Only a bare usage that binds to the field (or
      // to nothing — no shadowing local in scope) is a genuine implicit-this
      // field access.
      const bound = table.resolveVariableAtPosition(
        target.name,
        candidate.identifierRange.startLine,
        candidate.identifierRange.startColumn,
      );
      if (bound && (bound.kind === 'variable' || bound.kind === 'parameter')) {
        skipped.push({
          uri: fileUri,
          identifierRange: candidate.identifierRange,
          reason: 'local-variable-shadow',
        });
        continue;
      }

      // Implicit-this (bare `field`): classify by the enclosing type.
      const enclosingType = getEnclosingType(
        typeSymbols,
        candidate.identifierRange,
      );
      if (
        enclosingType &&
        computeTypeFqn(table, enclosingType) === declaringTypeNorm
      ) {
        // Enclosing type IS the declaring type → a genuine implicit-this access.
        occurrences.push(candidate);
      } else if (enclosingTypeCouldInherit(enclosingType)) {
        // Enclosing type is DIFFERENT but declares a superclass, so this bare
        // `total` COULD be an inherited reference to the declaring type's field
        // (e.g. `total` inside `Child extends Account` resolving to
        // Account.total). This single-file parse can't prove the relationship,
        // so it is UNSAFE: silently omitting it while renaming the declaration
        // would leave the subclass uncompilable → the caller must decline.
        // Proving/refuting inheritance needs the cross-file graph this op does
        // not have.
        unsafe.push({
          uri: fileUri,
          identifierRange: candidate.identifierRange,
          reason: `implicit-this-possible-inherited-in:${
            enclosingType?.name ?? '?'
          }`,
        });
      } else {
        // Enclosing type is DIFFERENT and declares NO superclass (or there is no
        // enclosing type), so it cannot inherit the declaring type's field. This
        // `total` is a genuinely unrelated field of another class — safe to omit
        // while still renaming the declaration (the cross-class disambiguation
        // that keeps `Other.total` distinct from `Account.total`).
        skipped.push({
          uri: fileUri,
          identifierRange: candidate.identifierRange,
          reason: enclosingType
            ? `implicit-this-unrelated-type:${enclosingType.name}`
            : 'implicit-this-no-enclosing-type',
        });
      }
    }
  }

  return { occurrences, skipped, unsafe };
}

/**
 * Collect the co-located receiver references for a field access, using a
 * precomputed position → VARIABLE_USAGE index (Finding #6: O(1) per candidate).
 *
 * For a qualified field access like `acct.total` (in ANY form: assignment LHS,
 * read RHS, method arg) — AND for a STATIC access like `Account.total` — the
 * parser emits flat co-located references: a `total` FIELD_ACCESS AND a receiver
 * VARIABLE_USAGE (`acct` / `Account`), BOTH stamped at the SAME start position
 * (the field token). This is the reliable, form-independent signal. For a static
 * access the receiver's VARIABLE_USAGE names the class; {@link resolveReceiverType}
 * classifies that as a static type qualifier (finding #4).
 *
 * A CHAINED access like `a.inner.total` emits ONE co-located receiver
 * VARIABLE_USAGE PER chain element at the field token — e.g. the root (`a`) AND
 * the immediate receiver (`inner`). This count is the parser-owned chain
 * identity: simple/static/`this`/`super` access emits exactly one; a chain emits
 * two or more (verified across every access form). The caller uses the COUNT to
 * detect a chain (≥2) and decline, because the immediate member-access receiver's
 * declared type cannot be reliably attributed standalone.
 *
 * CRITICAL (W-23631084 re-review P1): this returns the RAW co-located entries —
 * it does NOT deduplicate by identifier text and does NOT drop an entry whose
 * name equals the field. Both of those text-based transforms silently collapse a
 * genuine chain to one apparent receiver and re-open the destructive
 * root-receiver misclassification:
 *  - name dedup collapses `a.a.total` (root `a` + immediate `a`) to a single `a`;
 *  - field-name exclusion drops the immediate receiver in `a.total.total`
 *    (`Container.total` named like the target field), leaving only the root `a`.
 * The parser does not emit spurious duplicate receiver entries for a simple
 * access (each simple form yields exactly one), so a raw count is both correct
 * and safe. The caller only invokes this for a FIELD_ACCESS candidate; a bare
 * implicit-this / local `total` is a VARIABLE_USAGE whose own entry would
 * otherwise appear here, so context gating (not field-name text) is what keeps
 * that self-reference out of the receiver set.
 *
 * @param receiverRefsByStartPos VARIABLE_USAGE refs indexed by "startLine:startColumn".
 * @param fieldRange The field token's identifier range from findOccurrencesInFile.
 * @returns Raw co-located VARIABLE_USAGE receiver refs (empty = implicit-this).
 */
function findColocatedReceiverRefs(
  receiverRefsByStartPos: Map<string, SymbolReference[]>,
  fieldRange: { startLine: number; startColumn: number },
): SymbolReference[] {
  return (
    receiverRefsByStartPos.get(
      `${fieldRange.startLine}:${fieldRange.startColumn}`,
    ) ?? []
  );
}

/**
 * Resolve a receiver reference's declared type-name/FQN string.
 *
 * Returns:
 *  - a type string when the receiver is an instance whose declared type is known
 *    (via `resolvedSymbolId` → symbol.type, or `resolveVariableAtPosition`),
 *    using `originalTypeString` when present so a nested `OuterOne.Inner` is not
 *    collapsed to the short `Inner`;
 *  - the receiver NAME when the receiver does NOT resolve to any variable-like
 *    symbol — i.e. it is a STATIC class qualifier such as `Account` in
 *    `Account.total` (finding #4). The name IS the type name; the caller
 *    FQN-compares it to the declaring type;
 *  - `null` when the receiver is `super` (an ancestor member the standalone
 *    parse cannot relate), or a variable-like symbol whose type is unknown, or
 *    otherwise unresolvable — the caller then treats it as UNSAFE and declines.
 *
 * @param typeSymbols The file's type symbols (for `this` enclosing-type FQN).
 */
function resolveReceiverType(
  receiverRef: SymbolReference,
  table: SymbolTable,
  typeSymbols: TypeSymbol[],
  indexed = false,
): string | null {
  const nameLower = receiverRef.name.toLowerCase();

  // `this.field` — the receiver is the current instance, so it resolves to the
  // enclosing type. Return the enclosing type's FQN so the caller's FQN compare
  // works for nested declaring types too.
  if (nameLower === 'this') {
    const loc = receiverRef.location?.identifierRange;
    if (!loc) return null;
    const enclosing = getEnclosingType(typeSymbols, loc);
    return enclosing ? computeTypeFqn(table, enclosing) : null;
  }

  // `super.field` refers to a field inherited from an ANCESTOR — NOT the
  // enclosing type. Resolving the actual superclass needs the cross-file
  // inheritance graph, which this single-file standalone parse does not have.
  // Return null so the caller treats it as UNSAFE and declines the rename.
  if (nameLower === 'super') {
    return null;
  }

  // Try to resolve the receiver as a variable-like symbol (local/param/field/
  // property). Track whether we found one, so we can distinguish "a variable
  // with an unknown type" (→ unsafe, null) from "not a variable at all" (→ a
  // static class qualifier, return the name).
  let variableFound = false;

  if (receiverRef.resolvedSymbolId) {
    const symbol = table.getSymbolById(receiverRef.resolvedSymbolId);
    if (symbol && isVariableLike(symbol)) {
      variableFound = true;
      const typeString = receiverTypeString(symbol, indexed);
      if (typeString) return typeString;
    }
  }

  const loc = receiverRef.location?.identifierRange;
  if (loc) {
    const variable = table.resolveVariableAtPosition(
      receiverRef.name,
      loc.startLine,
      loc.startColumn,
    );
    if (variable && isVariableLike(variable)) {
      variableFound = true;
      const typeString = receiverTypeString(variable, indexed);
      if (typeString) return typeString;
    }
  }

  // A variable-like receiver whose declared type we couldn't read (complex
  // receiver, cross-file type) → unresolvable → caller declines.
  if (variableFound) return null;

  // The receiver is NOT a variable → it is a STATIC class qualifier
  // (`Account.total`). Its name IS the type name (finding #4). The caller
  // FQN-compares it to the declaring type: a match is a static access of the
  // target field (rename it); a mismatch is subject to the same subtype-cone
  // caution as an instance receiver (finding #1).
  return receiverRef.name;
}

/**
 * Resolve a co-located STATIC TYPE QUALIFIER's declared type FQN.
 *
 * The qualifier `Account` in `Account.total` is emitted as a CLASS_REFERENCE the
 * parser resolved (during standalone reference resolution) to a type symbol in
 * this file's table. Read that resolved type symbol and compute its normalized,
 * block-artifact-free FQN with the SAME machinery the receiver path uses
 * ({@link computeTypeFqn}) so a nested qualifier (`Root.Account`) compares
 * correctly. When the CLASS_REFERENCE carries no resolved symbol, fall back to a
 * unique local-type lookup by the qualifier name ({@link findLocalType}).
 *
 * Returns `null` when the qualifier cannot be resolved to a concrete type
 * declared in THIS file — the caller then treats it as an unprovable receiver
 * (UNSAFE → decline). A cross-file/unknown qualifier never reaches here: the
 * parser emits those as a VARIABLE_USAGE handled by {@link resolveReceiverType}.
 */
function resolveStaticQualifierType(
  qualifierRef: SymbolReference,
  table: SymbolTable,
  typeSymbols: TypeSymbol[],
): string | null {
  if (qualifierRef.resolvedSymbolId) {
    const symbol = table.getSymbolById(qualifierRef.resolvedSymbolId);
    if (symbol && (symbol.kind === 'class' || symbol.kind === 'interface')) {
      return computeTypeFqn(table, symbol as TypeSymbol);
    }
  }
  // No resolved symbol on the reference — try a unique local-type match by name
  // (also FQN-anchored / ambiguity-guarded, see findLocalType).
  const local = findLocalType(table, typeSymbols, qualifierRef.name);
  return local ? computeTypeFqn(table, local) : null;
}

/**
 * The type a member access sees on this variable: its declared type, or — for
 * an INDEXED receiver (`ts[0].cnt`) — the element type of the declared
 * collection, built from the parser's TypeInfo. An index applied to a type with
 * no known element type stays unresolved (→ the caller declines).
 */
function receiverTypeString(
  symbol: ApexSymbol,
  indexed: boolean,
): string | undefined {
  if (!indexed) return typeStringOf(symbol);
  const element = indexedAccessResultType((symbol as { type?: TypeInfo }).type);
  return element?.originalTypeString || element?.name || undefined;
}

/** Last dotted segment of a type name, lower-cased. */
const simpleTypeName = (typeName: string): string =>
  typeName.slice(typeName.lastIndexOf('.') + 1).toLowerCase();

/** Read a variable-like symbol's declared type string (prefers FQN-ish form). */
function typeStringOf(symbol: ApexSymbol): string | undefined {
  const varSym = symbol as {
    type?: { name?: string; originalTypeString?: string };
  };
  return varSym.type?.originalTypeString ?? varSym.type?.name;
}

/**
 * Find the type (class/interface) declared in THIS standalone file that the
 * receiver's declared `typeName` refers to, for the "provably unrelated" check:
 * only a locally-declared type reveals its `superClass`, letting us rule out the
 * declaring type's subtype cone. A type absent here has an unknown hierarchy, so
 * the caller must treat it as unprovable (unsafe).
 *
 * Matching is by CANONICAL FQN, not by leaf name (W-23631086 re-review P1). A
 * leaf-name match is ambiguous when two nested types share a short name (e.g.
 * `OuterOne.Child` and `OuterTwo.Child`): returning the first would let an
 * unrelated `OuterOne.Child` (no superclass) mask an actual `OuterTwo.Child
 * extends Base`, dropping a real occurrence. So:
 *  - prefer an exact canonical-FQN match (covers qualified receiver types and
 *    top-level types, whose FQN equals their leaf);
 *  - fall back to a leaf match ONLY when it is UNIQUE in this file;
 *  - otherwise return null → the caller treats the receiver as unprovable
 *    (unsafe → decline).
 */
function findLocalType(
  table: SymbolTable,
  typeSymbols: TypeSymbol[],
  typeName: string,
): TypeSymbol | null {
  const normReceiver = normalizeFqn(typeName);
  const fqnMatches = typeSymbols.filter(
    (sym) => computeTypeFqn(table, sym) === normReceiver,
  );
  if (fqnMatches.length === 1) return fqnMatches[0];
  if (fqnMatches.length > 1) return null; // ambiguous FQN (shouldn't happen)

  // No exact FQN match. Only fall back to a leaf match when it is UNIQUE —
  // an ambiguous short name cannot prove the receiver's hierarchy.
  if (!typeName.includes('.')) {
    const leaf = typeName.toLowerCase();
    const leafMatches = typeSymbols.filter(
      (sym) => sym.name.toLowerCase() === leaf,
    );
    if (leafMatches.length === 1) return leafMatches[0];
  }
  return null;
}

/**
 * Whether a bare field access inside `enclosingType` could be an INHERITED
 * reference to a field declared in another type — i.e. whether the enclosing
 * type declares a superclass. If it extends nothing, it cannot inherit the
 * declaring type's field, so a same-named bare access is a genuinely unrelated
 * field of this class (safe to skip). If it does extend a superclass, this
 * single-file parse cannot prove the superclass chain does NOT reach the
 * declaring type, so the access is treated as possibly-inherited (unsafe →
 * decline). A missing enclosing type cannot inherit anything.
 *
 * Interfaces carry no instance fields, so only `superClass` matters for field
 * inheritance; `interfaces` is intentionally not consulted.
 */
function enclosingTypeCouldInherit(enclosingType: TypeSymbol | null): boolean {
  return !!enclosingType?.superClass;
}

/**
 * Get the enclosing type (class/interface) that contains a position, from the
 * precomputed type-symbol list (Finding #6).
 *
 * Returns the INNERMOST containing type: with nested types, both the outer and
 * inner class ranges contain an inner-class position. The innermost is the type
 * whose (column-aware) range OPENS LATEST — for properly-nested types the
 * latest-opening type is the deepest one. Selecting by latest start position
 * (startLine, then startColumn), with an earliest-end tie-break, ensures a bare
 * usage inside `Outer.Inner` resolves to `Inner`, not `Outer` — otherwise
 * renaming `Outer.total` would wrongly match `Inner`'s same-named field usages.
 *
 * A LINE-only span comparison is insufficient: when an outer class and a nested
 * class sit on ONE line, both ranges have line-span 0 and the outer (first-seen)
 * type would win, wrongly attributing an inner-class usage to the outer type.
 * Full column-aware ranges disambiguate the single-line case.
 */
function getEnclosingType(
  typeSymbols: TypeSymbol[],
  range: { startLine: number; startColumn: number },
): TypeSymbol | null {
  let best: TypeSymbol | null = null;
  let bestBody: {
    startLine: number;
    startColumn: number;
    endLine: number;
    endColumn: number;
  } | null = null;
  for (const sym of typeSymbols) {
    const body = sym.location?.symbolRange;
    if (!body) continue;
    const afterStart =
      body.startLine < range.startLine ||
      (body.startLine === range.startLine &&
        body.startColumn <= range.startColumn);
    const beforeEnd =
      range.startLine < body.endLine ||
      (range.startLine === body.endLine && range.startColumn <= body.endColumn);
    if (!afterStart || !beforeEnd) continue;
    if (bestBody === null) {
      best = sym;
      bestBody = body;
      continue;
    }
    // Prefer the type whose range opens LATEST (deepest nesting).
    const startsLater =
      body.startLine > bestBody.startLine ||
      (body.startLine === bestBody.startLine &&
        body.startColumn > bestBody.startColumn);
    const startsSame =
      body.startLine === bestBody.startLine &&
      body.startColumn === bestBody.startColumn;
    // Tie-break equal starts by the EARLIEST end (tightest range).
    const endsEarlier =
      body.endLine < bestBody.endLine ||
      (body.endLine === bestBody.endLine &&
        body.endColumn < bestBody.endColumn);
    if (startsLater || (startsSame && endsEarlier)) {
      best = sym;
      bestBody = body;
    }
  }
  return best;
}
