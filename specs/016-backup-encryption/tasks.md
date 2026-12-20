# Tasks: Backup Passphrase Encryption

**Input**: Design artifacts in `specs/016-backup-encryption/`.
**Prerequisites**: [plan.md](./plan.md), [spec.md](./spec.md), [research.md](./research.md), [data-model.md](./data-model.md), [contracts](./contracts/), [quickstart.md](./quickstart.md).
**Tests**: Required by the feature (plan "Delivery and Verification", research §14). Unit tests use the real `DbService` on `fake-indexeddb` and the real Web Crypto; only `MatDialog` is stubbed where a service opens it. E2E uses real browser IndexedDB and Web Crypto, with Google faked by the existing `e2e/src/google-drive.fake.ts`.
**Organization**: Setup → foundation → US1 (P1 make an encrypted backup) → US2 (P1 restore an encrypted backup) → US3 (P2 know what is protected) → polish. US1 and US2 ship together (plan "Delivery and Verification").

## Format and execution rules

Every task has a sequential ID, a checkbox and an exact file path, plus a story label in story phases. [P] means the task may run in parallel once its listed prerequisites are done. It never permits two tasks editing the same file at once.

Write behaviour tests before the behaviour and watch them fail. Generate every new service and component with the Angular CLI through the `angular-cli` MCP server. Keep probes in the session scratchpad, never in the repository. Use synthetic data only. Never put a real passphrase in a test; use the contract's vector or obviously fake strings. Do not commit automatically.

## Phase 1: Setup

**Goal**: Load the conventions the tasks depend on.

- [X] T001 Connect the `angular-cli` MCP server, call `list_projects` and `get_best_practices` for `angular.json`, and read `docs/code_style.md` (§4 signal forms, Tests), `docs/design_system.md` ("Responsive layout", "Verifying"), `docs/security.md`, the `pocketdiscipline-ui` skill (`.agents/skills/pocketdiscipline-ui/SKILL.md`), and specs/016-backup-encryption/contracts/encrypted-backup-file.md and encryption-ui.md.

**Checkpoint**: The contracts and conventions are loaded; nothing is changed yet.

## Phase 2: Foundational prerequisites

**Goal**: Constants, models, the crypto service, the setting and the reader rules that every story uses.

- [X] T002 Create src/app/features/backup/constants/backup-encryption.const.ts with the names more than one file needs:
  - the algorithm and KDF names (`AES-256-GCM`, `PBKDF2-SHA-256`)
  - `ENCRYPTION_ITERATIONS = 600_000` and `MAX_ENCRYPTION_ITERATIONS = 10_000_000`
  - the salt and IV lengths (16, 12)
  - `PASSPHRASE_MIN_LENGTH = 8` and `PASSPHRASE_MAX_LENGTH = 256`
  - the storage key `pocket-discipline.backup-encryption`

  Values per specs/016-backup-encryption/contracts/encrypted-backup-file.md and research §6–§7.
- [X] T003 [P] Create the models, one type per file, per specs/016-backup-encryption/data-model.md:
  - in src/app/features/backup/models/backup-envelope.model.ts, add `BackupHeader` and `EncryptedBackupEnvelope`, and keep `BackupEnvelope` as the plain variant
  - new: backup-encryption.model.ts (`BackupEncryption`), backup-protection.type.ts (`BackupProtection`), locked-backup.model.ts (`LockedBackup` with `locked: true`, `header`, `encryption`) and backup-export-error.model.ts (`BackupExportError`, code `'too-large'`, modelled on `BackupImportError`)
  - add `'wrong-passphrase'` to the codes in backup-import-error.model.ts; leave `'encryption-unsupported'` until T010 removes its last use
  - add `'locked' | 'unlocking'` in backup-import-state.type.ts
