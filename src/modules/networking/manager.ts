import type { NetworkingProviderId } from '../../shared/networking';
import type { NetworkingManager, NetworkingProvider } from './provider';

export function createNetworkingManager(
  providers: readonly NetworkingProvider[],
): NetworkingManager {
  const providerMap = new Map<NetworkingProviderId, NetworkingProvider>();
  for (const provider of providers) {
    providerMap.set(provider.id, provider);
  }
  const unsupported = { ok: false as const, error: { code: 'not_supported' as const } };
  const resolve = (providerId: NetworkingProviderId): NetworkingProvider | null =>
    providerMap.get(providerId) ?? null;

  return {
    async getStatus(providerId) {
      const provider = resolve(providerId);
      if (provider === null) {
        return { ok: false, error: { code: 'not_supported' } };
      }
      return provider.getStatus();
    },
    async start(providerId) {
      const provider = resolve(providerId);
      if (provider === null) {
        return unsupported;
      }
      return provider.start();
    },
    async stop(providerId) {
      const provider = resolve(providerId);
      if (provider === null) {
        return unsupported;
      }
      return provider.stop();
    },
    async getConnectionInfo(providerId) {
      const provider = resolve(providerId);
      if (provider === null) {
        return { ok: false, error: { code: 'not_supported' } };
      }
      return provider.getConnectionInfo();
    },
    async configureBinary(providerId, binaryPath, expectedSha256) {
      const provider = resolve(providerId);
      if (provider === null || provider.configureBinary === undefined) {
        return unsupported;
      }
      return provider.configureBinary(binaryPath, expectedSha256);
    },
    async shutdownAll() {
      for (const provider of providerMap.values()) {
        try {
          await provider.shutdown();
        } catch {
          // Shutdown must not block application quit.
        }
      }
    },
  };
}
