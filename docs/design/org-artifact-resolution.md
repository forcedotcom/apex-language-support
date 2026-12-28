# Org artifact resolution

> **Status (2026-12-16):** Implemented as written (W-25041453, e95b330d #897). See `apex-lsp-vscode-extension/src/services/{org-metadata-catalog-adapter,org-sobject-document-store,default-org-change-watcher,salesforce-services-extension}.ts`, `missing-artifact-handler.ts`, `FileLifecycleService.evictUriScheme`, and `MAX_SOBJECT_WIRE_BYTES` in `apex-lsp-shared/src/wireSchemas.ts`.

Missing-artifact resolution is workspace-first. When the workspace has no
matching file, the desktop extension uses the Salesforce services extension API
v2 `OrgMetadataCatalog`:

- `find` resolves Apex classes and triggers to catalog document URIs.
- `find` supplies standard and custom sObject describes.

The adapter activates the services extension as needed, obtains its v2 API, and
provides its prebuilt dependencies to catalog effects. It is a client-side
provider, not a server dependency. No result cache is retained by the adapter.

## Read-only catalog documents

Catalog artifacts use the read-only `sf-org-metadata:` scheme. Apex classes and
triggers retain their real `.cls` or `.trigger` bodies so normal parsing, hover,
completion, and navigation work. They are not written into the workspace.

sObjects use a catalog document URI when metadata source exists. The server
receives the describe payload and composes a native sObject symbol table; it
does not compile the rendered document. Generated faux sObject `.cls` files are
therefore no longer server inputs. Existing external generators are not changed
by this feature. When a corresponding `CustomObject` component exists,
the adapter queries its catalog children and assigns a field's
`definitionTarget` to its matching, catalog-recorded `CustomField` document
when available. A REST describe can list standard fields that do not have
retrievable metadata source, so it does not by itself authorize a field-document
URI. Fields without a matching child retain the parent sObject target. When an
sObject has a describe but no component, the extension stages the describe as a
read-only `apex-org-artifact:/sobject/{name}.sobject.json` document. Object and
field navigation target exact ranges in that document, which is not synchronized
to the language server as Apex source or written to the Org Metadata Catalog.

## Default-org changes

The extension watches the API v2 `TargetOrgRef`. A change in org ID calls
`workspace/executeCommand` with `apex.languageServer.evictUriScheme` for the
registered `sf-org-metadata` and `apex-org-artifact` schemes, then clears the
describe-only document store. A username-only change does not evict catalog
state or restart the language server.

The server evicts catalog artifacts from storage, the symbol graph, and
per-document caches. It identifies artifacts by the `sf-org-metadata:` URI or a
symbol definition target using that scheme, so catalog-backed sObject symbols
are also removed. Diagnostics refresh after eviction. The watcher runs in the
language-server workspace-load scope and stops when that scope closes.

## Boundaries and degradation

Only validated sObject describe payloads cross the selective parser boundary.
Their serialized worker-wire representation is limited to 5 MiB. Invalid or
oversized payloads preserve the existing not-found suppression behavior.

With no active default org, an unavailable services extension or API v2 catalog,
failed authorization, or protected managed source, the client returns the
existing suppressed result. The resolution coordinator deduplicates background
diagnostics and blocking language-feature requests, so these outcomes do not
create request loops.

Telemetry records identifier type, outcome, duration, field count, serialized
bytes, and sObject placeholder lifetime. A services-cache-hit attribute is
included only if the services API exposes it. Object, field, org, namespace, and
source names are never recorded.

An optional “pull org class into workspace” command is a separate follow-on. It
must not turn automatic resolution into a workspace-writing operation.
