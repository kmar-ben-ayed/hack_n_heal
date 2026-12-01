# Clinic dashboard (Next.js)

Doctor login, patient list, "New patient" (PDF part 0) with the
activation code, and per-patient module switches. Zone pages are mounted from `src/zones.ts`
through `routesFor()`; no feature pages live in this folder.

```bash
pnpm --filter @hk/app-clinic dev     # http://localhost:3000, expects the API on :4000
```

Set `NEXT_PUBLIC_API_URL` if the API runs elsewhere. Login uses the demo doctor from `.env`.