- [X] T004 [P] Create src/app/features/backup/testing/encrypted-backup.fixture.ts after T002. It exports an async `encryptedBackupFixture(passphrase, envelope = backupFixture(), bytes?)` that writes an encrypted file straight from the contract, using `globalThis.crypto.subtle`. Optional fixed salt and IV make it deterministic. It must not use `BackupEncryptionService`: it is an independent writer, so the tests check the app against the contract rather than against itself. It runs in Vitest and in Playwright's Node; `importFile()` in e2e/src/backup-import.fixture.ts accepts its result unchanged.
- [X] T005 Write src/app/features/backup/services/backup-encryption.service.spec.ts after T003/T004.
  - **Real Web Crypto**: one round trip proves `crypto.subtle` is real in Vitest; if it is missing, stop and fix the environment, never stub it (research §14).
  - **Known-answer vector**:
    - `decrypt()` of the contract's vector gives `{"users":[{"id":1}]}`
    - with `crypto.getRandomValues` spied to return the vector's salt and IV, `encrypt()` reproduces the vector's `ciphertext`
    - the NFD spelling of the passphrase gives the same result
  - **Passphrase as typed**: a passphrase with leading or trailing spaces does not open a file made without them.
  - **Wrong or altered input**: each of these rejects with `BackupImportError` code `wrong-passphrase`:
    - a wrong passphrase
    - one flipped ciphertext byte
    - each of `schemaVersion`, `appVersion`, `exportedAt`, `iterations`, `salt` and `iv` changed in turn (research §3)
  - **Fresh values**: two `encrypt()` calls with the same data and passphrase give different salt, IV and ciphertext.
  - **Size limit** (FR-022, contract writer rule 4): `data` whose encrypted file would come to exactly `MAX_BACKUP_BYTES` encrypts. One more plaintext byte rejects with `BackupExportError` code `too-large`, and `crypto.subtle.deriveKey` is never called. Build `data` as one long string, not database rows, so the test stays fast.
  - **Nothing leaks**: no error message contains the passphrase or the plaintext.
- [X] T006 Generate `BackupEncryptionService` and implement src/app/features/backup/services/backup-encryption.service.ts after T005.
  - Methods: `encrypt(header, data, passphrase): Promise<BackupEncryption>` and `decrypt(header, encryption, passphrase): Promise<unknown>`. `decrypt()` returns the parsed plaintext. It fails with `invalid-json` when the bytes are not UTF-8 JSON (contract reader rules 9–10).
  - Mechanics: NFC normalisation, PBKDF2 to a non-extractable AES-GCM key, the exact additional data from the contract, and chunked base64 as private methods (research §5).
  - Size check: before deriving the key, compute the finished file's size from the plaintext length and refuse over `MAX_BACKUP_BYTES`, imported from src/app/features/backup/constants/backup-import.const.ts (contract writer rule 4, research §13).
  - Interface docs go on the public methods, per the global style rule; inline comments only for the additional data's order.
- [X] T007 [P] Write src/app/features/backup/services/backup-encryption-setting.service.spec.ts after T002, modelled on drive-connection.service.spec.ts:
  - an absent key means off
  - `"on"` is read on start-up
  - `setEnabled(true/false)` updates the signal and writes or removes the key
  - any other stored value counts as off and is removed
  - storage that throws keeps the value in memory
  - nothing is written to Dexie (assert every table is unchanged)
