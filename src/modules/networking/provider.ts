import type {
  NetworkingConnectionInfoResult,
  NetworkingProviderId,
  NetworkingResult,
} from '../../shared/networking';

/**
 * Provider interface for tunnel providers. M9 implements Playit.gg; later
 * providers can implement the same contract without renderer or IPC changes.
 */
export interface NetworkingProvider {
  readonly id: NetworkingProviderId;
  getStatus(): Promise<NetworkingResult>;
  start(): Promise<NetworkingResult>;
  stop(): Promise<NetworkingResult>;
  getConnectionInfo(): Promise<NetworkingConnectionInfoResult>;
  /** Optional provider-specific local helper binary configuration. */
  configureBinary?(
    binaryPath: string,
    expectedSha256: string | null,
  ): Promise<NetworkingResult>;
  /** Stops any provider-managed process during application quit. */
  shutdown(): Promise<void>;
}

export interface NetworkingManager {
  getStatus(providerId: NetworkingProviderId): Promise<NetworkingResult>;
  start(providerId: NetworkingProviderId): Promise<NetworkingResult>;
  stop(providerId: NetworkingProviderId): Promise<NetworkingResult>;
  getConnectionInfo(providerId: NetworkingProviderId): Promise<NetworkingConnectionInfoResult>;
  configureBinary(
    providerId: NetworkingProviderId,
    binaryPath: string,
    expectedSha256: string | null,
  ): Promise<NetworkingResult>;
  shutdownAll(): Promise<void>;
}
