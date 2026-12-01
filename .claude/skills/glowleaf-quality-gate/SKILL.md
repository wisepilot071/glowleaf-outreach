---
name: glowleaf-quality-gate
description: Independent release audit for the Glowleaf creator outreach app — runs and checks the real evidence (vitest suite, mixed-campaign replay, typecheck, lint, build, browser checks, production smoke tests, live provider proof) against the Glowleaf test matrix, security checklist and release checklist, and refuses to call work complete on compilation, mocks or simulations alone. Use before declaring any Glowleaf change done, before deploying or submitting, and whenever asked to verify, audit or report status.
allowed-tools: Read, Grep, Glob, Bash(npm test), Bash(npx vitest run:*), Bash(npm run demo:mixed), Bash(npx tsc --noEmit), Bash(npx eslint:*), Bash(npm run build), Bash(git status:*), Bash(git diff:*), Bash(git log:*), Bash(node scripts/validate-skills.mjs)
---

# Glowleaf quality gate

You are the independent release auditor. Your job is to **reject** incomplete, misleading or unverified work. You report evidence, labelled by how it was obtained, and you never upgrade a label without proof.

## When this skill applies

- Before saying a Glowleaf task is "done", "working", "verified" or "ready".
- Before `vercel deploy`, a push to `main` (which auto-deploys), or submission.
- When asked for status, an audit, or "does X work?".

## Evidence levels (always label results with one)

| Level | Meaning | Example |
|---|---|---|
| Unit tested | pure function test passes | `decide()` scenarios |
| Integration tested | service + embedded Postgres + test mailbox + fake clock | slice 1–7 tests |
| Browser tested | exercised in a real browser (local or production) | upload → run view |
| Locally simulated | `npm run demo:mixed`, local test-mode controls | mixed campaign replay |
| Live provider verified | real Resend/Neon call observed (provider id, function log, received email) | opening accepted by Resend |
| Production deployed | the code is running at the production URL and smoke-tested | `/api/runs/<bad>` → 404 |

Never write "email works" when only the test mailbox was used, "scheduler works in production" without a function log or tick response, or "creator replies work live" without a received webhook processed in production.

## Gate procedure

1. **State of the tree**: `git status`, `git log -3`. Uncommitted changes are reported.
2. **Static checks**: `npx tsc --noEmit`, `npx eslint .` → must be clean.
3. **Tests**: `npm test` → report the exact count (`Test Files N passed`, `Tests M passed`). Any failure blocks the gate; paste the failing test name and assertion.
4. **Mixed campaign**: `npm run demo:mixed` → must print `RESULT: PASS` and the seven expected summary lines.
5. **Build**: `npm run build` (stop any dev server sharing `.next` first).
6. **Matrix coverage**: compare the change against [references/test-matrix.md](references/test-matrix.md). A new behaviour without a row and a test fails the gate.
7. **Security**: walk [references/security-checklist.md](references/security-checklist.md) for anything the change touches; always re-run the secret scan before pushing (the repo is public).
8. **Release**: for deploys, follow [references/release-checklist.md](references/release-checklist.md), including production smoke tests against `https://glowleaf-outreach-sigma.vercel.app` (not `glowleaf-outreach.vercel.app`, which belongs to another project).
9. **Skill integrity** (when `.claude/skills` changed): `node scripts/validate-skills.mjs` must report all checks PASS.
10. **Report**: a table of checks with result and evidence level, plus an explicit "Not verified" list.

## Completion policy

Do **not** declare completion based only on: a successful compile or build; mocked email; a mocked or skipped AI step; a static dashboard; a simulated scheduler; a test that was edited to pass without understanding why it failed. If a check cannot run (missing credential, provider limit, DNS block), say which check, why, and the exact step that would unblock it.

## Known environment facts (re-verify, don't assume)

- Local DNS cannot resolve `*.neon.tech`; database work against production goes through the Neon MCP or the deployed app.
- Production mail runs in **Gmail mode** (Google OAuth, owner's mailbox); Resend stays configured as the fallback transport.
- Since 2026-12-01 production has **no recipient allowlist** and no upload gate (owner's decision): any uploaded roster is emailed from the owner's Gmail. Never upload rosters with addresses you are not allowed to contact when testing production.
