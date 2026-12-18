import { describe, expect, it } from 'vitest';
import {
  checkJavaCompatibility,
  chooseJavaRuntime,
  isExternalLinkId,
  OFFICIAL_LINKS,
  parseJavaVersionOutput,
} from '../../src/shared/java';

describe('parseJavaVersionOutput', () => {
  it('parses OpenJDK 25 output', () => {
    const output = [
      'openjdk version "25.0.5.1" 2026-11-17',
      'OpenJDK Runtime Environment (build 25.0.5.1+2-1-24.04.1-Ubuntu)',
      'OpenJDK 64-Bit Server VM (build 25.0.5.1+2-1-24.04.1-Ubuntu, mixed mode, sharing)',
    ].join('\n');
    expect(parseJavaVersionOutput(output)).toEqual({ versionString: '25.0.5.1', major: 25 });
  });

  it('maps legacy 1.x versions to their major', () => {
    expect(parseJavaVersionOutput('java version "1.8.0_392"\nJava(TM) SE Runtime Environment')).toEqual({
      versionString: '1.8.0_392',
      major: 8,
    });
    expect(parseJavaVersionOutput('openjdk version "1.7.0_80"')).toEqual({
      versionString: '1.7.0_80',
      major: 7,
    });
  });

  it('parses Java 17 and 21 outputs', () => {
    expect(parseJavaVersionOutput('openjdk version "17.0.9" 2023-10-17')).toEqual({
      versionString: '17.0.9',
      major: 17,
    });
    expect(parseJavaVersionOutput('java version "21.0.2" 2024-01-16 LTS')).toEqual({
      versionString: '21.0.2',
      major: 21,
    });
  });

  it('returns null for invalid or missing output', () => {
    expect(parseJavaVersionOutput('')).toBeNull();
    expect(parseJavaVersionOutput('not java output')).toBeNull();
    expect(parseJavaVersionOutput('version "abc"')).toBeNull();
    expect(parseJavaVersionOutput('version "1"')).toBeNull();
    expect(parseJavaVersionOutput('version "0.1"')).toBeNull();
  });
});

describe('checkJavaCompatibility', () => {
  it('classifies lower, equal and newer majors', () => {
    expect(checkJavaCompatibility(21, 25)).toBe('incompatible');
    expect(checkJavaCompatibility(25, 25)).toBe('compatible');
    expect(checkJavaCompatibility(25, 21)).toBe('newer');
  });
});

describe('chooseJavaRuntime', () => {
  const runtimes = [
    { path: '/jvm/21/bin/java', major: 21 },
    { path: '/jvm/25/bin/java', major: 25 },
  ];

  it('prefers an exact major match', () => {
    expect(chooseJavaRuntime(runtimes, 21)?.path).toBe('/jvm/21/bin/java');
    expect(chooseJavaRuntime(runtimes, 25)?.path).toBe('/jvm/25/bin/java');
  });

  it('falls back to the highest detected major when no exact match exists', () => {
    expect(chooseJavaRuntime(runtimes, 17)?.path).toBe('/jvm/25/bin/java');
    expect(chooseJavaRuntime([{ path: '/jvm/8/bin/java', major: 8 }], 25)?.path).toBe(
      '/jvm/8/bin/java',
    );
  });

  it('returns null for an empty list', () => {
    expect(chooseJavaRuntime([], 25)).toBeNull();
  });
});

describe('official external links', () => {
  it('uses HTTPS official URLs and validates link ids', () => {
    expect(OFFICIAL_LINKS.eula).toBe('https://aka.ms/MinecraftEULA');
    expect(OFFICIAL_LINKS.adoptium).toBe('https://adoptium.net/');
    expect(OFFICIAL_LINKS.java).toBe('https://www.java.com/en/download/');
    for (const url of Object.values(OFFICIAL_LINKS)) {
      expect(url.startsWith('https://')).toBe(true);
    }
    expect(isExternalLinkId('eula')).toBe(true);
    expect(isExternalLinkId('adoptium')).toBe(true);
    expect(isExternalLinkId('java')).toBe(true);
    expect(isExternalLinkId('https://example.com')).toBe(false);
    expect(isExternalLinkId('other')).toBe(false);
  });
});
