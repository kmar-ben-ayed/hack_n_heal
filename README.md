# HackNHeal 2026 · Track 2: systemic diseases and diabetes

Two connected apps that make patients' daily difficulties visible to their doctor:
a **patient app** to follow the doctor's plan and log symptoms, medication, meals, activity and glucose,
and a **clinic dashboard** where the doctor sets the plan, goals and alert limits and reads a one-page,
traceable summary before each consultation. Arabic, French and Tunisian Darija, with voice.

> **Golden rule.** The app records, reminds and reports. It never diagnoses, triages, predicts flares
> or changes a dose on its own. All medical decisions, plans and thresholds stay with the doctor.

## How the repository is split

| Folder | Owner | What lives there |
| --- | --- | --- |
| `apps/patient`, `apps/clinic`, `apps/api` | Kmar | thin shells that mount the zones |
| `core/` | Kmar | contracts, auth + activation codes, journal, summary, safety ladder, UI, i18n, voice |
| `features/zone-a` | Engineer A | clinical follow-up and symptom load (PDF p.4) |
| `features/zone-b` | Engineer B | care and treatment management (PDF p.5) |
| `features/zone-c` | Engineer C | lifestyle and nutrition (PDF p.6) |
| `data/` | Data collector | synthetic patients, clinical content, test cases |
| `data/clinical`, `data/test-cases`, `core/safety/rules`, `docs/clinical` | Med student (required review) | anything clinical |

Zones never import each other. They meet only through `core/contracts` (JournalEntry, SummaryItem,
AlertCandidate, ZoneManifest). Integration is the list in `apps/*/src/zones.ts`.
Full plan: [docs/architecture.md](docs/architecture.md).

## Getting started

```bash
corepack enable            # gives you pnpm
pnpm install
pnpm db:up                 # local Postgres in Docker
pnpm test                  # all tests
pnpm boundaries            # checks zones don't import each other
```

## Working together

1. Branch from `main`: `a/<thing>`, `b/<thing>`, `c/<thing>`, `core/<thing>`, `data/<thing>`.
2. Keep branches under 2 days and PRs small. Unfinished work merges with `enabled: false` in the zone manifest.
3. Open a PR, fill the safety checklist, get the code owner's approval and a green CI, then squash-merge.
4. Changes to `core/contracts` need Kmar plus one zone owner.
5. Clinical content and safety rules need the med student's approval.

All demo data is fictitious and labelled as simulated.
