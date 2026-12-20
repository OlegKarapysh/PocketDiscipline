# Implementation Plan: Backup Passphrase Encryption

**Branch**: `016-backup-encryption` | **Date**: 2026-12-19 | **Spec**: [spec.md](./spec.md)

**Input**: `specs/016-backup-encryption/spec.md`

## Summary

Add an "Encrypt backups" device setting to the Backup card. While it is on, every backup the app writes
asks for a passphrase typed twice. That covers Export, Download, the safety export and Back up to Drive.
The file keeps spec 014's readable header and replaces `data` with an `encryption` block. Inside it,
`data` is encrypted with AES-256-GCM under a key derived from the passphrase with PBKDF2-SHA-256
(600 000 iterations), with a fresh salt and IV for every file. The header is bound to the ciphertext as
additional authenticated data. Restore, from a file or from Drive, recognises an encrypted file after spec
015's header checks and shows an unlock form. With the right passphrase it decrypts and hands the data to
spec 015's validation and review unchanged.

Nothing derived from the passphrase is stored. The setting lives in `localStorage`, outside the database,
so backups never carry it and restores never change it. The format stays at version 1, as spec 014
promised.

## Technical Context

**Language/Version**: TypeScript ~6.0.2; Angular ^22.2.1. Use the verified defaults and conventions in
`docs/code_style.md`, including signal forms for the two passphrase forms.

**Primary Dependencies**: Existing Angular Material ^22.2.1 (`MatDialog`, `mat-slide-toggle`,
`mat-form-field`), Dexie ^4.4.5 through the existing backup services. Encryption uses the browser's Web
Crypto API (`crypto.subtle`). No new packages.

