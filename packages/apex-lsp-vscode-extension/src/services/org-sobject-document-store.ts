/*
 * Copyright (c) 2026, salesforce.com, inc.
 * All rights reserved.
 * Licensed under the BSD 3-Clause license.
 * For full license text, see LICENSE.txt file in the
 * repo root or https://opensource.org/licenses/BSD-3-Clause
 */

import type {
  DefinitionTarget,
  SObjectDescribe,
} from '@salesforce/apex-lsp-shared';
import * as vscode from 'vscode';

export const ORG_SOBJECT_DOCUMENT_SCHEME = 'apex-org-artifact';

interface StoredDocument {
  readonly uri: vscode.Uri;
  readonly content: string;
}

export interface SObjectDocumentInput {
  readonly name: string;
  readonly label?: string;
  readonly labelPlural?: string;
  readonly custom: boolean;
  readonly fields: readonly Pick<
    SObjectDescribe['fields'][number],
    'name' | 'label' | 'type' | 'relationshipName' | 'referenceTo'
  >[];
}

/** Read-only describe-backed JSON documents for sObjects without metadata. */
export class OrgSObjectDocumentStore
  implements vscode.TextDocumentContentProvider
{
  private readonly documents = new Map<string, StoredDocument>();
  private readonly changeEmitter = new vscode.EventEmitter<vscode.Uri>();

  readonly onDidChange = this.changeEmitter.event;

  provideTextDocumentContent(uri: vscode.Uri): string | undefined {
    return this.documents.get(uri.toString())?.content;
  }

  stage(describe: SObjectDocumentInput): {
    readonly definitionTarget: DefinitionTarget;
    readonly fieldTargets: ReadonlyMap<string, DefinitionTarget>;
  } {
    const uri = sObjectDocumentUri(describe.name);
    const rendered = renderSObjectDocument(describe);
    this.documents.set(uri.toString(), { uri, content: rendered.content });
    this.changeEmitter.fire(uri);
    return {
      definitionTarget: { uri: uri.toString(), range: rendered.objectRange },
      fieldTargets: new Map(
        Array.from(rendered.fieldRanges, ([name, range]) => [
          name,
          { uri: uri.toString(), range },
        ]),
      ),
    };
  }

  clear(): void {
    const uris = Array.from(
      this.documents.values(),
      (document) => document.uri,
    );
    this.documents.clear();
    for (const uri of uris) this.changeEmitter.fire(uri);
  }
}

let instance: OrgSObjectDocumentStore | undefined;

export function getOrgSObjectDocumentStore(): OrgSObjectDocumentStore {
  return (instance ??= new OrgSObjectDocumentStore());
}

export function registerOrgSObjectDocumentStore(
  context: vscode.ExtensionContext,
): OrgSObjectDocumentStore {
  const store = getOrgSObjectDocumentStore();
  context.subscriptions.push(
    vscode.workspace.registerTextDocumentContentProvider(
      ORG_SOBJECT_DOCUMENT_SCHEME,
      store,
    ),
  );
  return store;
}

function sObjectDocumentUri(name: string): vscode.Uri {
  return vscode.Uri.parse(
    `${ORG_SOBJECT_DOCUMENT_SCHEME}:/sobject/${encodeURIComponent(
      name.trim().toLowerCase(),
    )}.sobject.json`,
  );
}

function renderSObjectDocument(describe: SObjectDocumentInput): {
  readonly content: string;
  readonly objectRange: NonNullable<DefinitionTarget['range']>;
  readonly fieldRanges: ReadonlyMap<
    string,
    NonNullable<DefinitionTarget['range']>
  >;
} {
  const fields = [...describe.fields].sort(compareByName);
  const lines = [
    '{',
    '  "kind": "SalesforceObject",',
    `  "name": ${JSON.stringify(describe.name)},`,
    `  "label": ${JSON.stringify(describe.label ?? describe.name)},`,
    `  "labelPlural": ${JSON.stringify(
      describe.labelPlural ?? describe.label ?? describe.name,
    )},`,
    `  "custom": ${describe.custom ? 'true' : 'false'},`,
    '  "fields": [',
  ];
  const fieldRanges = new Map<string, NonNullable<DefinitionTarget['range']>>();
  fields.forEach((field, index) => {
    const line = `    ${JSON.stringify({
      name: field.name,
      label: field.label ?? field.name,
      type: field.type,
      relationshipName: field.relationshipName,
      referenceTo: field.referenceTo,
    })}${index === fields.length - 1 ? '' : ','}`;
    fieldRanges.set(
      field.name.toLowerCase(),
      valueRange(line, field.name, lines.length),
    );
    lines.push(line);
  });
  lines.push('  ]', '}');
  return {
    content: `${lines.join('\n')}\n`,
    objectRange: valueRange(lines[2], describe.name, 2),
    fieldRanges,
  };
}

function valueRange(
  line: string,
  value: string,
  lineNumber: number,
): NonNullable<DefinitionTarget['range']> {
  const start = Math.max(0, line.indexOf(JSON.stringify(value)) + 1);
  return {
    start: { line: lineNumber, character: start },
    end: { line: lineNumber, character: start + value.length },
  };
}

function compareByName(
  left: { readonly name: string },
  right: { readonly name: string },
): number {
  return (
    left.name.localeCompare(right.name, 'en', { sensitivity: 'base' }) ||
    left.name.localeCompare(right.name, 'en')
  );
}
