import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import electronPath from 'electron';
import { createServer } from 'vite';

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

// Run the TypeScript compiler through Node with its JS entrypoint so this works
// on Windows without a Windows command shim or a shell. Vite runs in-process via createServer.
function typescriptBinPath() {
  return path.join(rootDir, 'node_modules', 'typescript', 'bin', 'tsc');
}

function buildNodeCode() {
  return new Promise((resolve, reject) => {
    const tsc = spawn(process.execPath, [typescriptBinPath(), '-p', 'tsconfig.node.json'], {
      cwd: rootDir,
      stdio: 'inherit',
    });
    tsc.on('error', reject);
    tsc.on('exit', (code) => {
      if (code === 0) {
        resolve();
      } else {
        reject(new Error(`TypeScript build failed with code ${String(code)}`));
      }
    });
  });
}

await buildNodeCode();

const server = await createServer({
  configFile: path.join(rootDir, 'vite.config.mts'),
});
await server.listen();

const address = server.httpServer?.address();
const port = typeof address === 'object' && address !== null ? address.port : 5173;
const devUrl = `http://127.0.0.1:${String(port)}/`;
console.log(`[cubidock] Vite ready: ${devUrl}`);

const electron = spawn(electronPath, ['.'], {
  cwd: rootDir,
  env: {
    ...process.env,
    VITE_DEV_SERVER_URL: devUrl,
  },
  stdio: 'inherit',
});

let closing = false;
async function shutdown(exitCode) {
  if (closing) {
    return;
  }
  closing = true;
  if (!electron.killed) {
    electron.kill();
  }
  await server.close().catch(() => undefined);
  process.exit(exitCode);
}

process.on('SIGINT', () => {
  void shutdown(0);
});
process.on('SIGTERM', () => {
  void shutdown(0);
});
electron.on('error', (error) => {
  console.error('[cubidock] Electron failed to start:', error);
  void shutdown(1);
});
electron.on('exit', (code) => {
  void shutdown(code ?? 0);
});
