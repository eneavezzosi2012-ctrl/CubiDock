# CubiDock — Development Environment Inspection

Date: 2026-12-16 (read-only inspection, then approved Node 24.24.0 installation)

## Machine and OS
- OS: Zorin OS 18.2 (Ubuntu 24.04 "noble" base), x86_64
- Kernel: 7.0.0-44-generic
- User: `enea` (not root)
- CPU: 8 cores
- RAM: 15 GiB total, ~7.6 GiB available at inspection time
- Disk: 148 GiB free on `/`
- Display: `DISPLAY=:0`, `WAYLAND_DISPLAY=wayland-0`
- Virtual display tool: `xvfb-run` / `Xvfb` available at `/usr/bin/xvfb-run`, `/usr/bin/Xvfb`
- Electron system libraries present: libgtk-3, libnss3, libasound2, libgbm, libxshmfence, libatk-bridge2.0, libdrm, libxkbcommon
- User namespaces: `kernel.unprivileged_userns_clone=1`, `kernel.apparmor_restrict_unprivileged_userns=0`
- Wine: not installed (cannot run Windows installers on this machine)

## Initial Node toolchain (system)
- Node: v18.19.1 (`/usr/bin/node`)
- npm: 9.2.0 (`/usr/bin/npm`)
- Status: Node 18 is end-of-life and below the minimum Node version of current Electron 45, Vite 8 and ESLint 10. It was not used for CubiDock.

## Approved Node 24.24.0 installation (project-local, gitignored)
- Source: official `https://nodejs.org/dist/v24.24.0/node-v24.24.0-linux-x64.tar.xz`
- Checksum source: official `https://nodejs.org/dist/v24.24.0/SHASUMS256.txt`
- Expected SHA-256: `e18f625c59096773a08eabc889e41a9b44a265478ca3ad36441b66f8216dde17`
- Actual SHA-256: `e18f625c59096773a08eabc889e41a9b44a265478ca3ad36441b66f8216dde17` (match; `sha256sum -c` returned OK)
- Extracted to: `.tooling/node-v24.24.0-linux-x64/`
- Symlink: `.tooling/node` -> `node-v24.24.0-linux-x64`
- Node: v24.24.0; npm: 11.21.3
- PATH prefix for every verification command (run from the repository root):
  `export PATH="/home/enea/progetti/cubidock/.tooling/node/bin:$PATH"`
- `.tooling/` is gitignored and must never be committed.
- No downloaded install scripts were run.

## Other tools
- git: 2.43.0
- Repository: `main` clean at `f026498` tagged `m0-done`; working branch `milestone/m1-skeleton`.
- Repo-local git author: `Enea Vezzosi <eneavezzosi2012@icloud.com>`.
- Java: OpenJDK 25.0.5.1 is the default (`/usr/lib/jvm/java-25-openjdk-amd64/bin/java`). JDK 21 is also installed under `/usr/lib/jvm/java-21-openjdk-amd64`. `JAVA_HOME` is unset. `javac` 25.0.5.1 is present.
- Package managers/tools not globally installed: pnpm, yarn, global tsc, global electron, global playwright. FreeBuff bun is present at `/opt/Freebuff/resources/bun/bun` but is not part of the CubiDock toolchain.
- Network: npm registry `https://registry.npmjs.org/` and GitHub releases are reachable.

## Current package versions checked on npm (2026-12-16)
- electron 45.7.0 (engines node >=22.12.0)
- vite 8.4.4 (engines node ^20.19.0 || >=22.12.0)
- @vitejs/plugin-react 6.3.1
- react / react-dom 19.3.1
- vitest 5.1.2
- @playwright/test 1.66.0
- eslint 10.17.0
- typescript-eslint 8.76.0 (peer typescript >=4.8.4 <6.1.0; TypeScript 5.9.3 will be used)
- electron-builder 26.18.0 (not installed in M1; used in M7)
