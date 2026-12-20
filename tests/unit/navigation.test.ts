import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { describe, expect, it } from 'vitest';
import { isAllowedNavigation } from '../../src/main/navigation';

const RENDERER_INDEX = '/opt/cubidock/dist/renderer/index.html';
const RENDERER_INDEX_URL = pathToFileURL(RENDERER_INDEX).href;

function production(targetUrl: string, platform: 'posix' | 'win32' = 'posix'): boolean {
  return isAllowedNavigation(targetUrl, {
    isDev: false,
    rendererIndexPath: RENDERER_INDEX,
    platform,
  });
}

function development(targetUrl: string, devServerUrl = 'http://127.0.0.1:5173/'): boolean {
  return isAllowedNavigation(targetUrl, {
    isDev: true,
    devServerUrl,
    rendererIndexPath: RENDERER_INDEX,
    platform: 'posix',
  });
}

describe('isAllowedNavigation in production', () => {
  it('allows the exact bundled renderer index.html URL, with or without hash', () => {
    expect(production(RENDERER_INDEX_URL)).toBe(true);
    expect(production(`${RENDERER_INDEX_URL}#/settings`)).toBe(true);
    expect(production(`${RENDERER_INDEX_URL}#/about`)).toBe(true);
  });

  it('rejects other file URLs', () => {
    expect(production('file:///etc/passwd')).toBe(false);
    expect(production(pathToFileURL('/opt/cubidock/dist/renderer/other.html').href)).toBe(false);
    expect(production(pathToFileURL('/opt/cubidock/dist/main/index.js').href)).toBe(false);
    expect(production('file:///opt/cubidock/dist/renderer/../main/index.js')).toBe(false);
    expect(production('file:///opt/cubidock/dist/renderer/%2e%2e/main/index.js')).toBe(false);
    expect(production('file://host/opt/cubidock/dist/renderer/index.html')).toBe(false);
    expect(production('file://user@/opt/cubidock/dist/renderer/index.html')).toBe(false);
    expect(production(`${RENDERER_INDEX_URL}?x=1`)).toBe(false);
  });

  it('rejects non-file schemes and malformed URLs', () => {
    expect(production('https://example.com/')).toBe(false);
    expect(production('http://127.0.0.1:5173/')).toBe(false);
    expect(production('javascript:alert(1)')).toBe(false);
    expect(production('data:text/html,hi')).toBe(false);
    expect(production('about:blank')).toBe(false);
    expect(production('')).toBe(false);
    expect(production('not a url')).toBe(false);
  });

  it('compares Windows paths case-insensitively only on win32', () => {
    const rendererIndexPath = path.resolve('/opt/app/dist/renderer/index.html');
    const upperUrl = new URL(pathToFileURL(rendererIndexPath).href);
    upperUrl.pathname = upperUrl.pathname.replace(/index\.html$/, 'INDEX.HTML');
    const options = { rendererIndexPath };
    expect(
      isAllowedNavigation(upperUrl.href, { ...options, isDev: false, platform: 'win32' }),
    ).toBe(true);
    expect(
      isAllowedNavigation(upperUrl.href, { ...options, isDev: false, platform: 'posix' }),
    ).toBe(false);
  });
});

describe('isAllowedNavigation in development', () => {
  it('allows only the dev server origin', () => {
    expect(development('http://127.0.0.1:5173/')).toBe(true);
    expect(development('http://127.0.0.1:5173/some/path')).toBe(true);
    expect(development('http://127.0.0.1:5173/#/settings')).toBe(true);
  });

  it('rejects other origins, spoofed origins and file URLs', () => {
    expect(development('http://127.0.0.1:5173.evil.com/')).toBe(false);
    expect(development('http://127.0.0.1:5174/')).toBe(false);
    expect(development('https://127.0.0.1:5173/')).toBe(false);
    expect(development('http://example.com/')).toBe(false);
    expect(development(RENDERER_INDEX_URL)).toBe(false);
    expect(development('javascript:alert(1)')).toBe(false);
    expect(development('not a url')).toBe(false);
  });

  it('rejects all non-matching URLs when the dev URL is invalid', () => {
    expect(development('http://127.0.0.1:5173/', 'not a url')).toBe(false);
  });
});

describe('path helpers sanity', () => {
  it('fixture path is absolute', () => {
    expect(path.isAbsolute(RENDERER_INDEX)).toBe(true);
  });
});
