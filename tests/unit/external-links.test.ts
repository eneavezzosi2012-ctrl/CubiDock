import { describe, expect, it } from 'vitest';
import { isAllowedExternalUrl, resolveExternalLink } from '../../src/main/external-links';
import { OFFICIAL_LINKS } from '../../src/shared/java';

describe('external link allowlist', () => {
  it('allows only the exact official HTTPS links', () => {
    for (const url of Object.values(OFFICIAL_LINKS)) {
      expect(isAllowedExternalUrl(url)).toBe(true);
    }
    expect(resolveExternalLink('eula')).toBe(OFFICIAL_LINKS.eula);
    expect(resolveExternalLink('adoptium')).toBe(OFFICIAL_LINKS.adoptium);
    expect(resolveExternalLink('java')).toBe(OFFICIAL_LINKS.java);
    expect(resolveExternalLink('bedrockDownload')).toBe(OFFICIAL_LINKS.bedrockDownload);
    expect(resolveExternalLink('bedrockEula')).toBe(OFFICIAL_LINKS.bedrockEula);
    expect(resolveExternalLink('bedrockPrivacy')).toBe(OFFICIAL_LINKS.bedrockPrivacy);
    expect(resolveExternalLink('cubidockReleases')).toBe(OFFICIAL_LINKS.cubidockReleases);
    expect(resolveExternalLink('playitTunnels')).toBe(OFFICIAL_LINKS.playitTunnels);
    expect(resolveExternalLink('playitDownload')).toBe(OFFICIAL_LINKS.playitDownload);
    expect(resolveExternalLink('playitReleases')).toBe(OFFICIAL_LINKS.playitReleases);
    expect(resolveExternalLink('playitJavaGuide')).toBe(OFFICIAL_LINKS.playitJavaGuide);
    expect(resolveExternalLink('playitBedrockGuide')).toBe(OFFICIAL_LINKS.playitBedrockGuide);
    expect(resolveExternalLink('playitTerms')).toBe(OFFICIAL_LINKS.playitTerms);
  });

  it('keeps the M9 official links on their expected HTTPS hosts', () => {
    const expectedHosts: Record<string, string> = {
      cubidockReleases: 'github.com',
      playitTunnels: 'playit.gg',
      playitDownload: 'playit.gg',
      playitReleases: 'github.com',
      playitJavaGuide: 'playit.gg',
      playitBedrockGuide: 'playit.gg',
      playitTerms: 'playit.gg',
    };
    for (const [linkId, host] of Object.entries(expectedHosts)) {
      const url = resolveExternalLink(linkId);
      expect(url, linkId).not.toBeNull();
      const parsed = new URL(url as string);
      expect(parsed.protocol).toBe('https:');
      expect(parsed.hostname).toBe(host);
    }
  });

  it('rejects other URLs, schemes and spoofed hosts', () => {
    const rejected = [
      'http://aka.ms/MinecraftEULA',
      'https://example.com/',
      'https://aka.ms/MinecraftEULA?x=1',
      'https://aka.ms/MinecraftEULA/',
      'https://aka.ms.evil.com/MinecraftEULA',
      'https://adoptium.net',
      'https://adoptium.net/?x=1',
      'https://user:pass@adoptium.net/',
      'https://adoptium.net:443/',
      'file:///etc/passwd',
      'javascript:alert(1)',
      'not a url',
      '',
    ];
    for (const url of rejected) {
      expect(isAllowedExternalUrl(url), url).toBe(false);
    }
  });

  it('resolves only known link ids, never arbitrary URLs', () => {
    expect(resolveExternalLink('https://aka.ms/MinecraftEULA')).toBeNull();
    expect(resolveExternalLink('https://example.com/')).toBeNull();
    expect(resolveExternalLink('other')).toBeNull();
    expect(resolveExternalLink('bedrock')).toBeNull();
    expect(resolveExternalLink(null)).toBeNull();
    expect(resolveExternalLink(42)).toBeNull();
  });
});
