export interface MinecraftVersionSummary {
  id: string;
  type: 'release';
  url: string;
  sha1: string;
  releaseTime: string;
  isLatestRelease: boolean;
}

export interface ServerDownloadInfo {
  url: string;
  sha1: string;
  size: number;
}

export interface MinecraftVersionDetails {
  id: string;
  versionType: 'release';
  requiredJavaMajor: number | null;
  serverDownload: ServerDownloadInfo;
}

export type MetadataErrorCode =
  | 'network'
  | 'http'
  | 'invalid_data'
  | 'hash_mismatch'
  | 'unsupported_host'
  | 'no_server_download'
  | 'timeout';
