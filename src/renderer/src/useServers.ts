import { useCallback, useEffect, useState } from 'react';
import type { ServerRecordV1, ServerRecoveryNotice } from '../../shared/server-registry';
import type { ServerRuntimeSnapshot } from '../../shared/server-runtime';

export interface ServersViewState {
  status: 'loading' | 'ready' | 'error';
  servers: ServerRecordV1[];
  statuses: Record<string, ServerRuntimeSnapshot>;
  recovery: ServerRecoveryNotice | null;
}

export function stoppedSnapshot(serverId: string): ServerRuntimeSnapshot {
  return {
    serverId,
    status: 'stopped',
    pid: null,
    exitCode: null,
    signal: null,
    lastError: null,
    startedAt: null,
  };
}

export function useServers(): {
  state: ServersViewState;
  reload: () => Promise<void>;
  applySnapshot: (snapshot: ServerRuntimeSnapshot) => void;
} {
  const [state, setState] = useState<ServersViewState>({
    status: 'loading',
    servers: [],
    statuses: {},
    recovery: null,
  });

  const reload = useCallback(async () => {
    setState((previous) => ({ ...previous, status: 'loading' }));
    let result;
    try {
      result = await window.cubidock.servers.list();
    } catch {
      result = null;
    }
    if (result === null || !result.ok) {
      setState({ status: 'error', servers: [], statuses: {}, recovery: null });
      return;
    }
    const statuses: Record<string, ServerRuntimeSnapshot> = {};
    for (const server of result.servers) {
      statuses[server.id] = stoppedSnapshot(server.id);
    }
    for (const snapshot of result.statuses) {
      statuses[snapshot.serverId] = snapshot;
    }
    setState({
      status: 'ready',
      servers: result.servers,
      statuses,
      recovery: result.recovery,
    });
  }, []);

  useEffect(() => {
    void reload();
    const unsubscribe = window.cubidock.servers.onStatusChanged((snapshot) => {
      setState((previous) => ({
        ...previous,
        statuses: { ...previous.statuses, [snapshot.serverId]: snapshot },
      }));
    });
    return unsubscribe;
  }, [reload]);

  const applySnapshot = useCallback((snapshot: ServerRuntimeSnapshot) => {
    setState((previous) => ({
      ...previous,
      statuses: { ...previous.statuses, [snapshot.serverId]: snapshot },
    }));
  }, []);

  return { state, reload, applySnapshot };
}