- [X] T008 Generate `BackupEncryptionSettingService` and implement src/app/features/backup/services/backup-encryption-setting.service.ts after T007. Expose an `enabled` signal and `setEnabled(on)`. Inject `DOCUMENT` and read `defaultView.localStorage`, as `DriveConnectionService` does (research §7).
- [X] T009 Update src/app/features/backup/services/backup-validation.service.spec.ts after T003/T004, using contract reader rules 2–8:
  - Replace the `encryption-unsupported` case: a valid encrypted header now returns an `EncryptedBackupEnvelope`, and a newer `schemaVersion` still gives `update-required` first.
  - Plain files: a plain file with an `encryption` key is `invalid-header`.
  - Encrypted files with a bad block are `invalid-header`: a `data` key present, the block missing, `algorithm` or `kdf` missing or not a string, an extra or missing field, a wrongly typed field, non-canonical base64 (whitespace, missing padding), a 15-byte salt, an 11-byte IV, a 16-byte ciphertext, or `iterations` of 599 999 or 1.5.
  - Unknown parameters are `update-required`: an unknown `algorithm`, an unknown `kdf`, or `iterations` of 10 000 001.
  - **Method before fields** (rule 6 before rule 7): an unknown `kdf` (`Argon2id`) with an extra `memory` field and no `iterations` is `update-required`, not `invalid-header`.
  - Every plain case that exists today still passes unchanged (SC-006).
- [X] T010 Implement the header split in src/app/features/backup/services/backup-validation.service.ts after T009. `validate(file, schema)` returns `BackupEnvelope | EncryptedBackupEnvelope`. The encrypted path validates the block in the contract's order and never touches `data`. Base64 canonicality is checked by decoding and re-encoding. Remove the "not supported yet" refusal and the `'encryption-unsupported'` code from backup-import-error.model.ts. The messages come from specs/016-backup-encryption/research.md §10.

**Checkpoint**: A file can be encrypted and decrypted to the contract's bytes, the setting persists outside Dexie, and the reader tells plain, encrypted, invalid and newer files apart. Nothing is visible in the app yet.

## Phase 3: User Story 1 — Make an Encrypted Backup (P1) 🎯 MVP (with US2)

**Goal**: With "Encrypt backups" on, Export, Download, the safety export and Back up to Drive ask for a passphrase typed twice and write an encrypted file. The card and Drive notes follow the setting, and turning it on shows the forgotten-passphrase warning.

**Independent Test**: Turn encryption on, download with a known passphrase, open the file as text, and find no table name, title, amount or history date in it, while the header is readable. Check that "Last backup" updated (quickstart J1–J6, §4).

### Tests first

- [X] T011 [P] [US1] Extend src/app/features/backup/services/backup-export.service.spec.ts after T006:
  - **Plain stays the same**: `createBackup({ encrypted: false })` is byte-for-byte what it produced before.
  - **Encrypted file**: `createBackup({ encrypted: true, passphrase })` keeps the same file name, `text/plain` and `lastModified`. It writes the five header fields and `encrypted: true`, has no `data`, and has an `encryption` block with exactly the contract's fields.
  - **Same data**: `BackupEncryptionService.decrypt()` of it equals the `data` of a plain backup of the same database.
  - **Nothing readable** (SC-003): the file text contains no table name, no seeded title and no seeded date.
- [X] T012 [P] [US1] Write src/app/features/backup/components/backup-passphrase-dialog/backup-passphrase-dialog.spec.ts, per specs/016-backup-encryption/contracts/encryption-ui.md "Passphrase dialog":
  - **Text**: the title, text and labels.
  - **Too short**: submitting fewer than 8 code points after NFC shows "Use at least 8 characters." Seven letters plus an emoji count as 8.
  - **Mismatch**: different entries show "The passphrases don't match."
  - **Submit**: a valid submit closes with the passphrase exactly as typed, spaces included.
  - **Cancel**: Cancel, Esc and a backdrop click close with `undefined`.
  - **Show/hide**: switches both fields between `password` and `text`, and updates its `aria-label`.
  - **Limits**: `maxlength` is 256, and `autocomplete` is `new-password`.
  - **Cleared**: both fields are empty after close.
- [X] T013 [P] [US1] Write src/app/features/backup/services/backup-passphrase.service.spec.ts after T008, with a stubbed `MatDialog`:
  - setting off → `forBackup()` resolves `{ encrypted: false }` and opens nothing
  - setting on → opens `BackupPassphraseDialog` with `width: 'min(400px, 100%)'`
  - a passphrase → `{ encrypted: true, passphrase }`
  - `undefined` → `undefined`
