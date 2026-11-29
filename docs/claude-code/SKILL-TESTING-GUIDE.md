# Testing the skills and their application

Skills are instructions, so they are tested two ways: (1) the files themselves are well-formed and consistent with the code, and (2) the behaviour they describe is what the code actually does.

## 1. Structural audit

```bash
node scripts/validate-skills.mjs        # human-readable table, exit 1 on any FAIL
node scripts/validate-skills.mjs --json # machine-readable
```

Checks per skill:

| # | Check |
|---|---|
| 1 | Skill folder and `SKILL.md` exist |
| 2 | Frontmatter parses; `name` equals the folder and matches `^[a-z0-9-]{1,64}$`; `description` ≤ 1024 chars; only `name`, `description`, `allowed-tools` keys |
| 3 | Required operational sections present; `SKILL.md` under 500 lines |
| 4 | All three reference files exist, are substantive (≥ 800 chars), are linked from `SKILL.md`; no stray files |
| 5 | Every markdown link resolves; every backticked repo path (`src/…`, `tests/…`, `migrations/…`, `scripts/…`) exists; every backticked camelCase identifier is defined in the code |
| 8 | Description ≥ 200 chars, names Glowleaf and says "Use when/whenever/before" |
| 9 | Loadable: frontmatter at byte 0, no BOM |

Cross-skill checks:

| # | Check |
|---|---|
| 6 | No contradictions with code constants: `T+n` values equal `context.ts` timings; state names exist; `maxSendAttempts`, max creator emails, duplicate window and backoff list match the code; every documented dedupe-key prefix exists in code; the wrong production URL never appears without a warning |
| 7 | No instruction paragraph duplicated across skills |
| — | `CLAUDE.md` contains the activation matrix and names all five skills |

## 2. Behavioural verification

```bash
npx vitest run tests/skill-scenarios.test.ts   # every documented example, run through readReply + decide
npm test                                        # whole suite, including the slice tests the references cite
npm run demo:mixed                              # mixed campaign the quality gate requires
```

When you edit a reference example, edit the matching test in `tests/skill-scenarios.test.ts` in the same change (and vice versa). A failing scenario test means the documentation and the engine disagree — decide which is right; never silently update one.

## 3. Discovery check (manual)

Skill discovery happens inside Claude Code, so it cannot be fully automated here. To confirm:

1. Start Claude Code with this repository as the working directory.
2. Ask a task phrased like the description (e.g. "a creator replied 'yes if you whitelist my reel' — what should happen?").
3. Confirm the session loads `glowleaf-domain-rules` / `glowleaf-email-negotiation` (the skill appears in the available-skills list and is invoked) and that the answer cites the escalation rule.
4. Repeat with "is the release ready?" → `glowleaf-quality-gate`.

Record the result in the audit report; until done, discovery is "structurally valid, not observed".

## 4. Application audits

Use `glowleaf-quality-gate`:
- `references/test-matrix.md` — every requirement mapped to a test and an evidence level.
- `references/security-checklist.md` — run before every push to the public repo.
- `references/release-checklist.md` — deploy, migrations, smoke tests, live proof.
