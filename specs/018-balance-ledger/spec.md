# Feature Specification: Balance Ledger

**Feature Branch**: `[018-balance-ledger]`

**Created**: 2026-12-29

**Status**: Implemented

**Input**: User description: "add the ledgerEntry and integrate it with the existing logic. this should allow us to trace the earnings"

## Clarifications

### Session 2026-12-29

- Q: Where are the entries shown? → A: Nowhere yet. They are stored, backed up and used by the app; a screen can come later.
- Q: What relies on the ledger? → A: Tracing and statistics. The stored balance stays, and each entry is saved together with the balance change it describes. The earnings chart and the monthly summary read the ledger instead of five separate tables.
- Q: What about the past? → A: Past earnings are copied in, and entries are only ever added: an undo adds a reversing entry.

## User Scenarios & Testing _(mandatory)_

### User Story 1 - Every Balance Change Leaves a Trace (Priority: P1)

Whatever moves the balance (a completed goal, a daily or one-off task, a focus session, a daily score, a spend, a claimed reward, an undo, a refund, the balance setup) also writes one ledger entry saying what it was, how much it moved, which day it counts on and what the balance was afterwards. The balance can be explained entry by entry.

**Why this priority**: This is the request. Today the balance is one number, and why it has its value can only be guessed from the tables that happen to remain.

**Independent Test**: Do each of these actions once and compare the stored entries with the actions: one entry each, and their amounts add up to the balance.

**Acceptance Scenarios**:

1. **Given** an active goal worth 200 ₴, **When** the user completes it, **Then** the balance grows by 200 ₴ and one entry of +200 ₴ names the goal and today.
2. **Given** a goal completed on Monday, **When** the user undoes it on Wednesday, **Then** the entry of Monday stays, a second one of −200 ₴ is added, and both count on Monday.
3. **Given** a balance of 50 ₴, **When** the user tries to spend 80 ₴, **Then** the spend is refused and there is no new entry.
4. **Given** a spend of 30 ₴, **When** the user reverts it, **Then** an entry of +30 ₴ is added on the day of the spend.
5. **Given** a balance of 120 ₴, **When** the user sets the balance up as 1,000 ₴, **Then** one entry of +880 ₴ records the setup.

---

### User Story 2 - The Past Is in the Ledger Too (Priority: P1)

After the update, the ledger already holds the earnings and spends the app has on record. The Today page's chart and monthly summary now read the ledger and show the figures they showed before.

**Why this priority**: The statistics read the ledger, so without the past they would start from zero.

**Independent Test**: On a database of the previous version with earnings of every source, note the daily and monthly figures, update, and compare them.

**Acceptance Scenarios**:

1. **Given** a database of the previous version, **When** the app opens after the update, **Then** every recorded earning and spend has an entry on its own day, and the entries add up to the balance.
2. **Given** the records do not explain the whole balance (a balance setup, a deleted goal, history imported without touching the balance), **When** the past is copied in, **Then** one adjustment entry holds the difference, and the statistics do not count it as an earning.
3. **Given** any period, **When** the user opens the Today page after the update, **Then** its figures equal those of the previous version.

---

### User Story 3 - Imports and Backups Keep It Complete (Priority: P2)

History imported from a jar statement or a Telegram export appears in the statistics as before and leaves the balance alone. A backup carries the ledger, and an older backup gets one when it is restored.

**Why this priority**: Imports and restores write the same tables. A ledger that missed them would make the statistics wrong.

**Independent Test**: Import a statement, then export, purge and restore. The statistics, the balance and the entries match those before the purge.

**Acceptance Scenarios**:

1. **Given** a jar statement, **When** it is imported, **Then** each imported earning and spend has an entry on its day, one adjustment entry cancels them out, and the balance is unchanged.
2. **Given** a daily score of 10 that paid 500 ₴, **When** a Telegram import replaces it with an 8, **Then** the day's earnings become 0 ₴, the +500 ₴ entry stays, and the balance is unchanged.
3. **Given** a backup made before the ledger existed, **When** it is restored, **Then** it gets the same entries the database update would have given it.

---

### Edge Cases