- [X] T014 [P] [US1] Extend src/app/features/backup/components/backup-export-actions/backup-export-actions.spec.ts after T013, stubbing `BackupPassphraseService`:
  - **Order**: Export and Download call `forBackup()` before `createBackup()`, and pass its result through.
  - **Cancel**: `undefined` returns to idle with no toast, no file and `lastExportedAt` unchanged.
  - **Second tap**: when sharing needs a second tap, "Share" shares the already prepared encrypted file without asking again.
  - **Failure**: a rejected encryption shows "Couldn't lock the backup. Try again, or turn off Encrypt backups." and resets.
  - **Too large** (FR-022): a `BackupExportError` `too-large` shows the UI contract's "This backup is too large to lock with a passphrase…" message and resets, with no file and `lastExportedAt` unchanged.
  - **Busy**: the component emits `busy` from the first tap, while the dialog is open.
- [X] T015 [P] [US1] Extend src/app/features/backup/services/drive-backup.service.spec.ts after T013:
  - `backUp()` requests the token synchronously, before `forBackup()` is called (research §8).
  - `undefined` from `forBackup()` rejects with `DriveError` kind `cancelled`, uploads nothing and leaves `lastExportedAt` unchanged.
  - With protection on, the uploaded file is the encrypted file `createBackup()` returned.
  - `exportedAt` is still taken from its `lastModified`.
  - A `BackupExportError` `too-large` from `createBackup()` uploads nothing, leaves `lastExportedAt` unchanged and reaches the caller as it is, not turned into a `DriveError`.
- [X] T016 [US1] Create e2e/src/backup-encryption.spec.ts with the US1 journeys from specs/016-backup-encryption/quickstart.md J1–J6 and J10. Use synthetic seeded data, `openDialog` from e2e/src/dialog.ts for every dialog, and `page.waitForEvent('download')` as e2e/src/backup-export.spec.ts does.
  - The toggle turns on and survives a reload.
  - A passphrase that is too short, a mismatch and Cancel each make no file and leave "Last backup" unchanged.
  - An encrypted Download: the header is readable, `"encrypted": true`, and no seeded title, table name or date appears (SC-003); "Last backup: today".
  - Turned off, Download is plain again.
  - The safety export on the import page asks for a passphrase.
  - With `installGoogleFake` and `seedDriveConnection`, Back up to Drive asks for a passphrase and stores an encrypted file. Cancelling stores nothing.

### Implementation and integration

- [X] T017 [US1] Change `createBackup()` to `createBackup(protection: BackupProtection)` in src/app/features/backup/services/backup-export.service.ts after T006 and T011. The plain branch builds the envelope as today. The encrypted branch calls `BackupEncryptionService.encrypt(header, data, passphrase)` and writes the envelope without `data`. In the same task, pass `{ encrypted: false }` at the two existing call sites, src/app/features/backup/components/backup-export-actions/backup-export-actions.ts and src/app/features/backup/services/drive-backup.service.ts, so typecheck stays green until T020 and T021 replace them.
- [X] T018 [US1] Generate the `BackupPassphraseDialog` component and implement src/app/features/backup/components/backup-passphrase-dialog/backup-passphrase-dialog.ts, .html and .scss after T002 and T012.
  - Use signal forms with `minLength`-style validation on NFC code points and a cross-field match.
  - Use `mat-form-field` with `subscriptSizing="dynamic"` and the show/hide suffix button.
  - Use tokens only, and wrap long errors anywhere.
