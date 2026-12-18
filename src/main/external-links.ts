import { isExternalLinkId, OFFICIAL_LINKS, type ExternalLinkId } from '../shared/java';

const ALLOWED_EXTERNAL_URLS = new Set<string>(Object.values(OFFICIAL_LINKS));

export function isAllowedExternalUrl(url: string): boolean {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return false;
  }
  if (parsed.protocol !== 'https:') {
    return false;
  }
  if (parsed.username !== '' || parsed.password !== '' || parsed.port !== '') {
    return false;
  }
  return ALLOWED_EXTERNAL_URLS.has(url);
}

export function resolveExternalLink(linkId: unknown): string | null {
  if (!isExternalLinkId(linkId)) {
    return null;
  }
  const url = OFFICIAL_LINKS[linkId as ExternalLinkId];
  return isAllowedExternalUrl(url) ? url : null;
}
