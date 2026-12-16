# Apex Language Server API

`@salesforce/apex-language-server-extension-api` defines the stable runtime contract returned by the Apex Language Server VS Code extension. Import the root entry for dependency-free TypeScript types and runtime guards.

Import `@salesforce/apex-language-server-extension-api/effect` only when consuming extension exports through Effect schemas. The Effect adapter is intentionally isolated from the root entry.

```ts
import {
  hasApexClientCapabilities,
  isApexExtensionApi,
} from '@salesforce/apex-language-server-extension-api';

const exports = await extension.activate();

if (
  !isApexExtensionApi(exports) ||
  !hasApexClientCapabilities(exports.client, [
    'documentSymbol',
    'semanticTokens',
  ])
) {
  throw new Error('The installed Apex Language Server is incompatible');
}

const symbols = await exports.client.documentSymbol({
  textDocument: { uri: 'file:///Example.cls' },
});
```

The guard is required because VS Code extension exports are untyped at runtime.
`isApexExtensionApi` verifies the activation container and optional CodeLens
registry. It intentionally does not require a version or a complete client
surface. Every consumer must use `hasApexClientCapabilities` for the methods it
will call. The exported client remains valid across language-server restarts;
calls during a restart reject rather than returning invented data.

The public client provides line and exception breakpoint metadata, feature-state
checks, and standard LSP hover, completion, definition, document-symbol, and
semantic-token requests. Breakpoint `typeref` values are opaque and must be
passed through unchanged.

The root entry has no runtime or declaration dependency on Effect. Consumers that require Effect schemas must explicitly import the `/effect` subpath and provide the optional `effect` peer dependency.

## Releases

The API package is published to npm by the **Publish Extension API** workflow
(`publish-extension-api.yml`) only after the matching host VSIX has reached the
VS Code Marketplace. The Marketplace publish and promotion workflows dispatch it
automatically. On this path the API version is derived from the extension
release tag, so it matches the host release version. The dispatching workflows
pass the npm dist-tag explicitly: `pre-release` for nightly and promoted
pre-release builds, and `latest` for stable builds. Without one, the workflow
defaults to `nightly` for nightly versions and `latest` otherwise. A manual
dispatch with the existing extension release tag retries only the npm
publication.

The **Paired Hotfix Release** workflow publishes a host VSIX and an
independently versioned API package as one verified pair from an immutable
source SHA, for the `nightly` or `pre-release` channels only; stable paired
hotfixes are unsupported. Consumers should validate the capabilities they
require instead of inferring support from the host extension version.

Each published API version is marked by an
`apex-language-server-extension-api-v<version>` Git tag. For paired hotfixes,
the workflow uses the nearest reachable tag as the release boundary, then
derives the next API SemVer core from the highest Conventional Commit bump
affecting this package (`fix:`, `feat:`, or breaking change).

Manual dispatch is the authorization control for paired Marketplace and npm
writes: permission to dispatch includes permission to publish, without separate
IDE Experience or protected Environment approval. Verification guards still
require a verified artifact pair and available Marketplace/API versions before
host publication, followed by Marketplace checksum verification before npm
publication. **Resume Paired Hotfix API** uses the same dispatch authorization
for npm recovery, verifies the original run and paired artifacts, and rechecks
the Marketplace host identity without republishing the host.