- [X] T019 [US1] Generate `BackupPassphraseService` and implement src/app/features/backup/services/backup-passphrase.service.ts after T008, T013 and T018 (data-model "Backup protection").
- [X] T020 [US1] Make src/app/features/backup/components/backup-export-actions/backup-export-actions.ts get its protection from `BackupPassphraseService.forBackup()` after T014, T017 and T019, keeping the existing `ready`/`needs-tap` path. Add the encryption failure and too-large messages from the UI contract.
- [X] T021 [US1] Make `backUp()` in src/app/features/backup/services/drive-backup.service.ts call `forBackup()` after the token is verified and before `createBackup(protection)`, after T015, T017 and T019. Map `undefined` to `DriveError('cancelled')`. Update the class comment's tap rule to say the token still comes first.
- [X] T022 [US1] Add the "Encrypt backups" `mat-slide-toggle`, the card note and the explanation to src/app/features/backup/components/backup-card/backup-card.ts and backup-card.html after T008, placed per the UI contract. The toggle reads and writes `BackupEncryptionSettingService` and is disabled while `busy()`. The note and explanation carry FR-004's card note and FR-005's warning, so they ship with the toggle (US1 scenarios 1–2). First extend src/app/features/backup/components/backup-card/backup-card.spec.ts and watch it fail:
  - the toggle reflects and changes the setting
  - it is disabled while either action group is busy
  - **Off**: the note ends "The file is not encrypted." and there is no explanation
  - **On**: the note says each backup is locked with a passphrase, and the explanation from the UI contract is shown in full (FR-005, FR-017)
  - **Live**: the note and the explanation change without a reload
- [X] T023 [US1] Add the Drive note and the too-large message to src/app/features/backup/components/drive-backup-actions/drive-backup-actions.ts and drive-backup-actions.html after T008 (FR-004, FR-022). First extend src/app/features/backup/components/drive-backup-actions/drive-backup-actions.spec.ts and watch it fail:
  - the four texts of the UI contract's "Drive note" table: off and on, each not connected and connected
  - changing the setting updates the line
  - a `BackupExportError` `too-large` from `backUp()` shows the UI contract's too-large message in the error line, not the generic Drive failure

  Keep the existing "The files there are not encrypted." text for the off, not-connected case, which e2e/src/google-drive-backup.spec.ts already asserts.
- [X] T024 [US1] Make the T016 journeys pass, fixing behaviour rather than tests. Tag the encrypted Download journey `@smoke`. Update the existing assertions that a plain backup has `encrypted: false` only where they would now be wrong; they should still pass.
- [X] T025 [US1] Register `settings: encryption on`, `settings: passphrase dialog` and `settings: passphrase dialog errors` in `SCREENS` in e2e/src/layout-audit.spec.ts, with the setups in the UI contract's "Layout audit entries". Run the audit at all widths without growing `KNOWN_GAPS`. Inspect the 360px dialog screenshot for a clipped `mat-error`, which the audit does not catch.

**Checkpoint**: Encrypted backups can be made by every backup action, the card and the Drive actions say whether the next one is encrypted, and turning the setting on shows the forgotten-passphrase warning. They cannot be restored until US2, so US1 and US2 are released together.

## Phase 4: User Story 2 — Restore an Encrypted Backup (P1)

**Goal**: An encrypted file, from the picker or from Drive, shows its header and an unlock form. The right passphrase leads to spec 015's review unchanged.

**Independent Test**: Seed every table, download an encrypted backup through the UI, purge, import it, enter a wrong passphrase three times, then the right one. Replace, and compare every table with the seeded state, allowing only spec 015's `lastExportedAt` override (quickstart J7–J9, SC-001).

### Tests first

- [X] T026 [P] [US2] Extend src/app/features/backup/services/backup-import.service.spec.ts after T004 and T010:
  - **Locked**: `prepare()` of an encrypted fixture returns a `LockedBackup` carrying the header, and writes nothing.
  - **Unlock**: `unlock(locked, right)` returns a `ValidatedBackup` equal to `prepare()` of the plain file of the same envelope.
  - **Older schema**: an encrypted schema-10 fixture is upgraded exactly as its plain twin is.
  - **Wrong passphrase**: `unlock(locked, wrong)` rejects with `wrong-passphrase`, can be repeated, and writes nothing.
  - **Bad plaintext**: a block whose plaintext is valid JSON but invalid rows gives spec 015's row error. One whose plaintext is not JSON gives `invalid-json`.
  - **Restore**: `replace()` of an unlocked backup restores every table.
