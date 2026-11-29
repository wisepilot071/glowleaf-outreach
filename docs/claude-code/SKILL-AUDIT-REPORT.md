# Glowleaf skill audit report

Generated 2026-11-29T19:02Z by `node scripts/validate-skills.mjs` (`--markdown` mode; exit code 0 = all pass). Re-run after any change to `.claude/skills/`.

| Status | Skill | Check | Detail |
|---|---|---|---|
| PASS | glowleaf-domain-rules | 1 folder exists | .claude/skills/glowleaf-domain-rules |
| PASS | glowleaf-domain-rules | 2 frontmatter valid | keys: name, description; description 559 chars |
| PASS | glowleaf-domain-rules | 3 required sections | 5 present |
| PASS | glowleaf-domain-rules | 3b SKILL.md under 500 lines | 75 lines |
| PASS | glowleaf-domain-rules | 4 reference files exist, non-empty, linked | 3 files |
| PASS | glowleaf-domain-rules | 5 internal links, paths and identifiers resolve | all resolve |
| PASS | glowleaf-domain-rules | 8 description supports discovery | 559 chars |
| PASS | glowleaf-domain-rules | 9 loadable by Claude Code (frontmatter at start, no BOM) |  |
| PASS | glowleaf-excel-validation | 1 folder exists | .claude/skills/glowleaf-excel-validation |
| PASS | glowleaf-excel-validation | 2 frontmatter valid | keys: name, description; description 494 chars |
| PASS | glowleaf-excel-validation | 3 required sections | 8 present |
| PASS | glowleaf-excel-validation | 3b SKILL.md under 500 lines | 68 lines |
| PASS | glowleaf-excel-validation | 4 reference files exist, non-empty, linked | 3 files |
| PASS | glowleaf-excel-validation | 5 internal links, paths and identifiers resolve | all resolve |
| PASS | glowleaf-excel-validation | 8 description supports discovery | 494 chars |
| PASS | glowleaf-excel-validation | 9 loadable by Claude Code (frontmatter at start, no BOM) |  |
| PASS | glowleaf-email-negotiation | 1 folder exists | .claude/skills/glowleaf-email-negotiation |
| PASS | glowleaf-email-negotiation | 2 frontmatter valid | keys: name, description; description 564 chars |
| PASS | glowleaf-email-negotiation | 3 required sections | 6 present |
| PASS | glowleaf-email-negotiation | 3b SKILL.md under 500 lines | 64 lines |
| PASS | glowleaf-email-negotiation | 4 reference files exist, non-empty, linked | 3 files |
| PASS | glowleaf-email-negotiation | 5 internal links, paths and identifiers resolve | all resolve |
| PASS | glowleaf-email-negotiation | 8 description supports discovery | 564 chars |
| PASS | glowleaf-email-negotiation | 9 loadable by Claude Code (frontmatter at start, no BOM) |  |
| PASS | glowleaf-reliable-automation | 1 folder exists | .claude/skills/glowleaf-reliable-automation |
| PASS | glowleaf-reliable-automation | 2 frontmatter valid | keys: name, description; description 604 chars |
| PASS | glowleaf-reliable-automation | 3 required sections | 6 present |
| PASS | glowleaf-reliable-automation | 3b SKILL.md under 500 lines | 67 lines |
| PASS | glowleaf-reliable-automation | 4 reference files exist, non-empty, linked | 3 files |
| PASS | glowleaf-reliable-automation | 5 internal links, paths and identifiers resolve | all resolve |
| PASS | glowleaf-reliable-automation | 8 description supports discovery | 604 chars |
| PASS | glowleaf-reliable-automation | 9 loadable by Claude Code (frontmatter at start, no BOM) |  |
| PASS | glowleaf-quality-gate | 1 folder exists | .claude/skills/glowleaf-quality-gate |
| PASS | glowleaf-quality-gate | 2 frontmatter valid | keys: name, description, allowed-tools; description 509 chars |
| PASS | glowleaf-quality-gate | 3 required sections | 4 present |
| PASS | glowleaf-quality-gate | 3b SKILL.md under 500 lines | 52 lines |
| PASS | glowleaf-quality-gate | 4 reference files exist, non-empty, linked | 3 files |
| PASS | glowleaf-quality-gate | 5 internal links, paths and identifiers resolve | all resolve |
| PASS | glowleaf-quality-gate | 8 description supports discovery | 509 chars |
| PASS | glowleaf-quality-gate | 9 loadable by Claude Code (frontmatter at start, no BOM) |  |
| PASS | all | 6 no contradictions with code constants (timing, states, retries, keys, URL) | reminder 45, cutoff 105, deadline 120, attempts 6, backoff [1, 2, 4, 8, 15, 30] |
| PASS | all | 7 no duplicated instruction paragraphs across skills | 44 paragraphs unique |
| PASS | all | self-check: identifier detector discriminates |  |
| PASS | all | CLAUDE.md activation matrix lists all five skills |  |

**44/44 checks passed.**

## Behavioural verification

- `npx vitest run`: 9 files, 97 tests passed, including `tests/skill-scenarios.test.ts` (20 tests: the 10 negotiation scenarios and the domain examples, executed through `readReply` + `decide`).
- `npm run demo:mixed`: RESULT: PASS.
- `npx tsc --noEmit`, `npx eslint .`: clean.

## Validator sensitivity (mutation test)

Renaming `decide()` to `decideBroken()` in a SKILL.md and writing `T+60` in another made checks 5 and 6 FAIL (42/44); restoring the files returned 44/44. The validator is not vacuous.

## Not verifiable from the command line

- Live discovery inside a fresh Claude Code session (see SKILL-TESTING-GUIDE.md section 3). Status: structurally valid, discovery not yet observed.
