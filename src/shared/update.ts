export type UpdatePanelMode = 'github' | 'store';

/**
 * Microsoft Store packages (process.windowsStore === true) must not offer the
 * GitHub release check or open unsigned .exe downloads; the Store manages updates.
 */
export function getUpdatePanelMode(windowsStore: boolean): UpdatePanelMode {
  return windowsStore ? 'store' : 'github';
}

export interface UpdateReleaseInfo {
  tag: string;
  version: string;
  name: string | null;
  publishedAt: string | null;
}

export type UpdateCheckErrorCode =
  | 'forbidden'
  | 'store_managed'
  | 'validation'
  | 'network'
  | 'timeout'
  | 'not_found'
  | 'rate_limited'
  | 'http'
  | 'invalid_data'
  | 'internal';

export type UpdateCheckResult =
  | {
      ok: true;
      installedVersion: string;
      status: 'update_available' | 'up_to_date';
      release: UpdateReleaseInfo;
    }
  | { ok: true; installedVersion: string; status: 'no_releases' }
  | { ok: false; error: { code: UpdateCheckErrorCode } };
