# User guide: running the core on Windows

This guide walks through the shared core step by step, in Windows PowerShell: install, database,
running the API and both apps, the full patient account flow, tests, and merging the PRs.
All data here is fictitious. Never type real patient data into the demo.

What the core does today:

- A doctor logs in to the clinic app and creates a patient with a form. Scanning a paper fiche comes later.
- The doctor gets a one-time activation code for that patient.
- The patient types the code in the patient app, which opens the account the doctor made.
  The patient then chooses their own email and password.
- After that, the patient logs in with that email and password.
- If the patient forgets the password, the doctor issues a new code, which works as a reset.
- The patient sees only the modules the doctor switched on, sized for their age band.

---

## 1. Install once

You need **Node.js 20 or newer** and **Git**. Then, from the repository folder:

```powershell
cd "C:\Users\kmarb\Desktop\h&h\hack_n_heal"
corepack enable          # gives you pnpm. If it says "permission denied", run PowerShell as administrator once
pnpm install
```

If PowerShell refuses to run `pnpm` with "running scripts is disabled on this system", run this once:

```powershell
Set-ExecutionPolicy -Scope CurrentUser RemoteSigned
```

After every `git pull` that changes `package.json` or `pnpm-lock.yaml`, run `pnpm install` again.

---

## 2. Database: pick one option

The API needs Postgres at `localhost:5432` with user `hackn`, password `hackn` and database `hackn`.
Tables are created **automatically** when the API starts, so you never run migrations by hand.

### Option A: the Postgres already installed on your PC (pgAdmin)

1. Open pgAdmin and connect to your local server as `postgres`.
2. Open the Query Tool on the `postgres` database.
3. Run these statements **one at a time**: select one line, then press F5.
   `CREATE DATABASE` cannot run together with other statements, so running them all at once fails.

   ```sql
   CREATE ROLE hackn LOGIN PASSWORD 'hackn';
   ```
   ```sql
   CREATE DATABASE hackn OWNER hackn;
   ```

You don't need Docker for this option.

### Option B: Docker

1. Start **Docker Desktop** and wait until it says "Engine running".
2. Stop the local Postgres service, because Docker's Postgres also needs port 5432.
   Run this in PowerShell **as administrator**:

   ```powershell
   Get-Service *postgres*                  # shows the name, e.g. postgresql-x64-16
   Stop-Service postgresql-x64-16          # use the name shown above
   ```

3. Start the database:

   ```powershell
   pnpm db:up
   docker ps                               # you should see a postgres:16 container
   ```

To stop it later, run `docker compose down`. Your data stays until you run `docker compose down -v`.

---

## 3. Start the API (terminal 1)

The API reads the repository's `.env`: copy `.env.example` to `.env` once and set `DEMO_DOCTOR_PASSWORD`.
Variables set in the terminal win over `.env`.

```powershell
cd "C:\Users\kmarb\Desktop\h&h\hack_n_heal"
pnpm --filter @hk/app-api dev
```

The doctor signup page (SMS and Ordre check simulated) works only with `DEMO_SIGNUP=on` in `.env`. With it on,
anyone can open a doctor account, so leave it off anywhere but a demo.

You should see `Demo doctor ready: demo@hacknheal.test` and `Server listening at http://127.0.0.1:4000`.

- The first start applies migrations 0000 to 0004.
- The demo doctor's password is reset to `DEMO_DOCTOR_PASSWORD` at every start.
- `CLINIC_ORIGIN` lists the web origins allowed to call the API, separated by commas
  (`http://localhost:3000,http://localhost:8081`). Leave it unset on your PC to allow any origin.
  If it lists only port 3000, the patient app on port 8081 is blocked and shows "Connexion impossible".

Quick check from another terminal: `curl.exe http://localhost:4000/core/me` should answer `{"error":"unauthorized"}`.
That error means the API is running.

## 4. Start the clinic app (terminal 2)

```powershell
cd "C:\Users\kmarb\Desktop\h&h\hack_n_heal"
pnpm --filter @hk/app-clinic dev
```

Open **http://localhost:3000**.

## 5. Start the patient app (terminal 3)

```powershell
cd "C:\Users\kmarb\Desktop\h&h\hack_n_heal"
pnpm --filter @hk/app-patient web
```

Open **http://localhost:8081**. To test the clinic and the patient side by side, use a second browser
or a private window for the patient.

On a phone with Expo Go, the phone can't reach `localhost`. Run `ipconfig` to find your PC's IPv4 address
(e.g. 192.168.1.20). Then start the app like this:

```powershell
$env:EXPO_PUBLIC_API_URL = "http://192.168.1.20:4000"
pnpm --filter @hk/app-patient start      # scan the QR code with Expo Go
```

| What | URL | Login |
| --- | --- | --- |
| API | http://localhost:4000 | none |
| Clinic app | http://localhost:3000 | `demo@hacknheal.test` / the `DEMO_DOCTOR_PASSWORD` you set |
| Patient app | http://localhost:8081 | code from the doctor, then the patient's own email and password |

---

## 6. Walk through the full flow

**Doctor creates the patient**

1. Go to http://localhost:3000 and log in as `demo@hacknheal.test` with your demo password.
2. Click **Nouveau patient** and fill in the form:
   - display name, e.g. "Salma (fictive)"
   - disease profile(s)
   - age band
   - language
