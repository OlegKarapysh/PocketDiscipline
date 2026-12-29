# Contract: Drive Files

What the app stores in the user's Google Drive and the exact requests it makes. Owner: `GoogleDriveService`.
Every request carries `Authorization: Bearer <token>` from [google-access.md](./google-access.md). Facts and
sources: [research.md](../research.md) §2–§5 and §10.

## What the user and other devices can rely on

- A visible folder at the top of My Drive, named `PocketDiscipline Backups` at creation.
- One plain-text file per backup, named like `pocket-discipline-2026-12-16-1930.txt`, holding exactly what
  "Export data" would produce (spec 014's [backup-file contract](../../014-data-export/contracts/backup-file.md)).
  Encrypted when "Encrypt backups" (spec 016) is on, plain otherwise.
- The app never edits, overwrites, moves, trashes or deletes a file or the folder.
- The user may rename, move, download or delete anything. A renamed or moved backup is still listed for restore.
  A trashed one is not.
- Any device signed in to the same Google account with this app sees the same backups.
- A backup file the user adds by hand is invisible to the app (`drive.file`). The user imports it through
  "Restore a backup".

## Requests

Base: `https://www.googleapis.com`. Query values are URL-encoded; quotes inside `q` strings are escaped with a
backslash.

### Account — `about()`

```http
GET /drive/v3/about?fields=user(emailAddress,displayName)
```

Returns `{ email: user.emailAddress, displayName: user.displayName ?? '' }`. A missing `emailAddress` is a
`failed` error.

### Find the folder — `findFolder()`

```http
GET /drive/v3/files?q=<Q>&fields=files(id,createdTime)&orderBy=createdTime&pageSize=10&spaces=drive
Q = mimeType = 'application/vnd.google-apps.folder'
    and appProperties has { key='pdBackupFolder' and value='1' }
    and 'me' in owners
    and trashed = false
```

The first result is the folder (the oldest one if several exist). No result → create it.

### Create the folder — `createFolder()`

```http
POST /drive/v3/files?fields=id
Content-Type: application/json

{ "name": "PocketDiscipline Backups",
  "mimeType": "application/vnd.google-apps.folder",
  "appProperties": { "pdBackupFolder": "1" } }
```

### Upload a backup — `upload(file, exportedAt, folderId)`

Step 1, start a resumable session:

```http
POST /upload/drive/v3/files?uploadType=resumable&fields=id
Content-Type: application/json; charset=UTF-8
X-Upload-Content-Type: text/plain
X-Upload-Content-Length: <file.size>

{ "name": "<file.name>", "mimeType": "text/plain", "parents": ["<folderId>"],
  "appProperties": { "pdBackup": "1", "exportedAt": "<exportedAt>" } }
```

`200` with a `Location` header holding the session URI (validated to stay on `https://www.googleapis.com/upload/...` before sending the Bearer token and file bytes).

Step 2, send the whole file:

```http
PUT <session URI>
Content-Type: text/plain

<file bytes>
```

`200` or `201` with `{ id }` means stored, and is the only outcome that counts as a backup (FR-011). Any other
outcome, a rejected `fetch` or a missing `id` is a failure. Drive creates no file for an unfinished session
(FR-012), and the app does not resume a broken session; the user taps again.

_Fallback if the spike shows `Location` is unreadable, and only with the owner's agreement_:
`POST /upload/drive/v3/files?uploadType=multipart&fields=id` with a `multipart/related` body (JSON metadata part,
then the `text/plain` part) for files up to 5 MB, and a `DriveError('failed')` with the "too large for Drive"
message above that. A heavy history (spec 015's probe is 14.93 MiB) could then not be backed up to Drive at all,
so taking the fallback also adds that limit to the spec's edge cases.

### List backups — `listBackups()`

```http
GET /drive/v3/files?q=<Q>&fields=nextPageToken,files(id,name,size,createdTime,appProperties)
    &orderBy=createdTime desc&pageSize=100&spaces=drive[&pageToken=<token>]
Q = appProperties has { key='pdBackup' and value='1' } and trashed = false
```

Follow `nextPageToken` until it is absent. Map each file to a `DriveBackupEntry`
([data-model.md](../data-model.md)) and sort by `exportedAt`, newest first.

### Download a backup — `download(entry)`

```http
GET /drive/v3/files/<id>?alt=media
```

Response body is bounded to spec 015's 50 MiB limit (checking `entry.size`, `Content-Length`, and streamed bytes before building `new File(..., entry.name, { type: 'text/plain' })`, throwing `DriveError('too-large')` if exceeded). Spec 015's validation applies to the file unchanged. A `404` (deleted since listing) is a `failed` error with the "no longer in Drive" message, and the list reloads.

## Error mapping

Applies to every request above. Drive's error body is `{ error: { code, message, errors: [{ reason }] } }`; only
`code` and `reason` are read, and neither is logged with personal data.

| Outcome                                                                  | `DriveError.kind` |
| ------------------------------------------------------------------------ | ----------------- |
| `fetch` rejects (network)                                                | `offline`         |
| `401`                                                                    | `access`          |
| `403` with reason `storageQuotaExceeded`                                 | `full`            |
| `403` with reason `rateLimitExceeded` or `userRateLimitExceeded`; `429`; `5xx` | `busy`       |
| anything else non-2xx                                                    | `failed`          |

Reason strings are confirmed by the spike (quickstart §1); an unrecognised reason falls back to `failed`.