**Storage**: No database change: schema 11 and its eleven tables stay as they are. One new `localStorage`
key, `pocket-discipline.backup-encryption` ([data-model.md](./data-model.md#encryption-setting)). The
backup file format stays at version 1 and gains the encrypted variant
([contracts/encrypted-backup-file.md](./contracts/encrypted-backup-file.md)).

**Testing**: Vitest (jsdom) on the real `DbService` with `fake-indexeddb` and the real Web Crypto (Node's
`crypto.subtle`, research §14). Only `MatDialog` is stubbed where a service opens it. Playwright for the
encrypted round trips, Drive restore through the existing fake, and the layout audit.

**Target Platform**: The offline-first PWA on phone and desktop browsers, 360–1920px, light and dark. Web
Crypto needs a secure context, which the app already has (HTTPS, `localhost`). Encryption and decryption
work offline.

**Project Type**: Existing Angular SPA; extend the backup vertical slice.

**Performance Goals**: SC-002: encrypting adds at most 3 s before the share, download or upload starts,
and decrypting adds at most 3 s before the review appears. This holds for spec 014's five-year workload
on a mid-range phone or a desktop browser slowed four times. Measured in Node: derivation 80 ms, AES-GCM
5 ms, base64 88 ms for 15 MiB (research §1, §2, §5).

**Constraints**: Format version stays 1, and every plain file stays valid (AC-006). The passphrase is
never stored or transmitted (FR-006, FR-018). Google's window and the share sheet still open from a
user's tap (research §8). The 50 MiB import limit is unchanged, and an encrypted backup that would
exceed it is refused at export (FR-022, research §13).

**Scale/Scope**: Three new services, two new components, four models and one constants file in
`features/backup/`. The edits are to:

- `BackupExportService.createBackup()`, `BackupValidationService` and `BackupImportService`
- `BackupExportActions`, `DriveBackupService`, `DriveBackupActions` and `BackupCard`
- `DataImportPage`, `BackupEnvelope`, `BackupImportError` and `BackupImportState`

The documentation edits are `docs/security.md`, `docs/schema.md`, two spec 014 files and two spec 015
contracts. One new e2e spec, plus new layout-audit entries.

## Constitution Check

Gates checked before research and again after design:

- [x] **Vertical slice**: every new file is in `src/app/features/backup/`. Encryption, the setting and the
      prompts have no consumer outside backups, so nothing moves to `core/` or `shared/`.
- [x] **Minimal dependencies**: no npm package. Web Crypto is a browser API. Argon2/scrypt libraries
      were considered and rejected (research §1).
- [x] **Code style**: `@Service()` singletons and components generated with the Angular CLI, `inject()`,
      signals for state, signal forms for both passphrase forms, separate template and style files, and
      the shared `PASSPHRASE_MAX_LENGTH` and iteration constants only because more than one file uses
      them. Unit tests run on the real database and real Web Crypto.
- [x] **SOLID**: cryptography (`BackupEncryptionService`), the device preference
      (`BackupEncryptionSettingService`) and the prompt (`BackupPassphraseService`) each have one reason
      to change. `createBackup()` stays the single file builder. The import service gains `unlock()`
      instead of a second validation path (research §9).
- [x] **Design system**: `MatDialog` for the dialog, `mat-slide-toggle` for the setting, `SectionCard`
      for the unlock form, `SnackBarService` for messages; tokens only; every new state registered in
      the layout audit; the `check-ui` baseline does not grow.

Post-design result: all five gates pass. No complexity exception.

## Project Structure

### Documentation (this feature)

```text
specs/016-backup-encryption/
  spec.md
  plan.md
  research.md
  data-model.md
  quickstart.md
  contracts/
    encrypted-backup-file.md   # Wire format, additional data, writer and reader rules, known-answer vector
    encryption-ui.md           # Setting, notes, passphrase dialog, unlock form, messages, audit entries
  checklists/requirements.md
  tasks.md                     # /speckit-tasks
```

### Source Code (repository root)

```text
src/app/features/backup/
  constants/
    backup-encryption.const.ts          # algorithm/kdf names, iterations and bounds, salt/IV lengths,
                                        # PASSPHRASE_MIN_LENGTH, PASSPHRASE_MAX_LENGTH, storage key
  models/
    backup-envelope.model.ts            # BackupHeader; BackupEnvelope (plain) | EncryptedBackupEnvelope
    backup-encryption.model.ts          # BackupEncryption block
    backup-protection.type.ts           # { encrypted: false } | { encrypted: true; passphrase: string }
    locked-backup.model.ts              # header + validated encryption block, awaiting a passphrase
    backup-export-error.model.ts        # BackupExportError, code 'too-large' (FR-022)
    backup-import-error.model.ts        # + 'wrong-passphrase', − 'encryption-unsupported'
    backup-import-state.type.ts         # + 'locked', 'unlocking'
  services/
    backup-encryption.service.ts         (+ spec)  # encrypt(header, data, passphrase), decrypt(locked, passphrase)
    backup-encryption-setting.service.ts (+ spec)  # localStorage-backed enabled signal
    backup-passphrase.service.ts         (+ spec)  # forBackup(): BackupProtection | undefined
    backup-export.service.ts                       # createBackup(protection)
    backup-validation.service.ts                   # header split: plain vs encrypted; encryption block checks
    backup-import.service.ts                       # prepare(file) → ValidatedBackup | LockedBackup; unlock()
    drive-backup.service.ts                        # token → forBackup() → createBackup(protection) → upload
  components/
    backup-passphrase-dialog/ (.ts/.html/.scss/.spec.ts)  # two fields, show/hide, warning, Cancel / Encrypt
    backup-unlock-form/       (.ts/.html/.scss/.spec.ts)  # one field, show/hide, Unlock, error slot
    backup-export-actions/                         # asks BackupPassphraseService before preparing
    backup-card/                                   # "Encrypt backups" toggle, explanation, notes follow the setting
    drive-backup-actions/                          # Drive note follows the setting, connected or not
  pages/data-import-page/                          # 'locked' state renders BackupUnlockForm; unlock(passphrase)
docs/
  security.md                                      # "Backup encryption" section; Drive bullet updated
  schema.md                                        # second localStorage key
specs/014-data-export/contracts/backup-file.md     # reader rule 4 and compatibility section → this contract
specs/014-data-export/spec.md                      # "What is backed up" names the second device setting
specs/015-data-import/contracts/restore-file.md    # step 4 → unlock step
specs/015-data-import/contracts/restore-operation.md  # encryption-unsupported row replaced
e2e/src/
  backup-encryption.spec.ts                        # round trips, wrong passphrase, setting persistence, Drive
  layout-audit.spec.ts                             # new Settings, dialog and import-page states
```

**Structure Decision**: Everything stays in the backup slice, beside the export, import and Drive code it
extends. Encryption is one service that the export and import paths both call, so there is one file
builder (`createBackup`) and one validation path (`prepare` → `unlock` → spec 015's checks). The setting
copies `DriveConnectionService`'s pattern for device settings kept outside the database.

## Phase 0: Research

See [research.md](./research.md). It resolves the following:

- algorithms and cost (§1)
- what is encrypted, and why there is no compression (§2)
- binding the header (§3)
- the envelope shape and how readers handle unknown parameters (§4)
- base64 (§5)
- passphrase normalisation and length (§6)
- where the setting lives (§7)
- tap rules for the share sheet and Google's window (§8)
- the split into units (§9)
- error mapping (§10)
- responsiveness without a worker (§11)
- the passphrase's lifetime in memory (§12)
- the size limit (§13)
- test seams (§14)
- the documents that change (§15)

No NEEDS CLARIFICATION remains.

## Phase 1: Design

- [data-model.md](./data-model.md): the encrypted envelope, the encryption block, the setting, backup
  protection, the locked backup, the import page's states and the error codes.
- [contracts/encrypted-backup-file.md](./contracts/encrypted-backup-file.md): the bytes on disk, the exact
  additional data, writer and reader rules in order, and a known-answer vector to test against.
- [contracts/encryption-ui.md](./contracts/encryption-ui.md): the toggle and its explanation, the notes
  that follow it, the passphrase dialog, the unlock form, messages, disabled rules and layout-audit
  entries.
- [quickstart.md](./quickstart.md): validation journeys, the performance check and the "open it in a text
  editor" check.

## Delivery and Verification

1. **Foundation**: constants, models, `BackupEncryptionService` with the known-answer test (it confirms
   real Web Crypto in Vitest, research §14), `BackupEncryptionSettingService`.
2. **Story 1 + Story 2 together (both P1)**: an encrypted file is only useful once it can be restored, so
   they ship as one increment.
   - The export side: `createBackup(protection)`, `BackupPassphraseService` and the dialog,
     `BackupExportActions`, then `DriveBackupService`.
   - The toggle with its explanation, and the notes that follow the setting in the Backup card and the
     Drive actions. FR-004 and FR-005 are part of Story 1's acceptance, so the forgotten-passphrase
     warning ships with the toggle.
   - The restore side: validation split, `prepare` / `unlock`, `BackupUnlockForm`, `DataImportPage`.
   - The e2e round trips.
3. **Story 3 (P2)**: the end-to-end check that the toggle, the card note, the explanation and the Drive
   note change together.
4. **Docs** as listed in research §15.

Completion gates: `npm run lint`, `npm run typecheck`, `npm test -- --watch=false`, the full `npm run e2e`
(layout audit included), and `npm run e2e:smoke` for the `@smoke`-tagged encrypted round trip. Also
inspect 360px and 1280px screenshots in light and dark, and run quickstart §3 (performance) and §4 (text
editor check). These are implementation gates; this planning task has run none of them.
