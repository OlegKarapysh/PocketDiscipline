# Tasks: Google Drive Backup

**Input**: Design artifacts in `specs/017-google-drive-backup/`.
**Prerequisites**: [plan.md](./plan.md), [spec.md](./spec.md), [research.md](./research.md), [data-model.md](./data-model.md), [contracts](./contracts/), [quickstart.md](./quickstart.md).
**Tests**: Required by the feature (plan "Delivery and Verification", quickstart §3). Unit tests use the real `DbService` on `fake-indexeddb` and stub only `globalThis.google` and `fetch`. E2E uses real browser IndexedDB with Google faked through `page.route`.
**Organization**: Setup → foundation → US1 (P1 back up) → US2 (P2 restore) → US3 (P3 disconnect) → polish.

## Format and execution rules

Every task has a sequential ID, a checkbox and an exact file path, plus a story label in story phases. [P] means the task may run in parallel once its listed prerequisites are done; it never permits two tasks editing the same file at once.

Write behaviour tests before the behaviour and watch them fail. Generate every new service and component with the Angular CLI through the `angular-cli` MCP server. Keep the spike page and any probe in the session scratchpad, never in the repository. Use synthetic data only. Do not commit automatically.

## Phase 1: Setup

**Goal**: Settle what Google's docs leave open and have a client ID before building on it.

