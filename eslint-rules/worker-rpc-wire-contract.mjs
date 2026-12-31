/*
 * Copyright (c) 2026, salesforce.com, inc.
 * All rights reserved.
 * Licensed under the BSD 3-Clause license.
 * For full license text, see LICENSE.txt file in the
 * repo root or https://opensource.org/licenses/BSD-3-Clause
 */

import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const SHARED_ENTRY_POINT = join(
  REPO_ROOT,
  'packages/apex-lsp-shared/src/index.ts',
);
const sourceFiles = new Map();

const propertyName = (node) => {
  if (ts.isIdentifier(node) || ts.isStringLiteral(node)) {
    return node.text;
  }
  return undefined;
};

const sourceFile = (fileName) => {
  const cached = sourceFiles.get(fileName);
  if (cached) {
    return cached;
  }
  if (!existsSync(fileName)) {
    return undefined;
  }
  const parsed = ts.createSourceFile(
    fileName,
    readFileSync(fileName, 'utf8'),
    ts.ScriptTarget.Latest,
    true,
  );
  sourceFiles.set(fileName, parsed);
  return parsed;
};

const syntaxNodeAtRange = (source, start, end) => {
  let result;
  const visit = (node) => {
    if (node.getFullStart() > start || node.getEnd() < end) {
      return;
    }
    if (node.getStart(source) === start && node.getEnd() === end) {
      result = node;
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return result;
};

const resolveModule = (fromFile, specifier) => {
  if (specifier === '@salesforce/apex-lsp-shared') {
    return SHARED_ENTRY_POINT;
  }
  if (!specifier.startsWith('.')) {
    return undefined;
  }

  const base = resolve(dirname(fromFile), specifier.replace(/\.js$/, ''));
  return [base, `${base}.ts`, join(base, 'index.ts')].find(existsSync);
};

const exportedBinding = (fileName, name, visited = new Set()) => {
  const key = `${fileName}:${name}`;
  if (visited.has(key)) {
    return undefined;
  }
  visited.add(key);

  const file = sourceFile(fileName);
  if (!file) {
    return undefined;
  }

  for (const statement of file.statements) {
    if (
      (ts.isClassDeclaration(statement) ||
        ts.isFunctionDeclaration(statement) ||
        ts.isEnumDeclaration(statement)) &&
      statement.name?.text === name
    ) {
      return { fileName, node: statement };
    }
    if (ts.isVariableStatement(statement)) {
      const declaration = statement.declarationList.declarations.find(
        (candidate) =>
          ts.isIdentifier(candidate.name) && candidate.name.text === name,
      );
      if (declaration) {
        return { fileName, node: declaration };
      }
    }
    if (
      ts.isExportDeclaration(statement) &&
      statement.moduleSpecifier &&
      statement.exportClause &&
      ts.isNamedExports(statement.exportClause)
    ) {
      const exported = statement.exportClause.elements.find(
        (element) => element.name.text === name,
      );
      const target = resolveModule(fileName, statement.moduleSpecifier.text);
      if (exported && target) {
        return exportedBinding(
          target,
          exported.propertyName?.text ?? exported.name.text,
          visited,
        );
      }
    }
  }
  return undefined;
};

const localBinding = (fileName, name) => {
  const direct = exportedBinding(fileName, name);
  if (direct) {
    return direct;
  }

  const file = sourceFile(fileName);
  if (!file) {
    return undefined;
  }
  for (const statement of file.statements) {
    if (
      !ts.isImportDeclaration(statement) ||
      !statement.importClause?.namedBindings ||
      !ts.isNamedImports(statement.importClause.namedBindings) ||
      !ts.isStringLiteral(statement.moduleSpecifier)
    ) {
      continue;
    }
    const imported = statement.importClause.namedBindings.elements.find(
      (element) => element.name.text === name,
    );
    const target = resolveModule(fileName, statement.moduleSpecifier.text);
    if (imported && target) {
      return exportedBinding(
        target,
        imported.propertyName?.text ?? imported.name.text,
      );
    }
  }
  return undefined;
};

const staticProperty = (classDeclaration, name) =>
  classDeclaration.members.find(
    (member) =>
      ts.isPropertyDeclaration(member) &&
      member.modifiers?.some(
        (modifier) => modifier.kind === ts.SyntaxKind.StaticKeyword,
      ) &&
      propertyName(member.name) === name,
  );

const taggedClassShape = (classDeclaration) => {
  const expression = classDeclaration.heritageClauses
    ?.flatMap((clause) => clause.types)
    .find((type) => type.expression)?.expression;
  if (!expression || !ts.isCallExpression(expression)) {
    return undefined;
  }
  return [...expression.arguments].reverse().find(ts.isObjectLiteralExpression);
};

const schemaMemberName = (node) =>
  ts.isPropertyAccessExpression(node) &&
  ts.isIdentifier(node.expression) &&
  node.expression.text === 'Schema'
    ? node.name.text
    : undefined;

const unwrap = (node) => {
  while (
    ts.isAsExpression(node) ||
    ts.isParenthesizedExpression(node) ||
    ts.isSatisfiesExpression(node)
  ) {
    node = node.expression;
  }
  return node;
};

/**
 * Finds opaque schema leaves by following the actual schemas referenced from an
 * Effect RPC contract. This intentionally starts at Rpc.make(), rather than
 * treating normal runtime classes as possible worker payloads.
 */
const workerRpcWireContractRule = {
  meta: {
    type: 'problem',
    docs: {
      description:
        'Warn when Effect RPC contracts reach Schema.Any or Schema.Unknown payloads.',
    },
    schema: [],
    messages: {
      opaqueSchema:
        '{{rpc}} {{branch}} reaches {{opaque}} at {{path}}. ' +
        'Replace it with an explicit wire schema before promoting this warning to an error.',
    },
  },
  create(context) {
    const rpcIdentifiers = new Set();

    const inspectSchema = (node, fileName, state) => {
      node = unwrap(node);
      const visitKey = `${fileName}:${node.pos}:${node.end}`;
      if (state.visited.has(visitKey)) {
        return;
      }
      state.visited.add(visitKey);

      const member = schemaMemberName(node);
      if (member === 'Any' || member === 'Unknown') {
        const issueKey = `${state.rpc}:${state.branch}:${state.path}:${member}`;
        if (state.issues.has(issueKey)) {
          return;
        }
        state.issues.add(issueKey);
        context.report({
          node: state.reportNode,
          messageId: 'opaqueSchema',
          data: {
            rpc: state.rpc,
            branch: state.branch,
            opaque: `Schema.${member}`,
            path: state.path,
          },
        });
        return;
      }

      if (ts.isIdentifier(node)) {
        const binding = localBinding(fileName, node.text);
        if (binding) {
          inspectBinding(binding, state);
        }
        return;
      }

      if (ts.isPropertyAccessExpression(node)) {
        const binding = ts.isIdentifier(node.expression)
          ? localBinding(fileName, node.expression.text)
          : undefined;
        if (binding?.node && ts.isClassDeclaration(binding.node)) {
          const property = staticProperty(binding.node, node.name.text);
          if (property?.initializer) {
            inspectSchema(property.initializer, binding.fileName, state);
          }
        }
        return;
      }

      if (ts.isCallExpression(node) || ts.isNewExpression(node)) {
        for (const argument of node.arguments ?? []) {
          inspectSchema(argument, fileName, state);
        }
        return;
      }

      if (ts.isObjectLiteralExpression(node)) {
        for (const property of node.properties) {
          if (ts.isPropertyAssignment(property)) {
            const name = propertyName(property.name) ?? '<computed>';
            inspectSchema(property.initializer, fileName, {
              ...state,
              path: `${state.path}.${name}`,
            });
          } else if (ts.isShorthandPropertyAssignment(property)) {
            inspectSchema(property.name, fileName, state);
          }
        }
      }
    };

    const inspectBinding = (binding, state) => {
      if (ts.isVariableDeclaration(binding.node) && binding.node.initializer) {
        inspectSchema(binding.node.initializer, binding.fileName, state);
        return;
      }
      if (ts.isClassDeclaration(binding.node)) {
        const shape = taggedClassShape(binding.node);
        if (shape) {
          inspectSchema(shape, binding.fileName, state);
        }
      }
    };

    return {
      ImportDeclaration(node) {
        if (
          node.source.value !== 'effect/rpc' ||
          node.specifiers.some(
            (specifier) =>
              specifier.type === 'ImportSpecifier' &&
              specifier.imported.name === 'Rpc',
          ) === false
        ) {
          return;
        }
        for (const specifier of node.specifiers) {
          if (
            specifier.type === 'ImportSpecifier' &&
            specifier.imported.name === 'Rpc'
          ) {
            rpcIdentifiers.add(specifier.local.name);
          }
        }
      },
      CallExpression(node) {
        if (
          node.callee.type !== 'MemberExpression' ||
          node.callee.computed ||
          node.callee.object.type !== 'Identifier' ||
          !rpcIdentifiers.has(node.callee.object.name) ||
          node.callee.property.type !== 'Identifier' ||
          node.callee.property.name !== 'make'
        ) {
          return;
        }
        const contract = node.arguments[1];
        if (!contract || contract.type !== 'ObjectExpression') {
          return;
        }
        const rpc =
          node.parent?.type === 'VariableDeclarator' &&
          node.parent.id.type === 'Identifier'
            ? node.parent.id.name
            : 'anonymous RPC';
        const fileName = context.filename;
        for (const branch of ['payload', 'success', 'error']) {
          const value = contract.properties.find(
            (property) =>
              property.type === 'Property' &&
              property.key.type === 'Identifier' &&
              property.key.name === branch,
          )?.value;
          if (!value) {
            continue;
          }
          const [start, end] = value.range ?? [];
          if (start === undefined || end === undefined) {
            continue;
          }
          const source = sourceFile(fileName);
          if (!source) {
            continue;
          }
          const schema = syntaxNodeAtRange(source, start, end);
          if (!schema) {
            continue;
          }
          inspectSchema(schema, fileName, {
            rpc,
            branch,
            path: `${rpc}.${branch}`,
            visited: new Set(),
            issues: new Set(),
            reportNode: value,
          });
        }
      },
    };
  },
};

export default workerRpcWireContractRule;
