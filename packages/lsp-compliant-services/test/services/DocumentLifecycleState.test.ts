/*
 * Copyright (c) 2026, salesforce.com, inc.
 * All rights reserved.
 * Licensed under the BSD 3-Clause license.
 * For full license text, see LICENSE.txt file in the
 * repo root or https://opensource.org/licenses/BSD-3-Clause
 */

import {
  DocumentLifecycleState,
  isWorkspaceFileOperationUri,
  shouldRetainStoredDocumentOnClose,
  uriIsWithin,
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

  describe('open editor sessions vs workspace ingest', () => {
    const uri = 'file:///Open.cls';

    it('never skips an ingest for a URI that is not open', () => {
      expect(state.isOpen(uri)).toBe(false);
      expect(state.shouldSkipWorkspaceIngest(uri)).toBe(false);
      expect(state.shouldSkipWorkspaceIngest(uri, 0)).toBe(false);
    });

    it('skips an unstamped or same-epoch ingest while the URI is open', () => {
      state.markOpened(uri);
      expect(state.isOpen(uri)).toBe(true);
      expect(state.shouldSkipWorkspaceIngest(uri)).toBe(true);
      expect(state.shouldSkipWorkspaceIngest(uri, 0)).toBe(true);
    });

    it('applies an ingest stamped after a close this process has not applied yet', () => {
      state.markOpened(uri);
      // The coordinator saw the close (epoch 1) before the client re-pushed.
      expect(state.shouldSkipWorkspaceIngest(uri, 1)).toBe(false);
    });

    it('a close ends the open session; a reopen protects the buffer again', () => {
      state.markOpened(uri);
      state.markClosed(uri, 1);
      expect(state.isOpen(uri)).toBe(false);
      expect(state.shouldSkipWorkspaceIngest(uri, 1)).toBe(false);
      state.markOpened(uri);
      expect(state.shouldSkipWorkspaceIngest(uri, 1)).toBe(true);
    });
  });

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

  describe('tombstones', () => {
    it('blocks a deleted file and everything under a deleted folder', () => {
      state.markWorkspaceDocument('file:///ws/A.cls');
      state.markDeleted('file:///ws/A.cls');
      state.markDeleted('file:///ws/dir');
      expect(state.isDeleted('file:///ws/A.cls')).toBe(true);
      expect(state.isWorkspaceDocument('file:///ws/A.cls')).toBe(false);
      expect(state.isDeleted('file:///ws/dir/sub/B.cls')).toBe(true);
      expect(state.isDeleted('file:///ws/dir2/B.cls')).toBe(false);
      expect(state.isDeleted('file:///ws/A.clsx')).toBe(false);
    });

    it('admit clears tombstones at or under the admitted URI', () => {
      state.markDeleted('file:///ws/dir/A.cls');
      state.markDeleted('file:///ws/other');
      expect(state.admit('file:///ws/dir')).toBe(true);
      expect(state.isDeleted('file:///ws/dir/A.cls')).toBe(false);
      expect(state.isDeleted('file:///ws/other/X.cls')).toBe(true);
      expect(state.admit('file:///ws/never.cls')).toBe(false);
    });

    it('admitting one child keeps the deleted folder blocking its siblings', () => {
      state.markDeleted('file:///ws/dir');
      expect(state.admit('file:///ws/dir/New.cls')).toBe(true);
      expect(state.isDeleted('file:///ws/dir/New.cls')).toBe(false);
      expect(state.isDeleted('file:///ws/dir/Old.cls')).toBe(true);
      expect(state.isDeleted('file:///ws/dir/sub/Deep.cls')).toBe(true);
    });

    it('admitting a folder inside a deleted folder exempts only its subtree', () => {
      state.markDeleted('file:///ws/dir');
      state.admit('file:///ws/dir/sub');
      expect(state.isDeleted('file:///ws/dir/sub/B.cls')).toBe(false);
      expect(state.isDeleted('file:///ws/dir/sub/deeper/C.cls')).toBe(false);
      expect(state.isDeleted('file:///ws/dir/Old.cls')).toBe(true);
      expect(state.isDeleted('file:///ws/dir/sub2/D.cls')).toBe(true);
    });

    it('is idempotent for an already admitted child', () => {
      state.markDeleted('file:///ws/dir');
      expect(state.admit('file:///ws/dir/New.cls')).toBe(true);
      expect(state.admit('file:///ws/dir/New.cls')).toBe(false);
    });

    it('re-deleting an admitted child blocks it again', () => {
      state.markDeleted('file:///ws/dir');
      state.admit('file:///ws/dir/New.cls');
      state.markDeleted('file:///ws/dir/New.cls');
      expect(state.isDeleted('file:///ws/dir/New.cls')).toBe(true);
    });

    it('deleting an ancestor of an admitted child blocks it again', () => {
      state.markDeleted('file:///ws/dir');
      state.admit('file:///ws/dir/New.cls');
      state.markDeleted('file:///ws');
      expect(state.isDeleted('file:///ws/dir/New.cls')).toBe(true);
    });

    it('a delete inside an admitted folder is not excused by the outer exemption', () => {
      state.markDeleted('file:///ws/dir');
      state.admit('file:///ws/dir/sub');
      state.markDeleted('file:///ws/dir/sub/gone');
      expect(state.isDeleted('file:///ws/dir/sub/gone/X.cls')).toBe(true);
      expect(state.isDeleted('file:///ws/dir/sub/kept/Y.cls')).toBe(false);
    });
  });

  it('matches URIs as files and folders', () => {
    expect(uriIsWithin('file:///ws/a', 'file:///ws/a')).toBe(true);
    expect(uriIsWithin('file:///ws/a/b.cls', 'file:///ws/a')).toBe(true);
    expect(uriIsWithin('file:///ws/a/b.cls', 'file:///ws/a/')).toBe(true);
    expect(uriIsWithin('file:///ws/ab.cls', 'file:///ws/a')).toBe(false);
    expect(uriIsWithin('file:///ws/a', '')).toBe(false);
  });

  it('classifies file-operation URIs', () => {
    expect(isWorkspaceFileOperationUri('file:///ws/A.cls')).toBe(true);
    expect(isWorkspaceFileOperationUri('memfs:/ws/A.cls')).toBe(true);
    expect(isWorkspaceFileOperationUri('apexlib://x/String.cls')).toBe(false);
    expect(isWorkspaceFileOperationUri('apex-sobject://Account.cls')).toBe(
      false,
    );
    expect(isWorkspaceFileOperationUri('sf-org-metadata:/A.cls')).toBe(false);
    expect(isWorkspaceFileOperationUri('no-scheme')).toBe(false);
  });

  it('extracts and lower-cases the URI scheme', () => {
    expect(uriScheme('FILE:///A.cls')).toBe('file');
    expect(uriScheme('no-scheme')).toBe('');
  });
});