- [X] T027 [P] [US2] Write src/app/features/backup/components/backup-unlock-form/backup-unlock-form.spec.ts, per the UI contract "Import page":
  - the "Passphrase" field with `autocomplete="current-password"`, `maxlength` 256 and show/hide
  - "Unlock" and Enter emit the passphrase as typed
  - an empty field does not submit
  - the `disabled` input disables both the field and the button
  - an `error` input renders under the field with `role="alert"`, and the typed text stays, selected and focused
- [X] T028 [P] [US2] Extend src/app/features/backup/pages/data-import-page/data-import-page.spec.ts after T026 and T027:
  - **Locked**: an encrypted file shows "Unlock backup" with the export time and app version, and no review, safety export or "Replace data".
  - **Unlocking**: the page is busy and shows "Unlocking backup…".
  - **Wrong passphrase**: back to locked with the message, the file name kept.
  - **Right passphrase**: the review, as for a plain file.
  - **Supersession**: picking another file while unlocking discards the late result (generation guard).
  - **From Drive**: a `File` from the Drive list follows the same path.
  - **Plain files**: they skip the unlock state.
- [X] T029 [US2] Add the US2 journeys to e2e/src/backup-encryption.spec.ts after T016:
  - **Round trip** (SC-001): seed with `putRows`, encrypted Download through the UI, purge, import, three wrong passphrases (the same message each time and `readStores` unchanged), the right one, Replace. Compare with `canonicalStores` and `readStores`.
  - **Independent writer**: a file from `encryptedBackupFixture` imports, showing that the app reads the contract.
  - **Edited header**: a file with `exportedAt` edited gets the wrong-passphrase message (quickstart J13).
  - **Bad block**: an unknown `algorithm` gives "Update the app first"; a missing block gives "This encrypted backup is incomplete or damaged." Neither shows a passphrase field.
  - **Plain with encryption on**: a plain file imports with no prompt (J11).
  - **Setting survives a restore**: it is the same after the restore (FR-002, J15).
  - **Offline**: `context.setOffline(true)` and the whole flow still works (J14).

### Implementation and integration

- [X] T030 [US2] Implement `prepare(file): Promise<ValidatedBackup | LockedBackup>` and `unlock(locked, passphrase): Promise<ValidatedBackup>` in src/app/features/backup/services/backup-import.service.ts after T006, T010 and T026. Extract the shared "validate at source schema → upgrade → validate again → counts and balance" step into one private method, so the plain and unlocked paths cannot drift apart (research §9).
- [X] T031 [US2] Generate the `BackupUnlockForm` component and implement src/app/features/backup/components/backup-unlock-form/backup-unlock-form.ts, .html and .scss after T002 and T027. It has a signal form, `disabled` and `error` inputs and an `unlock` output. It clears its model when destroyed.
- [X] T032 [US2] Integrate into src/app/features/backup/pages/data-import-page/data-import-page.ts and data-import-page.html after T028, T030 and T031:
  - the `locked` and `unlocking` states, with `unlocking` in `busy()`
  - the "Unlock backup" `SectionCard` in the review's place
  - `unlock(passphrase)` guarded by `generation`
  - `wrong-passphrase` returns to `locked`; other errors go to `error`

  The picker and Drive paths both reach this through `selectFile(file)`.
