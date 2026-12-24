export interface JavaVersionInfo {
  versionString: string;
  major: number;
}

export type JavaCompatibility = 'compatible' | 'newer' | 'incompatible';

export interface JavaRuntimeCandidate {
  path: string;
  versionString: string;
  major: number;
}

export const OFFICIAL_LINKS = {
  eula: 'https://aka.ms/MinecraftEULA',
  adoptium: 'https://adoptium.net/',
  java: 'https://www.java.com/en/download/',
  bedrockDownload: 'https://www.minecraft.net/en-us/download/server/bedrock',
  bedrockEula: 'https://www.minecraft.net/eula',
  bedrockPrivacy: 'https://go.microsoft.com/fwlink/?LinkId=521839',
  cubidockReleases: 'https://github.com/eneavezzosi2012-ctrl/CubiDock/releases',
  playitTunnels: 'https://playit.gg/account/tunnels',
  playitDownload: 'https://playit.gg/download/windows',
  playitJavaGuide: 'https://playit.gg/support/how-to-setup-a-mc-server',
  playitBedrockGuide: 'https://playit.gg/support/minecraft-bedrock-nethernet',
  playitTerms: 'https://playit.gg/terms',
} as const;

export type ExternalLinkId = keyof typeof OFFICIAL_LINKS;

export const EXTERNAL_LINK_IDS: readonly ExternalLinkId[] = [
  'eula',
  'adoptium',
  'java',
  'bedrockDownload',
  'bedrockEula',
  'bedrockPrivacy',
  'cubidockReleases',
  'playitTunnels',
  'playitDownload',
  'playitJavaGuide',
  'playitBedrockGuide',
  'playitTerms',
];

export function isExternalLinkId(value: unknown): value is ExternalLinkId {
  return (
    value === 'eula' ||
    value === 'adoptium' ||
    value === 'java' ||
    value === 'bedrockDownload' ||
    value === 'bedrockEula' ||
    value === 'bedrockPrivacy' ||
    value === 'cubidockReleases' ||
    value === 'playitTunnels' ||
    value === 'playitDownload' ||
    value === 'playitJavaGuide' ||
    value === 'playitBedrockGuide' ||
    value === 'playitTerms'
  );
}

export function parseJavaVersionOutput(output: string): JavaVersionInfo | null {
  const match = /version\s+"([^"]+)"/.exec(output);
  if (match === null) {
    return null;
  }
  const versionString = match[1];
  if (versionString === undefined) {
    return null;
  }
  const majorMatch = /^(\d+)(?:\.(\d+))?/.exec(versionString);
  if (majorMatch === null) {
    return null;
  }
  const first = Number(majorMatch[1]);
  if (!Number.isInteger(first) || first <= 0) {
    return null;
  }
  if (first === 1) {
    const second = majorMatch[2];
    if (second === undefined) {
      return null;
    }
    const major = Number(second);
    if (!Number.isInteger(major) || major <= 0) {
      return null;
    }
    return { versionString, major };
  }
  return { versionString, major: first };
}

export function checkJavaCompatibility(
  detectedMajor: number,
  requiredMajor: number,
): JavaCompatibility {
  if (detectedMajor < requiredMajor) {
    return 'incompatible';
  }
  if (detectedMajor > requiredMajor) {
    return 'newer';
  }
  return 'compatible';
}

export function chooseJavaRuntime<T extends { major: number }>(
  runtimes: readonly T[],
  requiredMajor: number,
): T | null {
  if (runtimes.length === 0) {
    return null;
  }
  const exact = runtimes.find((runtime) => runtime.major === requiredMajor);
  if (exact !== undefined) {
    return exact;
  }
  let best: T | null = null;
  for (const runtime of runtimes) {
    if (best === null || runtime.major > best.major) {
      best = runtime;
    }
  }
  return best;
}
