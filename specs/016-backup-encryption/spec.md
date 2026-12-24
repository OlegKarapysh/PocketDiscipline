# Feature Specification: Backup Passphrase Encryption

**Feature Branch**: `016-backup-encryption`

**Created**: 2026-12-19

**Status**: Implemented

**Input**: User description: "Spec 016: passphrase encryption for backups (export, Drive backup, import/restore). Third of the 014/015/016 split; must fit spec 014's format-1 envelope with no format break."

## Clarifications

### Session 2026-12-19

- Q: When is a backup encrypted: a device setting, a choice on each export, or always? → A: A device setting, "Encrypt backups", in the Backup section. While it is on, every backup the app writes is encrypted; while it is off, backups stay plain as today (FR-001, FR-003).
- Q: Does the device remember the passphrase? → A: No. Nothing derived from the passphrase is kept on the device; the user types it for every encrypted backup and for every restore of an encrypted file (FR-006).
- Q: May Google Drive still receive plain backups once encryption exists? → A: Yes. Drive backups follow the same setting as local exports, and the Drive note says whether uploads are encrypted (FR-004).

## User Scenarios & Testing _(mandatory)_

### User Story 1 - Make an Encrypted Backup (Priority: P1)

The user opens Settings and turns on "Encrypt backups" in the Backup section. The app explains that backups will need a passphrase, that every backup can have its own, and that a forgotten passphrase cannot be recovered by anyone. From then on, "Export data", "Download" and "Back up to Drive" first ask for a passphrase, typed twice. The file that is shared, downloaded or uploaded holds the data in encrypted form; its name, its export time and the app version that made it stay readable. "Last backup" updates exactly as it does for a plain backup.

**Why this priority**: A plain backup file exposes the user's whole history and balance to anyone who sees it: a shared folder, a chat the file was sent through, a lost USB stick. Since spec 017 that file can also sit in the user's Drive. Encryption is what makes carrying the file around safe, and it is worth nothing without the restore in Story 2, which ships with it.

**Independent Test**: On a populated install, turn on encryption, export with a known passphrase, and open the file in a text editor: no table name, amount, task title or other personal value appears in it, while the format marker, export time and app version do. Check "Last backup" updated.

**Acceptance Scenarios**:

1. **Given** encryption is off, **When** the user opens Settings, **Then** the Backup section shows "Encrypt backups" turned off, and the export and Drive notes say that backups are not encrypted.
2. **Given** the user turns "Encrypt backups" on, **When** the setting changes, **Then** the app states, before the first encrypted backup, that a forgotten passphrase makes that backup unreadable and that the app cannot recover it; the export and Drive notes now say that backups are encrypted.
3. **Given** encryption is on, **When** the user taps "Export data", "Download" or "Back up to Drive", **Then** the app asks for a passphrase and its confirmation before preparing the file; no file is prepared, shared, downloaded or uploaded until both match and meet the minimum length.
4. **Given** the passphrase dialog, **When** the two entries differ or the passphrase is shorter than the minimum, **Then** the app says which, and the backup does not start.
5. **Given** the passphrase dialog, **When** the user cancels it, **Then** no backup is made, no error is shown, and "Last backup" is unchanged.
6. **Given** a valid passphrase, **When** the backup is shared, downloaded or stored in Drive, **Then** the outcome, progress, cancellation and error rules of specs 014 and 017 apply unchanged, and "Last backup" updates only on their success.
7. **Given** an encrypted backup was made, **When** the file is opened outside the app, **Then** its format marker, format version, schema version, app version, export time and the fact that it is encrypted are readable, and none of the backed-up data is.
8. **Given** encryption is on, **When** the user takes the safety export on the import page (spec 015), **Then** it is encrypted too and asks for a passphrase the same way.
9. **Given** the user turns "Encrypt backups" off, **When** they next export, **Then** the backup is plain, as in spec 014, and no passphrase is asked.

---

### User Story 2 - Restore an Encrypted Backup (Priority: P1)

On another device, or the same one after a reset, the user chooses "Import data" and picks an encrypted file, or picks an encrypted backup from "Restore from Drive". The app recognises it, shows its export time and app version, and asks for the passphrase that file was made with. With the right passphrase, the user reaches the same review as for a plain file (spec 015): counts and balance beside this device's, the optional safety export and the destructive confirmation. A wrong passphrase gets a clear message and another try.

