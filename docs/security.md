# Security guidance

PocketDiscipline is an offline-first, single-user PWA. Personal data lives in the browser's
IndexedDB through Dexie. Local storage is neither an application-level encryption guarantee nor
protection against someone with access to the browser profile. Describe only protections that exist.

## Protect local data

Users' local history may be their only copy. Preserve it through upgrades, failed operations, and
retries. Follow [schema.md](schema.md) for database versioning and data invariants. Never reset or
recreate a database to recover from an error. Destructive user actions must be explicit and confirmed.

Keep related writes atomic, imports safe to retry, and failures free of partial changes. Test migrations
against populated earlier schemas and verify that existing records and relationships survive.

A browser may evict the database under storage pressure, and Safari deletes a site's script-written
storage after seven days of Safari use without interaction on it, unless it runs as a Home Screen web
app. The app asks for persistent storage (`StoragePersistenceService`): at startup in Chromium and
WebKit browsers, which decide without a prompt, and only from the Backup card's "Keep my data" tap in
Firefox and unknown engines, which may ask the user. The browser may refuse. The Backup card shows
whether the data is kept and says nothing where the Storage API is missing. Either way an export is
the only copy off the device.

## Personal data and imports

- Keep real bank statements, Telegram exports, database dumps, and personal records out of commits,
  logs, screenshots, and test fixtures. Use synthetic data for development and tests.
- Treat imported files as untrusted. Bound their size and validate structure, types, dates, amounts,
  and references before writing. A filename or TypeScript type is not runtime validation.
- Do not transmit personal data or add telemetry without an explicit product requirement and clear
  user consent.

## Google Drive

Google Drive backup (spec 017) is the app's first feature that sends personal data off the device.

- Nothing reaches Google until the user chooses "Connect Google Drive": the app loads Google's sign-in
  script only after that tap, or on a later visit by a device that is already connected, and uploads
  only from a "Back up to Drive" tap. A user who never connects makes no request to Google.
- The app asks only for the `drive.file` scope: the files and the folder it created, nothing else in the
  user's Drive, and no identity scopes.
- The access token is held in memory only, never in the database, browser storage, a backup, a log or an
  error message. A reload loses it. The connected account (`pocket-discipline.drive-connection`, see
  [schema.md](schema.md)) is the only thing kept on the device, and it holds no secret.
- The OAuth client ID is injected at build time via `--define` (from `.env.local` locally, or the
  `GOOGLE_CLIENT_ID` GitHub Actions repository variable in `validate.yml`, which fails a Pages deploy
  build if it is unset) rather than committed to source control. It still ships in the compiled browser
  bundle as a public identifier, not a secret: there is no client secret, because the app uses Google
  Identity Services' browser token model and has no backend.
- Uploads are the same file a local backup makes: locked with a passphrase when "Encrypt backups" is on
  (see "Backup encryption"), otherwise plain and readable by anyone the user shares the Drive folder with.
- If a Content Security Policy is added, it must allow `script-src https://accounts.google.com/gsi/client`,
  `frame-src https://accounts.google.com/` and `connect-src https://www.googleapis.com https://accounts.google.com`.

## Backup encryption

"Encrypt backups" (spec 016) is a device setting that locks every backup this device makes, downloaded,
shared or uploaded to Drive, with a passphrase the user types each time. The file format is
[encrypted-backup-file.md](../specs/016-backup-encryption/contracts/encrypted-backup-file.md).

- **What it protects**: the backup file once it leaves the device. Without the passphrase the file's
  data cannot be read. Changing any byte of the encrypted data, or any value of the readable header
  or the key parameters, makes the restore refuse it rather than import altered data. Layout that
  carries no value, such as indentation or key order, is not checked.
- **What it does not protect**: the data on this device, which stays in IndexedDB unencrypted (see the
  top of this page), and the readable header: the export time, the app version and the format and
  schema versions are visible to anyone holding the file. A weak passphrase can be guessed offline.
- **Algorithms and cost**: PBKDF2-HMAC-SHA-256 with 600 000 iterations and a fresh 16-byte salt derives
  a non-extractable AES-256-GCM key, used once with a fresh 12-byte IV and a 128-bit tag. The header is
  bound as additional authenticated data. Everything runs through the browser's Web Crypto API, with no
  library. The passphrase is NFC-normalised and never trimmed; it must be 8 to 256 characters.
- **The passphrase is never stored or sent**: not in the database, browser storage, a backup, a log, an
  error message or a request. Losing it means losing that backup: nothing, not even this app, can open
  it. The setting itself (`pocket-discipline.backup-encryption`, see [schema.md](schema.md)) holds no
  secret.
- **In-memory limit**: the passphrase lives in the dialog's or form's model until it closes, then as one
  argument to the key derivation. JavaScript cannot wipe a string, so it stays in memory until the
  garbage collector frees it. Nothing here protects against code running in the page or someone with
  access to the browser's memory.

## Browser rendering and secrets

- Render user and imported text through Angular's safe bindings. Never bypass sanitization for
  untrusted values, construct executable templates from input, or inject it through unsafe DOM APIs.
- Never put credentials in source, frontend bundles, fixtures, or logs. Browser configuration is
  public; distinguish public identifiers from secrets.

## Dependencies and deployment

- Review dependency changes for trust, security advisories, and necessity; commit lockfile changes.
  "Dependency updates" in the [README](../README.md#dependency-updates) covers the ones Renovate opens.
- Deploy production builds over HTTPS, exclude development tools and test data, and give CI jobs only
  the permissions they need.
- Apply hosting security controls supported by the deployment platform, including an appropriate
  Content Security Policy where feasible. Verify compatibility with Angular and the PWA; document
  limitations rather than claiming unsupported protections.
