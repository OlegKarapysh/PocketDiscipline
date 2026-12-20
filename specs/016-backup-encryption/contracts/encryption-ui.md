# Contract: Encryption UI

Labels, states, rules and layout-audit entries for spec 016. The wording here is final unless the
`pocketdiscipline-ui` review changes it. Everything uses the design system's shared components and tokens.

## Backup card (Settings)

### Setting

- A `mat-slide-toggle` labelled **"Encrypt backups"**, placed under the "Last backup" line and above the
  export actions. Its state comes from `BackupEncryptionSettingService.enabled`. It is disabled while any
  backup operation on the card is busy, so a running backup cannot change mode halfway.
- Changing it takes effect at once, with no confirmation.

### Notes

| Setting | Card note (replaces "The file is not encrypted.")                                                                                                                                                                                                                 |
| ------- | ----------------------------------------------------------------------------------------------------------------- |
| Off     | "Saves all your data to one file you can keep elsewhere. The file is not encrypted."                              |
| On      | "Saves all your data to one file you can keep elsewhere. Each backup is locked with a passphrase you type when you make it." |

While the setting is on, an explanation shows under the toggle (FR-005, FR-017):

> "Keep the passphrase safe, for example in a password manager. If you forget it, nobody can open that
> backup, not even this app. The file still shows when it was made and by which app version. Data on this
> device is not encrypted, and the passphrase is never stored or sent anywhere."

### Drive note

`DriveBackupActions` shows one line about encryption **whether or not Drive is connected** (Story 3,
scenario 2):

| Setting | Not connected                                                                                     | Connected                                |
| ------- | ------------------------------------------------------------------------------------------------- | ---------------------------------------- |
| Off     | "Back up to a “PocketDiscipline Backups” folder in your Google Drive. The files there are not encrypted." | "Backups to Drive are not encrypted." |
| On      | "Back up to a “PocketDiscipline Backups” folder in your Google Drive. Each backup is locked with a passphrase." | "Backups to Drive are locked with a passphrase." |

## Passphrase dialog (`BackupPassphraseDialog`)

Opened only by `BackupPassphraseService.forBackup()`, through `MatDialog`, with `width: 'min(400px, 100%)'`
in line with the design system's dialog rule.

| Part        | Content                                                                                                  |
| ----------- | -------------------------------------------------------------------------------------------------------- |
| Title       | "Lock this backup"                                                                                       |
| Text        | "Type a passphrase for this backup. You'll need it to restore. If you forget it, the backup can't be opened." |
| Field 1     | "Passphrase": `type="password"` (`"text"` while shown), `autocomplete="new-password"`, `maxlength` 256    |
| Field 2     | "Type it again": same attributes                                                                         |
| Show/hide   | One icon button with the field suffix, `aria-label` "Show passphrase" / "Hide passphrase"; switches both fields |
| Actions     | "Cancel" (closes with `undefined`), "Lock and continue" (primary, submits)                               |

Validation runs on submit and then live (signal forms):

- Field 1 shorter than 8 characters (code points after NFC): "Use at least 8 characters."
- Field 2 differs from field 1: "The passphrases don't match."

Errors use `mat-error` with `subscriptSizing="dynamic"`, so long messages wrap rather than clip. When it
closes, the dialog clears both fields. Esc and a backdrop click count as Cancel.

## Who asks, and when

| Action                        | Order                                                                                                         |
| ----------------------------- | ------------------------------------------------------------------------------------------------------------- |
| Export data / Download        | tap → `forBackup()` → (dialog) → "Preparing backup…" → share sheet / download. If the share needs a second tap, "Share" appears and holds the encrypted file. |
| Safety export (import page)   | Same component, same order                                                                                    |
| Back up to Drive              | tap → Google token (as spec 017) → `forBackup()` → (dialog) → "Backing up to Google Drive…" → upload          |

Cancelling the dialog returns each action to idle without a message, and "Last backup" stays unchanged.

## Import page (`DataImportPage`)

### Locked

After an encrypted file is checked, from the picker or from the Drive list, the page shows a
`SectionCard` with heading **"Unlock backup"** in the place where the review will appear:

- "Exported {exportedAt | date: 'medium'} · App {appVersion}"
- "This backup is locked. Type the passphrase it was made with."
- `BackupUnlockForm`: field "Passphrase" (`autocomplete="current-password"`, `maxlength` 256, the same
  show/hide control) and button **"Unlock"**. Enter submits.

The review, safety export and "Replace data" do not appear until the file is unlocked. "Choose backup" and
the Drive list stay usable: picking another file replaces the locked one.

### Unlocking

The form is disabled, and progress reads "Unlocking backup…" with a spinner and `role="status"`. The page
counts as busy.

### Wrong passphrase

The page returns to Locked with this message under the field, using `role="alert"`:

> "Wrong passphrase, or the file is damaged. Check the passphrase and try again."

The field keeps what was typed, selected, and gets focus back. There is no limit on attempts.

### Unlocked

The review exactly as spec 015 shows it. The unlock card disappears.

## Messages

| Situation                                | Where                  | Text                                                                            |
| ---------------------------------------- | ---------------------- | ------------------------------------------------------------------------------- |
| Block missing or malformed               | import page error      | "This encrypted backup is incomplete or damaged."                               |
| Unknown method, or cost above the bound  | import page error      | "Update the app first to import this backup." (existing)                        |
| Wrong passphrase / altered file          | unlock form            | as above                                                                        |
| Encryption failed (Web Crypto rejected)  | snackbar for Export, Download and the safety export; the Drive actions' error line for Back up to Drive | "Couldn't lock the backup. Try again, or turn off Encrypt backups."             |
| Encrypted file would be over 50 MiB (FR-022) | snackbar for Export, Download and the safety export; the Drive actions' error line for Back up to Drive | "This backup is too large to lock with a passphrase. Turn off Encrypt backups to make a plain one." |
| Spec 015's "not supported yet" message   | removed                |                                                                                 |

No message ever contains the passphrase or decrypted content (FR-018).

## Layout audit entries (`e2e/src/layout-audit.spec.ts`)

| Name                                   | How to reach it                                                                         |
| -------------------------------------- | --------------------------------------------------------------------------------------- |
| `settings: encryption on`              | Set `pocket-discipline.backup-encryption` to `"on"` before load; Settings               |
| `settings: passphrase dialog`          | Encryption on, tap "Export data"                                                        |
| `settings: passphrase dialog errors`   | Same, then type a 300-character passphrase (capped at 256), a different confirmation, and submit |
| `settings: google drive encrypted`     | Encryption on with the Drive fake connected                                             |
| `data import: locked`                  | Pick the encrypted fixture                                                              |
| `data import: wrong passphrase`        | Same, then submit a wrong 256-character passphrase                                      |

The plain `settings` entry already covers the setting turned off. Each entry runs at every reference width
in light and dark, as the audit already does.
