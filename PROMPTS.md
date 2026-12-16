# PROMPTS — copy/paste templates

Workflow for every milestone:
1. **Plan mode** with prompt A. Read the plan yourself, ask for changes, approve only when satisfied.
2. **Mission mode** with prompt B, using the approved plan.
3. **You verify**: run the test commands yourself, check `STATUS.md`.
4. **Independent review**: give the material in prompt C to a reviewer AI. Fix any blocking issues found.
5. **Close milestone**: merge `milestone/m<N>-<slug>` into `main` (`--no-ff`) and tag `m<N>-done`. Only then start the next milestone (replace N and the name).

---

## A. Plan mode (replace N)

```
Read AGENTS.md, AGENT_RULES.md, BRIEF.md, ROADMAP.md, STATUS.md and DECISIONS.md first.

Create a plan for Milestone N ONLY. Do not write production code and do not install anything in this step (read-only commands are fine).

The plan must contain:
1. Goal and the acceptance criteria copied from ROADMAP.md for this milestone.
2. At most 15 steps, ordered by dependency. For each step: what you will do, files/modules touched, the exact check or test that proves it works.
3. Test strategy: which tests are unit, which are real end-to-end, and which commands run them. Say honestly what you will NOT be able to verify in this environment.
4. Risks and what could block you.
5. Questions for the owner (decisions you need from me). Do not guess.
6. What you will explicitly NOT do in this milestone.
7. If you want any skill installed, propose it following the skills policy in AGENT_RULES.md section 10. Do not install it.

Stop after presenting the plan and wait for my approval.
```

## B. Mission mode (replace N)

```
Execute the approved plan for Milestone N ONLY. Follow AGENTS.md and AGENT_RULES.md strictly.

- Update STATUS.md after every plan step (current step, next step, results), and commit.
- Create/use branch milestone/mN-<slug> branched from main. Small commits.
- If a step fails twice, or a product decision is needed, stop and write it in STATUS.md under "Questions for owner". Do not improvise.
- Do not start Milestone N+1. Do not add features outside the milestone.
- At the end: re-run the full test suite, write the final report in STATUS.md using the format in AGENT_RULES.md section 11 (honest labels, exact commands and results, NOT VERIFIED where applicable), commit on milestone/mN-<slug>, and stop for owner verification and independent review (merge to main and tag mN-done only after review passes).
```

## C. Independent review request (for the reviewer AI)

Attach: `STATUS.md`, `DECISIONS.md`, `RISKS.md`, `COMPATIBILITY.md`, the milestone's acceptance criteria from `ROADMAP.md`, and the 2–4 most critical source files for that milestone (not the whole repo). If you use a free plan, send a diff (`git diff m<N-1>-done..HEAD -- <paths>`) instead of full files.

```
You are the independent reviewer of a coding agent's work on the CubiDock project (an Electron/TypeScript Minecraft server manager). Do not assume the agent's claims are true.

1. Compare the agent's claims in STATUS.md with the evidence: which claims have real evidence (exact commands/results), which have none?
2. List problems ordered by severity: fake or non-functional features, status shown without real checks, security problems (path traversal, command injection, unverified downloads, secrets in logs, unsafe IPC), missing or weak tests, scope drift, undocumented decisions.
3. For each problem: file/line or claim, why it matters, a concrete fix.
4. Say clearly what you could NOT verify from the material I gave you.
5. Final verdict: is the milestone really done according to the acceptance criteria? Yes / No / Partly, with reasons.
```

---

## M1 specifics (use A and B above with N=1, plus this note in each)

Plan mode, extra for M1: "This milestone also includes a read-only inspection of the environment (OS, Node, npm, git, Java). Include its findings in the plan. You may challenge the decided stack in BRIEF.md section 3 only here, with written justification."

Mission mode, extra for M1: "No feature code. The result is a repository skeleton on branch milestone/m1-skeleton with working install/dev/lint/typecheck/test/build scripts, a minimal Electron window that opens, passing Vitest + Playwright Electron smoke tests, and the project memory files (`STATUS.md`, `DECISIONS.md`, `RISKS.md`, `COMPATIBILITY.md`, `docs/ENVIRONMENT.md`)."