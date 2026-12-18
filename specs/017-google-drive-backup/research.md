# Research: Google Drive Backup

Sources were read on 2026-12-16 from Google's official pages: the Identity Services token-model guide and JS
reference, the library-loading guide, Drive's scope list, the upload, folder, search, user-info, download and
`about.get` pages, and the OAuth implicit-flow page (for revocation). Statements marked **unverified** were not
answered by those pages and are settled by the spike in [quickstart.md](./quickstart.md) section 1 before any
other task.

## 1. Authorisation without a backend

**Decision**: Google Identity Services (GIS) **token model**. `google.accounts.oauth2.initTokenClient({ client_id,
scope, callback, error_callback })`, then `requestAccessToken({ prompt, login_hint })` from a user tap.

**Rationale**: The token model returns a short-lived access token straight to the page. Its response has no
refresh token, and the guide says no per-user refresh token needs storing. That fits a static app on GitHub
Pages with no server. Every Drive action already starts from a tap (FR-008: manual only), so a token that lives
about an hour is enough.

**Alternatives considered**:

- _GIS code model / Authorization Code with PKCE_: Google's implicit-flow page now calls the implicit grant
  insecure for SPAs and recommends code + PKCE. The GIS code model hands the code to a backend to exchange, and a
  Google "Web application" client exchanges codes with a client secret, which a static frontend cannot keep. It
  would need a server, which the spec rules out. The token model is GIS's supported path for browser-only apps;
  the residual risk (a token readable by scripts on the page) is bounded by the narrow scope (§2), the short
  lifetime, and keeping the token in memory only (FR-006).
- _`gapi` client library_: adds a second Google script for typed wrappers around five REST calls. Plain `fetch`
  is smaller and easier to stub (AC-002).

**Details used by the design**:

- `prompt: ''` shows Google's screens only the first time the app asks; `'consent'` and `'select_account'`
  force them. First connect uses the default (account chooser); later renewals use `prompt: ''` with
  `login_hint` set to the connected email, so Google normally returns a token without asking again. Whether that
  renewal still flashes a popup window is **unverified**; the design assumes it may.
- `error_callback` reports `type`: `popup_failed_to_open`, `popup_closed` or `unknown`.
- The token response carries `access_token`, `expires_in` (seconds), `scope` (granted scopes, space-separated)
  and `error` fields. A declined consent is reported through `error` (expected `access_denied`; exact value
  **unverified**, so any `error` is treated as "not granted").
- Granular consent: users can untick scopes. After every token, check
  `google.accounts.oauth2.hasGrantedAllScopes(response, DRIVE_FILE_SCOPE)`; if false, treat as declined with
  the message in [contracts/drive-ui.md](./contracts/drive-ui.md).
- `google.accounts.oauth2.revoke(accessToken, done)` revokes **every** scope the user granted to the project. The
  raw revoke endpoint has no CORS, so the library call is the only browser option.

## 2. Drive scope

**Decision**: `https://www.googleapis.com/auth/drive.file`, and nothing else (no `openid`, `email` or `profile`).

**Rationale**: Google lists `drive.file` as non-sensitive and "recommended for most use cases": the app can
create files and reach only the files it created or the user opened with it. That is FR-002 and SC-005, and it
puts the "PocketDiscipline Backups" folder in My Drive where the user sees it (FR-007). Being non-sensitive, it
needs no Google security assessment. The connected account's email comes from Drive's own `about.get`
(`fields=user(emailAddress,displayName)`), which accepts `drive.file`, so no identity scope is needed.

