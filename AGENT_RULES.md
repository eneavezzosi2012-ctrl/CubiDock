# AGENT_RULES — How you must work on CubiDock

These rules apply in every session, in both Plan and Mission modes. Read this file at the start of every session.

## 1. Session start protocol

1. Read `AGENTS.md`, `AGENT_RULES.md`, `BRIEF.md`, `ROADMAP.md`, `STATUS.md`, `DECISIONS.md`.
2. Run `git status` and `git log -5`. Preserve any uncommitted changes you did not make; never discard them.
3. Identify the current milestone from `STATUS.md`. If unclear, stop and ask the owner.

## 2. Scope discipline

- Work only on the current milestone and only on its acceptance criteria in `ROADMAP.md`.
- Never start the next milestone. Never add features not listed.
- Never silently remove, downgrade or reinterpret a requirement. Any scope change goes in `DECISIONS.md` with justification and needs owner approval.
- Reliability over feature quantity.

## 3. Truthfulness and evidence

Use exactly these labels for every feature in reports:
`NOT IMPLEMENTED` · `PARTIAL` · `IMPLEMENTED, NOT VERIFIED` · `IMPLEMENTED AND VERIFIED`

- "Verified" means you executed a test or a real run and saw it pass. Code that compiles is not "verified".
- Report exact commands and their real results (pass/fail counts). Never paraphrase a failure into a success.
- If you cannot verify something (no GUI, no network, no Java, wrong OS), write `NOT VERIFIED` and why. Do not omit it.
- Mocks are allowed only in isolated unit tests. Critical behavior needs real execution (real process, real files).
- Do not trust your own claims: re-run the tests before writing the final report.

## 4. Definition of Done (a milestone is complete only if all hold)

1. All acceptance criteria in `ROADMAP.md` are satisfied, or explicitly listed as not met.
2. Relevant automated tests pass (exact commands in the report).
3. Critical user workflows were run for real, or marked NOT VERIFIED with reasons.
4. No known critical defect remains.
5. Documentation updated.
6. Everything committed on the milestone branch; after owner verification and independent review, merged into `main` and tagged `m<N>-done`.
7. Limitations documented in `STATUS.md`.

## 5. Git

- Always branch `milestone/m<N>-<slug>` from `main` (never commit milestone implementation work directly to `main`).
- Small, meaningful commits. Commit before risky changes.
- After owner verification and independent review pass at the end of a milestone, merge `milestone/m<N>-<slug>` into `main` (`git merge --no-ff`) and tag `m<N>-done` on `main`.
- Never force-push, never rewrite history, never delete work you did not create.
- Review the full diff before declaring a task complete.

## 6. Project memory files (keep them short and current)

- `STATUS.md`: current milestone, current step, next step, what is done (with labels), commands run and results, known bugs, blockers, "Questions for owner". **Update it after every plan step**, so a cut-off session can resume.
- `DECISIONS.md`: short ADRs (problem, alternatives, choice, reasons, trade-offs, migration notes). Also records every installed skill (source and reason).
- `RISKS.md`: risk register (technical, cross-platform, dependencies/licenses, security, external services, distribution). Update at M1, M6, M9, M10, and whenever a new high risk appears. Every high risk has a mitigation.
- `COMPATIBILITY.md`: OS × CPU × Minecraft edition × server version × Java version × networking × install status × test status. Separate "OS supported by CubiDock" from "OS supported by the server runtime". Every entry has a source URL and a date.

## 7. Blockers and uncertainty

- If a product decision is needed, or a requirement is ambiguous, or a step failed twice: stop, write it in `STATUS.md` under "Questions for owner", and wait. Do not guess and do not invent APIs, URLs, versions or licenses.
- If you must use external documentation, prefer official sources and record URL and date.

## 8. Safety and security

- Work only inside the repository and the designated test directories. Never touch other user files.
- Never run downloaded scripts. Treat all downloads and external responses as untrusted. Verify hashes.
- No secrets in code, logs, commits or screenshots. No administrator elevation unless strictly necessary and justified in `DECISIONS.md`.
- No shell string concatenation with user input; pass arguments as arrays.
- Install dependencies deliberately: prefer well-maintained packages, record licenses, run the dependency audit in M6 (and update it in M9 if P1 dependencies are added).

## 9. Release integrity

Never call CubiDock "production-ready" unless: critical workflows are tested, release artifacts were generated, checksums verified, dependency licenses audited, known limitations disclosed, and the docs match the implementation. A build that is unsigned must be labeled unsigned.

## 10. Skills policy (find-skills and any skill/extension installer)

- Do not install any skill without explicit owner approval in this session. Propose it first: name, source, what it does, install count/popularity, last update, and a summary of its `SKILL.md`.
- Install per project (inside `.agents/skills/`), never globally (`-g`). Never use options that skip confirmation (`-y`, `--yes`).
- Prefer well-known, widely used, recently updated sources. Treat unknown or low-popularity sources with suspicion.
- Inspect the skill's files (read `SKILL.md` and any scripts in its official source repository, or inspect via a temporary read-only check without executing scripts) before installing. Refuse any skill that runs scripts touching files outside the repository, reads credentials or environment secrets, or downloads and executes remote code.
- Keep the number small and relevant (Electron, testing, packaging). Record each installed skill in `DECISIONS.md`.

## 11. Report format at the end of every milestone (write into `STATUS.md`)

1. Features, each with its label.
2. Files created or modified (summary) and commit hashes.
3. Exact test commands and results. OS and environment used.
4. Known bugs and limitations. Features not implemented.
5. Questions for owner. Proposed next milestone and its risks.