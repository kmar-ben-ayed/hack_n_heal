# 0001 Monorepo with one vertical slice per zone

Status: proposed (2026-12-01)

Context: three engineers build zones A, B and C in parallel; one person integrates later; a data
collector and a med student contribute content and review.

Decision: one repository, split by zone rather than by layer, with a shared core and four shared contracts.
CODEOWNERS and a lint rule keep each person in their folder.

Consequences: parallel work with few conflicts; integration is registering manifests; contract changes
need coordination and review.
