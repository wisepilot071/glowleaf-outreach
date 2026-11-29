# When Claude should use each Glowleaf skill

Claude Code decides to load a skill from its `description`. The descriptions name the files, concepts and verbs that should trigger them; this guide makes the intent explicit for humans and for ambiguous cases.

## Quick routing

| If the task is… | Load | Usually also |
|---|---|---|
| "Change how we respond when a creator asks for X" | `glowleaf-domain-rules` | `glowleaf-email-negotiation` |
| "The parser rejects/accepts this roster wrongly" | `glowleaf-excel-validation` | — |
| "Add a product column / change fee format" | `glowleaf-excel-validation` | `glowleaf-email-negotiation` (templates) |
| "This reply was misread" | `glowleaf-email-negotiation` | `glowleaf-domain-rules` |
| "Reword the opening/clarification email" | `glowleaf-email-negotiation` | — |
| "Add an LLM to read replies" | `glowleaf-email-negotiation` | `glowleaf-domain-rules`, `glowleaf-quality-gate` |
| "Reminder/summary went out late, twice, or not at all" | `glowleaf-reliable-automation` | — |
| "Add a new email type / background job / migration" | `glowleaf-reliable-automation` | `glowleaf-domain-rules` if it changes state |
| "Configure Resend inbound / webhook / scheduler" | `glowleaf-reliable-automation` | `glowleaf-quality-gate` (release checklist) |
| "Is it done? / deploy / submit / status report" | `glowleaf-quality-gate` | — |
| Pure styling of the run view | none of the five (frontend-design if enabled) | `glowleaf-quality-gate` frontend rows before finishing |

## Rules for activation

1. **Load the minimum.** One or two skills per task. The quality gate is added at the end of any change that will be reported as complete.
2. **Read before acting.** Open `SKILL.md`; open a reference file only when the task needs its detail (e.g. `state-transitions.md` when adding a state).
3. **Skills follow the code.** If a skill and the code disagree, run the tests; fix whichever is wrong and update the other in the same change. `tests/skill-scenarios.test.ts` and `node scripts/validate-skills.mjs` catch most drift.
4. **Do not claim activation you did not perform.** Report which skill files were read.
5. **Unavailable external skills** (see `CLAUDE.md`) are named as unavailable, with the fallback used.

## Ambiguous cases

- *A reply both accepts a fee and asks for paid ads*: domain rules decide (escalation wins); negotiation explains detection.
- *A send fails and the invitation must close*: reliable automation owns the mechanics (`handleDeliveryProblem`); domain rules own the outcome (ESCALATED, never NO_RESPONSE).
- *Validation notice wording*: Excel validation owns content; email negotiation owns the sending policy.
- *Summary format*: domain rules own which outcome/fee appears; email negotiation owns the exact text format; reliable automation owns exactly-once sending.