**Alternatives considered**: `drive.appdata` (hidden folder; rejected by the user's Q2 answer); `drive` or
`drive.readonly` (restricted scopes that expose the whole Drive and need Google's security review).

**Unverified, settled by the spike**: that a file the app created on one device is listed and downloadable on
another device signed in to the same account with the same client ID. Google's pages describe per-file access,
not per-device; the design depends on it for restoring onto a new phone (Story 2).

## 3. Upload

**Decision**: **Resumable upload in a single request** for every backup: `POST
https://www.googleapis.com/upload/drive/v3/files?uploadType=resumable&fields=id` with the JSON metadata, read
the session URI from the `Location` response header, then one `PUT` of the whole file to it.

**Rationale**: Multipart is documented for files of 5 MB or less. Spec 015's five-year probe produced 14.93 MiB
of history, so real backups can exceed it. A resumable session accepts any size, and Drive creates the file only
when the last byte arrives, so an interrupted upload leaves nothing that looks like a backup (FR-012). One `PUT`
keeps it simple; chunking (multiples of 256 KiB) is not needed at these sizes.

**Alternatives considered**: multipart only (fails the 5 MB limit for long histories); multipart below 5 MB and
resumable above (two code paths for no user benefit).

**Unverified, settled by the spike**: that the browser can read the `Location` header of the session response
(it must be CORS-exposed). Fallback if it cannot: multipart for files up to 5 MB, and a clear "Backup too large
for Drive, use Download" error above that. Google states its APIs support CORS with a bearer token.

**Metadata on every backup file**: `name` (spec 014's file name), `mimeType: text/plain`, `parents:
[folderId]`, and `appProperties: { pdBackup: '1', exportedAt: <envelope exportedAt> }`. `appProperties` are
private to the app, survive renames and moves, and let the restore list show the export time without
downloading every file. See [contracts/drive-files.md](./contracts/drive-files.md).

## 4. Backup folder

**Decision**: Before each upload, find the folder with `files.list` and `q = mimeType =
'application/vnd.google-apps.folder' and appProperties has { key='pdBackupFolder' and value='1' } and trashed =
false`. Create it at the top of My Drive (no `parents`) with that `appProperties` when none is found. When
several are found (two devices raced to create one), use the oldest by `createdTime`.

**Rationale**: `drive.file` hides folders the user created, so the app can only find its own; tagging it means a
user rename does not lose it. Looking it up each time costs one request and handles a deleted (trashed) folder
without a cache to invalidate (spec edge case "user tidies the folder").

**Alternatives considered**: caching the folder id on the device (stale after the user trashes the folder, and
another device would create a second one anyway).

## 5. Listing and downloading for restore

**Decision**: `files.list` with `q = appProperties has { key='pdBackup' and value='1' } and trashed = false`,
`fields=files(id,name,size,createdTime,appProperties)`, `orderBy=createdTime desc`, `pageSize=100`, following
`nextPageToken` until done. Download the picked file with `GET files/{id}?alt=media` as a `Blob`, wrap it in a
`File` with the Drive name, and hand it to spec 015's existing `prepare(file)` path.

**Rationale**: Querying by the tag, not by parent folder, keeps renamed and moved backups listed, and a trashed
folder takes its files to the trash, so they drop out. The list shows `appProperties.exportedAt`, falling back to
`createdTime`. Spec 015 then does all validation, size bounding, review and replacement, unchanged (FR-015).

**Alternatives considered**: listing the folder's children (loses moved files); downloading each file to read its
header (slow on phones).

## 6. Loading Google's script and the user-tap rule

**Decision**: Load `https://accounts.google.com/gsi/client` with an `async` script element, injected by a
service, never in `index.html`. Inject it **when the user taps "Connect Google Drive"**, and on later visits **when
the Backup card renders on a device that is already connected**. Call `requestAccessToken` synchronously inside
the tap handler, before any `await`.

**Rationale**: FR-003 forbids any contact with Google before the user opts in, and Google requires loading the
library from its own URL (self-hosting and bundling are unsupported), so it cannot be a dependency either.
Browsers allow the consent popup only shortly after a tap. On a connected device the script is already loaded
when the tap comes, so the popup opens. On the very first connect, the script loads after the tap; if the popup
is then blocked (`popup_failed_to_open`), the card shows "Continue with Google", and that tap opens it. This
mirrors spec 014's prepare-then-share fallback.

**Alternatives considered**: loading the script at app start (breaks FR-003 and SC-003); a `<script>` tag in
`index.html` (same).

## 7. Holding the token

**Decision**: Keep `{ accessToken, expiresAt }` in a private field of one root service, in memory only. Treat
it as expired 60 seconds before `expires_in` runs out. On a `401` from Drive, drop it and ask the user to tap
again. Never write it to Dexie, `localStorage`, logs or a backup.

**Rationale**: FR-006. A reload loses it, which costs one more tap at most.

## 8. The device's connection

**Decision**: Store `{ email, displayName, connectedAt }` under the `localStorage` key
`pocket-discipline.drive-connection`. Read it into a signal on start-up; write it after a successful connect;
remove it on disconnect.

**Rationale**: FR-005 says the connection belongs to the device and must not travel in backups or be replaced by
a restore. Spec 014 exports every Dexie table and spec 015 replaces every table, so storing it in Dexie would
break both. `localStorage` is synchronous, small and survives reloads. It holds no secret: the email is shown on
screen anyway.

**Alternatives considered**: a new Dexie table (would be exported and restored, and would need excluding from
the "every table is exported" test); the `users` row (same problem).

**Follow-up**: `docs/schema.md` gains a short "Browser storage outside the database" note naming this key, and
spec 014's assumption "nothing is kept in other browser storage" gets a pointer to it. App _data_ is still
entirely in Dexie.

## 9. Disconnect

**Decision**: On "Disconnect": if a valid token is in memory, call `revoke(token)`; otherwise request one with
`prompt: ''` from the same tap and revoke it. Then remove the device connection. If no token can be obtained
(popup closed or blocked), still remove the device connection and tell the user that the app's access can be
removed in their Google Account's "Third-party apps & services" page.

**Rationale**: FR-016 asks to withdraw access, and Google's revoke needs a valid access token. Leaving the device
disconnected even when revoke fails keeps the user in control locally. The Drive files are never touched.

## 10. Errors

| Situation                                        | Signal                                                          | Handling                                                           |
| ------------------------------------------------ | --------------------------------------------------------------- | ------------------------------------------------------------------ |
| User closes Google's window                      | `error_callback` `popup_closed`                                 | Silent; nothing changes (FR-004)                                   |
| Popup blocked                                    | `error_callback` `popup_failed_to_open`                         | Show "Continue with Google" (§6)                                   |
| Consent declined or scope unticked               | token response `error`, or `hasGrantedAllScopes` false          | Message, stay as before                                            |
| Offline                                          | `navigator.onLine === false`                                    | Drive actions disabled with a note (FR-018)                        |
| Network drop mid-request                         | `fetch` rejects with `TypeError`                                | "Upload failed", offer Download                                    |
| Token expired or access removed on Google's side | HTTP `401`                                                      | Drop token; "Google needs you to confirm access again" (FR-017)    |
| Drive full                                       | HTTP `403` with `reason` `storageQuotaExceeded`                 | "Your Google Drive is full", offer Download                        |
| Rate limit / server error                        | `403 rateLimitExceeded`/`userRateLimitExceeded`, `429`, `5xx`   | "Google Drive is busy, try again", offer Download                  |

Exact `reason` strings for quota and rate limits come from Drive's error guide and are confirmed in the spike;
unknown failures fall back to "Upload failed". No response body or backup content is logged (FR-019).

## 11. Online state

**Decision**: A small `OnlineStatusService` in the backup slice exposes `online` as a signal from
`navigator.onLine` and the `online`/`offline` window events, via `fromEvent` and `toSignal`.

**Rationale**: Only the Drive controls use it, so it stays in the slice (constitution I). `navigator.onLine` can
report "online" on a captive network; the request then fails and §10's "Upload failed" covers it.

## 12. Testing without Google

**Decision**:

- **Unit (Vitest, jsdom)**: stub `globalThis.google` with a fake token client and stub `fetch`. These are the
  "things the test cannot run" that `docs/code_style.md` allows stubbing; Dexie stays real.
- **E2E (Playwright)**: `page.route('https://accounts.google.com/gsi/client', …)` serves a fake GIS script, and
  `page.route('https://www.googleapis.com/**', …)` serves an in-memory fake Drive, from a new helper
  `e2e/src/google-drive.fake.ts`. The fake records requests, so tests can assert SC-003 (no request to Google
  without connecting). There is no production switch.
- **Manual**: one check against a real Google test account, in [quickstart.md](./quickstart.md) section 5.

## 13. Google Cloud setup, client ID injection, and the deployed origin

**Decision**: One Google Cloud project with the Drive API enabled, an OAuth consent screen in **Testing** mode
listing the owner's account as a test user, and an OAuth client of type **Web application** whose authorised
JavaScript origins are `https://olegkarapysh.github.io` (GitHub Pages, from `deploy.yml` and `build:pages`) and
`http://localhost:4200`. Rather than committing the client ID to source control, inject it at build time via
Angular CLI `--define`:

- **Production (GitHub Pages)**: store `GOOGLE_CLIENT_ID` as a GitHub Actions Repository Variable
  (`vars.GOOGLE_CLIENT_ID`) and pass it to `npm run build:pages` in `.github/workflows/validate.yml`. When
  `inputs.upload-pages-artifact` is `true` (the `deploy.yml` path) and `GOOGLE_CLIENT_ID` is unset or blank, fail
  the build — automatically enforcing the deploy gate. Pull-request runs (`ci.yml`, `upload-pages-artifact: false`)
  still build and run `@smoke` against the fake with zero configuration.
- **Local development**: put `GOOGLE_CLIENT_ID=...` in `.env.local` at the repository root (already ignored by
  `.env*` in `.gitignore`). An explicit `GOOGLE_CLIENT_ID` environment variable takes precedence over `.env.local`.
- **Angular 22 wiring (zero new packages)**: verified against `@angular/build` 22.2.1 schemas — both
  `@angular/build:application` (`ng build`) and `@angular/build:dev-server` (`ng serve`) support `define` /
  `--define` natively, while `@angular/build:unit-test` does not. A small Node wrapper (`scripts/ng-with-env.mjs`)
  reads `GOOGLE_CLIENT_ID` from `process.env` or `.env.local` and invokes `ng` with
  `--define __GOOGLE_CLIENT_ID__=<JSON-quoted string>`. `src/app/features/backup/constants/google-drive.const.ts`
  declares `declare const __GOOGLE_CLIENT_ID__: string | undefined;` and exports
  `typeof __GOOGLE_CLIENT_ID__ === 'string' ? __GOOGLE_CLIENT_ID__ : ''`, so `tsc`, Vitest, and Playwright fakes
  work with zero local config.

**Notes**:

- The client ID still ships in the compiled browser bundle — Google Identity Services requires it on the client,
  and it is a public identifier rather than a secret (`docs/security.md`). Keeping it out of git keeps the repo
  clean across forks/environments and lets CI enforce that Pages never deploys without a configured client ID.
- Origins have no path, so any other GitHub Pages site under `olegkarapysh.github.io` could also use this client
  ID. It can only obtain tokens for users who consent to it on Google's screen, but the screen would show the
  PocketDiscipline name. Acceptable for a single-user app; a custom domain removes it.
- Testing mode limits connections to listed test users. Opening the app to others requires Google's app
  verification (branding only, since `drive.file` is non-sensitive).
- Creating the project and client is the owner's task (it creates accounts and accepts Google's terms); automated
  tests need no `.env.local` and no repository variable because the fallback is `''` and Google is faked.

## 14. Content Security Policy and the service worker

- The app has no CSP today, and GitHub Pages cannot send headers. If a `<meta>` CSP is added later, it must allow
  `script-src https://accounts.google.com/gsi/client`, `frame-src https://accounts.google.com/`, and `connect-src
  https://www.googleapis.com https://accounts.google.com`. Out of scope here; recorded in `docs/security.md`.
- `ngsw-config.json` caches only same-origin asset groups and defines no data groups, so the Angular service
  worker passes requests to Google through to the network untouched. Nothing to change.

## 15. Sizing and timing

Spec 015's probe (14.93 MiB) is the upper realistic size. At 10 Mbit/s upload that is about 12.5 s of transfer,
inside SC-001's 15 s only for the heaviest history; spec 014's 29,533-row workload is smaller. The spike measures
the real payload size of that workload, and SC-001 is measured with it.