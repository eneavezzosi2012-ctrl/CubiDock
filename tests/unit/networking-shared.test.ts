import { describe, expect, it } from 'vitest';
import {
  buildPlayitClaimUrl,
  isKnownWrongPlayitBinaryName,
  isNetworkingProviderId,
  normalizeSha256Hex,
  validatePlayitBinaryRecord,
  validatePlayitClaimCode,
  validatePlayitClaimUrl,
  validatePlayitLoginUrl,
} from '../../src/shared/networking';

const SHA_A = 'a'.repeat(64);

describe('networking shared model', () => {
  it('recognizes only known networking provider ids', () => {
    expect(isNetworkingProviderId('playit')).toBe(true);
    expect(isNetworkingProviderId('other')).toBe(false);
    expect(isNetworkingProviderId(null)).toBe(false);
    expect(isNetworkingProviderId(42)).toBe(false);
  });

  it('rejects known Playit CLI/GUI executable names but allows daemon or renamed files', () => {
    for (const path of [
      'C:\\Users\\user\\Downloads\\playit-windows-x86_64-signed.exe',
      '/tmp/PLAYIT-WINDOWS-x86_64-signed.exe',
      'playit-gui-windows-x86_64-signed.exe',
      'playitd-tray-windows-x86_64-signed.exe',
    ]) {
      expect(isKnownWrongPlayitBinaryName(path), path).toBe(true);
    }
    for (const path of [
      'C:\\Users\\user\\Downloads\\playitd-windows-x86_64-signed.exe',
      '/opt/playit/renamed-agent.exe',
      'my-playit-windows-copy.exe',
    ]) {
      expect(isKnownWrongPlayitBinaryName(path), path).toBe(false);
    }
  });

  it('normalizes and validates SHA-256 values', () => {
    expect(normalizeSha256Hex(`  ${'A'.repeat(64)}  `)).toBe(SHA_A);
    expect(normalizeSha256Hex('a'.repeat(63))).toBeNull();
    expect(normalizeSha256Hex('g'.repeat(64))).toBeNull();
    expect(normalizeSha256Hex(null)).toBeNull();
    expect(normalizeSha256Hex(42)).toBeNull();
  });

  it('validates Playit binary records strictly', () => {
    const valid = {
      schemaVersion: 1,
      binaryPath: '/opt/playit/playitd-windows-x86_64-signed.exe',
      binarySha256: SHA_A,
      expectedSha256: null,
    };
    expect(validatePlayitBinaryRecord(valid)).toEqual(valid);
    expect(
      validatePlayitBinaryRecord({
        ...valid,
        binarySha256: 'B'.repeat(64),
        expectedSha256: 'b'.repeat(64),
      }),
    ).toEqual({ ...valid, binarySha256: 'b'.repeat(64), expectedSha256: 'b'.repeat(64) });

    const invalid: unknown[] = [
      null,
      'text',
      [],
      { ...valid, schemaVersion: 2 },
      { ...valid, binaryPath: '' },
      { ...valid, binaryPath: 42 },
      { ...valid, binarySha256: 'short' },
      { ...valid, expectedSha256: 'short' },
      { ...valid, extra: true },
      { schemaVersion: 1, binaryPath: valid.binaryPath, binarySha256: SHA_A },
      { ...valid, expectedSha256: 7 },
    ];
    for (const value of invalid) {
      expect(validatePlayitBinaryRecord(value), JSON.stringify(value)).toBeNull();
    }
  });

  it('accepts only official HTTPS Playit login links', () => {
    const accepted = [
      'https://playit.gg/account/login/device-code-123',
      'https://www.playit.gg/account/login?code=abc',
      'https://playit.gg/',
    ];
    for (const url of accepted) {
      expect(validatePlayitLoginUrl(url), url).toBe(url);
    }
    const rejected = [
      'http://playit.gg/account/login',
      'https://playit.gg.evil.example/login',
      'https://evil-playit.gg/login',
      'https://user:pass@playit.gg/login',
      'https://playit.gg:444/login',
      'javascript:alert(1)',
      'file:///etc/passwd',
      'not a url',
      '',
      null,
      42,
      `https://playit.gg/${'a'.repeat(2048)}`,
    ];
    for (const value of rejected) {
      expect(validatePlayitLoginUrl(value), String(value)).toBeNull();
    }
  });

  it('validates Playit claim codes and builds only strict official claim URLs', () => {
    expect(validatePlayitClaimCode('0123456789')).toBe('0123456789');
    expect(validatePlayitClaimCode('abcdef0123')).toBe('abcdef0123');
    for (const value of [
      '',
      '012345678',
      '01234567890',
      '012345678A',
      '012345678g',
      '0123456789 ',
      ' 0123456789',
      '0123456789\n',
      null,
      42,
    ]) {
      expect(validatePlayitClaimCode(value), String(value)).toBeNull();
    }

    const claimUrl = 'https://playit.gg/claim/0123456789';
    expect(validatePlayitClaimUrl(claimUrl)).toBe(claimUrl);
    expect(buildPlayitClaimUrl('abcdef0123')).toBe('https://playit.gg/claim/abcdef0123');
    expect(buildPlayitClaimUrl('ABCDEF0123')).toBeNull();
    expect(buildPlayitClaimUrl('short')).toBeNull();

    const rejected = [
      'http://playit.gg/claim/0123456789',
      'https://www.playit.gg/claim/0123456789',
      'https://playit.gg.evil.example/claim/0123456789',
      'https://user:pass@playit.gg/claim/0123456789',
      'https://playit.gg:444/claim/0123456789',
      'https://playit.gg/claim/0123456789?next=x',
      'https://playit.gg/claim/0123456789#frag',
      'https://playit.gg/claim/012345678A',
      'https://playit.gg/claim/012345678',
      'https://playit.gg/claim/0123456789/extra',
      'https://playit.gg/account/login/0123456789',
      'https://playit.gg/claim/',
      `https://playit.gg/claim/${'0'.repeat(10)}${' '.repeat(64)}`,
      'javascript:alert(1)',
      '',
      null,
      42,
    ];
    for (const value of rejected) {
      expect(validatePlayitClaimUrl(value), String(value)).toBeNull();
    }
  });
});
