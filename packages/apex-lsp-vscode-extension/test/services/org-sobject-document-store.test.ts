/*
 * Copyright (c) 2026, salesforce.com, inc.
 * All rights reserved.
 * Licensed under the BSD 3-Clause license.
 * For full license text, see LICENSE.txt file in the
 * repo root or https://opensource.org/licenses/BSD-3-Clause
 */

import * as vscode from 'vscode';
import { OrgSObjectDocumentStore } from '../../src/services/org-sobject-document-store';

describe('OrgSObjectDocumentStore', () => {
  it('stages a describe-only sObject as a read-only JSON document', () => {
    const store = new OrgSObjectDocumentStore();

    const staged = store.stage({
      name: 'ContentDocumentLink',
      label: 'Content Document Link',
      labelPlural: 'Content Document Links',
      custom: false,
      fields: [
        {
          name: 'LinkedEntityId',
          label: 'Linked Entity ID',
          type: 'reference',
        },
        { name: 'ContentDocumentId', type: 'reference' },
      ],
    });

    expect(staged.definitionTarget).toEqual({
      uri: 'apex-org-artifact:/sobject/contentdocumentlink.sobject.json',
      range: {
        start: { line: 2, character: 11 },
        end: { line: 2, character: 30 },
      },
    });
    expect(staged.fieldTargets.get('contentdocumentid')).toMatchObject({
      uri: staged.definitionTarget.uri,
      range: {
        start: expect.objectContaining({ line: 7 }),
        end: expect.objectContaining({ line: 7 }),
      },
    });
    expect(
      store.provideTextDocumentContent(
        vscode.Uri.parse(staged.definitionTarget.uri),
      ),
    ).toContain('"kind": "SalesforceObject"');
  });
});
