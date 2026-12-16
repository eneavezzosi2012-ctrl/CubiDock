import { pathToFileURL } from 'node:url';
import type { PathPlatform } from '../shared/settings';

export interface NavigationOptions {
  isDev: boolean;
  devServerUrl?: string;
  rendererIndexPath: string;
  platform?: PathPlatform;
}

function normalizePathname(pathname: string, platform: PathPlatform): string {
  return platform === 'win32' ? pathname.toLowerCase() : pathname;
}

export function isAllowedNavigation(targetUrl: string, options: NavigationOptions): boolean {
  let target: URL;
  try {
    target = new URL(targetUrl);
  } catch {
    return false;
  }

  if (options.isDev && typeof options.devServerUrl === 'string' && options.devServerUrl.length > 0) {
    let devUrl: URL;
    try {
      devUrl = new URL(options.devServerUrl);
    } catch {
      return false;
    }
    if (devUrl.protocol !== 'http:' && devUrl.protocol !== 'https:') {
      return false;
    }
    return target.origin === devUrl.origin;
  }

  if (target.protocol !== 'file:') {
    return false;
  }
  if (target.host !== '' || target.username !== '' || target.password !== '') {
    return false;
  }
  if (target.search !== '') {
    return false;
  }
  const expected = pathToFileURL(options.rendererIndexPath);
  const platform = options.platform ?? 'posix';
  return normalizePathname(target.pathname, platform) === normalizePathname(expected.pathname, platform);
}
