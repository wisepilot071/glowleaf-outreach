# Glowleaf skill inventory

All five skills are project skills: they live in this repository under `.claude/skills/` and load when Claude Code runs with this folder (or a subfolder) as its working directory. Each `SKILL.md` has `name` + `description` frontmatter; only `glowleaf-quality-gate` declares `allowed-tools` (read-only tools plus the exact verification commands it runs).

| Skill | Location | Activates when | Depends on | Reference files |
|---|---|---|---|---|
| `glowleaf-domain-rules` — commercial decision rules: fee limits, single max counter, acceptance vs commitment, conditional replies, decline vs opt-out, rights escalation, late replies, delivery exceptions | `.claude/skills/glowleaf-domain-rules/SKILL.md` | Changing `decide.ts`, invitation states, outcomes, fee handling, summary outcomes, or anything that changes which deal Glowleaf agrees to | `glowleaf-email-negotiation` (input), `glowleaf-reliable-automation` (commit/send) | `references/business-rules.md`, `references/state-transitions.md`, `references/negotiation-examples.md` |
| `glowleaf-excel-validation` — roster contract and whole-file validation | `.claude/skills/glowleaf-excel-validation/SKILL.md` | Touching `parse.ts`, `money.ts`, the upload route/UI, fixtures or validation tests | `glowleaf-domain-rules` (fees, invitation fields) | `references/workbook-contract.md`, `references/validation-rules.md`, `references/validation-test-cases.md` |
| `glowleaf-email-negotiation` — templates, inbound matching, quote stripping, reply interpretation, model boundaries | `.claude/skills/glowleaf-email-negotiation/SKILL.md` | Touching `interpret.ts`, `render.ts`, `quoting.ts`, `inbound.ts`, the Resend webhook, or adding a model interpreter | `glowleaf-domain-rules` (decisions), `glowleaf-reliable-automation` (dedupe, outbox) | `references/email-policy.md`, `references/reply-interpretation.md`, `references/negotiation-examples.md` |
| `glowleaf-reliable-automation` — outbox, scheduled actions, tick, idempotency, retries, delivery events, suppression, exactly-once summaries | `.claude/skills/glowleaf-reliable-automation/SKILL.md` | Touching `outbox.ts`, `scheduler.ts`, `finalize.ts`, `upload.ts`, `/api/cron/tick`, migrations, the Neon scheduler function | `glowleaf-domain-rules` (what state changes mean) | `references/scheduler-design.md`, `references/idempotency-and-retries.md`, `references/delivery-reliability.md` |
| `glowleaf-quality-gate` — independent release audit with evidence levels | `.claude/skills/glowleaf-quality-gate/SKILL.md` | Before declaring done, deploying, pushing to `main`, submitting, or reporting status | all four (audits their rules); `scripts/validate-skills.mjs` | `references/test-matrix.md`, `references/security-checklist.md`, `references/release-checklist.md` |

## Supporting files outside the skills

| File | Purpose |
|---|---|
| `CLAUDE.md` | Project instructions + GLOWLEAF SKILL ACTIVATION MATRIX |
| `scripts/validate-skills.mjs` | Structural and consistency audit of the five skills |
| `tests/skill-scenarios.test.ts` | Executes every example documented in the domain and negotiation references |
| `docs/claude-code/*.md` | This documentation set |

## External skills referenced by the matrix

Checked on this machine 2026-11-30: `frontend-design` exists in the official plugin marketplace but is not enabled; `brainstorming`, `writing-plans`, `shadcn`, `vercel-react-best-practices`, `test-driven-development`, `playwright-cli`, `systematic-debugging`, `web-design-guidelines` and `verification-before-completion` are not installed. `CLAUDE.md` gives the fallback for each.
