# CubiDock — Code Signing and macOS Notarization Guide

Date: 2026-12-20 (M7), updated 2026-12-24 (M10: verified free and low-cost options),
updated 2026-12-27 (Microsoft Store `appx` packaging target prepared),
updated 2026-12-31 (Store 0.1.1 published; 0.1.2 not yet submitted).
Status: **GitHub NSIS builds remain unsigned; no signing certificate or account is
configured for them**. CubiDock NSIS builds are **UNSIGNED** (`NotSigned`). No
certificate, signing account, cloud signing service, Apple Developer account or CI
secret is configured or purchased. The Microsoft Store channel is live for **0.1.1**
(Submission 1 approved and published on 2026-12-31; <https://apps.microsoft.com/detail/9N61GGJLJNCK>),
and Microsoft re-signed that Store package. Version **0.1.2 is not yet built or
submitted** to the Store. The NSIS unsigned path stays unchanged. See
`docs/STORE_PUBLICATION.md`. This file is planning guidance, not legal or purchasing
advice.

## Current state (M7–M10)

- Windows installers are named
  `CubiDock-<version>-windows-x64-unsigned-setup.exe` and release notes are
  named `CubiDock-<version>-UNSIGNED-RELEASE-NOTES.md`.
- The package script disables automatic certificate discovery
  (`CSC_IDENTITY_AUTO_DISCOVERY=false`) and passes `--publish never`.
- CI (`windows-package` job in `.github/workflows/ci.yml`) checks that the installer Authenticode status is
  exactly `NotSigned`. Windows SmartScreen warnings are expected.
- Never call an unsigned build "production-ready" (`AGENT_RULES.md` §9).

## Windows code signing (future)

### Requirements

1. A publicly trusted code-signing identity. Options are a traditional OV/EV
   certificate from a certificate authority or Microsoft Azure Artifact
   Signing (formerly Trusted Signing).
2. Private-key protection: hardware token/HSM for a traditional certificate, or
   the provider's managed signing service. Do not store private keys or
   passwords in the repository, workflow files, logs or screenshots.
3. Authenticode signing with a trusted timestamp (RFC 3161) of the installer
   and the application executable (`CubiDock.exe`). Timestamping keeps the
   signature verifiable after the certificate expires.
4. Verification on a clean Windows 10/11 x64 machine with
   `Get-AuthenticodeSignature` (`Status` must be `Valid`, signer subject and
   timestamp present) and `signtool verify /pa /v <file>`.
5. SmartScreen reputation builds over time after signing. Microsoft documents
   that EV certificates no longer bypass SmartScreen immediately (2024 change).

### Cost and availability options (checked 2026-12-20)

| Option | Approximate cost | Availability | Notes |
| --- | --- | --- | --- |
| Azure Artifact Signing Basic (formerly Trusted Signing) | $9.99/month for up to 5,000 signatures; $0.005 per extra signature | Organizations in USA, Canada, EU, UK; individual developers in USA and Canada only | Requires a paid Azure subscription; Premium is $99.99/month for 100,000 signatures. Microsoft's recommended non-Store option; reputation builds over time. |
| Azure Artifact Signing Premium | $99.99/month for up to 100,000 signatures | Same as Basic | Extra signatures $0.005 each. |
| OV code-signing certificate (CA such as DigiCert or Sectigo) | About $150–300/year plus any hardware-token or cloud-HSM cost | Worldwide | Reputation builds over time; works for developers outside Azure Artifact Signing regions. |
| EV code-signing certificate | $400+/year plus token/HSM cost | Worldwide | Microsoft states EV no longer gives an instant SmartScreen bypass (since 2024); not required only for that purpose. |
| Microsoft Store MSIX/AppX re-signing | Free | Worldwide | Store re-signs certified AppX/MSIX packages; this does not sign the current NSIS installer distribution path. Store 0.1.1 approved and published 2026-12-31; 0.1.2 not yet submitted. |
| No signature (current state) | Free | Worldwide | SmartScreen warnings are expected; builds must be clearly labeled `UNSIGNED BUILD`. |

Prices are estimates from Microsoft's official pages, not quotes. Confirm
current prices, eligibility and terms with Microsoft or the CA before buying.
Sources:

- Azure Artifact Signing pricing:
  <https://azure.microsoft.com/en-us/pricing/details/artifact-signing>
- Azure Artifact Signing overview (formerly Trusted Signing):
  <https://learn.microsoft.com/en-us/azure/artifact-signing/overview>
- Microsoft code-signing options comparison (costs, availability, SmartScreen):
  <https://learn.microsoft.com/en-us/windows/apps/package-and-deploy/code-signing-options>
- Microsoft Artifact Signing SKU pricing:
  <https://learn.microsoft.com/en-us/azure/artifact-signing/how-to-change-sku>

### Integration with electron-builder (not configured yet)

- Traditional certificate: provide the certificate file and password to the
  build through protected CI environment variables (electron-builder supports
  `CSC_LINK` and `CSC_KEY_PASSWORD`; confirm current electron-builder and CA
  documentation before use). Remove `CSC_IDENTITY_AUTO_DISCOVERY=false` only
  when signing is intentionally configured.
- Azure Artifact Signing: electron-builder 26.18.1 supports
  `win.azureSignOptions` (inspect its schema or current official documentation
  for fields such as account name, certificate profile and endpoint).
- Add the signing configuration only after owner approval and an ADR. Keep the
  existing unsigned script path intact or clearly separate signed/unsigned
  artifacts. Do not silently sign or rename unsigned artifacts as signed.
- Update `.github/workflows/ci.yml` so the Authenticode check expects `Valid`
  (and signer identity) only for signed builds; keep `NotSigned` checks for
  unsigned builds. Verify the signed installer and installed `.exe`.

### CI secrets and access control (future)

- Store signing credentials only in GitHub Actions repository or environment
  secrets (or Azure federated credentials / OIDC where supported). Use a
  protected environment and restrict which tags/branches can access signing
  secrets.
- Never echo secrets, enable shell tracing around signing steps, or commit
  certificate files, `.pfx`, tokens, API keys or passwords.
- Keep `permissions: contents: read` by default. The draft-release job is the
  only job with `contents: write`; add signing permissions only where needed.
- No code signing secrets exist in this repository today.

## Free and low-cost options for this project (verified live 2026-12-24)

These options were checked on official primary sources on 2026-12-24. Prices and
eligibility can change; confirm them at the source before you apply or buy.

### 1. Microsoft Store MSIX — free individual registration, Store re-signs

- **Cost:** free. Microsoft's current onboarding has no registration fee for
  Individual or Company accounts (the former $19 Individual fee is waived).
- **What it signs:** the Microsoft Store re-signs MSIX/AppX packages with a
  Microsoft certificate after certification. No CA certificate, `.pfx`, token or
  HSM is needed for MSIX Store submissions. An MSI/EXE installer submitted to the
  Store must still be Authenticode-signed by the publisher, so the current NSIS
  installer path is **not** covered by Store re-signing.
- **Eligibility notes:** Individual accounts are for independent developers,
  hobbyists, students and non-commercial projects; identity verification uses a
  government-issued photo ID and a selfie. The app must pass Store certification.
- **For CubiDock:** the `appx` packaging target is **configured** (owner-approved,
  `DECISIONS.md` ADR-032): `build.appx` uses the Partner Center identity values,
  `scripts/package-store.mjs` builds `CubiDock-<version>-windows-x64-store.appx` on
  Windows, and the Store build hides the GitHub update check. Submission 1 (0.1.1)
  was **approved and published** on the Microsoft Store on 2026-12-31
  (<https://apps.microsoft.com/detail/9N61GGJLJNCK>) and re-signed by Microsoft; real
  Windows 11 Store install/start without Smart App Control blocks, the Store-managed
  update text in About and theme persistence are **VERIFIED** (owner, 2026-12-31).
  Version **0.1.2 is NOT YET SUBMITTED**; its appx build, Store submission and real
  Windows update remain **NOT VERIFIED**. The NSIS installer path is still **unsigned**
  and not covered by Store re-signing.
- **Sources (accessed 2026-12-24):**
  - <https://learn.microsoft.com/en-us/windows/apps/publish/partner-center/open-a-developer-account>
  - <https://learn.microsoft.com/en-us/windows/apps/publish/whats-new-individual-developer>
  - <https://learn.microsoft.com/en-us/windows/apps/publish/publish-your-app/msix/app-package-requirements?pivots=store-installer-msix>
  - <https://learn.microsoft.com/en-us/windows/apps/package-and-deploy/code-signing-options>

### 2. SignPath Foundation — free code signing for eligible open-source projects

- **Cost:** free for qualifying open-source projects (SignPath.io OSS subscription
  and, when applicable, a certificate issued to SignPath Foundation).
- **Conditions (summary from the official terms):** OSI-approved open-source
  license without commercial dual-licensing for all components; no proprietary code;
  actively maintained; already released in the form to be signed; functionality
  documented on the download page; sign your own binaries only; no hacking tools;
  respects user privacy and security; MFA for SignPath and repository access; clear
  Author/Reviewer/Approver roles; a **code signing policy** published on the project
  home page; build must be automated and verifiable in CI; every release needs manual
  approval; signed binaries need enforced product name/version metadata. When the
  certificate is issued to SignPath Foundation, SignPath Foundation is shown as the
  publisher.
- **Key storage:** the private key stays in SignPath's HSM; SignPath verifies that
  the binary was built from the repository source.
- **For CubiDock:** the repository already builds in GitHub Actions and uses
  Apache-2.0. Missing items before an application: a published release (the repo had
  0 releases on 2026-12-24 and M10 does not publish one), CI integration with
  SignPath, role assignment and a public `docs/CODE_SIGNING_POLICY.md`. Writing that
  policy is **deferred to post-M10** (owner Q3). Signing is **NOT CONFIGURED**.
- **Sources (accessed 2026-12-24):**
  - <https://signpath.org/terms>
  - <https://signpath.org/>
  - Apply: <https://signpath.org/apply>

### 3. Certum Open Source Code Signing in the Cloud — low-cost paid option

- **Observed price on the official Certum store page (2026-12-24):** `$58.00 gross`
  / `$58.00 net` for the Open Source Code Signing in the Cloud product (SimplySign
  cloud certificate). Confirm the current price, currency and taxes at checkout.
- **Details from the official page:** certificate data uses natural person data with
  the prefix "Open Source Developer"; trusted by Microsoft and usable to build
  SmartScreen reputation; keys stored in the cloud (FIPS 140-2 level 3 or CC EAL 4+);
  requires the SimplySign mobile and desktop apps; usage limit of 5,000 signatures
  per month.
- **For CubiDock:** paid, not free; requires an individual (natural person) identity
  and SimplySign setup. It signs the existing NSIS installer path directly, but is
  **NOT PURCHASED / NOT CONFIGURED**.
- **Source (accessed 2026-12-24):**
  - <https://certum.store/open-source-code-signing-on-simplysign.html>

### Options not re-verified live in M10

The Azure Artifact Signing and general OV/EV prices below were checked on
2026-12-20 and are **NOT RE-VERIFIED** on 2026-12-24. Treat those numbers as dated
estimates and confirm them at the official pages before use.

## Future macOS notarization (P2, NOT IMPLEMENTED, NOT TESTED)

macOS is P2 and not a release target. The inactive draft is
`docs/p2-workflow-drafts/macos.yml.draft` and must not run in
`.github/workflows/` until owner approval and a new ADR.

### Requirements (future)

1. Apple Developer Program membership (listed by Apple at about $99/year;
   confirm current pricing and enrollment eligibility).
2. A `Developer ID Application` certificate for software distributed outside
   the Mac App Store, with the hardened runtime and required entitlements.
   Sign every executable, framework and helper inside the `.app` (electron-
   builder handles this when properly configured), using `codesign` with a
   secure timestamp.
3. Notarize the final `.app`/`.dmg`/`.zip` with Apple's notary service using
   `xcrun notarytool submit ... --wait` (Apple deprecated `altool`). Use an App
   Store Connect API key or app-specific credentials stored only in CI secrets;
   never commit them.
4. Staple the notarization ticket to the distributed artifact
   (`xcrun stapler staple`), then verify with `codesign --verify --deep
   --strict --verbose=2`, `spctl --assess --type execute --verbose=4` and a
   launch test on a clean supported macOS version.
5. Build on a macOS runner/host (`macos-latest` draft uses pinned actions) and
   keep unsigned macOS artifacts clearly labeled untested/unsigned if signing
   is not configured.
6. Store certificate exports, API keys and passwords only in protected CI
   secrets; clean temporary keychains in CI and never log secret values.

Official Apple references (checked 2026-12-20):

- Signing Mac software with Developer ID:
  <https://developer.apple.com/developer-id/>
- Notarizing macOS software before distribution:
  <https://developer.apple.com/documentation/security/notarizing-macos-software-before-distribution>
- Customizing the notarization workflow (`notarytool`):
  <https://developer.apple.com/documentation/security/customizing-the-notarization-workflow>

macOS signing/notarization and the P2 draft workflow are **NOT IMPLEMENTED**
and **NOT VERIFIED**.
