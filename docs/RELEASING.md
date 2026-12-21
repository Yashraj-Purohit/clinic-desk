# Releasing and updates

## One-time setup (before the first install at the clinic)

1. Push this repository to GitHub (private is fine).
2. Create a second, **public** repository for the update feed, e.g. `clinic-desk-releases`.
   It only ever holds installers: no source code, no data. The app reads it without a password.
3. In this repository's Settings → Environments, create an environment named `release` with:
   - variable `CLINIC_UPDATES_OWNER`: your GitHub user name
   - variable `CLINIC_UPDATES_REPO`: `clinic-desk-releases`
   - secret `UPDATES_REPO_TOKEN`: a fine-grained token with **Contents: read and write** on the
     releases repository only
4. Optional, later: an app icon at `build/icon.ico` (256×256).

## Shipping a version

```bash
npm version patch          # or minor; updates package.json and creates the tag
git push --follow-tags     # GitHub Actions builds the installer and publishes it
```

The clinic PC downloads the update in the background and installs it when the app is next
closed (normally after clinic hours). From phase 1 the app takes an encrypted backup first.

## First install at the clinic

1. Download `Clinic-Desk-Setup-<version>.exe` from the releases repository.
2. Run it. Windows will warn about an "unknown publisher" (the installer isn't code-signed):
   choose **More info → Run anyway**. This happens only once.
3. On first start the app shows the **recovery key**. Write it down twice; keep one copy away
   from the clinic. Without it, backups can't be opened on another PC.

## Building locally (testing only)

```bash
CLINIC_UPDATES_OWNER=example CLINIC_UPDATES_REPO=clinic-desk-releases \
  npx electron-builder --win --x64 --publish never
```

Builds `dist/Clinic-Desk-Setup-<version>.exe` on a Mac too.
