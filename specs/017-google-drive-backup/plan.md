# Implementation Plan: Google Drive Backup

**Branch**: `017-google-drive-backup` | **Date**: 2026-12-16 | **Spec**: [spec.md](./spec.md)

**Input**: `specs/017-google-drive-backup/spec.md`

## Summary

Add Google Drive as a destination and a source for spec 014's backup file, from the browser alone. The user
connects once with Google Identity Services' token model, asking only for the `drive.file` scope. "Back up to
Drive" builds the file with the existing `BackupExportService.createBackup()` and uploads it with Drive's
resumable upload into a "PocketDiscipline Backups" folder in My Drive. It tags each file with private
`appProperties` and records the backup with the existing `recordExport()`. "Restore from Drive" lists the tagged
files on the import page. Picking one downloads it and passes it to spec 015's `prepare(file)`, so review,
safety export and atomic replacement are unchanged. "Disconnect" forgets the account and asks Google to revoke
the grant; if Google cannot confirm it, the user is told how to remove the access themselves.

Google's script loads only after the user opts in. The access token lives in memory only. The device's
connection lives in `localStorage`, outside the database, so backups never carry it and restores never change it.

## Technical Context

**Language/Version**: TypeScript ~6.0.2; Angular ^22.2.1. Use the verified defaults and conventions in
`docs/code_style.md`.

**Primary Dependencies**: Existing Angular Material ^22.2.1, RxJS ~7.8.0, Dexie ^4.4.5 (through the existing
backup services only). Google Identity Services, loaded at runtime from `https://accounts.google.com/gsi/client`,
as Google requires; it is not an npm package and is not bundled. Drive REST API v3 through `fetch`. No new
packages.

**Storage**: No database change: schema 11 and its eleven tables stay as they are. One new `localStorage` key,
`pocket-discipline.drive-connection`, holds the device's connection ([data-model.md](./data-model.md)). The
access token is held in memory only. Backups are stored in the user's Google Drive.

**Testing**: Vitest (jsdom) with real `DbService` on `fake-indexeddb`; `globalThis.google` and `fetch` are
stubbed as external systems. Playwright with a fake GIS script and a fake Drive served through `page.route`, plus
the layout audit. One manual check against a real Google test account.

**Target Platform**: The offline-first PWA on phone and desktop browsers, 360–1920px, light and dark. Drive
features need a network; everything else stays offline-capable.

**Project Type**: Existing Angular SPA; extend the backup vertical slice.

**Performance Goals**: SC-001: one tap (two with a Google confirmation) and at most 15 s for spec 014's
synthetic five-year workload at 10 Mbit/s upload, from tap to confirmation. Show progress from the tap.

**Constraints**: No backend, so no refresh tokens and every Drive call starts from a user tap. No request to
Google before the user chooses Connect (FR-003, SC-003). Only `drive.file`. Never delete or overwrite Drive
files. Never put the token or the connection into Dexie, backups or logs. The backup format is unchanged.

