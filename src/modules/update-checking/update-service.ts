import type { UpdateCheckResult } from '../../shared/update';
import {
  buildReleasePageUrl,
  checkForUpdates,
  isValidReleaseTag,
  type CheckForUpdatesOptions,
  type UpdateFetchLike,
} from './release-check';

export interface UpdateService {
  check(): Promise<UpdateCheckResult>;
  openRelease(
    tag: unknown,
  ): { ok: true; url: string } | { ok: false; error: { code: 'validation' | 'forbidden' } };
}

export interface UpdateServiceOptions {
  installedVersion: string;
  fetchFn?: UpdateFetchLike;
  timeoutMs?: number;
}

export function createUpdateService(options: UpdateServiceOptions): UpdateService {
  // The last successfully fetched stable release tag stays in main memory.
  // The renderer never supplies URLs; openRelease accepts only this exact tag.
  let lastReleaseTag: string | null = null;

  return {
    async check(): Promise<UpdateCheckResult> {
      const checkOptions: CheckForUpdatesOptions = {
        installedVersion: options.installedVersion,
      };
      if (options.fetchFn !== undefined) {
        checkOptions.fetchFn = options.fetchFn;
      }
      if (options.timeoutMs !== undefined) {
        checkOptions.timeoutMs = options.timeoutMs;
      }
      let result: UpdateCheckResult;
      try {
        result = await checkForUpdates(checkOptions);
      } catch {
        return { ok: false, error: { code: 'internal' } };
      }
      if (result.ok) {
        lastReleaseTag = result.status === 'no_releases' ? null : result.release.tag;
      }
      return result;
    },
    openRelease(tag) {
      if (!isValidReleaseTag(tag)) {
        return { ok: false, error: { code: 'validation' } };
      }
      if (lastReleaseTag === null || tag !== lastReleaseTag) {
        return { ok: false, error: { code: 'forbidden' } };
      }
      const url = buildReleasePageUrl(tag);
      if (url === null) {
        return { ok: false, error: { code: 'forbidden' } };
      }
      return { ok: true, url };
    },
  };
}