- **A reward of 0 ₴** (a low daily score, an old reward rounded down): nothing moved, so there is no entry.
- **Undo after travelling**: The reversing entry counts on the day of the entry it takes back, not on the day the device's current time zone gives.
- **Completed again after an undo**: The new completion is a new entry on its own day.
- **Undo below zero**: Undoing a goal may take the balance below zero (spec 003); the entries still add up to it.
- **Renamed or deleted since**: An entry keeps the title it was written with. Deleting a goal, a task or a reward removes no entry.
- **A second tab still on the previous version**: It changes the balance without an entry. The app adds the missing entries the next time it opens.
- **Purge**: Clears the ledger with everything else.
- **Time zones**: A goal, one-off task or focus session used to move to another day when the device changed its time zone. Its day is now fixed when the entry is written, as it always was for daily tasks and scores.

## Requirements _(mandatory)_

### Architectural Constraints

- **AC-001**: The ledger is written and read by several slices, so its model and service live in `core/`, and its database upgrade in `database/`. No slice may import another for it.
- **AC-002**: Feature MUST NOT introduce unnecessary external dependencies.
- **AC-003**: Code design MUST adhere to SOLID principles and established developer best practices.
- **AC-004**: The feature adds no UI of its own.

### Functional Requirements

- **FR-001**: Every change of the balance MUST add exactly one ledger entry in the same all-or-nothing operation as the change and the record it belongs to. A refused or failed change MUST leave no entry.
- **FR-002**: An entry MUST hold its source (goal, daily task, one-off task, focus session, daily score, withdrawal, balance setup or adjustment), a reference to the record it came from, a title, a signed amount in whole hryvnias, the day it counts on, the time it happened and the balance after it.
- **FR-003**: Entries MUST NOT be changed or removed by any action except a purge and a restore, which replace all data.
- **FR-004**: Taking a change back (undoing a goal or a one-off task, reverting a withdrawal) MUST add an entry of the opposite amount that counts on the same day as the entry it takes back.
- **FR-005**: The amounts of all entries MUST add up to the balance.
- **FR-006**: A change of 0 ₴ MUST NOT add an entry.
- **FR-007**: The update MUST add an entry for every earning and withdrawal already on record, on the day it counted on before, and then at most one adjustment entry so that FR-005 holds.
- **FR-008**: The Today page's earnings chart and monthly summary MUST be computed from the ledger. For any existing data they MUST show the figures they showed before.
- **FR-009**: Withdrawals, the balance setup and adjustments MUST NOT count as earnings.
- **FR-010**: The jar and Telegram imports MUST add entries for the history they write and at most one adjustment entry that cancels them out, and MUST NOT change the balance (spec 010 FR-014, spec 012 FR-015). When an import changes what a recorded day earned, the difference is added as an entry.
- **FR-011**: When the balance differs from the ledger as the app opens, the app MUST add the entries that are missing. A failure to do so MUST NOT keep the app from opening.
- **FR-012**: A backup MUST contain the ledger. Restoring a backup from before the ledger MUST add the entries FR-007 describes; restoring a newer one MUST keep its entries as they are.

### Key Entities

- **Ledger Entry**: One change of the balance, or one piece of history an import or the update brought in. Never edited. See [data-model.md](./data-model.md).
- **Adjustment**: A ledger entry that belongs to no single record. It holds the part of the balance the other entries do not explain, and says why.

## Success Criteria _(mandatory)_

### Measurable Outcomes

- **SC-001**: After any sequence of the app's actions, the entries add up to the balance exactly.
- **SC-002**: For any stored history, every daily and monthly figure on the Today page equals the previous version's.
- **SC-003**: Every one of the nine actions that change the balance leaves an entry that names its record.
- **SC-004**: With a year of heavy use (about 15,700 records), the one-time update finishes within 5 seconds on a desktop, and opening the app afterwards costs one extra record read. (First set at 10 seconds for five years of records; that takes 13, nearly all of it the browser writing them. See [research.md](./research.md).)
- **SC-005**: A backup exported and restored gives back the same entries, balance and statistics.

## Assumptions

- The stored balance stays the one the app shows and checks. Deriving it from the entries is a later step, possible once no tab can run a version that does not write them.
- Scores imported in the past look like scores entered in the app, so the update cannot tell which of them were paid. The adjustment entry covers the difference.
- Focus statistics, daily score statistics and spending analytics keep reading their own tables: they show more than money.
- Out of scope: a screen for the entries, editing them, and undoing from them.