**Why this priority**: An encrypted backup that cannot be restored is a lost backup. This story is the other half of Story 1 and must ship with it.

**Independent Test**: Populate every kind of data, make an encrypted export, purge the device, import the file with the right passphrase through the review and confirmation, and compare every table with the backed-up state, allowing only spec 015's last-backup override. Repeat through "Restore from Drive".

**Acceptance Scenarios**:

1. **Given** an encrypted backup file from a supported app version, **When** the user selects it, **Then** the import page shows the file's export time and app version and asks for its passphrase; nothing on the device changes.
2. **Given** the passphrase prompt, **When** the user enters the right passphrase, **Then** the file is decrypted and checked exactly as a plain file is (spec 015's validation, older-schema upgrades and refusals), and the review appears.
3. **Given** the passphrase prompt, **When** the user enters a wrong passphrase, **Then** the app says the passphrase is wrong or the file is damaged, keeps the file selected, and lets the user try again; nothing on the device changes.
4. **Given** the review of a decrypted backup, **When** the user restores, **Then** spec 015's safety export, confirmation, atomic replacement, timer stop and outcome apply unchanged.
5. **Given** an encrypted file made by a newer app, **When** it is selected, **Then** the app refuses it with "Update the app first" before asking for any passphrase.
6. **Given** the user picks an encrypted backup from "Restore from Drive", **When** it has been fetched, **Then** the same passphrase prompt appears, and from there the restore behaves exactly as for an encrypted file picked from the device.
7. **Given** a plain backup, from spec 014 or made with encryption off, **When** it is imported, **Then** no passphrase is asked and spec 015 applies unchanged, whatever this device's encryption setting is.
8. **Given** the device is offline, **When** an encrypted file from the device is imported, **Then** decryption, review and restore all work without network access.

---

### User Story 3 - Know What Is Protected (Priority: P2)

The user can see at a glance whether the backups this device makes are encrypted, both in the Backup section and next to the Drive actions, and gets honest wording about what encryption does and does not protect.

**Why this priority**: The setting is only useful if the user can tell, before tapping, whether the file they are about to share or upload is readable by others. It adds no new capability, so it ranks below making and restoring encrypted backups.

**Independent Test**: Toggle the setting and check that the Backup section, the export note and the Drive note change together; read the wording against FR-017.

**Acceptance Scenarios**:

1. **Given** any state of the setting, **When** the user looks at the Backup section, **Then** it says whether new backups from this device are encrypted.
2. **Given** Drive is connected, **When** the user looks at the Drive actions, **Then** the note says whether uploads are encrypted, matching the setting.
3. **Given** encryption is on, **When** the user reads the explanation, **Then** it says that the export time and app version stay readable, that the data on this device itself is not encrypted, and that the passphrase is never stored or sent anywhere.

---

### Edge Cases

- **Forgotten passphrase**: The app cannot open the file and cannot help recover it. The message for a wrong passphrase does not hint at the passphrase; the user can try as often as they like, with no lockout, and can still import a plain backup or a different encrypted one.
- **Different passphrase per backup**: Nothing is remembered, so every backup carries the passphrase typed for it. A restore asks for that file's passphrase, not for a device-wide one.
- **Typo in the passphrase**: Typing it twice catches a mismatch before the file is made. A passphrase the user typed twice the same wrong way is still a passphrase the user does not know; the setting's explanation tells them to keep it somewhere safe, such as a password manager.
- **Password managers**: The passphrase fields work with the browser's and a password manager's save and fill features, and offer a show/hide control.
- **Non-English passphrase and different keyboards**: A passphrase in Ukrainian, with spaces or with emoji, typed on a phone and later on a desktop, opens the file as long as the user types the same characters; differences in how a keyboard composes the same characters do not matter.
- **Leading or trailing spaces**: Spaces are part of the passphrase and are kept as typed; the app does not trim them silently.
- **Damaged or edited file**: A file whose encrypted part was changed, cut short or swapped from another backup is refused with the same message as a wrong passphrase. A file whose readable header (export time, versions) was edited also fails to open, so the header cannot be changed without notice.
- **Encrypted file with a newer or unsupported envelope**: The newer-version refusal comes first, before any passphrase prompt, as spec 015 already orders it. An encrypted file whose encryption block names a method this app does not know is refused as needing an update, not as a wrong passphrase.
- **Recognised header, missing or malformed encryption block**: Refused as an invalid backup file, before any passphrase prompt.
- **Large history**: Years of history encrypt and decrypt without freezing the app; progress is shown while preparing, and the passphrase step itself does not leave the screen unresponsive.
- **File size limit**: The encrypted file is checked against spec 015's 50 MiB import limit before it is read; its decrypted content is smaller than the file, so it needs no second check. Encoding can make an encrypted file up to about a quarter larger than the plain file of the same data, so a history whose plain backup fits the limit could give an encrypted one that does not. The app never makes such a file: an encrypted backup that would be over the limit is refused before it is written, with a message suggesting a plain backup (FR-022).
- **Setting and restore**: The encryption setting belongs to this device. Restoring any backup, plain or encrypted, neither turns it on nor off, and a backup file never contains the setting.
- **Several backups in a row**: Each backup asks for its passphrase again; the passphrase typed for one backup is not reused for the next.
- **Leaving mid-prompt**: Leaving the page, reloading or closing the app while the passphrase dialog is open makes no backup and changes nothing.
- **Old plain backups**: Plain files made before this spec, or with the setting off, keep importing as before. Turning on encryption does not touch files already shared, downloaded or stored in Drive.
- **Drive restore list**: The list in spec 017 does not need to tell encrypted from plain backups; the user learns which it is when they pick one.
- **Narrow and wide screens**: The setting, its explanation, the passphrase dialogs (with long passphrases, show/hide control and error messages) and the restore prompt fit from 360px to a wide desktop, in light and dark themes.

## Requirements _(mandatory)_

### Architectural Constraints

- **AC-001**: Keep this feature in the existing backup vertical slice (`src/app/features/backup/`) and preserve the project's dependency direction.
- **AC-002**: Do not introduce unnecessary external dependencies. Encryption and key derivation use what the browser provides; no npm package is added for them.
- **AC-003**: Follow SOLID principles and `docs/code_style.md`.
- **AC-004**: Follow `docs/design_system.md` and the `pocketdiscipline-ui` skill; reuse shared components before plain Material and use the shared theme and tokens.
- **AC-005**: Follow `docs/security.md` and `docs/schema.md`; describe only the protection that exists.
- **AC-006**: Keep spec 014's backup file at format version 1: the encrypted file fills the place spec 014 reserved for it (`encrypted: true`, `data` absent, an encryption block beside the header), and every existing plain file stays valid.

### Functional Requirements

**The setting**

- **FR-001**: The Backup section MUST offer an "Encrypt backups" setting, off by default, that applies to every backup this device writes: "Export data", "Download", the safety export of spec 015 and "Back up to Drive" of spec 017.
- **FR-002**: The setting MUST be a setting of this device: it MUST survive reloads, MUST NOT be written into backup files, and restoring a backup MUST NOT change it.
- **FR-003**: While the setting is off, backups MUST be written exactly as spec 014 writes them, with no passphrase asked.
- **FR-004**: Drive backups MUST follow the same setting. The notes beside the export and the Drive actions MUST say whether the next backup will be encrypted, and MUST change as soon as the setting changes.
- **FR-005**: Turning the setting on MUST show, before the first encrypted backup, that a forgotten passphrase cannot be recovered by anyone, including the app.

**Making an encrypted backup**

- **FR-006**: While the setting is on, each backup MUST ask for a passphrase entered twice, before the file is prepared. The app MUST NOT store the passphrase, or anything derived from it, on the device, in browser storage, in a backup or anywhere else, and MUST NOT reuse it for a later backup.
- **FR-007**: The passphrase MUST be at least 8 characters, MUST be used exactly as typed (spaces included), and MUST open the file on any device where the user types the same characters, regardless of how the keyboard composed them. A mismatch or a too-short passphrase MUST be reported and MUST stop the backup.
- **FR-008**: Cancelling the passphrase dialog MUST NOT be an error, MUST NOT make a backup and MUST NOT change "Last backup".
- **FR-009**: The encrypted file MUST keep spec 014's file name, MIME type and readable header (format marker, format version, schema version, app version, export time) with `encrypted` set to `true`, and MUST hold the complete table data only in encrypted form, so that none of it can be read without the passphrase.
- **FR-010**: The encryption MUST detect any change to the encrypted data or to the readable header, so that an altered file is refused rather than restored. Each backup MUST be encrypted afresh, so two backups of the same data with the same passphrase do not look alike.
- **FR-011**: Key derivation MUST make guessing passphrases slow for someone who has the file, at a cost that keeps one backup or one restore attempt within SC-002 on a phone.
- **FR-012**: Once the passphrase is accepted, the share, download, upload, progress, cancellation, error and "Last backup" rules of specs 014 and 017 MUST apply unchanged. While an encrypted backup is being prepared, another backup or export MUST NOT start.
- **FR-022**: The app MUST NOT write an encrypted backup larger than spec 015's import limit. When the encrypted file would exceed it, "Export data", "Download", the safety export and "Back up to Drive" MUST stop without sharing, downloading or uploading anything, MUST say the backup is too large to lock and suggest turning off "Encrypt backups", and MUST NOT change "Last backup".

**Restoring an encrypted backup**

- **FR-013**: The import page (spec 015) and "Restore from Drive" (spec 017) MUST accept encrypted backups: after the header checks of spec 015, including the newer-version refusal, they MUST ask for the passphrase, decrypt, and then apply spec 015's validation, upgrades, review, safety export, confirmation and atomic replacement unchanged. Spec 015's "Encrypted backups are not supported yet" refusal MUST be removed.
- **FR-014**: Before the passphrase is entered, the page MUST show the file's export time and app version from its readable header; counts and balance appear only after decryption.
- **FR-015**: A wrong passphrase and a damaged or altered file MUST produce one message that names both possibilities, MUST keep the file selected, MUST allow unlimited retries and MUST NOT change device data. An encryption block that is missing or malformed MUST be refused as an invalid file; one that names an unknown method or version MUST be refused with "Update the app first". Neither asks for a passphrase.
- **FR-016**: Plain backups MUST import exactly as in spec 015, without a passphrase, whatever this device's setting is.

**Privacy, wording and layout**

- **FR-017**: The setting's explanation MUST state, in plain words, that the export time and app version stay readable, that the data on the device itself is not encrypted by this setting, and that the passphrase is neither stored nor sent anywhere.
- **FR-018**: The passphrase and the decrypted content MUST NOT be logged, shown in errors, sent off the device or kept after the operation that needed them ends.
- **FR-019**: Encrypting, decrypting and key derivation MUST work offline and MUST NOT leave the app unresponsive; progress MUST be shown while they run.
- **FR-020**: `docs/security.md` MUST describe what encryption protects and what it does not, and its Google Drive section MUST no longer say that uploads are always plain.
- **FR-021**: Register the setting (on and off), its explanation, the backup passphrase dialog with its errors, and the restore passphrase prompt with its wrong-passphrase state in the layout audit, and support the design system's phone and desktop widths.

### Key Entities _(include if feature involves data)_

- **Backup file (extended)**: Spec 014's format-1 envelope. A plain file is unchanged. An encrypted file has `encrypted: true`, no `data`, and an encryption block holding what is needed to derive the key and decrypt (method and its version, the per-file random values, the derivation settings) plus the encrypted table data. Its exact shape is fixed at planning in a contract beside spec 014's.
- **Encryption setting**: A setting of this device: whether new backups are encrypted. Not part of the backed-up data, not exported, not restored.
- **Passphrase**: Typed by the user for one backup or one restore attempt. Never stored or transmitted.
- **User profile (existing)**: Its last-backup time is recorded as specs 014, 015 and 017 already define. No schema change.

## Success Criteria _(mandatory)_

### Measurable Outcomes

- **SC-001**: An encrypted export → purge → import round trip, from a file and from Drive, reproduces 100% of rows and stored values, balance and streaks included, with only spec 015's last-backup override.
- **SC-002**: For spec 014's five-year synthetic workload on a mid-range phone, or a desktop browser slowed four times to stand in for one, encrypting a backup adds no more than 3 seconds between confirming the passphrase and the share sheet, download or upload starting, and decrypting it adds no more than 3 seconds between submitting the passphrase and the review appearing.
- **SC-003**: Searching an encrypted backup file for any table name, amount, title, note or date taken from the backed-up rows finds 0 matches.
- **SC-004**: In 100% of wrong-passphrase, altered-file, altered-header and cancelled cases, device data and "Last backup" are unchanged.
- **SC-005**: Over a session that makes encrypted backups and restores, the passphrase appears in 0 stored values, logs, error messages, backup files or network requests.
- **SC-006**: Every plain backup fixture that spec 015 accepts today is still accepted, with no passphrase prompt, whatever the setting.
- **SC-007**: No setting, note, passphrase dialog or prompt overflows or clips from 360px to 1920px, in light and dark themes.

## Assumptions

- **Scope**: Passphrase encryption of backup files only. Encrypting the data on the device itself, passphrase recovery or hints, changing the passphrase of an existing file, remembering the passphrase, a backup-age reminder and marking encrypted files in the Drive restore list are out of scope.
- **Threat model**: Encryption protects a backup file that leaves the device: shared, sent, downloaded or stored in Drive. It does not protect against someone using the unlocked device or browser profile, where the data is plain anyway, and it does not hide when a backup was made or by which app version.
- **Minimum length**: 8 characters is the floor, not a strength meter; the explanation recommends a longer passphrase. A strength meter is out of scope.
- **Typing twice**: Because nothing is remembered, confirming by typing twice on every encrypted backup is the only guard against an unrecoverable typo. The user accepted typing the passphrase every time in exchange for nothing being stored.
- **Dependency on specs 014, 015 and 017**: The envelope, file name and "Last backup" come from 014; the review, validation, refusals and atomic replacement from 015; the Drive destination and source from 017. This spec adds the encrypted body and the passphrase steps around them, no new screens beyond those steps.
- **Format**: Spec 014 promised that encryption needs no new format version; this spec keeps that promise. A reader older than this spec refuses encrypted files with its existing message, which is the expected behaviour.
- **Header readability**: The export time and app version stay readable by design (spec 014, FR-010), so the import page can refuse a newer file and show what it is before asking for a passphrase.

### Notes for planning

- Use the browser's Web Crypto API: a password-based key derivation (PBKDF2 with SHA-256 at a current OWASP-recommended iteration count, or a stronger built-in if available) and authenticated encryption (AES-GCM) with a random salt and IV per file. Store the algorithm names, iteration count, salt and IV in the encryption block so a later spec can raise the cost without a format break. Normalise the passphrase to Unicode NFC before encoding it.
- Bind the readable header to the ciphertext (for example as AES-GCM additional authenticated data over the header fields) so FR-010's header check holds; spec 015 relies on `exportedAt` for the last-backup override.
- Write the encryption block's contract as `specs/016-backup-encryption/contracts/encrypted-backup-file.md`, beside spec 014's `backup-file.md`, and update spec 014's and spec 015's reader rules where they say "not supported".
- Encrypted bytes encoded as text grow by about a third. Check spec 015's 50 MiB limit against the five-year workload in encrypted form, and decide whether the limit applies to the file, the decrypted content, or both (edge case "File size limit").
- Keep the encryption setting outside the Dexie database, as spec 017 does for the Drive connection, so it is neither exported nor replaced by a restore; record its key in `docs/schema.md` beside `pocket-discipline.drive-connection`.
- Put key derivation and encryption behind a service in the backup slice; the export, Drive and import paths call it, so `BackupExportService.createBackup()` and the Drive upload stay one source of the file. Measure on a real phone whether derivation needs a worker to satisfy FR-019.
- The passphrase fields use `type="password"` with `autocomplete="new-password"` for backups and `current-password` for restores, so password managers can save and fill them; add a show/hide control.
- Unit tests: round trip, wrong passphrase, altered ciphertext, altered header, unknown method, missing block, NFC equivalence, and the setting staying out of backups. e2e: encrypted export → purge → import through the real UI, wrong-passphrase retry, Drive restore of an encrypted backup with the existing network stubs, and the layout audit states of FR-021. Tag an encrypted round trip `@smoke`.
- Done = `npm run lint`, `npm run typecheck`, unit tests and the full `npm run e2e`, including the layout audit.
