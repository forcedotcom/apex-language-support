/*
 * Copyright (c) 2026, salesforce.com, inc.
 * All rights reserved.
 * Licensed under the BSD 3-Clause license.
 * For full license text, see LICENSE.txt file in the
 * repo root or https://opensource.org/licenses/BSD-3-Clause
 */

import {
  DocumentLifecycleState,
  shouldRetainStoredDocumentOnClose,
  uriScheme,
  withDocumentSessionEpoch,
} from '../../src/services/DocumentLifecycleState';

describe('DocumentLifecycleState (W-23631139)', () => {
  let state: DocumentLifecycleState;

  beforeEach(() => {
    DocumentLifecycleState.resetInstance();
    state = DocumentLifecycleState.getInstance();
  });

  afterEach(() => DocumentLifecycleState.resetInstance());

  describe('session epochs', () => {
    const uri = 'file:///A.cls';

    it('starts at epoch 0 and bumps on each coordinator-side close', () => {
      expect(state.currentSessionEpoch(uri)).toBe(0);
      expect(state.markClosed(uri)).toBe(1);
      expect(state.markClosed(uri)).toBe(2);
      expect(state.currentSessionEpoch(uri)).toBe(2);
      expect(state.currentSessionEpoch('file:///B.cls')).toBe(0);
    });

    it('only moves forward when applying a stamped close', () => {
      state.markClosed(uri, 3);
      expect(state.markClosed(uri, 1)).toBe(3);
      expect(state.currentSessionEpoch(uri)).toBe(3);
    });

    it('flags mutations from an ended session as stale', () => {
      const stampedBeforeClose = state.currentSessionEpoch(uri);
      state.markClosed(uri);
      expect(state.isStaleSessionEpoch(uri, stampedBeforeClose)).toBe(true);
      expect(
        state.isStaleSessionEpoch(uri, state.currentSessionEpoch(uri)),
      ).toBe(false);
    });

    it('never flags an unstamped mutation', () => {
      state.markClosed(uri);
      expect(state.isStaleSessionEpoch(uri, undefined)).toBe(false);
    });

    it('stamps a copy of the event with the current epoch', () => {
      state.markClosed(uri);
      const event = { document: { uri } };
      const stamped = withDocumentSessionEpoch(event, state);
      expect(stamped.sessionEpoch).toBe(1);
      expect(stamped.document).toBe(event.document);
      expect(event).not.toHaveProperty('sessionEpoch');
    });
  });

  describe('shouldRetainStoredDocumentOnClose', () => {
    it.each([
      ['file:///ws/A.cls', true],
      ['vscode-test-web://mount/A.cls', true],
      ['memfs:/ws/A.cls', true],
      ['reefs:/org/A.cls', true],
      ['untitled:Untitled-1', false],
      ['apexlib://resources/System/String.cls', false],
      ['apex-sobject://Account.cls', false],
      ['custom:/A.cls', false],
      ['', false],
    ])('%s -> %s', (uri, expected) => {
      expect(shouldRetainStoredDocumentOnClose(uri, state)).toBe(expected);
    });

    it('retains an ingested workspace document on a custom scheme', () => {
      state.markWorkspaceDocument('custom:/A.cls');
      expect(shouldRetainStoredDocumentOnClose('custom:/A.cls', state)).toBe(
        true,
      );
      state.forgetWorkspaceDocument('custom:/A.cls');
      expect(shouldRetainStoredDocumentOnClose('custom:/A.cls', state)).toBe(
        false,
      );
    });

    it('never retains a synthetic read-only source, even if ingested', () => {
      state.markWorkspaceDocument('apexlib://x/String.cls');
      expect(
        shouldRetainStoredDocumentOnClose('apexlib://x/String.cls', state),
      ).toBe(false);
    });
  });

  it('extracts and lower-cases the URI scheme', () => {
    expect(uriScheme('FILE:///A.cls')).toBe('file');
    expect(uriScheme('no-scheme')).toBe('');
  });
});
