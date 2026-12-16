/*
 * Copyright (c) 2026, salesforce.com, inc.
 * All rights reserved.
 * Licensed under the BSD 3-Clause license.
 * For full license text, see LICENSE.txt file in the
 * repo root or https://opensource.org/licenses/BSD-3-Clause
 */

import { URI } from 'vscode-uri';

export type ApexOrgArtifactKind = 'apex-class' | 'trigger';

/** URI scheme used for virtual Apex artifacts retrieved from an org. */
export const APEX_ORG_ARTIFACT_SCHEME = 'apex-org-artifact';

/** Construct the canonical virtual-document URI used for org artifacts. */
export const createApexOrgArtifactUri = (
  kind: ApexOrgArtifactKind,
  fullName: string,
): string =>
  URI.from({
    scheme: APEX_ORG_ARTIFACT_SCHEME,
    path: `/${kind}/${fullName.trim().toLowerCase()}${
      kind === 'apex-class' ? '.cls' : '.trigger'
    }`,
  }).toString();
