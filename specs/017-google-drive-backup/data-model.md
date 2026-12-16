# Data Model: Google Drive Backup

No database change. Schema 11 and its eleven tables are untouched, and the backup file is spec 014's, byte for
byte. What follows lives either on the device outside Dexie, in memory, or in the user's Drive.

## Device connection (`localStorage`)

Key `pocket-discipline.drive-connection`, a JSON object. Absent means "not connected".

| Field         | Type   | Rule                                                                                 |
| ------------- | ------ | ------------------------------------------------------------------------------------ |
| `email`       | string | From Drive `about.get` `user.emailAddress`. Shown in Settings; used as `login_hint`. |
| `displayName` | string | From `user.displayName`; may be empty. Display only.                                 |
| `connectedAt` | number | Epoch milliseconds when the connect finished. Not shown; for diagnostics.            |

- Written only after a token was granted with the `drive.file` scope **and** `about.get` succeeded.
- Removed on Disconnect, whether or not revocation succeeded.
- A value that does not parse, or lacks a non-empty `email`, is treated as absent and removed.
- Never written to Dexie, never in a backup file, never changed by spec 015's restore or by a purge. Purging app
  data does not disconnect Drive; the user disconnects explicitly.

## Access token (memory only)

Private to `GoogleAuthService`.

| Field         | Type   | Rule                                                   |
| ------------- | ------ | ------------------------------------------------------ |
| `accessToken` | string | From the GIS token response. Never logged or stored.   |
| `expiresAt`   | number | `Date.now() + (expires_in − 60) × 1000`.               |

Valid while `Date.now() < expiresAt`. Dropped on a `401`, on Disconnect, and on reload.

## Drive folder

One folder per Google account, shared by all of the user's devices.

| Drive field     | Value                                                |
| --------------- | ---------------------------------------------------- |
| `name`          | `PocketDiscipline Backups` (the user may rename it)  |
| `mimeType`      | `application/vnd.google-apps.folder`                 |
| `parents`       | omitted at creation → top of My Drive                |
| `appProperties` | `{ "pdBackupFolder": "1" }`                          |

Found by its tag, not its name. Several matches (a creation race between devices): use the oldest `createdTime`.
None (never created, or trashed): create a new one.

## Drive backup file

| Drive field     | Value                                                                                   |
| --------------- | --------------------------------------------------------------------------------------- |
| `name`          | spec 014's file name, `pocket-discipline-YYYY-MM-DD-HHmm.txt`                           |
| `mimeType`      | `text/plain`                                                                            |
| `parents`       | `[folderId]`                                                                            |
| `appProperties` | `{ "pdBackup": "1", "exportedAt": "<envelope.exportedAt>" }`                            |
| content         | the exact bytes `createBackup()` produced                                               |

- Created once, never updated, never deleted by the app (FR-013).
- `appProperties` are private to this app's Cloud project: the user does not see them, and other apps cannot
  read them.
- `exportedAt` is the envelope's ISO 8601 UTC string. It is the only copy of the header kept in metadata. The
  envelope inside the file remains the authority, and spec 015 validates it on restore.
- `createBackup()` returns only the `File`, so it also sets the file's `lastModified` to the instant it wrote
  into the envelope. `new Date(file.lastModified).toISOString()` is then exactly `envelope.exportedAt`, and the
  upload reads it from there instead of parsing the file again.

## Restore-list entry (`DriveBackupEntry`)

Built from one `files.list` result.

| Field        | Type          | Source                                                                       |
| ------------ | ------------- | ---------------------------------------------------------------------------- |
| `id`         | string        | Drive file `id`                                                              |
| `name`       | string        | Drive `name` (may have been renamed by the user)                             |
| `exportedAt` | string        | `appProperties.exportedAt` if it parses as a date, else `createdTime`        |
| `size`       | number        | Drive `size` (bytes), parsed from its string form                            |

Sorted newest first by `exportedAt`. Picking one downloads its content into a `File` named `name` with type
`text/plain`, which goes to `BackupImportService.prepare(file)` unchanged.

## Drive error (`DriveError`)

An `Error` subclass with a `kind`, mapped from GIS and HTTP outcomes in
[contracts/google-access.md](./contracts/google-access.md) and [contracts/drive-files.md](./contracts/drive-files.md).

| `kind`      | Cause                                                       | Offers Download |
| ----------- | ----------------------------------------------------------- | --------------- |
| `cancelled` | User closed Google's window                                 | no (silent)     |
| `blocked`   | Popup could not open                                        | no ("Continue") |
| `denied`    | Consent declined or the Drive permission unticked           | no              |
| `offline`   | `navigator.onLine` false, or `fetch` rejected               | yes             |
| `access`    | HTTP 401: token expired or access removed on Google's side  | no              |
| `full`      | Drive storage quota exceeded                                | yes             |
| `busy`      | Rate limit, 429 or 5xx                                      | yes             |
| `too-large` | Backup exceeds spec 015's 50 MiB limit                      | yes             |
| `failed`    | Anything else                                               | yes             |

`DriveError` carries `kind` and an optional HTTP `status`; each UI component maps `kind` to context-appropriate
user-facing copy from [contracts/drive-ui.md](./contracts/drive-ui.md). `DriveError` never contains a token, a
response body or backup content.

## Action state (`DriveActionState`)

Held by `DriveBackupActions`, one signal:

```text
idle ──tap Connect──▶ connecting ──granted──▶ idle (connected)
                         │  ├─popup blocked──▶ needs-tap ──tap Continue──▶ connecting
                         │  └─closed/denied──▶ idle (not connected)
idle (connected) ──tap Back up──▶ working ──done or error──▶ idle
                                    └─popup blocked──▶ needs-tap ──tap Continue──▶ working
idle (connected) ──tap Disconnect──▶ working ──revoked or not──▶ idle (not connected)
```

- While `connecting` or `working`, every backup control in the card is disabled, the export actions included,
  through the card's shared busy signal (FR-010).
- `needs-tap` keeps the pending action (connect or back up) and replays it from the "Continue with Google" tap.
- Disconnect never waits in `needs-tap`. A blocked, closed or declined popup ends it without revoking, and the
  device is disconnected anyway (FR-016, [contracts/google-access.md](./contracts/google-access.md) "Revoking").
- Leaving the page while `working` lets the request finish in the service. "Last backup" is recorded only when
  Drive confirms the file (FR-011), and no toast is shown for a destroyed card.

`DriveBackupList` on the import page has its own `idle | loading | loaded | fetching | error` state. Its
`loaded` list stays `undefined` until the first response (the "Not loaded is not empty" rule), so the empty
state shows only for a real empty answer.

## Unchanged entities

- **Backup file** (spec 014): same envelope and content; Drive adds metadata around it, not inside it.
- **User profile**: `lastExportedAt` set by the existing `recordExport()` after Drive confirms an upload.
- **Validated restore snapshot** (spec 015): built from the downloaded `File` exactly as from a picked file.