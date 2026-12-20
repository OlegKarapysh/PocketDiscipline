# Research: Backup Passphrase Encryption

Each section resolves one planning question. "Measured" means run on 2026-12-19 in Node 24.19 (the
version the unit tests run on) with a scratch script outside the repository; nothing was committed.

## 1. Algorithms

**Decision**: PBKDF2-HMAC-SHA-256 with 600 000 iterations and a 16-byte random salt derives a 256-bit
AES-GCM key. AES-256-GCM with a 12-byte random IV and a 128-bit tag encrypts the data. Both come from
the browser's Web Crypto API (`crypto.subtle`). The key is non-extractable and lives only for one
operation.

**Rationale**:

- Web Crypto is in every browser the app supports and needs no package (AC-002, constitution II).
  It is available only in secure contexts; the app is served over HTTPS and from `localhost`.
- AES-GCM is authenticated encryption: a changed byte in the ciphertext, the IV or the additional
  data fails decryption with `OperationError` (FR-010; measured).
- PBKDF2 is the only password-based KDF in Web Crypto. 600 000 iterations is OWASP's current
  recommendation for PBKDF2-HMAC-SHA-256 (Password Storage Cheat Sheet).
- Measured: one derivation takes 75–81 ms in Node on the development machine. A phone, or a desktop
  browser slowed four times, should stay under 1 s, well inside SC-002's 3 s. Quickstart §3 measures
  it in real browsers.
- A fresh salt and IV per file make two backups of the same data with the same passphrase differ
  (FR-010). With a new key per file, IV reuse under one key cannot happen.
