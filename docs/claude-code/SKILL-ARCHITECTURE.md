# How the five Glowleaf skills work together

The skills mirror the application's own pipeline, so each one owns one stage and hands off to the next. The quality gate sits outside the pipeline and audits all of it.

```
 Excel roster                      creator email
      │                                  │
      ▼                                  ▼
┌──────────────────────┐      ┌───────────────────────────┐
│ glowleaf-excel-      │      │ glowleaf-email-negotiation│
│ validation           │      │ match → strip → Observation│
│ parse.ts, money.ts   │      │ interpret.ts, quoting.ts   │
└──────────┬───────────┘      └─────────────┬─────────────┘
           │ RosterInvitation[]              │ Observation (no authority)
           ▼                                 ▼
        ┌────────────────────────────────────────────┐
        │ glowleaf-domain-rules                      │
        │ decide() + assertDecisionAllowed()         │
        │ states, outcomes, caps, allowances         │
        └────────────────────┬───────────────────────┘
                             │ Decision
                             ▼
        ┌────────────────────────────────────────────┐
        │ glowleaf-reliable-automation               │
        │ one transaction: state + outbox rows       │
        │ scheduled actions, tick, retries, events   │
        └────────────────────┬───────────────────────┘
                             │ provider-accepted mail, summaries
                             ▼
                  manager / creator inboxes

        ┌────────────────────────────────────────────┐
        │ glowleaf-quality-gate  (audits every box)  │
        │ tests, demo, build, security, release      │
        └────────────────────────────────────────────┘
```

## Contracts between skills

| From → To | Contract | Where in code |
|---|---|---|
| Excel → Domain | `RosterInvitation` with fees in paise, visible row, workbook position; nothing is created if any issue exists | `parseWorkbook` → `submitRoster` |
| Negotiation → Domain | `Observation` only; amounts tagged with roles; ambiguity as explicit flags | `readReply` → `decide` |
| Domain → Automation | `Decision` validated by `assertDecisionAllowed`, applied by `applyDecision` in one transaction | `processInboundMessage` |
| Automation → Negotiation | rendered templates from `render.ts`, threading headers, reply address | `queueMessage`, `dispatchOutbox` |
| All → Quality gate | tests named in `test-matrix.md`, evidence levels, checklists | `tests/`, `scripts/validate-skills.mjs` |

## Ownership of shared facts (single source)

| Fact | Owner skill | Code source |
|---|---|---|
| States, outcomes, allowances, reasons | domain rules | `engine/types.ts`, `inbound.ts` |
| Fee parsing and formatting | excel validation (input), email negotiation (display) | `money.ts` |
| Email wording and subjects | email negotiation | `render.ts` |
| Timing (45/105/120), retries, dedupe keys | reliable automation | `context.ts`, `outbox.ts`, `scheduler.ts` |
| What counts as "verified" | quality gate | — |

Other skills reference these facts but must not redefine them; `scripts/validate-skills.mjs` check 6 compares the timing, retry, state and dedupe-key values written in every skill file against the code.

## Design principles the skills share

1. **Code is the source of truth**; skills explain and constrain it, and are corrected when they drift.
2. **Deterministic decisions**; models (if ever added) only observe.
3. **Evidence over claims**; every example is executable (`tests/skill-scenarios.test.ts`) and every status carries an evidence level.
4. **Progressive disclosure**; `SKILL.md` stays short and operational, references hold tables and examples.
