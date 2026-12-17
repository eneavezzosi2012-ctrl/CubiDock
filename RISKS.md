# CubiDock — Risk Register

Updated: 2026-12-16 (M1; R-004 mitigation updated in M2). This file is reviewed at M1, M6, M9, M10 and whenever a new high risk appears.

| ID | Category | Risk | Severity | Mitigation / status |
| --- | --- | --- | --- | --- |
| R-001 | Technical / toolchain | System Node v18.19.1 is EOL and below current Electron/Vite/ESLint engines. | High | Mitigated in M1: project-local Node 24.24.0 verified by SHA-256 in gitignored `.tooling/`; PATH prefix documented in `STATUS.md` and `docs/ENVIRONMENT.md`. |
| R-002 | Cross-platform | CubiDock P0 target is Windows 10/11 x64, but development and M1/M2 tests run on Zorin OS (Linux). Windows paths, process trees, installer and behavior are unverified. | High | Keep Windows-specific claims NOT VERIFIED; record in `COMPATIBILITY.md`; run a real Windows verification and NSIS install test in M7 (or mark NOT VERIFIED with reason). |
| R-003 | Dependencies / supply chain | A compromised or changed dependency could affect builds or the app. | Medium (High at release) | Exact versions pinned, `package-lock.json` committed, no downloaded install scripts; Electron binary checksums come from the Electron package `checksums.json`; full dependency and license audit in M6. |
| R-004 | Security | Electron renderer could gain Node access or lose CSP protection. | High | M1 baseline: `contextIsolation: true`, `nodeIntegration: false`, `sandbox: true`, strict production CSP, local content only, denied new windows/navigation. M2 adds: exact-URL navigation allowlist, narrow `window.cubidock` preload bridge (contract-tested for no local `require()`), sender/frame checks and strict payload validation in main IPC handlers; E2E runs with `chromiumSandbox: true` and checks Node globals absent, blocked navigation/new windows and invalid IPC rejection; full audit in M6. |
| R-005 | External download | Electron 45 downloads its binary on first `require('electron')`, not during `npm ci`; GitHub access or integrity failure blocks runs. | Medium | Documented in `STATUS.md`; the package verifies checksums; do not bypass checks; CI/preinstall strategy to be handled in M7. |
| R-006 | Environment / display | Linux Wayland/Xvfb combinations can log Electron ozone/Vulkan warnings; tests must not touch the owner's desktop. | Low | Use `xvfb-run -a` for tests and dev smoke checks; M1 dev check logged one Wayland/Vulkan warning but the window became ready. |
| R-007 | Dependencies / licenses | Transitive dependency licenses are not audited yet; project license is intended Apache-2.0 subject to audit. | Medium | Direct dependency versions and licenses recorded in `DECISIONS.md` ADR-004; full transitive license audit and `THIRD-PARTY-NOTICES` draft in M6. |
| R-008 | Distribution | Windows build will be unsigned until code signing exists. | Medium | Label builds unsigned; document signing and notarization in M7; never call builds production-ready before release conditions in `AGENT_RULES.md` §9. |
| R-009 | Scope / process | Feature code or P1 work could slip into M1/M2 and create fake or incomplete UI. | Medium | Follow milestone scope strictly; honest "not available yet" states in M2; stop for owner approval between milestones. |
| R-010 | External services / data | Minecraft version endpoints, Java requirements and Bedrock download terms are not verified yet. | Medium | Verify official primary sources with URL and date in M3/M8; never invent versions or URLs; never bundle Minecraft server files. |
| R-011 | External services | Playit.gg integration method and permissions are unknown; P1. | Medium (at M9) | Investigate documented methods in M9; use a transparent guided setup if no reliable permitted integration exists; do not reverse-engineer or embed tokens. |

## Notes
- No cloud services, telemetry or hosted components are used in M1.
- Windows installer/CI (M7) and P1 features (M8–M9) are not started until P0 is built and verified.
