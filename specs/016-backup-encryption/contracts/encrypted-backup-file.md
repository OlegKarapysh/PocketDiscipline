# Contract: Encrypted backup file (format version 1)

This extends [spec 014's backup file contract](../../014-data-export/contracts/backup-file.md). The name,
MIME type, encoding and header are unchanged. A plain file (`encrypted: false`) is exactly as spec 014
describes it. This contract defines the `encrypted: true` variant. `formatVersion` stays `1`, as spec 014
promised.

## Content

One JSON object, pretty-printed with two-space indentation. Each base64 value is a single line.

```json
{
  "format": "pocket-discipline-backup",
  "formatVersion": 1,
  "schemaVersion": 11,
  "appVersion": "0.0.0",
  "exportedAt": "2026-12-19T10:00:00.000Z",
  "encrypted": true,
  "encryption": {
    "algorithm": "AES-256-GCM",
    "kdf": "PBKDF2-SHA-256",
    "iterations": 600000,
    "salt": "AAECAwQFBgcICQoLDA0ODw==",
    "iv": "oKGio6Slpqeoqaqr",
    "ciphertext": "T67YKtWI+GkcXH8ueBRpvv/Dn00z0ByfKgELWgeKO09aNRVQ"
  }
}
```

The header fields mean what spec 014 says they mean. `data` is absent. The fields of `encryption` are
listed in [data-model.md](../data-model.md#backup-encryption-block).

## Plaintext

The plaintext is the UTF-8 encoding of `JSON.stringify(data)`. `data` is the object spec 014 would have
written under `data`: every table, rows as stored, with no indentation. Decrypting a file and parsing the
plaintext gives exactly the value a plain file of the same snapshot carries in `data`.

## Key

1. Normalise the passphrase to Unicode NFC. Do not trim it.
2. Encode it as UTF-8.
3. Run PBKDF2 with HMAC-SHA-256, the decoded `salt` and `iterations`, producing 256 bits.
4. Import the result as a non-extractable AES-GCM key.

With Web Crypto, that is `importKey('raw', …, 'PBKDF2')` followed by
`deriveKey({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations }, …, { name: 'AES-GCM', length: 256 }, false, […])`.

## Additional authenticated data

AES-GCM's `additionalData` is the UTF-8 encoding of this JSON text, built from the file's own values in
exactly this order:

```js
JSON.stringify([format, formatVersion, schemaVersion, appVersion, exportedAt, algorithm, kdf, iterations, salt, iv]);
```

Numbers are JSON numbers and strings are JSON strings. `salt` and `iv` are their base64 text, not the
bytes. For the example above:

```text
["pocket-discipline-backup",1,11,"0.0.0","2026-12-19T10:00:00.000Z","AES-256-GCM","PBKDF2-SHA-256",600000,"AAECAwQFBgcICQoLDA0ODw==","oKGio6Slpqeoqaqr"]
```

Changing any of these values in the file makes decryption fail. The values bound this way are the
versions, the export time and every key parameter.

## Encryption

AES-GCM with the decoded 12-byte `iv`, a 128-bit tag and the additional data above. `ciphertext` is the
base64 of Web Crypto's output: the encrypted bytes followed by the tag.

## Writer rules

1. Take the snapshot and build the header exactly as for a plain file (spec 014).
2. Draw 16 bytes for the salt and 12 bytes for the IV from `crypto.getRandomValues`, new for every file.
3. Write `iterations: 600000`.
4. Before deriving the key, check the size. For n plaintext bytes the `ciphertext` is 4·⌈(n + 16) / 3⌉
   base64 characters, and the rest of the file is fixed text. If the finished file would be larger than
   50 MiB (`MAX_BACKUP_BYTES`, spec 015's import limit), refuse with `BackupExportError` code
   `too-large` and write nothing. Readers would refuse such a file (reader rule 1).
5. Derive the key, encrypt, and write the envelope with `encrypted: true` and no `data`.
6. Keep no passphrase, key or plaintext after the file is built.

## Reader rules

They extend spec 014's reader rules and replace spec 015's step 4. They run in this order, and each step
stops on failure:

1. **Size and parse**, as spec 015 does: at most 50 MiB before reading, then UTF-8 JSON.
2. **Header**, as spec 015 does: the exact marker, positive integer versions, SemVer `appVersion`, an ISO
   UTC `exportedAt` and a boolean `encrypted`.
3. **Newer version** (`formatVersion`, `schemaVersion` or `appVersion` newer than the app's): refuse with
   `update-required`. This comes before anything about encryption.
4. **Plain file** (`encrypted === false`): the allowed top-level keys are the header plus `data`; an
   `encryption` key is invalid. Continue with spec 015's data checks.
5. **Encrypted file** (`encrypted === true`): the allowed top-level keys are the header plus `encryption`;
   a `data` key is invalid. `encryption` must be a plain object whose `algorithm` and `kdf` are strings.
   Anything else gives `invalid-header`.
6. **Method**: `algorithm` other than `AES-256-GCM`, or `kdf` other than `PBKDF2-SHA-256`, gives
   `update-required`, whatever other fields the block has. This comes before the field checks, so a file
   from a later spec that adds a method with its own parameters (Argon2id's memory cost, say) gets
   "Update the app first", not "damaged".
7. **Fields of this method**: the block must have exactly the six fields of this contract, each of its
   type. A missing, extra or wrongly typed field gives `invalid-header`.
8. **Parameters**:
   - `iterations` that is not a safe integer: `invalid-header`.
   - `iterations` above 10 000 000: `update-required`.
   - `iterations` below 600 000: `invalid-header`.
   - `salt`, `iv` and `ciphertext` must be canonical base64. Decoding and re-encoding must give back the
     same text, with no whitespace and correct padding. The salt must decode to 16 bytes, the IV to 12,
     and the ciphertext to at least 17. Anything else gives `invalid-header`.

   The file is now a **locked backup**. Show `exportedAt` and `appVersion`, then ask for the passphrase.
9. **Unlock**: derive the key and decrypt with the additional data rebuilt from the file. A rejection gives
   `wrong-passphrase`. The file stays locked, and the user may try again any number of times.
10. **Plaintext**: decode as UTF-8 with `fatal: true`, then `JSON.parse`. A failure gives `invalid-json`.
11. Continue with spec 015's data checks, upgrades and review on the parsed value, as for `data` of a plain
    file at `schemaVersion`.

Steps 1–8 never ask for a passphrase. A reader older than this spec stops at its own step 4 with
"Encrypted backups are not supported yet". That is expected and needs no change.

## Known-answer vector

Implementations must reproduce these bytes. The unit tests decrypt this vector, and encrypt with these
inputs and compare, so a change to the key, the additional data or the encoding fails.

| Input       | Value                                                                                 |
| ----------- | ------------------------------------------------------------------------------------- |
| Passphrase  | `Мій пароль ї 2026` (17 code points in NFC; the NFD spelling, 19 code points, must give the same result) |
| Header      | as in the example above                                                               |
| Salt        | bytes `00 01 02 … 0f` → `AAECAwQFBgcICQoLDA0ODw==`                                    |
| IV          | bytes `a0 a1 … ab` → `oKGio6Slpqeoqaqr`                                               |
| Iterations  | 600000                                                                                |
| Plaintext   | `{"users":[{"id":1}]}`                                                                |
| Ciphertext  | `T67YKtWI+GkcXH8ueBRpvv/Dn00z0ByfKgELWgeKO09aNRVQ`                                    |

The vector's plaintext is not a valid backup: it checks the cryptography only. Computed with Node 24's
Web Crypto on 2026-12-19 (research §1). Decrypting it with the additional data altered in any field
fails with `OperationError`.

## What a reader can rely on

- Whether a file is encrypted, when it was made and by which app version, without a passphrase.
- That a decrypted file's header and data are exactly what the writer wrote.
- Nothing about the data without the passphrase. The file's size reveals roughly how much history it
  holds.
