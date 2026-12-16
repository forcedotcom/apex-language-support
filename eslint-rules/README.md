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

Rule tests run with `pnpm run test:eslint-rules`.
