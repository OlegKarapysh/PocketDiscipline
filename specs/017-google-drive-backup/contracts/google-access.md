# Contract: Google Access

How the app obtains, renews and gives up access to the user's Drive. Owner: `GoogleAuthService`.
Facts and their sources are in [research.md](../research.md) §1, §6, §7 and §9.

## Constants

`src/app/features/backup/constants/google-drive.const.ts`:

| Name                  | Value                                                                                                  |
| --------------------- | ------------------------------------------------------------------------------------------------------ |
| `GOOGLE_CLIENT_ID`    | injected at build/serve time via `--define __GOOGLE_CLIENT_ID__=...` (`scripts/ng-with-env.mjs`, from `process.env.GOOGLE_CLIENT_ID` or `.env.local`), falling back to `''` when undefined (`tsc`, Vitest, unconfigured local runs) (research §13) |
| `GIS_SCRIPT_URL`      | `https://accounts.google.com/gsi/client`                                                               |
| `DRIVE_FILE_SCOPE`    | `https://www.googleapis.com/auth/drive.file`                                                           |

## Loading Google's script

- The script is added as `<script async src=GIS_SCRIPT_URL>` by `GoogleAuthService.load()`, once per page;
  later calls return the same promise. Nothing in `index.html`, `angular.json` or the bundle references Google.
- `load()` is called only:
  1. in the "Connect Google Drive" tap handler, and
  2. when `DriveBackupActions` or `DriveBackupList` renders while `DriveConnectionService.connection()` is set.
- A load failure (offline, blocked) rejects with `DriveError('offline')`; the next call retries.
- **SC-003 test**: with no connection stored, a full session on every route makes no request to any
  `*.google.com` or `*.googleapis.com` host.

## Requesting a token

`GoogleAuthService.token(hint?: string): Promise<string>`

1. If a token is held and not expired, resolve with it. No popup.
2. Otherwise, **synchronously**, before any `await` in the caller's tap handler, call
   `client.requestAccessToken({ prompt: hint ? '' : 'select_account', login_hint: hint })`, where `client` is the
   one `initTokenClient({ client_id: GOOGLE_CLIENT_ID, scope: DRIVE_FILE_SCOPE, callback, error_callback })`
   created after the script loaded.
3. Resolve or reject from the callbacks:

| GIS outcome                                                              | Result                              |
| ------------------------------------------------------------------------ | ----------------------------------- |
| `callback` with `access_token` and `hasGrantedAllScopes(r, DRIVE_FILE_SCOPE)` | store token + expiry; resolve        |
| `callback` with `error` (e.g. declined), or scope not granted            | reject `DriveError('denied')`       |
| `error_callback` `type: 'popup_closed'`                                  | reject `DriveError('cancelled')`    |
| `error_callback` `type: 'popup_failed_to_open'`                          | reject `DriveError('blocked')`      |
| `error_callback` any other type                                          | reject `DriveError('failed')`       |

Only one request may be in flight. A second call while one is pending returns the same promise.

**The tap rule.** Callers that may need a new token call `token()` first, synchronously in the click handler,
and only then `await` anything else (building the backup, finding the folder). `DriveBackupService` methods are
written so their first statement is the `token()` call.

On the first connect the script may still be loading when the tap's activation expires. The browser then blocks
the popup, `blocked` comes back, and the UI shows "Continue with Google" (state `needs-tap`). That tap calls
`token()` again with the script loaded.

## After a token: connecting

`DriveBackupService.connect()`: `load()` → `token()` → `GoogleDriveService.about()` → write the connection
`{ email, displayName, connectedAt }` → resolve. If `about()` fails, the token is dropped and nothing is stored.

## Renewal and 401

- Expiry is tracked locally (`expiresAt`, 60 s early). An expired token is renewed with `prompt: ''` and
  `login_hint: connection.email`, from the user's tap, as above.
- A Drive `401` drops the token and rejects with `DriveError('access')`. The UI says Google needs the user to
  confirm access again; the next tap requests a token. If the user had removed the app's access on Google's
  side, Google shows the consent screen again, and granting it is the reconnect (FR-017).

## Revoking: disconnect

`DriveBackupService.disconnect()`:

1. `token(connection.email)` (from the tap). On `cancelled`, `blocked` or `denied`, skip to step 3 and report
   `revoked: false`.
2. `google.accounts.oauth2.revoke(token, done)`. `done({ successful: false })` reports `revoked: false`.
3. Drop the in-memory token, remove the connection, resolve `{ revoked }`.

The UI shows "Google Drive disconnected." when `revoked`. Otherwise it shows the message that explains how to
remove access in the Google Account. Revoking removes every scope the user granted this Cloud project, on every
device, which is the intended meaning of "disconnect". Drive files are never touched.

## What is never done

- No `openid`, `email`, `profile` or broader Drive scope.
- No token in Dexie, `localStorage`, `sessionStorage`, a cookie, a URL, a log line or an error message.
- No `prompt: 'none'` background refresh, no timer-driven token request, no request outside a user tap.