- [X] T033 [US2] Replace the test "hands an encrypted Drive backup to the import, which refuses it" in e2e/src/google-drive-backup.spec.ts with an encrypted Drive restore: seed `encryptedBackupFixture` in the fake, pick it, unlock, review (quickstart J12). In e2e/src/layout-audit.spec.ts, change the `data import: error` state's fixture from `encrypted: true` to a malformed file, since an encrypted file is no longer an error.
- [X] T034 [US2] Make the T029 and T033 journeys pass. Then register `data import: locked` and `data import: wrong passphrase` in `SCREENS` in e2e/src/layout-audit.spec.ts, per the UI contract, and run the audit at all widths without growing `KNOWN_GAPS`.

**Checkpoint**: Encrypted backups made in US1 restore from a file and from Drive. Plain backups behave exactly as before. US1 + US2 together are the releasable MVP.

## Phase 5: User Story 3 — Know What Is Protected (P2)

**Goal**: Prove, through the real UI, that the Backup card and the Drive actions say whether the next backup is encrypted. The notes and the explanation are built in US1 (T022, T023), because FR-004 and FR-005 are part of US1's acceptance; this phase checks them end to end.

**Independent Test**: Toggle the setting and check that the card note, the explanation and the Drive note change together, connected or not. Read the wording against FR-017.

- [X] T035 [US3] After T023, add the journey "toggle changes all three texts at once" to e2e/src/backup-encryption.spec.ts. Register `settings: google drive encrypted` in `SCREENS` in e2e/src/layout-audit.spec.ts, and run the audit without growing `KNOWN_GAPS`.

**Checkpoint**: All three stories are verified end to end. The UI says what each backup will be before the user taps.

## Phase 6: Polish and cross-cutting

