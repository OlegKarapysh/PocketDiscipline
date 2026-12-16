# Quickstart: Google Drive Backup

How to set up Google, settle the open facts, and prove the feature works. Requests and messages are defined in
the [contracts](./contracts/); they are referenced here, not repeated.

## 0. Prerequisites

- Node and the repo's dependencies (`npm ci`).
- A Google account you own, used only as a test account. Use synthetic data only (`docs/security.md`): never
  upload a real backup while testing.
- The Google Cloud setup in §2 for anything that talks to real Google (§1 and §5). Automated tests need none of
  it.

## 1. Spike (before any other task)

A throwaway page in the session scratchpad, served from `http://localhost:4200` so its origin is authorised, not
committed. With a real token for `drive.file`:

| #   | Check                                                                                                  | Pass                                                    | If it fails                                                       |
| --- | ------------------------------------------------------------------------------------------------------ | ------------------------------------------------------- | ----------------------------------------------------------------- |
| S1  | Start a resumable upload; read `response.headers.get('Location')`                                      | non-null session URI                                    | Stop and ask the owner: the multipart fallback in [drive-files.md](./contracts/drive-files.md) caps uploads at 5 MB |
| S2  | `PUT` a 12 MiB synthetic backup to it; `files.get` the result                                          | file exists, size matches, `appProperties` present      | Stop and re-plan the upload                                       |
| S3  | Abort a `PUT` half-way (`AbortController`); list files                                                 | no file from the aborted session                        | Stop and re-plan with the owner: a cleanup would delete files, which FR-013 forbids |
| S4  | On a second browser profile or phone, same account and client ID: list by `appProperties`, download one | the first device's file is listed and downloads         | Story 2 needs re-planning; Story 1 still ships                    |
| S5  | Decline consent; untick the Drive box on the consent screen                                            | record the token response's `error` and `scope` values  | Adjust the mapping in [google-access.md](./contracts/google-access.md) |
| S6  | Call `requestAccessToken({ prompt: '' })` with a valid grant, from a tap                               | note whether a window flashes                           | Informational only                                                |
| S7  | Fill the test account past its quota, or read Drive's error guide for upload-quota errors              | the `reason` string for a full Drive                    | Keep `failed` as the fallback                                     |
| S8  | Measure spec 014's 29,533-row workload file size; time S2 for it at a throttled 10 Mbit/s upload       | size and time recorded                                  | Revisit SC-001 with the user                                      |

Record the results in `research.md` under the matching section, then delete the scratch page.

## 2. Google Cloud setup (the owner does this)

These steps create a project and accept Google's terms, so the owner does them, not an agent.

1. In Google Cloud Console, create a project, for example "PocketDiscipline".
2. Enable the **Google Drive API**.
3. Configure the **OAuth consent screen** (Google Auth Platform): app name "PocketDiscipline", support email,
   audience **External**, publishing status **Testing**, and add your account under test users. Add the scope
   `.../auth/drive.file`.
4. Create an **OAuth client ID** of type **Web application**. Authorised JavaScript origins:
   `https://olegkarapysh.github.io` and `http://localhost:4200`. No redirect URIs.
5. Configure `GOOGLE_CLIENT_ID` without committing it to git:
   - **Local development**: create `.env.local` in the repository root (already ignored by `.env*` in `.gitignore`)
     with:
     ```dotenv
     GOOGLE_CLIENT_ID=<your-client-id>.apps.googleusercontent.com
     ```
     `npm start`, `npm run build`, `npm run watch`, and `npm run build:pages` read it through
     `scripts/ng-with-env.mjs` and pass `--define __GOOGLE_CLIENT_ID__=...` to Angular CLI. An explicit
     `GOOGLE_CLIENT_ID` environment variable takes precedence over `.env.local`.
   - **Production (GitHub Pages)**: in GitHub **Settings → Secrets and variables → Actions → Variables**, add a
     repository variable named `GOOGLE_CLIENT_ID` with that same client ID. `.github/workflows/validate.yml`
     injects it during `npm run build:pages` and fails the deploy build (`upload-pages-artifact: true`) if it is
     unset.

   The client ID still ships in the compiled browser bundle as a public identifier (not a secret), while keeping
   it out of source control and enforcing the deploy gate automatically.

