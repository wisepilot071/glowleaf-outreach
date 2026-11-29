# Glowleaf creator outreach — instructions for Claude Code

Glowleaf (Mumbai skincare) uploads one Excel roster; the app emails each creator their standard fee, negotiates within each creator's approved maximum, escalates uncovered rights questions to the manager, and sends one `Creator outreach summary` within two hours. Read `README.md` for the product and deployment overview.

## Stack and layout (verified, do not assume otherwise)

- Next.js 16 App Router + React 19 + TypeScript, plain CSS (`src/app/globals.css`), npm (`package-lock.json`).
- Postgres via `pg` in production (Neon), embedded PGlite locally and in tests; no ORM — SQL in `src/server/service/*`, schema in `migrations/*.sql`.
- Email: Resend REST (`src/server/mail/resend.ts`) behind `MailTransport`; `TestTransport` for tests/local.
- Domain core: `src/server/engine/` (interpret → decide → render), workbook parsing `src/server/workbook/parse.ts`, money `src/server/money.ts`.
- Background work: outbox + scheduled actions, driven by `/api/cron/tick` (Neon Function every minute, Vercel Cron daily backstop).

## Commands

```bash
npm test               # vitest (embedded Postgres, fake clock, test mailbox)
npm run demo:mixed     # 7-invitation branching campaign, must print RESULT: PASS
npx tsc --noEmit && npx eslint .
npm run build          # stop the dev server first (shared .next)
npm run dev            # http://localhost:3074 ; TEST_CONTROLS=1 in .env.local for test-mode controls
node scripts/validate-skills.mjs   # audits the Glowleaf skills below
```

## Non-negotiables (details live in the skills)

- No offer or agreed fee above the stored maximum; CONFIRMED only with the creator's own words for the same fee and scope.
- Whole workbook validated before any outreach; one bad row blocks everything.
- Every send goes through the outbox with a unique dedupe key; never mark mail sent without a provider id.
- Models may interpret replies; only `decide()` decides.
- Public repository: never commit `.env*`, real rosters or conversation logs; scan staged diffs before pushing.
- Production URL is `https://glowleaf-outreach-sigma.vercel.app` (`glowleaf-outreach.vercel.app` belongs to another project).

## GLOWLEAF SKILL ACTIVATION MATRIX

The five Glowleaf skills live in `.claude/skills/` of this repository and are discovered automatically when Claude Code runs in this folder. External skills in the matrix are listed with their actual availability on this machine (checked 2026-11-30); do not claim one was used unless its instructions were actually loaded.

| Task | Required skill | Availability here |
|---|---|---|
| Architecture decisions | brainstorming | Not installed — reason through options explicitly, then record the decision in the relevant Glowleaf skill reference |
| Development planning | writing-plans | Not installed — use the session task list / plan mode |
| Visual interface | frontend-design | In the official plugin marketplace, **not enabled** (`/plugin install frontend-design@claude-plugins-official`) |
| UI components | shadcn | Not installed; this project uses plain CSS components, not shadcn |
| Excel parsing | `glowleaf-excel-validation` | **Installed (project)** |
| Business logic | `glowleaf-domain-rules` | **Installed (project)** |
| Reply interpretation | `glowleaf-email-negotiation` | **Installed (project)** |
| Background scheduling | `glowleaf-reliable-automation` | **Installed (project)** |
| Database engineering | Relevant database skill | No database skill installed; the Neon MCP connector is available for SQL, migrations and functions |
| React optimisation | vercel-react-best-practices | Not installed |
| Test implementation | test-driven-development | Not installed — write the failing vitest first (see each Glowleaf skill's "How to change" guidance) |
| Browser testing | playwright-cli | Not installed; `@playwright/test` is a dev dependency and the in-app browser pane is available |
| Debugging | systematic-debugging | Not installed |
| Accessibility review | web-design-guidelines | Not installed — use the frontend rows of the quality-gate test matrix |
| Final verification | verification-before-completion | Not installed — `glowleaf-quality-gate` covers this for Glowleaf |
| Release audit | `glowleaf-quality-gate` | **Installed (project)** |

### How to use the matrix on every task

1. Identify the skills relevant to the task (usually one or two — never all of them).
2. Read the actual skill instructions (the `SKILL.md`, then only the reference files the task needs).
3. Apply their requirements and keep the project's existing architecture (no new ORM, UI kit or queue without a recorded reason).
4. Verify the result with `glowleaf-quality-gate` evidence levels before reporting completion.
5. In reports, name the skills whose instructions were loaded; say "not installed" for unavailable ones instead of implying they were applied.

Skill documentation: `docs/claude-code/` (inventory, activation guide, architecture, testing guide).
