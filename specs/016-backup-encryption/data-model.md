# Data Model: Backup Passphrase Encryption

No database change. Schema 11 and its eleven tables stay as they are. What is new: a variant of the backup
file, one device setting outside the database, and in-memory types for the export and import flows.

## Backup header

The readable part of every backup file, plain or encrypted, as spec 014 defines it.

| Field           | Type    | Rule                                                                 |
| --------------- | ------- | -------------------------------------------------------------------- |
| `format`        | string  | Exactly `pocket-discipline-backup`                                   |
| `formatVersion` | integer | `1`                                                                  |
| `schemaVersion` | integer | `db.verno` of the writer                                             |
| `appVersion`    | string  | SemVer of the writer                                                 |
| `exportedAt`    | string  | ISO 8601 UTC instant of the snapshot                                 |
| `encrypted`     | boolean | `false` → `data` present. `true` → `encryption` present, `data` absent |

In code, `BackupHeader` holds the first five fields. `BackupEnvelope` (plain) is
`BackupHeader & { encrypted: false; data: BackupData }`, as today. The new `EncryptedBackupEnvelope` is
`BackupHeader & { encrypted: true; encryption: BackupEncryption }`.

## Backup encryption block

| Field        | Type    | Rule                                                                                     |
| ------------ | ------- | ---------------------------------------------------------------------------------------- |
| `algorithm`  | string  | `AES-256-GCM`. Another string → update required                                          |
| `kdf`        | string  | `PBKDF2-SHA-256`. Another string → update required                                       |
| `iterations` | integer | Written as 600 000. Read: 600 000 to 10 000 000; above → update required, below → invalid |
| `salt`       | string  | Canonical base64 of 16 random bytes                                                      |
| `iv`         | string  | Canonical base64 of 12 random bytes                                                      |
| `ciphertext` | string  | Canonical base64 of the AES-GCM output (ciphertext + 16-byte tag), at least 17 bytes     |

No other fields are allowed. Each file gets a fresh salt and IV. The exact checks and their order are in
[contracts/encrypted-backup-file.md](./contracts/encrypted-backup-file.md).

## Encryption setting

| Where                                             | Value                         | Meaning                    |
| ------------------------------------------------- | ----------------------------- | -------------------------- |
| `localStorage['pocket-discipline.backup-encryption']` | `"on"`                    | New backups are encrypted  |
|                                                   | absent, any other value, unreadable | Off (default)        |

- Owner: `BackupEncryptionSettingService`, with an `enabled` signal and `setEnabled(on)`. Turning it off
  removes the key. A value that is not `"on"` is removed on read, like `DriveConnectionService` does.
- It belongs to the device. It is not exported or restored, and a purge does not clear it (FR-002). When
  storage throws, the setting lives in memory for the session.
- Nothing about a passphrase is stored, here or anywhere (FR-006).

## Backup protection (in memory)

```ts
type BackupProtection = { encrypted: false } | { encrypted: true; passphrase: string };
```

`BackupPassphraseService.forBackup()` resolves to:

- `{ encrypted: false }` at once when the setting is off;
- `{ encrypted: true, passphrase }` after the dialog is submitted;
- `undefined` when the dialog is cancelled or closed.

`BackupExportService.createBackup(protection)` consumes it. Nothing keeps it afterwards.

## Locked backup (in memory)

What `BackupImportService.prepare(file)` returns for an encrypted file whose header and block passed every
check (reader rules 1–8). No passphrase has been tried yet.

| Field        | Meaning                                                        |
| ------------ | -------------------------------------------------------------- |
| `locked`     | `true`, which tells it apart from `ValidatedBackup`            |
| `header`     | `BackupHeader`, shown before unlocking (FR-014)                |
| `encryption` | The validated `BackupEncryption` block                         |

`unlock(locked, passphrase)` derives the key, decrypts, parses, and then runs exactly what `prepare()`
runs for a plain file: `validateData` at `header.schemaVersion`, the upgrade to the current schema, and
validation again when the data was upgraded. It returns the same `ValidatedBackup`, whose `envelope` is a
plain `BackupEnvelope` with the decrypted `data`. From there, `replace()` is unchanged.

## Import page states

`BackupImportState` gains two states:

```
idle ─select─▶ checking ─plain ok─▶ review ─▶ confirming ─▶ replacing ─▶ success
                  │  └─encrypted ok─▶ locked ─unlock─▶ unlocking ─ok─▶ review
                  │                     ▲                  │
                  │                     └─wrong passphrase─┘   (error shown, file kept)
                  └─any refusal─▶ error
```

- `locked`: the header (export time, app version) and the unlock form are shown. The review, safety
  export and "Replace data" are not.
- `unlocking`: the form is disabled and progress reads "Unlocking backup…". This state counts as busy.
- `wrong-passphrase` sends the page back to `locked` with the message. Any other failure after decryption
  (invalid JSON, invalid rows) sends it to `error`, as for a plain file.
- Selecting another file at any time supersedes the locked file through the existing generation counter.

## Errors

`BackupImportError['code']` changes:

- added: `'wrong-passphrase'`
- removed: `'encryption-unsupported'`

The messages are in [research §10](./research.md#10-errors) and
[contracts/encryption-ui.md](./contracts/encryption-ui.md#messages).

New on the export side: `BackupExportError`. `BackupEncryptionService.encrypt()` rejects with code
`'too-large'` when the encrypted file would be over `MAX_BACKUP_BYTES` (FR-022,
[research §13](./research.md#13-size-limit)), and with `'lock-failed'` when Web Crypto refuses to derive
the key or encrypt. A failure before encryption, such as reading the database, is not one of these.
Each message is the UI contract's fixed text.

## User profile (existing)

`lastExportedAt` is recorded exactly as specs 014, 015 and 017 define. An encrypted backup records it on
the same success events as a plain one. A restore sets it from the bound header's `exportedAt`.