- Measured in Chromium (2026-12-19, T040; production build, Playwright's Chromium on the development
  machine, spec 014's 29,533-row five-year workload, 5,483,850-byte encrypted file): `deriveKey` takes
  59–95 ms and runs off the main thread, so a 4× CPU slowdown, which throttles only the main thread,
  leaves it unchanged; AES-GCM takes 2–3 ms at 1× and 9–14 ms at 4×. From "Lock and continue" to the
  download starting: 397–554 ms at 1×, 760–849 ms at 4×. From "Unlock" to the review: 292–390 ms at 1×,
  645–1,136 ms at 4×. Both are well inside SC-002's 3 s. The reference phone was not at hand; the 4×
  slowdown is the stand-in SC-002 allows.

**Alternatives considered**: Argon2id or scrypt are stronger against GPU guessing, but Web Crypto has
neither, and a WebAssembly or JavaScript library is a new dependency. Rejected for this spec. The
encryption block names its algorithms, so a later spec can add Argon2id without a format break
(§4). AES-CBC + HMAC needs two keys and hand-built authentication; GCM does both in one call.

## 2. What is encrypted, and compression

**Decision**: The plaintext is `JSON.stringify(data)` (compact, no indentation) encoded as UTF-8. The
header stays outside, readable. No compression.

**Rationale**:

- `data` is exactly what spec 015's `validateData()` already checks, so decryption returns the same
  input as reading a plain file, and every rule of spec 015 runs unchanged (FR-013).
- Compact JSON is smaller than the pretty-printed plain file, and base64 adds a third back (§5). For
  spec 014's five-year workload the encrypted file is about the size of the plain one, 7–8 MiB (§13).
  Spec 015's larger 78,475-row probe gave 14.93 MiB plain. Measured: AES-GCM over 15 MiB takes 5 ms and
  base64 takes 88 ms. That is far below the 50 MiB import limit and SC-002.

**Alternatives considered**: gzip with `CompressionStream` before encrypting would make files about
ten times smaller. But a decompression bomb would need its own streaming size limit, and size is not a
problem today. Rejected; a later spec can add it behind a new `algorithm` value.

## 3. Binding the header (additional authenticated data)

**Decision**: The AES-GCM additional data is the UTF-8 of
`JSON.stringify([format, formatVersion, schemaVersion, appVersion, exportedAt, algorithm, kdf, iterations, salt, iv])`,
built from the file's own values. The exact byte layout is in
[contracts/encrypted-backup-file.md](./contracts/encrypted-backup-file.md#additional-authenticated-data).

**Rationale**: Spec 015 sets `lastExportedAt` from the header's `exportedAt` and decides on
`schemaVersion` how to upgrade the data. If either could be edited without notice, a tampered file
could restore with the wrong upgrade path or a false backup time. Binding the KDF parameters too
means a lowered iteration count fails decryption as well. A JSON array of primitives has a fixed
serialisation, so the reader rebuilds the same bytes without a canonicalisation library.

**Alternatives considered**: Encrypting the header too would break spec 014's promise that the header
stays readable (FR-014; spec 014 FR-010). Hashing the whole outer JSON text would make the result
depend on whitespace.

## 4. Envelope shape and reading unknown parameters

**Decision**: An encrypted file is the spec 014 envelope with `encrypted: true`, no `data`, and an
`encryption` object: `algorithm`, `kdf`, `iterations`, `salt`, `iv`, `ciphertext`. `formatVersion`
stays 1. A reader, in this order:

- refuses as **invalid** a missing block, or one whose `algorithm` or `kdf` is not a string;
- refuses as **update required** a block whose `algorithm` or `kdf` it does not know, whatever its
  other fields are, because a later method brings parameters of its own;
- for a known method, refuses as **invalid** a field of the wrong type, a missing or unknown extra
  field, or a salt, IV or ciphertext that is not canonical base64 or has the wrong decoded length;
- refuses as **update required** an `iterations` above 10 000 000, and as **invalid** one below
  600 000.

None of these asks for a passphrase (FR-015).

**Rationale**: The field names follow spec 014's compatibility promise
(`encryption: { algorithm, kdf, salt, iv, ciphertext }`), plus `iterations` so the cost can rise
later. The upper bound keeps a hostile file from freezing the device with a huge derivation; a
future app that raises the cost past it has to ship a reader that accepts it, so "update required"
is the honest answer. The lower bound is what this app writes: a smaller count can only come from
editing the file.

**Alternatives considered**: A nested `kdf: { name, hash, iterations, salt }` object. It is more
general but needs more validation for the same information, and the `kdf` name already fixes the
hash.

## 5. Text encoding of binary values

**Decision**: Standard base64 (RFC 4648 §4, with padding), written as one line per value. A private
helper of `BackupEncryptionService` encodes with `btoa` over 32 KiB chunks and decodes with `atob`.
The reader also checks that re-encoding the decoded bytes gives back the same text, so a value has
exactly one valid spelling.

**Rationale**: `Uint8Array.prototype.toBase64` and `fromBase64` are new (measured: not in Node 24), so
the unit tests could not run them. Chunking keeps `String.fromCharCode.apply` under engine argument
limits. Measured: 15 MiB in 88 ms.

**Alternatives considered**: `FileReader.readAsDataURL` is asynchronous, but it only encodes and is
awkward to test. Hex doubles the size.

## 6. The passphrase as typed

**Decision**: The app normalises the passphrase to Unicode NFC, then encodes it as UTF-8. It is never
trimmed. It must be at least 8 code points long. Input fields accept at most 256 characters
(`PASSPHRASE_MAX_LENGTH`, shared by the backup dialog and the restore form). The reader does not
check the length; it just derives a key.

**Rationale**: NFC makes "ї" typed as one code point on a phone and as "і" + U+0308 on a desktop give
the same bytes (FR-007, edge case "Non-English passphrase"). Counting code points rather than UTF-16
units keeps an emoji from counting as two. 256 is far above what password managers generate and
keeps the field inside the layout audit's worst case, the same role `text-length.const.ts` plays for
other fields.

**Alternatives considered**: NFKC would also fold look-alike characters, which changes what the user
typed. A strength estimator is out of scope (spec Assumptions).

## 7. Where the setting lives

**Decision**: `localStorage` key `pocket-discipline.backup-encryption`, holding `"on"` while
encryption is on and absent while it is off. `BackupEncryptionSettingService` exposes it as a signal,
following `DriveConnectionService`: it reads once, writes through, and falls back to memory when
storage throws.

**Rationale**: The setting belongs to the device (FR-002). Outside Dexie, a backup cannot carry it and
a restore or purge cannot change it, exactly like the Drive connection (spec 017 research §8). A
missing or unreadable value means off, which is the default (FR-001) and matches what the user saw
before.

**Alternatives considered**: A field on the `users` row would be exported and restored, so restoring
an old plain backup would quietly turn encryption off. Rejected.

## 8. Asking for the passphrase without breaking the tap rules

**Decision**:

- **Export / Download / safety export**: the tap opens the passphrase dialog first. On submit, the
  file is built and encrypted, then shared or downloaded. If the share sheet refuses because the tap
  has expired, the existing `'needs-tap'` path holds the prepared, already encrypted file and shows
  "Share" for a second tap (spec 014). The passphrase is not kept for that second tap; only the
  finished file is.
- **Back up to Drive**: `DriveBackupService.backUp()` asks Google for the token first, as now, still
  inside the tap. Only then does it open the passphrase dialog, and then it builds, encrypts and
  uploads. Cancelling the dialog ends the backup as `DriveError('cancelled')`, which already shows
  nothing and leaves "Last backup" alone (FR-008).

**Rationale**: Google's window and `navigator.share` both need a recent user activation. A dialog in
between, plus key derivation, can use up Chrome's 5-second activation window. Asking Google first
keeps spec 017's "first statement in the tap" rule (its google-access contract) intact. The share
path already has a working second-tap fallback, because `createBackup()` was already asynchronous.

**Alternatives considered**: Asking for the passphrase before the Drive token. If Google's window then
fails, the flow lands in "needs-tap" and the user has typed the passphrase for nothing; the passphrase
would also have to stay in memory across that extra tap. Rejected.

## 9. One service for each job

**Decision**: Three new services and two new components in the backup slice:

| Unit                             | Role                                                                                                             |
| -------------------------------- | ---------------------------------------------------------------------------------------------------------------- |
| `BackupEncryptionService`        | Derives the key, encrypts `data` into an encryption block, decrypts a block back into `data`. No UI, no storage. |
| `BackupEncryptionSettingService` | The device setting (§7).                                                                                         |
| `BackupPassphraseService`        | `forBackup()`: when the setting is off, returns plain at once; when it is on, opens the dialog. Cancelling returns `undefined`. |
| `BackupPassphraseDialog`         | The two-field dialog with show/hide, opened only by `BackupPassphraseService`.                                    |
| `BackupUnlockForm`               | The restore prompt on the import page: one field, "Unlock", emits the passphrase.                                |

`BackupExportService.createBackup(protection)` takes a `BackupProtection` and stays the only place
that builds a backup file, for share, download and Drive alike. `BackupImportService.prepare(file)`
returns either a `ValidatedBackup` or a `LockedBackup`; `unlock(locked, passphrase)` turns a
`LockedBackup` into a `ValidatedBackup` through the same checks.

**Rationale**: Each unit has one reason to change (constitution IV): cryptography, a device
preference, a prompt, a form. `BackupExportActions` and `DriveBackupActions` both get the passphrase
from `BackupPassphraseService`, so the off/on branch is written once. The suffixes follow existing
roles in the slice (`…Service`, `…Dialog`, `…Form` as in `daily-task-form`).

**Alternatives considered**: Encrypting inside `BackupExportActions` would leave Drive with a second
copy. Making `createBackup()` open the dialog would put UI inside a data service.

## 10. Errors

**Decision**: `BackupImportError` gains `'wrong-passphrase'` and loses `'encryption-unsupported'`.
Mapping:

| Situation                                                            | Code               | Message                                                                     |
| -------------------------------------------------------------------- | ------------------ | --------------------------------------------------------------------------- |
| `subtle.decrypt` rejects (wrong passphrase, changed bytes or header) | `wrong-passphrase` | "Wrong passphrase, or the file is damaged. Check the passphrase and try again." |
| Decrypts, but the plaintext is not UTF-8 or not JSON                 | `invalid-json`     | Existing message                                                            |
| Decrypts to JSON that fails spec 015's checks                        | existing codes     | Existing messages                                                           |
| Block missing or malformed (§4)                                      | `invalid-header`   | "This encrypted backup is incomplete or damaged."                           |
| Unknown `algorithm`/`kdf`, or `iterations` above the bound           | `update-required`  | Existing "Update the app first to import this backup."                      |

**Rationale**: GCM cannot tell a wrong key from altered bytes, so one message names both (FR-015).
After a successful decryption the bytes are the writer's own, so a later failure is a real content
problem and keeps spec 015's precise messages.

## 11. Keeping the screen responsive

**Decision**: No Web Worker. `subtle.deriveKey`, `encrypt` and `decrypt` are asynchronous and run off
the main thread in Chromium, Firefox and WebKit. The main-thread work left is `JSON.stringify` (also
done for plain exports today) and base64 (88 ms for 15 MiB, measured). Quickstart §3 checks FR-019
with a slowed CPU. If it fails, move stringify + encrypt into a worker generated by the Angular CLI;
that would be a task, not a format change.

**Rationale**: A worker adds a build entry point and message passing for about 100 ms of work.

**Measured** (2026-12-19, T040, same setup as §1, long tasks from a `PerformanceObserver`, three runs
each): no main-thread task runs while key derivation is running. The first measurement found a
500–830 ms task after encryption and a 540–710 ms task around decryption at 4×; CPU profiles put most
of it in base64, which spread each 32 KiB chunk into `String.fromCharCode` and decoded through
`atob`'s binary string. `encoding/base64.ts` now builds chunks from a 256-entry table and decodes the
text directly; the same tasks then measured:

| Step at 4× | Longest main-thread task | What it holds |
| --- | --- | --- |
| Plain download (spec 014, for comparison) | 121–140 ms | stringify, `File` |
| Encrypted download | 199–253 ms | base64 of the ciphertext, the envelope's stringify, `File` |
| Picking an encrypted file | 198–255 ms | parse and the encryption block's checks; a plain file's pick is the same spec 015 path |
| Unlock | 431–547 ms | decrypt's result decoded and parsed, then spec 015's validation, upgrade and second validation in one task |

At 1× no task exceeds 154 ms. The unlock task is mostly spec 015's row validation (`validateRow`,
`isoInstant`, `validateData`), which a plain import also runs; moving stringify and encryption into a
worker, as this section proposed, would shorten the export task but not this one.

**Owner decision** (2026-12-19): accepted as measured. No worker: SC-002 holds with a wide margin, no
task runs during key derivation, and the longest task is spec 015's validation, which plain imports
already run.

## 12. The passphrase in memory

**Decision**: The passphrase exists in the dialog's or form's signal model, then as one argument
passed down to `deriveKey`. The dialog and form reset their model when they close or submit. No
service keeps it in a field or signal. It never reaches logs, `SnackBarService` or error messages,
because errors are built from fixed strings (FR-018). The derived `CryptoKey` is non-extractable and
goes out of scope after one call.

**Rationale and limit**: JavaScript cannot wipe a string from memory; the garbage collector frees it
later. `docs/security.md` says so instead of claiming more (AC-005).

## 13. Size limit

**Decision**:

- **Import**: keep spec 015's check. The file must be at most 50 MiB (`MAX_BACKUP_BYTES`) before it is
  read, encrypted or not. The decrypted plaintext is smaller than three quarters of the file (base64
  plus a 16-byte tag), so it needs no second check.
- **Export**: an encrypted backup that would be over `MAX_BACKUP_BYTES` is refused before the key is
  derived (FR-022). The size is known from the plaintext length: the ciphertext is 4·⌈(n + 16) / 3⌉
  base64 characters for n plaintext bytes, and the header and the rest of the block are fixed text.
  `BackupEncryptionService.encrypt()` rejects with `BackupExportError` code `too-large`, and nothing is
  shared, downloaded or uploaded. Plain export keeps spec 014's behaviour and does not refuse large
  data.

**Measured** (2026-12-19, Node 24 scratch probe outside the repository, spec 014's five-year row
counts with approximate schema-v11 row shapes):

| Workload                                                         | Plain file | Encrypted file | Encrypted ÷ plain |
| ---------------------------------------------------------------- | ---------: | -------------: | ----------------: |
| Spec 014 §4.2 text (titles 32, notes 64 characters)              |   7.94 MiB |       7.68 MiB |              0.97 |
| Every title at 100 characters, every withdrawal with 1000-character notes |   9.71 MiB |      10.04 MiB |              1.03 |

Compact JSON saves the pretty-printed file's indentation, and base64 adds a third back. The more a
row is one long string, the less indentation there is to save, so the ratio rises towards
4/3 × (compact ÷ pretty), about 1.25 for a row that is mostly a 1000-character note. That is the
worst case.

**Rationale**: Encrypted and plain files of real histories are about the same size, and a five-year
history is about a sixth of the limit. But a history whose plain backup is between about 40 and 50 MiB
could give an encrypted file over the limit, which no import would accept. Refusing it at export
means the app never makes an encrypted backup it cannot restore. The message suggests a plain
backup, which still fits (spec edge case "File size limit").

**Alternatives considered**: Raising the import limit for every file to 67 MiB (50 × 4/3) changes
spec 015's limit and the picker's text for a case no real history is near. Only documenting the
growth leaves the app able to write a backup it then refuses. Both rejected by the owner on
2026-12-19.

## 14. Test seams

**Decision**:

- **Unit tests** use the real Web Crypto. Vitest's jsdom environment copies jsdom's `Crypto` class but
  not the `crypto` instance (`node_modules/vitest/dist/chunks/index.DC7d2Pf8.js`, the global key
  list), so `globalThis.crypto` stays Node's, which has `subtle`. The first test task confirms this
  with a real round trip. Tests use the production 600 000 iterations (about 80 ms each, measured), so
  keep the number of derivations per spec file small. The service exposes no iteration override just
  for tests.
- The contract's known-answer vector
  ([contracts/encrypted-backup-file.md](./contracts/encrypted-backup-file.md#known-answer-vector)) pins
  the byte layout, so a refactor that changes the additional data or the encoding fails a test.
- **e2e**: real Chromium crypto. Encrypted export → download → purge → import through the UI. Drive
  restore uses the existing `e2e/src/google-drive.fake.ts`, which stores whatever bytes it gets.

## 15. Documents that change

- `docs/security.md`: a "Backup encryption" section (what is protected, what is not, the algorithms,
  the in-memory limit of §12), and the Google Drive bullet that says uploads are plain.
- `docs/schema.md`: the `pocket-discipline.backup-encryption` key under "Browser storage outside the
  database".
- `specs/014-data-export/contracts/backup-file.md`: "Rules for readers" step 4 and the compatibility
  section point to this spec's contract.
- `specs/015-data-import/contracts/restore-file.md` step 4 and `restore-operation.md`'s
  `encryption-unsupported` row: replaced by the unlock step.
- `specs/014-data-export/spec.md`'s "What is backed up" assumption names the second
  device setting.