3. Click **Créer et obtenir le code**. The patient page shows a code like `K7Q4-2M9X`. It is valid for 7 days and works once.
4. On the same page, switch modules on or off. The patient sees only the switched-on ones.
   The page also shows **Accès du patient: Pas encore activé**.

**Patient activates and creates their login**

5. In the patient app (http://localhost:8081), type the code and press **Continuer**.
   Lower case and missing dashes are accepted.
6. The **Créez votre accès** screen shows the patient's name. Choose an email and a password
   (at least 8 characters), confirm the password, and press **Enregistrer**.
7. The home screen **Mon suivi** lists the enabled modules. Tiles open their zone's screen once that zone
   ships one. Until then they say "Bientôt disponible".
8. In the clinic, the patient list now says **Activé** for that patient.

**Patient logs out and back in**

9. In the patient app, press **Se déconnecter**. You land on **Connexion**.
10. Type the email and password from step 6 and press **Se connecter**. You're back on the home screen.
    Reloading the page keeps you logged in.
11. Typing the old code again now gives "Ce code a déjà été utilisé". This is expected, because the code
    was only for the first setup.

**Forgotten password (reset)**

12. In the clinic, open the patient and click **Nouveau code (réinitialiser le mot de passe)**.
13. In the patient app, click **J'ai un code de mon médecin** and type the new code.
    The email is already filled in. Choose a new password and press **Enregistrer**.
14. The old password stops working, and any other phone logged in as that patient is logged out.

---

## 7. Tests and checks

None of these need a database. The tests use an in-memory Postgres (PGlite).

```powershell
pnpm test              # all tests (API flow, activation, journal, contracts, patient app...)
pnpm typecheck         # TypeScript in every package
pnpm boundaries        # zones must not import each other
pnpm validate:data     # data/ files match their schemas
pnpm check:wording     # app texts contain no phrase from the banned list (core/safety/rules)
```

To run one package only: `pnpm --filter @hk/app-api test` (or `@hk/auth`, `@hk/app-patient`, …).
CI on GitHub runs the same checks on every PR.

---

## 8. Merging stacked PRs

The core was built as stacked PRs, each one based on the one before it. #1 to #7 were all merged
into `main` on 1 December 2026:

| PR | Branch | Based on |
| --- | --- | --- |
| #1 | core/contracts-v1 | main |
| #2 | core/journal-postgres | core/contracts-v1 |
| #3 | core/activation-codes | core/journal-postgres |
| #4 | core/api | core/activation-codes |
| #5 | clinic/new-patient | core/api |
| #6 | patient/activation | clinic/new-patient |
| #7 | core/patient-accounts | patient/activation |

Use the same steps for any future stack:

1. Merge the bottom PR, the one based on `main`, with **Create a merge commit**.
   Don't use squash, because it breaks the PRs stacked above it.
2. Click **Delete branch**. GitHub then moves the next PR's base to `main` by itself.
3. Open the next PR, check that its base says `main` and CI is green, then merge it and delete its branch.
4. Repeat up the stack.

After merging, update your PC:

```powershell
git checkout main
git pull
pnpm install
```

The old branches still exist on your PC. Once their PRs are merged you can delete them with
`git branch -d core/contracts-v1` (and the same for the others).

---

## 9. Common errors

| What you see | Why | Fix |
| --- | --- | --- |
| `error during connect ... dockerDesktopLinuxEngine` or `pnpm db:up` hangs | Docker Desktop is not running | Start Docker Desktop, wait for "Engine running", retry |
| `Bind for 0.0.0.0:5432 failed: port is already allocated` | Your local Postgres service uses 5432 | `Stop-Service postgresql-x64-16` (as administrator), or use option A instead |
| `password authentication failed for user "hackn"` (code **28P01**) | The `hackn` user doesn't exist in the Postgres you reach, or has another password. This often means the API reached your local Postgres when you meant Docker's | Option A: run the `CREATE ROLE` line again (or `ALTER ROLE hackn PASSWORD 'hackn';`). Option B: stop the local Postgres service so Docker's answers on 5432 |
| `database "hackn" does not exist` (3D000) | Step 2 not done | Run `CREATE DATABASE hackn OWNER hackn;` alone |
| `DATABASE_URL is not set` | No `.env` at the repository root | Copy `.env.example` to `.env` |
| Clinic login says wrong credentials | The password differs from `DEMO_DOCTOR_PASSWORD` in `.env` | Use the value in `.env`, or change it and restart the API |
| Patient app: "Ce code a déjà été utilisé" | Codes work once. After setup, the patient logs in with email and password | Use **J'ai déjà un compte**, or have the doctor issue a new code |
| Patient app: "Ce code a expiré" | Older than 7 days, or the doctor issued a newer code | Use the newest code from the patient page |
| Patient app: "Connexion impossible" | API not running, `CLINIC_ORIGIN` blocks port 8081, or a phone using `localhost` | Check terminal 1, unset `CLINIC_ORIGIN`, use the PC's IP on a phone |
| "Cet e-mail est déjà utilisé" | Another patient already uses that email | Choose another email |
| "Trop d'essais" | 5 wrong passwords for that email, 20 from your network, or 10 wrong activation codes | Wait 15 minutes, or restart the API in development |
| `running scripts is disabled on this system` | PowerShell policy | `Set-ExecutionPolicy -Scope CurrentUser RemoteSigned` |
| The code disappeared from the patient page | It is shown only once, in that browser tab | Click the new code button |
