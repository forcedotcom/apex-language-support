/*
 * Copyright (c) 2026, salesforce.com, inc.
 * All rights reserved.
 * Licensed under the BSD 3-Clause license.
 * For full license text, see LICENSE.txt file in the
 * repo root or https://opensource.org/licenses/BSD-3-Clause
 */

/** Typed RPC layer for the standard-library owning worker role. */

import { ResourceLoaderWorkerRpcGroup } from './workerRpcContract';
import { resourceLoaderRpcHandlers } from './worker.platform.shared.ts';

export const ResourceLoaderWorkerRpcHandlers =
  ResourceLoaderWorkerRpcGroup.toLayer(resourceLoaderRpcHandlers);