- [X] T036 [P] Add a "Backup encryption" section to docs/security.md, per research §1, §3, §12 and FR-017/FR-020:
  - what is protected (the file off the device) and what is not (the device, the header's time and versions)
  - the algorithms and cost
  - that the passphrase is never stored or sent
  - the in-memory limit of JavaScript strings

  Reword the Google Drive bullet that says uploads are plain until spec 016.
- [X] T037 [P] Add `pocket-discipline.backup-encryption` (`BackupEncryptionSettingService`, `"on"` or absent, device-only, not backed up, not restored, not cleared by a purge) under "Browser storage outside the database" in docs/schema.md. Update the line above the list, which says there is "one device setting".
- [X] T038 [P] Point the earlier specs' reader rules at the new contract:
  - specs/014-data-export/contracts/backup-file.md: "Rules for readers" step 4 and "Compatibility promise for spec 016" point to specs/016-backup-encryption/contracts/encrypted-backup-file.md.
  - specs/015-data-import/contracts/restore-file.md step 4: the unlock step.
  - specs/015-data-import/contracts/restore-operation.md: the `encryption-unsupported` row replaced by `wrong-passphrase`.
  - specs/014-data-export/spec.md: the "What is backed up" assumption names the second device setting.
- [X] T039 Add an SC-005 test to e2e/src/backup-encryption.spec.ts. After an encrypted backup and restore with a marker passphrase, these do not contain it:
  - every `localStorage` value
  - every IndexedDB store (`readStores`)
  - every console message (`page.on('console')`)
  - every request URL and body (`page.on('request')`)
- [X] T040 Run quickstart §3 (performance on the reference phone or with 4× CPU slowdown) and §4 (open the file in a text editor). Record the timings in specs/016-backup-encryption/research.md §1 and §11. If a main-thread task exceeds 200 ms or SC-002's 3 s is missed, stop and settle the worker change (research §11) with the owner before going on.
- [X] T041 Run `npm run lint` and fix every finding structurally, with no suppressions and no edit to scripts/ui-baseline.json. Then run `npm run verify` and `npm run e2e:smoke`, and inspect the 360px and 1280px screenshots of every new audit entry in light and dark. Report results honestly.

## Dependencies & Execution Order

### Phase dependencies

- **Setup (T001)**: none.
- **Foundation (T002–T010)**: after setup. It blocks every story. T002 first. T003 and T004 can run in parallel. Then come T005→T006, T007→T008 and T009→T010; these three pairs are independent of each other.
- **US1 (T011–T025)**: after the foundation.
- **US2 (T026–T034)**: after the foundation. It can be built alongside US1, except:
  - T029 needs US1's encrypted Download (T020, T024)
  - T033 edits files US1 also edits (layout-audit), so it runs after T025
- **US3 (T035)**: after T022 and T023, which add the toggle and the notes it checks.
- **Polish (T036–T041)**: T036–T038 can start once the foundation is done. T039–T041 need all stories.

### Within a story

- Tests before implementation, and watch them fail. Services before the components that use them. Components before e2e passes and audit entries.
- Shared files are edited by one task at a time. These files are touched by several tasks:
  - backup-export-actions.ts: T017, then T020.
  - drive-backup.service.ts: T017, then T021.
  - e2e/src/backup-encryption.spec.ts: T016, T024, T029, T035 and T039, in that order.
  - e2e/src/layout-audit.spec.ts: T025, T033, T034 and T035, in that order.

### Parallel opportunities

- Foundation: T003 and T004; then the pairs T005/T006, T007/T008 and T009/T010.
- US1 tests: T011, T012, T013, T014 and T015 touch five different files.
- US2 tests: T026, T027 and T028.
- US1 components: T022 and T023 touch different components.
- Polish docs: T036, T037 and T038.

```text
# Example: US1 tests in parallel once T006 and T008 are done
T011 backup-export.service.spec.ts
T012 backup-passphrase-dialog.spec.ts
T013 backup-passphrase.service.spec.ts
T014 backup-export-actions.spec.ts
T015 drive-backup.service.spec.ts
```

## Implementation Strategy

1. **Foundation** (T001–T010). Stop if T005 shows Vitest has no real `crypto.subtle`, and fix the environment first.
2. **MVP = US1 + US2** (T011–T034). An encrypted backup that cannot be restored is a lost backup, so neither ships alone. Build US1's export path, then US2's unlock path. Then run the full round trip.
3. **US3** (T035): the end-to-end check that the notes and explanation built in US1 change together. The MVP already carries them, because FR-004 and FR-005 are part of US1.
4. **Polish** (T036–T041): docs, the leak check, measurements and every gate.

Do not merge while T040's measurements are missing or fail SC-002, or while any gate in T041 fails.

## Phase 7: Convergence

- [X] T042 CRITICAL: Replace the duplicated GCM tag length (`TAG_BYTES` in src/app/features/backup/services/backup-encryption.service.ts and `GCM_TAG_BYTES` in src/app/features/backup/services/backup-validation.service.ts) with one shared constant in src/app/features/backup/constants/backup-encryption.const.ts, imported by both per Constitution III (docs/code_style.md §5, a shared value defined twice) (contradicts)
- [X] T043 Discard the file `BackupExportActions` holds in its `ready` (needs-tap) state when "Encrypt backups" changes, so "Share" and "Download" never send a file whose protection differs from the card note. First add a failing test to src/app/features/backup/components/backup-export-actions/backup-export-actions.spec.ts (or backup-card.spec.ts): reach `ready` with the setting off, turn it on, tap the primary action, and expect a new `forBackup()` call instead of the held plain file, per FR-004 and FR-001 (partial)
- [X] T044 Update specs/015-data-import/data-model.md line 27, which still says a recognised encrypted header gives `encryption-unsupported`, to point at the unlock step of specs/016-backup-encryption/contracts/encrypted-backup-file.md, per spec "Notes for planning" (spec 015 reader rules) and FR-013 (partial)
- [X] T045 Review src/app/features/backup/encoding/base64.ts and base64.spec.ts, which the plan's structure does not list (T006 placed base64 in private methods of `BackupEncryptionService`): keep it as the one home shared by the encryption and validation services, or fold it back, and say which in the final report, per plan: Project Structure (unrequested)
