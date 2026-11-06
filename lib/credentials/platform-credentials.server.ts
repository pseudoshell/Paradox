import 'server-only';

import {
  PlatformCredentialStore,
  readPlatformCredentialEnvironment,
} from './provider-contract';

/**
 * Reads deployment-held provider keys only inside trusted server code. Keys
 * are deliberately not prefixed with NEXT_PUBLIC_ and are never exposed
 * through the availability metadata.
 *
 * Built per call rather than cached: the mapping is a handful of property
 * reads, and a cached store would keep serving a key the environment no longer
 * holds, which is exactly how a pasted key looked missing until a restart.
 */
export function getPlatformCredentialStore(): PlatformCredentialStore {
  return new PlatformCredentialStore(
    readPlatformCredentialEnvironment(process.env),
  );
}
