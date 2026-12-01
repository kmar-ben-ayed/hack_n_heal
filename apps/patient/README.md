# Patient app (Expo)

First launch asks for the doctor's activation code (PDF part 0),
then shows only the modules the doctor switched on, sized for the patient's age band and laid
out right to left for Arabic and Darija. Zone screens plug in from `src/zones.ts`.

```bash
pnpm --filter @hk/app-patient web        # in the browser, expects the API on :4000
pnpm --filter @hk/app-patient android    # Expo Go on a phone
```

On a phone, set `EXPO_PUBLIC_API_URL` to your computer's LAN address (for example `http://192.168.1.20:4000`).
The Arabic and Darija strings in `core/i18n/src/patient.ts` are drafts to be checked.
