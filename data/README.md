# Data (owner: data collector)

Everything here is plain YAML/JSON/CSV, validated by CI against `schemas/`. No real patient data, ever:
demo data is synthetic and labelled as simulated.

| Folder | Contents | Used by |
| --- | --- | --- |
| `synthetic/` | fictitious patients per profile, activation codes, 28-day scenarios | seed, demos, tests |
| `clinical/scales/` | validated scales with references (e.g. FACIT-F), questions in ar/fr/Darija | zone A |
| `clinical/medications/` | drug, shape, colour, side effects to watch, plain instructions | zone B |
| `clinical/nutrition/` | Tunisian dishes, portions, carbs, checklists, practical tips | zone C |
| `clinical/tips/` | fatigue/energy tips, sun protection wording | zones A, C |
| `test-cases/` | taper and threshold cases from the med team, with expected results | zone B, core/safety |
| `schemas/` | JSON Schema for each file type | CI |
| `seed/` | scripts that load this folder into the dev database | everyone |

Every file under `clinical/` and `test-cases/` starts with:

```yaml
id: <unique-id>
source: "<reference or guideline, with link>"
```

The med student provides the content and keeps adding to it; the team encodes each delivery as it
comes (decision 0002). There is no review status: what is in this folder is what the apps use.
