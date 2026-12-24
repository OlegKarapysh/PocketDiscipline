# Contract: Drive UI

Controls, text and states on Settings and the import page. Follows `docs/design_system.md` and the
`pocketdiscipline-ui` skill: shared components first, Material buttons and spinners, tokens only. Error kinds
come from [data-model.md](../data-model.md).

## Settings: `DriveBackupActions` inside the Backup card

Placed in `BackupCard` below `app-backup-export-actions`, under a `title-small` subheading "Google Drive". The
card tracks each child's `busy` output separately and derives one `computed()` `busy` signal; each child gets
`[disabled]="busy()"` from it (FR-010).

### Not connected

| Element | Content                                                                                                    |
| ------- | ---------------------------------------------------------------------------------------------------------- |
| Note    | "Back up to a "PocketDiscipline Backups" folder in your Google Drive. The files there are not encrypted."   |
| Button  | `matButton="tonal"`, icon `add_to_drive`, "Connect Google Drive"                                           |

With "Encrypt backups" (spec 016) on, the note says that the files are encrypted instead.

### Connected

| Element        | Content                                                                                       |
| -------------- | --------------------------------------------------------------------------------------------- |
| Account line   | "Connected as {email}". The email wraps anywhere at 360px; it is never cut off.               |
| Primary button | `matButton="tonal"`, icon `cloud_upload`, "Back up to Drive"                                  |
| Link           | `matButton` (text) with `routerLink="/settings/data-import"`, icon `cloud_download`, "Restore from Drive" |
| Button         | `matButton` (text), "Disconnect"                                                              |

No confirmation dialog for Disconnect: it deletes nothing and is undone by connecting again.

The "Restore from Drive" link ships with Story 2, together with the list it leads to. Until then the connected
state has no restore link.

### Transient states

| State                                  | Shown                                                                                                   |
| -------------------------------------- | ------------------------------------------------------------------------------------------------------- |
| `connecting`                           | 24px indeterminate spinner + "Waiting for Google…" (`role="status"`)                                    |
| `working` (backup)                     | spinner + "Backing up to Google Drive…"                                                                 |
| `working` (disconnect)                 | spinner + "Disconnecting…"                                                                              |
| `needs-tap`                            | Note "Your browser blocked Google's window." and a tonal button "Continue with Google"                 |
| Offline (any state except in-progress) | Drive buttons disabled; note "Connect to the internet to use Google Drive." Export and Download stay enabled |

### Outcomes

Toasts go through `SnackBarService.show()`. Errors render inline below the buttons in a `role="alert"` paragraph
and clear on the next Drive action.

| Outcome                      | Text                                                                                                   |
| ---------------------------- | ------------------------------------------------------------------------------------------------------ |
| Backup stored                | toast "Backed up to Google Drive." "Last backup" updates through the existing user stream.             |
| Connected                    | toast "Google Drive connected."                                                                        |
| Disconnected, revoked        | toast "Google Drive disconnected."                                                                     |
| Disconnected, not revoked    | toast "Disconnected on this device. To remove the app's access fully, use your Google Account's third-party connections." |
| `cancelled`                  | nothing                                                                                                |
| `denied`                     | "PocketDiscipline needs permission to keep its backups in your Drive. Connect again and allow it."    |
| `offline`                    | "Couldn't reach Google Drive. Check your connection, or use Download instead."                         |
| `access`                     | "Google needs you to confirm access again. Try again and allow access." (FR-017; no Download offer) |
| `full`                       | "Your Google Drive is full. Free up space, or use Download instead."                                   |
| `busy`                       | "Google Drive is busy. Try again in a minute, or use Download instead."                               |
| `failed`                     | "Couldn't back up to Google Drive. Try again, or use Download instead."                               |
| `failed` (too large, fallback only) | "This backup is too large to upload. Use Download instead."                                     |

"Download" is the existing button in the same card, so no second download control is added.

## Import page: `DriveBackupList`

A `SectionCard` headed "From Google Drive", after "Choose a backup", shown only while
`DriveConnectionService.connection()` is set. It emits `picked: File` and `busy: boolean`. The page passes the
file to the same `selectFile(file)` path as the picker. The existing `selectFile(input)` becomes a thin wrapper
that reads `input.files[0]`.

| State                | Shown                                                                                                   |
| -------------------- | ------------------------------------------------------------------------------------------------------- |
| `idle`               | Text "Backups saved by this app in {email}'s Drive." and button `matButton="tonal"` icon `cloud`, "Show Drive backups" |
| `loading`            | spinner + "Loading backups from Drive…"                                                                 |
| `loaded`, non-empty  | One full-width row button per entry: export date and time (`DatePipe` `'medium'`) as the label, file name below in `body-small` / `on-surface-variant`, wrapping. Newest first. |
| `loaded`, empty      | `app-empty-state` heading "No backups in Google Drive", text "Back up to Drive in Settings. A backup file you put in Drive yourself can be opened with Choose backup." |
| `fetching`           | the picked row shows a spinner + "Downloading…"; all rows disabled                                      |
| `error`              | `role="alert"` restore-specific text (without Settings' "use Download instead" suffix, plus `blocked` and `too-large` messages, with "Show Drive backups" as the retry), or "That backup is no longer in Drive." after a 404, followed by a reload of the list |
| Offline              | button disabled; "Connect to the internet to use Google Drive."                                        |

- Rows are disabled while the page is `busy()` (checking, confirming, replacing or safety-exporting), and the page
  treats the list's `busy` as part of `busy()`.
- After `picked`, the page shows the Drive file name in its existing file-name slot and runs spec 015's checking
  and review. A newer pick or a file chosen with the picker supersedes it through the page's existing
  generation counter.
- `loaded` holds `undefined` until the first list response, so the empty state never shows before Drive answers.

## Accessibility

- Every spinner has an `aria-label` and sits in a `role="status"` container; errors use `role="alert"`.
- Buttons keep `t.$touch-target` minimum height; row buttons are real `<button>` elements with the date as their
  accessible name and the file name as a description.
- Google's own window is outside the app; focus returns to the tapped button when it closes.

## Layout audit (`e2e/src/layout-audit.spec.ts`)

Registered in `SCREENS`, with the e2e Google fake installed and a connection seeded in `localStorage`:

| Entry name (house style)                         | Setup                                                          |
| ------------------------------------------------ | -------------------------------------------------------------- |
| `settings: google drive connected`               | connection with a 64-character email                           |
| `settings: google drive popup blocked`           | fake GIS returns `popup_failed_to_open` on the first request   |
| `settings: google drive error`                   | fake Drive answers `403 storageQuotaExceeded` (longest message) |
| `data import: drive backups listed`              | 30 entries with 120-character file names                       |
| `settings: google drive backing up`              | fake Drive holds the upload until released (state `working`)   |
| `data import: drive backup downloading`          | the 30 entries above; fake Drive holds the first row's download (state `fetching`) |

And in `EMPTY_SCREENS`: `data import: no drive backups` (fake Drive lists nothing). `KNOWN_GAPS` does not grow.