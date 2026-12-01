# Architecture

The living version of this plan, with the diagram, is the shared doc
"HackNHeal Track 2 architecture and repository plan". This file is the short version kept with the code.

## Shape

- One TypeScript monorepo (pnpm workspaces + Turborepo).
- **Vertical slice per zone.** Each of `features/zone-a|b|c` holds its patient screens, clinic pages,
  API routes, Drizzle tables and migrations. One engineer per zone.
- **Shared core** owned by Kmar: `contracts`, `auth` (part 0: activation codes, profiles, age bands, consent),
  `journal`, `summary`, `safety` (escalation 0-3), `ui`, `i18n`, `voice`.
- **Thin app shells**: Expo patient app, Next.js clinic dashboard, Fastify API. Each mounts enabled zone manifests.
- **Postgres** with one schema per owner: `core`, `zone_a`, `zone_b`, `zone_c`. Zone tables reference `core.*` only.

## The four integration contracts (`core/contracts`)

| Contract | Role |
| --- | --- |
| `ZoneManifest` | what a zone plugs into each app; `enabled` hides unfinished work |
| `JournalEntry` | every patient input, timestamped (`submittedAt`, `recordedAt`, optional `occurredAt`) |
| `SummaryItem` | a line in the doctor summary, always with `sourceEntryIds` |
| `AlertCandidate` | a zone's observation; `core/safety` turns it into a level with fixed wording |

## Boundaries

- A zone imports `@hk/*` core packages and its own folder only (enforced by ESLint in CI).
- Zone C reading glucose from zone A goes through `core/journal`, never zone A's code or tables.
- Alert levels can only go up; missing data goes up a level.

## Decisions

Record each team decision in `docs/decisions/NNNN-title.md` (context, decision, consequences).
Open ones from the PDF: prescription issued vs plan recorded; whether to store `occurredAt`;
demo scope (A+B+C or fewer); main empathy-map patient.