- [X] T001 Run `npm ci`, connect the `angular-cli` MCP server, call `list_projects` and `get_best_practices` for `angular.json`, and read `docs/code_style.md`, `docs/design_system.md`, `docs/security.md` and the `pocketdiscipline-ui` skill (`.agents/skills/pocketdiscipline-ui/SKILL.md`).
- [X] T002 Ask the owner to create the OAuth Web client ID from the Google Cloud setup in specs/017-google-drive-backup/quickstart.md §2 and configure it via `.env.local` (locally) and the `GOOGLE_CLIENT_ID` GitHub Actions repository variable (for Pages). An agent does not create the project or accept Google's terms. Until it is configured, `GOOGLE_CLIENT_ID` falls back to `''` and only the faked tests run. `.github/workflows/validate.yml` fails a Pages deploy build if the variable is unset (plan "Merge gate").
- [ ] T003 Run the spike S1–S8 in specs/017-google-drive-backup/quickstart.md §1 from a scratchpad page served on `http://localhost:4200`, and record each result in specs/017-google-drive-backup/research.md under §1, §2, §3 and §10. Stop and settle the next step with the owner before T011 or T013 if S1 fails (the multipart fallback in specs/017-google-drive-backup/contracts/drive-files.md caps uploads at 5 MB; if the owner accepts it, switch that contract and add the limit to the spec's edge cases), if S2 fails (re-plan the upload), or if S3 fails (an aborted upload leaves a file; cleaning it up would delete files, which FR-013 forbids). If S4 fails, stop and re-plan US2 with the owner.

**Checkpoint**: Upload method, cross-device visibility and error values are confirmed; the client ID is configured in `.env.local` / GitHub Actions or left empty for faked runs.

## Phase 2: Foundational prerequisites

**Goal**: Constants, models, the device connection, online state, the Google seams and the e2e fake that every story uses.

- [X] T004 Create src/app/features/backup/constants/google-drive.const.ts with `GOOGLE_CLIENT_ID` (read from build-time `--define __GOOGLE_CLIENT_ID__`, falling back to `''` when undefined), `GIS_SCRIPT_URL`, `DRIVE_FILE_SCOPE`, the folder name, the `appProperties` keys (`pdBackup`, `pdBackupFolder`, `exportedAt`) and the storage key `pocket-discipline.drive-connection`. Export only names shared across files; values per specs/017-google-drive-backup/contracts/google-access.md and drive-files.md.
- [X] T005 [P] Create the models, one type per file: src/app/features/backup/models/drive-connection.model.ts, drive-backup-entry.model.ts, drive-error.model.ts (`DriveError extends Error` with `kind`) and drive-action-state.type.ts, per specs/017-google-drive-backup/data-model.md.
- [X] T006 [P] Write src/app/features/backup/services/online-status.service.spec.ts, then generate `OnlineStatusService` and implement src/app/features/backup/services/online-status.service.ts: an `online` signal from `navigator.onLine` and the window `online`/`offline` events (research §11).
- [X] T007 Write src/app/features/backup/services/drive-connection.service.spec.ts after T004/T005: absent key → `undefined`; a valid value is read on start-up; `save()` and `clear()` update the signal and storage; malformed JSON or a missing email is treated as absent and removed; nothing is written to Dexie (assert every table is unchanged).
- [X] T008 Generate `DriveConnectionService` and implement src/app/features/backup/services/drive-connection.service.ts after T007: a `connection` signal backed by `localStorage` (data-model "Device connection"). Inject `DOCUMENT` and read `defaultView.localStorage` so tests use jsdom's storage.
- [X] T009 Write src/app/features/backup/services/google-auth.service.spec.ts after T004/T005 with a fake `globalThis.google.accounts.oauth2` and a script-load stub: `load()` adds one async script and is idempotent; a failed load rejects with `offline` and allows a retry; `token()` reuses a valid token without a request, requests one when missing or expired (60 s margin), passes `prompt: ''` and `login_hint` when a hint is given, shares one in-flight request, and maps each GIS outcome per the table in specs/017-google-drive-backup/contracts/google-access.md (`popup_closed`→`cancelled`, `popup_failed_to_open`→`blocked`, response `error` or a scope not granted→`denied`, other→`failed`); `dropToken()` forgets it; `revoke()` reports `successful`. Assert the token never reaches `localStorage` or `sessionStorage`.
- [X] T010 Generate `GoogleAuthService` and implement src/app/features/backup/services/google-auth.service.ts after T009. Declare the minimal GIS types the service uses in a local `.type.ts` file in models/ rather than adding `@types` packages. Call `requestAccessToken` synchronously inside `token()`, before any `await`.
- [X] T011 [P] Create e2e/src/google-drive.fake.ts after T004: `installGoogleFake(page, options)` routes `https://accounts.google.com/gsi/client` to a fake GIS script, configurable per test (grant, `popup_closed`, `popup_failed_to_open` once, declined, unticked scope, revoke result), and routes `https://www.googleapis.com/**` to an in-memory Drive implementing `about`, folder find/create, the resumable start + `PUT` (or the multipart fallback from T003), list with `appProperties` and `trashed` filtering, `alt=media` download, injectable failures (`401`, `403 storageQuotaExceeded`, `5xx`, aborted `PUT`), and holding an upload `PUT` or an `alt=media` download until the test releases it. It records every request to a Google host, and exposes helpers to seed files, trash a folder, rename a file and read stored content. Also add `seedDriveConnection(page, email)` using `page.addInitScript` to set the storage key.
- [X] T012 Write src/app/features/backup/services/google-drive.service.spec.ts after T004/T005 with a stubbed `fetch`: every request carries the bearer token; `about()` maps the email and display name; `findFolder()` sends the tagged, non-trashed query and picks the oldest; `createFolder()` sends the tagged metadata with no parents; `upload()` starts a resumable session with name, `text/plain`, parent and `appProperties`, then `PUT`s the exact bytes and returns the id; `listBackups()` follows `nextPageToken`, maps entries (falling back to `createdTime` for an unparsable `exportedAt`) and sorts newest first; `download()` returns a `File` with the Drive name and `text/plain`. Error mapping per specs/017-google-drive-backup/contracts/drive-files.md: a rejected fetch→`offline`, `401`→`access`, quota→`full`, rate limits, `429` and `5xx`→`busy`, other→`failed`. No error message contains the token or a response body.
- [X] T013 Generate `GoogleDriveService` and implement src/app/features/backup/services/google-drive.service.ts after T012 and T003's upload decision. It takes the access token as a parameter and holds no state.
- [X] T014 [P] Add a case to src/app/features/backup/services/backup-export.service.spec.ts asserting that the file `createBackup()` returns has a `lastModified` equal to `Date.parse` of its envelope's `exportedAt`, and watch it fail. Then pass that same instant as `lastModified` when `createBackup()` builds the `File` in src/app/features/backup/services/backup-export.service.ts (data-model "Drive backup file"). The return type, its caller in backup-export-actions.ts and the spy in backup-card.spec.ts stay as they are.

**Checkpoint**: Google is reachable behind three tested services and a browser fake, and the backup file carries its export time; nothing is visible in the app yet.

## Phase 3: User Story 1 — Back Up to Google Drive (P1) 🎯 MVP

**Goal**: Connect once, then one tap stores the backup in the "PocketDiscipline Backups" folder and updates "Last backup".

**Independent Test**: With the fake, connect, back up, and compare the stored file with a local export of the same data; check "Last backup: today". Then run quickstart §5 steps 1–2 against a real test account.

### Tests first

- [X] T015 [P] [US1] Write the connect and back-up cases in src/app/features/backup/services/drive-backup.service.spec.ts, with fakes for `GoogleAuthService` and `GoogleDriveService` and the real `DbService`. `connect()` stores the connection only after a token and `about()` both succeed, and drops the token if `about()` fails. `backUp()` requests the token before it awaits anything (assert the token call happens synchronously), uploads exactly the file `createBackup()` returns, with `exportedAt` taken from its `lastModified` (equal to the envelope's), creates the folder only when none is found, and sets `users.lastExportedAt` only after the upload resolves. A failed upload leaves `lastExportedAt` unchanged. A `401` drops the token. Neither the stored connection nor the token appears in the backup file.
- [X] T016 [P] [US1] Write src/app/features/backup/components/drive-backup-actions/drive-backup-actions.spec.ts with a stubbed `DriveBackupService`: the not-connected note and "Connect Google Drive"; connected shows "Connected as {email}", "Back up to Drive" and "Disconnect" (the restore link arrives with US2 in T030); `connecting` and `working` show their status text and emit `busy`; `blocked` during connect or back-up shows "Continue with Google" and replays that action; `cancelled` shows nothing; every other kind shows its text from specs/017-google-drive-backup/contracts/drive-ui.md; offline disables the Drive buttons and shows the note; the `disabled` input disables everything; no toast after the component is destroyed.
- [X] T017 [P] [US1] Extend src/app/features/backup/components/backup-card/backup-card.spec.ts: while the Drive actions report busy, the export actions are disabled, and the reverse; "Last backup" updates after a Drive backup through the existing user stream.
- [X] T018 [US1] Write e2e/src/google-drive-backup.spec.ts after T011 with the US1 journeys from specs/017-google-drive-backup/quickstart.md §3: SC-003 (visit every route with no connection; zero Google requests); connect, reload, still connected, and no token request or Google window until a Drive tap (loading Google's script on render is allowed, per specs/017-google-drive-backup/contracts/google-access.md "Loading Google's script"); closing Google's window shows no error; popup blocked → "Continue with Google" → connected; back up → one file in the tagged folder, byte-identical to a local Download of the same data, and "Last backup: today" (tag `@smoke`); a second backup adds a second file and leaves the first unchanged; a trashed folder is recreated; aborted `PUT`, quota and `401` each show their message, leave "Last backup" unchanged and store no file; offline disables Drive while Export and Download still work.

### Implementation and integration

- [X] T019 [US1] Generate `DriveBackupService` and implement `connect()` and `backUp()` in src/app/features/backup/services/drive-backup.service.ts after T008, T010, T013, T014 and T015. Reuse `BackupExportService.createBackup()` and `recordExport()`, and take `exportedAt` from the file's `lastModified` (T014). Do not parse the file again.
- [X] T020 [US1] Generate the `DriveBackupActions` component (selector `app-drive-backup-actions`) and implement src/app/features/backup/components/drive-backup-actions/drive-backup-actions.ts, .html and .scss after T016 and T019. Follow specs/017-google-drive-backup/contracts/drive-ui.md: one `DriveActionState` signal, `disabled` input, `busy` output, `load()` on render when connected, tap handlers that call the service before any `await`, and `SnackBarService` for toasts. Use tokens only, keep the touch-target height, and wrap a long email anywhere. Include the Disconnect button in the template but leave its handler for T033. Leave out the "Restore from Drive" link; T030 adds it with the list it leads to.
- [X] T021 [US1] Integrate the Drive actions into src/app/features/backup/components/backup-card/backup-card.ts and backup-card.html after T017 and T020: a "Google Drive" `title-small` subheading below `app-backup-export-actions`, and one card-level `busy` signal fed by both actions' `busy` outputs and passed to both as `[disabled]`. Update the card's note only if specs/017-google-drive-backup/contracts/drive-ui.md requires it.
- [X] T022 [US1] Make the T018 e2e journeys pass, fixing service or component behaviour rather than the tests. Confirm the `@smoke` journey also passes under `npm run e2e:smoke`.
- [X] T023 [US1] Register `settings: google drive connected`, `settings: google drive popup blocked`, `settings: google drive error` and `settings: google drive backing up` in `SCREENS` in e2e/src/layout-audit.spec.ts with the setups in specs/017-google-drive-backup/contracts/drive-ui.md, using `installGoogleFake` and `seedDriveConnection`. Run the audit at all widths without growing `KNOWN_GAPS`.

**Checkpoint**: Back up to Drive works end to end. Restoring already works by downloading the file from Drive and using "Import data".

## Phase 4: User Story 2 — Restore from Google Drive (P2)

**Goal**: The import page lists the app's Drive backups and hands the picked one to spec 015's review, unchanged.

**Independent Test**: Seed all tables, store a local export of them in the fake Drive as the app would (tagged, in the tagged folder), purge, open the import page, show the Drive backups, pick the newest, review and replace, then compare every table (only `lastExportedAt` may differ, per spec 015 FR-021).

### Tests first

- [X] T024 [P] [US2] Add `listBackups()` and `fetchBackup(entry)` cases to src/app/features/backup/services/drive-backup.service.spec.ts: the token is requested before any `await`; the list is the Drive service's sorted entries; the fetched `File` keeps the Drive name; a `404` maps to the "no longer in Drive" error; nothing is written to Dexie.
- [X] T025 [P] [US2] Write src/app/features/backup/components/drive-backup-list/drive-backup-list.spec.ts: hidden without a connection; `idle` shows the account text and "Show Drive backups"; the list stays `undefined` (no empty state) until the response, which the spec holds back with a `Subject` or deferred promise; entries render newest first with date and wrapping name; the empty state text appears for a real empty answer; picking emits `picked` with the `File` and `busy` while fetching; rows are disabled by the `disabled` input and while fetching; offline disables the button; the `404` message reloads the list.
- [X] T026 [P] [US2] Extend src/app/features/backup/pages/data-import-page/data-import-page.spec.ts: a `File` from `picked` runs the same checking and review as the picker, shows its name, and is superseded by a later pick or picker selection through the generation guard; the page's `busy()` includes the list's `busy`; the picker path is unchanged.
- [X] T027 [US2] Add the US2 journeys to e2e/src/google-drive-backup.spec.ts after T018: the full round trip above, compared with `readStores` from e2e/src/indexed-db.ts; an empty Drive shows the empty state; a renamed file is still listed and a trashed one is not; a file the fake marks as not created by the app is not listed; restoring leaves the stored connection unchanged; an encrypted backup in Drive gets spec 015's encrypted refusal.

### Implementation and integration

- [X] T028 [US2] Implement `listBackups()` and `fetchBackup(entry)` in src/app/features/backup/services/drive-backup.service.ts after T019 and T024.
- [X] T029 [US2] Generate the `DriveBackupList` component (selector `app-drive-backup-list`) and implement src/app/features/backup/components/drive-backup-list/drive-backup-list.ts, .html and .scss after T025 and T028, following the import-page section of specs/017-google-drive-backup/contracts/drive-ui.md. Reuse `SectionCard`, `EmptyState` and `DatePipe`, and use real `<button>` rows with the date as the accessible name.
- [X] T030 [US2] Integrate the list into src/app/features/backup/pages/data-import-page/data-import-page.ts and data-import-page.html after T026 and T029. Split `selectFile(input)` into a picker wrapper and a `selectFile(file)` used by both sources, place the card after "Choose a backup", and fold the list's `busy` into `busy()`. Spec 015's checking, review, safety export and replacement stay untouched. Also add the "Restore from Drive" link to src/app/features/backup/components/drive-backup-actions/drive-backup-actions.html per the "Connected" table in specs/017-google-drive-backup/contracts/drive-ui.md, with a case in drive-backup-actions.spec.ts that it links to `/settings/data-import`.
- [X] T031 [US2] Make the T027 journeys pass, and register `data import: drive backups listed` and `data import: drive backup downloading` in `SCREENS` and `data import: no drive backups` in `EMPTY_SCREENS` in e2e/src/layout-audit.spec.ts with the setups in specs/017-google-drive-backup/contracts/drive-ui.md.

**Checkpoint**: A new device can restore straight from Drive through spec 015's review.

## Phase 5: User Story 3 — Disconnect Google Drive (P3)

**Goal**: Disconnect forgets the account on this device and asks Google to revoke the grant, telling the user how to remove it themselves when Google cannot confirm; Drive files stay.

**Independent Test**: Connect, back up, disconnect. Settings offers "Connect Google Drive", the fake saw a revoke with the token, and the stored file is still in the fake Drive.

- [X] T032 [P] [US3] Add `disconnect()` cases to src/app/features/backup/services/drive-backup.service.spec.ts per specs/017-google-drive-backup/contracts/google-access.md "Revoking": revokes with a held token or a fresh one from the tap; on `cancelled`, `blocked` or `denied` it still clears the connection and reports `revoked: false`, without waiting for a "Continue with Google" tap; `done({ successful: false })` reports `revoked: false`; the token is dropped either way; no Drive request deletes or trashes anything.
- [X] T033 [US3] Implement `disconnect()` in src/app/features/backup/services/drive-backup.service.ts and the Disconnect handler, "Disconnecting…" state and both toasts in src/app/features/backup/components/drive-backup-actions/drive-backup-actions.ts and .html after T032, extending drive-backup-actions.spec.ts for the two toasts.
- [X] T034 [US3] Add the US3 journeys to e2e/src/google-drive-backup.spec.ts: disconnect, then "Connect Google Drive" is shown, the fake recorded a revoke with the current token, and the fake Drive still holds the backup; a revoke failure shows the not-revoked toast and still disconnects; access removed on Google's side (`401`) → "Google needs you to confirm access again", and the next tap shows consent and reconnects (FR-017).

**Checkpoint**: All three stories work; the export and import journeys of specs 014 and 015 behave as before.

## Phase 6: Polish and cross-cutting verification

- [X] T035 [P] Add a "Browser storage outside the database" note to docs/schema.md naming `pocket-discipline.drive-connection`, stating that it is a device setting that backups do not carry, restores do not change and a purge does not clear. Point the "What is backed up" assumption in specs/014-data-export/spec.md to that note.
- [X] T036 [P] Add a "Google Drive" section to docs/security.md: personal data leaves the device only after the user connects and taps; only `drive.file` is requested; the token stays in memory; the client ID is injected at build time (`.env.local` / GitHub Actions repository variable, failing Pages deploys if unset) and remains a public identifier in the built bundle; uploads are plain until spec 016; and the CSP allowances from specs/017-google-drive-backup/research.md §14 apply if a CSP is added.
- [X] T037 Mutation-check the new tests as `docs/code_style.md` "A test must be able to fail" requires. Temporarily (a) record `lastExportedAt` before the upload resolves, (b) load the GIS script at start-up, (c) list backups by folder instead of by tag, (d) write the token to `localStorage`. Confirm a unit or e2e test fails for each, then revert.
- [X] T038 Run `LAYOUT_AUDIT_SCREENSHOTS=1 npx playwright test layout-audit` and inspect the seven Drive entries at 360px and 1280px, light and dark: the long email and file names wrap, buttons keep their touch size, and nothing is clipped vertically. Fix only through tokens and shared components.
- [X] T039 Run the gates and fix every failure at its cause: `npm run lint` (no suppression directives; `check-ui` baseline not grown), `npm run typecheck`, `npm test -- --watch=false`, the full `npm run e2e`, then `npm run e2e:smoke`.
- [ ] T040 With the real client ID configured in `.env.local` / GitHub Actions (T002), run specs/017-google-drive-backup/quickstart.md §5 against the test account with synthetic data, including the second device and the SC-001 timing, and record the results in quickstart.md. If the client ID is still missing, leave this task open and say so in the handoff.
- [X] T041 Wire build-time injection of `GOOGLE_CLIENT_ID` with zero new packages: create `scripts/ng-with-env.mjs` (reads `process.env.GOOGLE_CLIENT_ID` or `.env.local` and passes `--define __GOOGLE_CLIENT_ID__=...` to Angular CLI), wire `start`, `build`, `build:pages` and `watch` in `package.json`, update `src/app/features/backup/constants/google-drive.const.ts` to read `__GOOGLE_CLIENT_ID__` with `''` fallback, update `.github/workflows/validate.yml` to inject `vars.GOOGLE_CLIENT_ID` and fail when `upload-pages-artifact` is `true` and unset, and update `docs/security.md`. Verify injected build output, `npm run lint`, `npm run typecheck`, unit tests, and E2E.

**Checkpoint**: All gates pass; the deploy workflow enforces `GOOGLE_CLIENT_ID`; the real-account check is recorded or explicitly open. While T040 is open, the feature is not merged or deployed (plan "Merge gate").

## Dependencies and execution order

- **Phase 1** first. T003 can change the upload method that T011 and T013 implement.
- **Phase 2** blocks every story: T004/T005 → T006–T010 and T011–T013. T007→T008, T009→T010 and T012→T013 are each test-then-implement pairs. T014 touches only the export service and its spec, and can run at any point in Phase 2.
- **US1** depends on Phase 2. Its `connect()` is also what US2 and US3 need to be usable, so T019 precedes T028 and T033.
- **US2** depends on Phase 2, T019 and T020. Its list and page work do not need US1's card integration: its e2e seeds the connection and the backup files in the fake Drive directly rather than backing up through the UI. T030 adds the restore link to `DriveBackupActions`, so it follows T020.
- **US3** depends on T019 and T020, because the Disconnect handler lives in `DriveBackupActions`.
- **Shared files**: drive-backup.service.ts (T019 → T028 → T033) and its spec (T015 → T024 → T032), e2e/src/google-drive-backup.spec.ts (T018 → T027 → T034), e2e/src/layout-audit.spec.ts (T023 → T031) and drive-backup-actions.html and its spec (T020 → T030 → T033) are edited in that order, never at the same time.
- **Phase 6** follows all stories; T035 and T036 can start any time after Phase 2.

## Parallel execution examples

- **Foundation**: after T004, T005 (models), T006 (online status) and T011 (e2e fake) touch different files. T007, T009 and T012 are three separate spec files and can be written together once T005 is done. T014 needs nothing else in the phase.
- **US1**: T015 (service spec), T016 (actions spec) and T017 (card spec) are separate files. T018 runs alongside them once T011 is done.
- **US2**: T024, T025 and T026 are separate spec files. T029 (list component) can proceed while T030's page split is prepared, but T030 needs T029's outputs.
- **Polish**: T035 and T036 are independent documentation edits.

## Implementation strategy and scope

**MVP = Setup + Foundation + US1.** It ships value alone: one-tap backups into a visible Drive folder, and restore through the existing "Import data" after downloading the file from Drive. US2 removes those manual steps, and US3 gives the user control of the grant. Ship US3 before opening the app to anyone beyond the owner's test account.

Deliver in increments: spike and seams; back up; restore; disconnect; verification. Reuse `createBackup()`, `recordExport()`, `prepare(file)`, the shared components and `SnackBarService` before adding anything. No commit or push is authorised by this checklist.

## Requirement coverage

| Specification requirements                                          | Tasks                                   |
| ------------------------------------------------------------------- | --------------------------------------- |
| FR-001–006: connect, scope, no early contact, decline, connection, token | T004–T011, T015, T016, T018–T022       |
| FR-007–013: back up, folder, manual only, plain, progress, success boundary, no overwrite | T003, T012–T023                  |
| FR-014–015: restore list and spec 015 hand-off                      | T024–T031                               |
| FR-016–017: disconnect, access removed                              | T009, T032–T034                         |
| FR-018–019: offline, plain-word errors without content              | T006, T012, T016, T018, T020            |
| FR-020 and AC-001–005: audit, slice, no packages, style, design, security | T001, T004–T013, T020–T023, T029–T031, T035–T039, T041 |
| SC-001 timing                                                       | T003 (S8), T040                         |
| SC-002 round trip                                                   | T027, T031                              |
| SC-003 no Google contact                                            | T009, T018, T037                        |
| SC-004 failures leave no backup                                     | T015, T018, T022                        |
| SC-005 narrow access                                                | T009, T040                              |
| SC-006 layout                                                       | T023, T031, T038                        |

**Task totals**: 41. Setup 3; foundation 11; US1 9; US2 8; US3 3; polish 7.