A linked worktree serves on another port (`e2e/ports.ts`). Add that origin only if you test against real Google
from it; the automated tests use the fake and need no origin.

## 3. Automated checks

```powershell
npm run lint
```

```powershell
npm run typecheck
```

```powershell
npm test -- --watch=false
```

```powershell
npx playwright test google-drive-backup
```

```powershell
npx playwright test layout-audit
```

`e2e/src/google-drive.fake.ts` installs the fake GIS script and the in-memory Drive with `page.route`. Expected
e2e journeys:

| Journey                                                                                     | Proves                       |
| ------------------------------------------------------------------------------------------- | ---------------------------- |
| Visit every route with no connection stored; the fake records zero Google requests          | FR-003, SC-003               |
| Connect → "Connected as …" → reload → still connected, no popup until a Drive action         | FR-005, FR-006               |
| Close Google's window during connect → no error, still "Connect Google Drive"               | FR-004                       |
| Popup blocked on first connect → "Continue with Google" → connected                         | research §6                  |
| Back up → fake Drive holds one file in the tagged folder, identical to a local export; "Last backup: today" (`@smoke`) | FR-007, FR-011               |
| Back up twice → two files, first unchanged                                                  | FR-013                       |
| Upload fails (`PUT` aborted, `403 storageQuotaExceeded`, `401`) → message per [drive-ui.md](./contracts/drive-ui.md), "Last backup" unchanged, no file | FR-012, FR-017, FR-019, SC-004 |
| Fake folder trashed → next backup creates a new tagged folder                               | edge case "user tidies"      |
| Offline (`context.setOffline(true)`) → Drive buttons disabled with the note; Export and Download work | FR-018              |
| Seed all tables → back up → purge → import page → Show Drive backups → pick → review → replace → tables match, only `lastExportedAt` differs | Story 2, SC-002 |
| Drive list empty → empty state; a renamed file is still listed; a trashed one is not        | FR-014, edge cases           |
| Restore does not change the stored connection; a backup file contains no connection or token | FR-005, FR-006              |
| Disconnect → revoke called with the token → "Connect Google Drive"; fake Drive files remain | FR-016                       |

Before finishing, run the whole suite: `npm run verify`, then `npm run e2e:smoke`.

## 4. Screens to inspect

```powershell
$env:LAYOUT_AUDIT_SCREENSHOTS = '1'; npx playwright test layout-audit
```

Open `test-results/layout-audit/360/` and `test-results/layout-audit/1280/` for the Drive entries listed in
[drive-ui.md](./contracts/drive-ui.md), in light and dark. Check that the long email wraps, the list's file names
wrap, buttons keep their touch size, and nothing is clipped vertically.

## 5. Manual check against real Google

On the deployed app (with the `GOOGLE_CLIENT_ID` GitHub Actions repository variable configured) or `npm start` at
`http://localhost:4200` (with `GOOGLE_CLIENT_ID=...` in `.env.local`), using the test account and synthetic data:

1. Settings → "Connect Google Drive" → the consent screen names only access to files the app creates (SC-005).
2. "Back up to Drive" → the "PocketDiscipline Backups" folder appears in My Drive with the file; open it in Drive
   and see the plain JSON.
3. On a phone signed in to the same account: Settings → Connect → "Restore from Drive" → "Show Drive backups" →
   the desktop's backup is listed → restore it through the review (Story 2).
4. Rename the file in Drive → still listed. Trash it → gone from the list.
5. Disconnect → the app disappears from the Google Account's third-party connections; the files stay in Drive.
6. Time step 2 for SC-001 and note the payload size.