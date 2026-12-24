# Security Policy

## Supported versions

CubiDock is currently a pre-release (`0.1.0`). Only the latest published pre-release or release receives security fixes.

## Reporting a vulnerability

Report vulnerabilities privately through GitHub Private Vulnerability Reporting on the official repository:

<https://github.com/eneavezzosi2012-ctrl/CubiDock/security/advisories/new>

Use the repository's **Security → Report a vulnerability** button. Do not open a public issue for a security problem.

**Owner note:** Private Vulnerability Reporting must be enabled in the GitHub repository settings before public release. This document does not claim that the setting is enabled. The owner must confirm it is enabled before publishing the first release.

There is no public contact email for security reports. Use GitHub Private Vulnerability Reporting only.

## What to include

- A short description of the problem and why it matters.
- Steps to reproduce, with the CubiDock version, Windows version and Minecraft edition/version.
- Proof of concept or logs if safe to share. **Remove secrets, tokens, personal paths and player data first.**
- Whether the problem is already public.

## Out of scope

- Vulnerabilities in Minecraft server software, Java runtimes, Playit.gg services, GitHub or Microsoft/Mojang services. Report those to their owners.
- Issues that need administrator rights, a modified app, a compromised local account or disabled operating-system security.
- Unsigned build warnings from SmartScreen or Smart App Control. Code signing is not configured yet; see `docs/CODE_SIGNING.md`.

## What we do with a report

- We review the report and try to reply with a first assessment.
- We may ask for more details or a safe reproduction.
- We coordinate disclosure and credit with the reporter when practical. This is a volunteer project, so response times are best effort and no response-time guarantee is given.

## Security design references

- `docs/THREAT_MODEL.md` — main components, trust boundaries and threats.
- `docs/SECURITY_AUDIT_M6.md` — P0 security review.
- `docs/SECURITY_AUDIT_M9.md` — M8–M9 additions review.
- `RISKS.md` — open risks and accepted residual risks.
- `COMPATIBILITY.md` — verified and `NOT VERIFIED` security boundaries.
