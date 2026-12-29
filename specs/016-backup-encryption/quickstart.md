# Quickstart: Validating Backup Passphrase Encryption

How to prove spec 016 works once it is implemented. The formats, labels and rules are in
[contracts/encrypted-backup-file.md](./contracts/encrypted-backup-file.md) and
[contracts/encryption-ui.md](./contracts/encryption-ui.md); this guide does not repeat them.

## Prerequisites

- `npm ci` done. The dev server is `npm start`; e2e uses its own ports (`e2e/ports.ts`).
- Synthetic data only. Seed through the app or the e2e helpers (`e2e/src/indexed-db.ts`), never with real
  history (`docs/security.md`).
- For the Drive journey: the existing Drive fake in e2e is enough. A real Google account is not needed for
  this spec.

## 1. Automated gates

```powershell
npm run verify
```

This runs lint, typecheck, unit tests and the full e2e suite, layout audit included. CI's subset:

```powershell
npm run e2e:smoke
```

Expected: all green. The unit tests include the known-answer vector, so a change to key derivation, the
additional data or base64 fails here first.

## 2. Journeys to walk by hand

Run these at 360px and 1280px, once in light and once in dark.

| #   | Steps                                                                                                   | Expected                                                                                          |
| --- | ------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------- |
| J1  | Settings → turn on "Encrypt backups"                                                                    | The explanation appears, and both the card note and the Drive note say backups are locked with a passphrase |
| J2  | Reload Settings                                                                                         | The toggle is still on (device setting)                                                          |
| J3  | "Download" → type `short` twice                                                                          | "Use at least 8 characters." No file is made                                                     |
| J4  | Type two different passphrases                                                                          | "The passphrases don't match." No file is made                                                   |
| J5  | Cancel the dialog                                                                                       | Nothing happens. "Last backup" is unchanged                                                      |
| J6  | Download with `Мій пароль ї 2026` typed twice                                                           | A `pocket-discipline-…txt` file is saved, "Backup saved." appears, and "Last backup" reads today  |
| J7  | Settings → purge the database, then Restore a backup → pick J6's file                                        | "Unlock backup" shows the export time and app version. No review yet                             |
| J8  | Submit a wrong passphrase, three times                                                                  | The same message each time, the file stays selected, and the device data is unchanged            |
| J9  | Submit the right passphrase, review, "Replace data", confirm                                            | Dashboard opens, and every value from before the purge is back                                   |
| J10 | Turn off "Encrypt backups" and export                                                                   | No dialog; the file is plain, as in spec 014                                                     |
| J11 | Import a plain file while the setting is on                                                             | No passphrase prompt; spec 015's review appears                                                  |
| J12 | With the Drive fake: encryption on → "Back up to Drive" → passphrase → then "Restore a backup" → "Show Drive backups" → pick it | The same unlock flow as J7–J9                                                                 |
| J13 | Pick a file whose `exportedAt` was edited by hand                                                       | It locks normally, but the right passphrase gets the wrong-passphrase message                    |
| J14 | Offline (DevTools → Network → Offline): J6 and J7–J9                                                     | Everything works                                                                                 |
| J15 | Restore an old plain backup                                                                             | "Encrypt backups" keeps its state                                                                |

## 3. Performance (SC-002, FR-019)

1. Seed spec 014's fixed five-year workload: 29,533 rows, recipe in
   [spec 014 quickstart §4.2](../014-data-export/quickstart.md#42-fixed-five-year-benchmark-sc-002).
2. Use spec 014's reference phone (Samsung Galaxy A54, Android Chrome). Where it is not at hand, use Chrome
   DevTools → Performance → CPU: 4× slowdown as the stand-in SC-002 allows.
3. Time J6: from tapping "Lock and continue" to the download starting. Expected: at most 3 s.
4. Time J9's unlock: from tapping "Unlock" to the review appearing. Expected: at most 3 s.
5. In the Performance recording, no main-thread task runs longer than 200 ms while key derivation is
   running. If one does, move stringify and encryption into a worker (research §11).

Record the numbers in `research.md` §1 and §11.

## 4. The file reveals nothing (SC-003)

Open J6's file in a text editor and search it for:

- a table name (`dailyTasks`, `withdrawals`)
- a task or reward title from the seeded data
- the balance figure
- a date from the history (`2025-`)

Expected: every search finds nothing outside the header. The header shows `format`, the versions,
`exportedAt` and `"encrypted": true`. The e2e suite automates the same check (SC-003); this is the eyeball
version.

## 5. The passphrase leaves no trace (SC-005)

After J6–J9, in DevTools:

- **Application → Local Storage**: only `pocket-discipline.backup-encryption` (`"on"`), plus the Drive
  connection if connected.
- **IndexedDB**: no passphrase.
- **Console**: no output containing it.
- **Network**: no request containing it.

Search each place for the passphrase string. Expected: no match anywhere.
