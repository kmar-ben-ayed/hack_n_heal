# 0002. Clinical content without a review status

Date: 2026-12-03

## Context

Every file in `data/clinical`, `data/test-cases` and `core/safety/rules` carried `status: draft | reviewed`
and `reviewed_by`, and the demo build could keep reviewed content only. In practice the med student
writes the content and sends it to us in pieces as the project goes; nothing waits on a separate review.

## Decision

- The `status` and `reviewed_by` fields are removed from every data file and from the schemas.
- The med student delivers content; the team encodes each delivery as it comes. What is in `data/` is
  what the apps use. The reviewed-only switches (`ZONE_A_REVIEWED_ONLY`, `ZONE_C_REVIEWED_ONLY`) are gone.
- Files keep `id` and `source`; the loaders still refuse any invalid file.

## Consequences

- The clinic no longer labels content "brouillon, à valider".
- The golden rule is unchanged: the app records, reminds and reports; it never diagnoses or changes a dose.