**Scale/Scope**: Five new services, two new components, models and one constants file in `features/backup/`.
Small edits to `BackupCard`, `DataImportPage`, `BackupExportService.createBackup()` (the file's `lastModified`
carries the envelope's `exportedAt`), `scripts/ng-with-env.mjs`, `package.json`, `.github/workflows/validate.yml`,
`docs/schema.md`, `docs/security.md` and spec 014's assumption text. One e2e fake, one e2e spec and new layout-audit entries.

## Constitution Check

Gates checked before research and again after design:

- [x] **Vertical slice**: every new file is in `src/app/features/backup/`. Google access, Drive calls, the
      connection and online state have no other consumer, so none moves to `core/` or `shared/`.
- [x] **Minimal dependencies**: no npm package. GIS is loaded from Google at runtime because Google forbids
      bundling it; `gapi` is rejected (research §1).
- [x] **Code style**: `@Service()` singletons generated with the Angular CLI, `inject()`, signals for state,
      separate template and style files, constants only where shared, `takeUntilDestroyed`/`toSignal` for
      streams. Unit tests on the real database; only Google and the network are stubbed.
- [x] **SOLID**: token handling (`GoogleAuthService`), REST calls (`GoogleDriveService`), the device setting
      (`DriveConnectionService`), the backup/restore orchestration (`DriveBackupService`) and online state
      (`OnlineStatusService`) each have one reason to change. UI components depend on the orchestration service,
      not on `fetch` or `google.*`.
- [x] **Design system**: reuse `SectionCard`, `EmptyState`, `SnackBarService`, `ConfirmService` and Material
      buttons and spinners; tokens only; every new state registered in the layout audit; `check-ui` baseline
      not grown.

Post-design result: all five gates pass. No complexity exception.

## Project Structure

### Documentation (this feature)

```text
specs/017-google-drive-backup/
  spec.md
  plan.md
  research.md
  data-model.md
  quickstart.md
  contracts/
    google-access.md       # Script loading, token requests, user-tap rule, revoke, errors
    drive-files.md         # Folder, file metadata, queries, upload/download requests
    drive-ui.md            # Settings and import-page states, labels, messages, audit entries
  checklists/requirements.md
  tasks.md                 # /speckit-tasks
```

### Source Code (repository root)

```text
src/app/features/backup/
  constants/
    google-drive.const.ts                 # build-time injected client ID (--define fallback ''), scope, folder name, appProperties keys, storage key
  models/
    drive-connection.model.ts             # { email, displayName, connectedAt }
    drive-backup-entry.model.ts           # { id, name, exportedAt, size }
    drive-error.model.ts                  # DriveError with a kind ('offline' | 'access' | 'full' | ...)
    drive-action-state.type.ts            # 'idle' | 'connecting' | 'needs-tap' | 'working'
  services/
    google-auth.service.ts                (+ spec)  # loads GIS, requests/renews/revokes tokens, memory-only token
    google-drive.service.ts               (+ spec)  # about, folder find/create, resumable upload, list, download
    drive-connection.service.ts           (+ spec)  # localStorage-backed connection signal
    drive-backup.service.ts               (+ spec)  # connect, backUp, listBackups, fetchBackup, disconnect
    online-status.service.ts              (+ spec)  # navigator.onLine as a signal
    backup-export.service.ts                        # reuse recordExport(); createBackup() sets lastModified = exportedAt
    backup-import.service.ts                        # reuse prepare(file)
  components/
    backup-card/                                    # hosts the Drive actions; shares busy with export actions
    drive-backup-actions/   (.ts/.html/.scss/.spec.ts)  # connect / back up / restore link / disconnect
    drive-backup-list/      (.ts/.html/.scss/.spec.ts)  # restore list on the import page, emits a File
  pages/data-import-page/                           # adds the Drive list card; selectFile(input) → selectFile(file)
.github/workflows/
  validate.yml                                      # injects vars.GOOGLE_CLIENT_ID; fails deploy builds when unset
scripts/
  ng-with-env.mjs                                   # loads GOOGLE_CLIENT_ID (env or .env.local) and passes --define to ng
docs/
  schema.md                                         # "Browser storage outside the database" note
  security.md                                       # Google Drive: consent, scope, token, build-time client ID, CSP note
specs/014-data-export/spec.md                       # assumption points to the new note
e2e/src/
  google-drive.fake.ts                              # fake GIS script + in-memory Drive via page.route
  google-drive-backup.spec.ts                       # connect, back up, restore, disconnect, errors, SC-003
  layout-audit.spec.ts                              # Drive states on Settings and the import page
```

**Structure Decision**: Keep everything in the backup slice, beside the export and import it extends. The two
Google-facing services are separate because they change for different reasons: Google's sign-in library versus
Drive's REST API. `DriveBackupService` is the only one the components use. Restore reuses `DataImportPage` and
`BackupImportService.prepare()` instead of a new route, so spec 015's flow stays the single restore path.

## Phase 0: Research

See [research.md](./research.md). It resolves: token model vs code + PKCE without a backend (§1), the
`drive.file` scope and getting the email without identity scopes (§2), resumable vs multipart upload (§3),
finding the folder and files by private `appProperties` (§4–5), the user-tap rule for popups and when the
script loads (§6), token and connection storage (§7–8), revocation (§9), error mapping (§10), online state
(§11), test seams (§12), Google Cloud setup and the GitHub Pages origin (§13), CSP and the service worker (§14),
and sizing (§15).

Three facts Google's pages leave open are settled by a spike before other work
([quickstart.md](./quickstart.md) §1): the resumable `Location` header is readable from the browser; a file is
visible to the same client on another device; and the exact quota and declined-consent error values.

## Phase 1: Design

- [data-model.md](./data-model.md): the device connection, the in-memory token, the Drive file and folder
  metadata, the restore-list entry, Drive errors and the action state machine.
- [contracts/google-access.md](./contracts/google-access.md): when the script loads, how tokens are requested
  and renewed from a tap, scope checks, revoke, and how each GIS outcome maps to the UI.
- [contracts/drive-files.md](./contracts/drive-files.md): the folder and file metadata, the exact requests and
  queries, and what other readers (the user, another device) can rely on.
- [contracts/drive-ui.md](./contracts/drive-ui.md): Settings and import-page controls, labels, messages,
  disabled rules and layout-audit entries.
- [quickstart.md](./quickstart.md): the spike, Google Cloud setup, and validation journeys.

Documentation changes ship with the code: `docs/schema.md` names the `localStorage` key and states it is not
part of backups; `docs/security.md` gains a "Google Drive" section (opt-in only, `drive.file` only, token in
memory, build-time client ID injection via `.env.local` and GitHub Actions variable, CSP allowances if a CSP is
added); spec 014's "nothing is kept in other browser storage" assumption points to that note.

## Delivery and Verification

1. **Spike** (quickstart §1) against a real test account. If the `Location` header is not readable, or an
   aborted upload leaves a file, stop and settle the change with the owner before building on it: the multipart
   fallback caps uploads at 5 MB, and a cleanup would delete files, which FR-013 forbids.
2. **Story 1 (P1)**: connect and back up, with the e2e fake, unit tests and audit entries. This is a usable
   increment on its own: restore still works by downloading from Drive and using "Import data".
3. **Story 2 (P2)**: the Drive list on the import page, feeding spec 015, and the "Restore from Drive" link in
   Settings that leads to it.
4. **Story 3 (P3)**: disconnect and revoke.
5. **Docs** as listed in Phase 1.

Completion gates: `npm run lint`, `npm run typecheck`, `npm test -- --watch=false`, the full `npm run e2e`
(layout audit included), and `npm run e2e:smoke` for the `@smoke`-tagged Drive happy path. Also inspect 360px
and 1280px screenshots in light and dark, and run the manual real-account check (quickstart §5). These are
implementation gates; this planning task has run none of them.

**Merge gate**: every automated test runs against the fake with the `''` fallback, so CI passes with zero local
or repository config. Production deploys are automatically guarded by `.github/workflows/validate.yml`, which
fails the build when `upload-pages-artifact` is `true` and the `GOOGLE_CLIENT_ID` repository variable is unset.
The feature is not merged or deployed before the repository variable is configured and the real-account check
(quickstart §5) has run with the real ID.