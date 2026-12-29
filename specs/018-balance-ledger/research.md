# Research: Balance Ledger

## 1. Ledger beside the balance, not instead of it

- **Decision**: `users.balance` stays. `UserService`, the only writer of it, adds the entry in the same transaction. `addBalance` and `spend` take the entry's origin as a required argument, so a caller that forgets it does not compile.
- **Rationale**: The user chose it. Dexie reopens an upgraded database for a tab that still runs the old code (found in the review of PR #66), and that tab would change a balance that no longer counts.
- **Alternatives considered**: Deriving the balance. Possible later: the entries already add up to it.

## 2. History that never touched the balance

- **Decision**: Imported rows get ordinary entries, followed by one adjustment that cancels them out.
- **Rationale**: The sum stays equal to the balance with no exception to remember, and the statistics stay complete.
- **Alternatives considered**:
  - A flag on each entry that says whether it counts towards the balance. Rejected: every sum has to respect it, and for scores imported in the past the right value is unknown.
  - Leaving imports out. Rejected: spec 010 SC-002 wants them in the dashboard's earnings.

## 3. One reconciliation instead of five writers

- **Decision**: The upgrade, the backup transformation, the imports and the check on opening all call `LedgerReconciliationService`. It works on plain arrays, so the database and a detached backup share it.
- **Rationale**: The rules for what a row earned and on which day would otherwise be written four times and drift. Comparing with what is already recorded also covers an import that replaces a score, and makes a second run harmless.
- **Alternatives considered**: Entries written by each import. Rejected: a Telegram import recalculates existing days, so it would need the same comparison anyway.

## 4. Noticing a change without an entry

- **Decision**: Each entry stores the running total. On opening, the last entry's total is compared with the balance, and only a difference starts the reconciliation. The total is counted from the previous entry and never copied from the balance, so a gap stays visible until it is closed.
- **Rationale**: One record is read instead of the whole ledger on every start. "Balance after" is also what a statement shows.
- **Alternatives considered**: Summing the ledger on every start (grows with use, and nothing can be read until it is done). A counter on the `users` row (a second place that has to agree with the entries).
- **Limit**: Old-version changes that cancel out exactly are not noticed until the next difference.

## 5. Which day a reversal counts on

- **Decision**: The day of the entry it takes back, read from the ledger.
- **Rationale**: The Today page has always removed an undone goal from the day it was completed. Dating the reversal today would draw a negative bar. Working the day out again from `completedAt` gives another day once the device has changed its time zone.

## 6. Key type

- **Decision**: An auto-incremented number, unlike the UUIDs of other tables.
- **Rationale**: The running total needs one definite order. Imports write many entries within a millisecond, so a timestamp cannot give it.

## Measured cost

Chromium on a desktop with a production build, 2026-12-29. The rows are those of `largeBackupFixture`, 43 records a day. "Slow CPU" is a 4x slowdown.

| Records | First opening, with the update | On a slow CPU | Later openings | Backup before → after |
| ------- | ------------------------------ | ------------- | -------------- | --------------------- |
| 5,166 (4 months)  | 1.4 s | 7 s  | 0.4 s | 0.7 → 1.6 MiB |
| 15,701 (1 year)   | 2.9 s | 12 s | 0.4 s | 2.2 → 4.8 MiB |
| 78,481 (5 years)  | 13 s  | 55 s | 0.4 s | 11.1 → 24.1 MiB |

Writing the five-year ledger with these two indexes takes 9.6 s in an empty page without the app, 5.4 s with no index at all, so the update cannot be made much faster and still store an entry per record. It runs once, in one transaction: closing the app during it changes nothing, and the next opening starts it again.

The ledger roughly doubles a backup. Five years of heavy use still fit in the 50 MiB an import accepts, encrypted too (about 32 MiB).
