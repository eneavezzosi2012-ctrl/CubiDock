import type { CubiDockApi } from '../../shared/ipc';

declare global {
  interface Window {
    cubidock: CubiDockApi;
  }
}

export {};
