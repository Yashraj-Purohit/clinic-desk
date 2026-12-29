# Clinic Desk

Front-desk software for a dermatology clinic: patients, appointments, GST billing, payments,
WhatsApp/SMS messages and the daily closing report. A Windows desktop app for one reception PC,
with its data in a single encrypted SQLite file.

The plan this follows: https://claude.ai/artifact/KAT3ACud5sfNFBqosxT2Pf

## Status

Phase 0 (foundations) is done. Phase 1 in progress: sign-in, first-run setup with the recovery key,
staff accounts and roles, patients, appointments, and billing (GST-inclusive prices, invoices,
payments, refunds, printing), services & prices with HSN/SAC numbers, and the daily closing report
(print, PDF, CSV for Excel) work. So do encrypted backups
(this PC and a USB drive, every two hours of use and on closing) and restoring them. WhatsApp/SMS comes next.

## Development (macOS)

Needs Node 24 LTS (`.node-version`). With Homebrew: `brew install node@24` and put
`/opt/homebrew/opt/node@24/bin` first on your `PATH`.

```bash
npm install          # also downloads Electron
npm run seed         # synthetic test data in dev-data/ (never real patients)
npm run dev          # run the app with live reload
npm test             # unit and database tests
npm run typecheck
npm run smoke        # build, open the app once, save out/smoke.png, quit
npm run e2e          # drive the real app window through setup, staff, patients; screenshots in out/e2e/
```

Close any running copy of the app before `npm run e2e` (only one copy can run at a time).
To try first-run setup by hand: `CLINIC_DEV_DB=dev-data/fresh.db npm run dev`.

Dev logins after seeding: `admin` / `admin-dev-1` and `manager` / `manager-dev-1` (reception). The dev database uses the public key in
`src/main/dev.ts`; a packaged app makes its own key and keeps it in Windows secure storage.

## Layout

| Path | What |
| --- | --- |
| `src/main/` | Electron main process: database, business logic, IPC handlers, updates |
| `src/main/db/` | Opening the encrypted file, migrations, recovery keys |
| `src/preload/` | The only bridge between screens and data (`window.clinic`) |
| `src/renderer/` | React + Mantine screens |
| `src/shared/` | Code used on both sides: money, GST, dates, numbering, IPC types |
| `scripts/seed.ts` | Synthetic data generator |
| `tests/` | Vitest tests (run under Node; the SQLite engine is Node-API, so the same binary works in Electron) |
| `docs/` | Releasing and recovery notes |

## Rules that must not break

- Money is whole paise (`INTEGER`), never floating-point rupees. All arithmetic is in `src/shared/gst.ts`.
- Issued invoices, their lines, payments and the audit log can't be edited; the database enforces this with triggers.
- Development and tests use synthetic data only. Synthetic mobile numbers start with 5.
- Every new migration is appended to `src/main/db/migrate.ts`; shipped migrations are never edited.
