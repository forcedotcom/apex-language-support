# Custom ESLint Rules

This directory contains custom ESLint rules specific to this project.

## `local/parser-owned-semantics`

Enforced (see `eslint.config.mjs`) in `apex-parser-ast` parser listeners,
`src/semantics/**`, `src/symbols/**`, and `src/utils/methodCallAtRange.ts`, and
in `lsp-compliant-services` `ApexDocumentSymbolProvider.ts` and
`CodeActionProcessingService.ts`. The rule prevents:

- semantic placeholder names such as `unknownMethod` and `unknownVariable`;
- interpreting composite `getText()` output with string operations;
- interpreting identifiers such as `sourceContent` with string operations; and
- semantic recovery helpers named `getTextFromContext`, or names starting with
  `recover`, `infer`, `extract`, or `resolve` and ending in `FromSource` or
  `FromText`.

Terminal-token text such as `ctx.id().getText()` remains valid. The rule treats
`ctx.getText()` as composite parser-context text and rejects subsequent string
interpretation. Document text used only for parser input, transport, display,
or range mechanics is outside this rule's current scope.

## `local/no-runtime-services-in-transport-dtos`

Enforced for `EnhancedSymbolReference`. It prevents `getLogger()` fields on
this worker-transport DTO. Runtime services must be discovered at their use
site, not retained in transferred parser data.

## `local/worker-rpc-wire-contract`

Warns from each `Rpc.make(...)` declaration importing `Rpc` from `effect/rpc`.
It follows payload, success, and error schemas through local and shared-package
exports, reporting `Schema.Any` and `Schema.Unknown` leaves. Warnings are the
migration inventory; replace opaque schemas with explicit wire schemas before
promoting to errors.

Rule tests run with `pnpm run test:eslint-rules`.
