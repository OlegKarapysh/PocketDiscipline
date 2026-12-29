# Pocket Discipline - Database Schema

The application uses **Dexie.js** (IndexedDB wrapper) for local storage.

All application data is consolidated in a single database:

- **`pocket-discipline-db`** (`DbService`) - Main application database

### Browser storage outside the database

App data lives only in the database. Two device settings live beside it in `localStorage`:

- **`pocket-discipline.drive-connection`** (`DriveConnectionService`): the Google account this device backs
  up to (`{ email, displayName, connectedAt }`), absent when Google Drive is not connected. It belongs to
  the device, not to the data: backups do not carry it, restoring a backup does not change it, and a purge
  does not clear it. The user ends it with "Disconnect". Google's access token is never stored anywhere;
  it is held in memory only (spec 017).
- **`pocket-discipline.backup-encryption`** (`BackupEncryptionSettingService`): `"on"` when "Encrypt
  backups" is on, absent when it is off; any other value counts as off and is removed. Like the Drive
  connection it belongs to the device: backups do not carry it, restoring a backup does not change it, and
  a purge does not clear it. The passphrase is never stored anywhere (spec 016).

---

## Database (`pocket-discipline-db`)

Defined in: `src/app/database/db.service.ts` — the persistence composition root. It sits outside
`core/` deliberately: the Dexie schema is version-ordered and cannot be split across feature
folders, so this one file is allowed to know every slice. The row interfaces below live in
`src/app/core/models/`.

**The database name and every existing `version(N).stores({...})` block are load-bearing.** Changing
either discards existing users' IndexedDB data. Add a new version; never edit an old one.

The current version is **13**. IndexedDB itself reports ten times that, 130: Dexie multiplies its
version numbers by 10.

### Backup-import compatibility

Every new database schema version MUST define and test the corresponding backup-import
transformation from the previous version, including an explicit identity transformation when the
stored backup shape is unchanged. Restore applies these transformations in order and validates the
complete current-schema result before writing any device data. Keep them consistent with the
database upgrade rules; see spec 015 in `specs/015-data-import/spec.md`.

An export runs the same validation on the file it is about to make. When a restore would refuse it, the
export repairs the stored rows as the version 12 upgrade below does and tries once more, and if that is not
enough it makes no file (spec 014, FR-021). So whatever a service can store must pass
`BackupValidationService`, or the user can no longer back up at all.

The version 12 upgrade (`database/row-repair-migration.service.ts`) repairs what older versions could
store and a restore refuses:

- A reward or withdrawal whose category is gone moves to `cat-general`, as deleting the category does. It
  took a second tab: one deleted the category while the other still had it picked in an open form.
- A `dailyTasks.difficulties[].baseReward` or `dailyTaskCompletions.rewardEarned` that is negative or not a
  number becomes 0. The daily task form accepted such rewards until October 2026. The balance is not changed,
  and a level that pays 0 stays impossible to complete until the task is edited.

The upgrade alone is not enough, which is why an export repairs too: a tab still running the previous version
is closed by the upgrade, but Dexie reopens the upgraded database for it, and it goes on writing by its old
rules until it is reloaded.

### Money

Every money field is an **integer number of whole hryvnias**: there are no kopiykas anywhere in the
app, so sums and differences are exact. Up to version 8 nothing stopped a fraction from being stored
(a reward cost of 12.50 ₴, a balance that drifted to 0.09999999999999432 ₴). The version 9 upgrade
(`database/money-rounding-migration.service.ts`) rounds every existing money value with `Math.round`,
including each `dailyTasks.difficulties[].baseReward`, and leaves a value that is not a number as it
is. The legacy `PomodoroDatabase` import, which runs on `ready` after the upgrade, rounds its rewards
the same way as it copies them. It is skipped once the profile has `lastExportedAt`: a profile that has
been backed up is authoritative, and old sessions must not be written over it.

What is stored is what is shown: `MONEY_FORMAT` (`shared/constants/money-format.const.ts`), which
`<app-amount>` and the `money` pipe use, shows no decimals. Every calculation that can produce a
fraction (the streak bonuses, the daily score bonus, the pomodoro tiers, averages and chart axes)
rounds to whole hryvnias where it is computed. Money inputs follow one rule, `moneyAmount()` in
`shared/validators/money-amount.ts`: required, a whole number, from 1 ₴ to 10 000 000 ₴; a form can
add a lower maximum of its own (quick spend's balance). The balance setup is the one input that
lowers the floor to 0 ₴. `WithdrawalService`, `RewardsService`,
`GoalService`, `DailyTasksService` and `TaskService` also reject a non-integer amount, so a caller outside the forms
cannot store one.

The money fields are `users.balance`, `goals.rewardValue`, `tasks.rewardValue`,
`dailyTasks.difficulties[].baseReward`, `dailyTaskCompletions.rewardEarned`,
`dailyScores.rewardEarned`, `pomodoroSessions.rewardEarned`, `pomodoroRewardRates.baseReward`,
`withdrawals.amount`, `rewards.cost`, `ledger.amount` and `ledger.balanceAfter`.
A new money field is stored in whole hryvnias too.

### Imported rows

The jar import (`features/jar-import/`, spec 010) writes history from a monobank jar statement. Its
rows in `dailyTaskCompletions`, `pomodoroSessions`, `goals` and `withdrawals` are **not UUIDs**: their
id is `jar-<YYYYMMDDHHmm>-<closing balance in kopiykas>`, taken from the statement row's bank time and
the jar's balance after it (`jar-202609081930-123450` for 19:30 on 8 September 2026, closing at 1 234.50 ₴). That pair is unique within a statement and the
same in every export, so importing the same or an overlapping statement writes only the rows that are
missing. A pomodoro row of several sessions gives its second and later sessions a `-2`, `-3`… suffix.
Imported `dailyScores` are keyed by `date` like any other score, with `createdAt` set to the row's time.
Daily tasks the import creates keep UUIDs. The import never changes `users.balance`: like the Telegram score
import, it traces the history it writes in `ledger` and cancels it out there with one adjustment.

### Tables

#### `users`

**Primary Key**: `id`  
**Description**: Stores the user profile and their overall balance (virtual currency/reward points).
Apart from seeding, a purge, the version 9 rounding and a backup restore, only `UserService` changes the
balance: `addBalance` credits it, or takes a credit back even if that leaves it below zero, and `spend`
debits it and rejects when the balance is too low. Both reject an amount that is not a whole number, and
record the change in [`ledger`](#ledger-version-13) with the origin they are given. Call them inside a
transaction over the table of the row they belong to, `users` and `ledger`, so a rejected amount undoes that
write too.
The balance can be set up once in Settings (`UserService.setUpBalance`): it replaces the balance and
records `balanceSetUpAt`, and a second setup is refused. A purge reseeds the row without that field,
so the setup is available again. The field has no index, so it needed no schema version.
The backup slice (`features/backup/`, specs 014 and 017) writes `lastExportedAt` only after a successful
share, download, or confirmed Google Drive upload; a purge clears it. This optional field has no index and
needs no schema version.

```typescript
export interface User {
  id: number; // Always 1 (single user app)
  name: string;
  balance: number; // Whole hryvnias. The current accumulated reward balance
  balanceSetUpAt?: number; // timestamp of the one-time balance setup; absent until it is used
  lastExportedAt?: number; // timestamp of the last successful export; absent until it is used
  createdAt: number; // timestamp
  updatedAt: number; // timestamp
}
```

#### `goals`

**Primary Key**: `id`  
**Indexed Properties**: `id`, `status`, `completedAt` (since version 7)  
**Description**: Long-term or specific one-off goals with a fixed reward value.

```typescript
export interface Goal {
  id: string; // UUID
  title: string; // Display name (unique among active)
  rewardValue: number; // Whole hryvnias. Fixed reward added to money balance upon completion
  status: 'ACTIVE' | 'COMPLETED';
  completedAt: number | null; // Timestamp of completion
  createdAt: number; // Timestamp of creation
}
```

#### `dailyTasks`

**Primary Key**: `id`  
**Description**: Recurring daily tasks that users can complete on various difficulty levels to build streaks.
The list sorts by `sortOrder` in memory, so the field has no index. The version 10 upgrade
(`database/daily-task-order-migration.service.ts`) numbers the existing tasks in primary key order, the
order the list showed them in before. Gaps are allowed: deleting a task does not renumber the rest.

```typescript
export interface DailyTaskDifficulty {
  id: string;
  name: string;
  baseReward: number; // Whole hryvnias, before the streak bonus
}

export interface DailyTask {
  id: string;
  title: string;
  createdAt: number;
  sortOrder: number; // Position in the list, lowest first. New and imported tasks go to the end
  difficulties: DailyTaskDifficulty[];
  streak: number;
  lastCompletedAt: number | null;
}
```

#### `dailyTaskCompletions`

**Primary Key**: `id`  
**Indexed Properties**: `id`, `date`, `taskId`  
**Description**: Historical log of completed daily tasks across calendar dates, recording difficulty level and reward earned.

```typescript
export interface DailyTaskCompletion {
  id: string; // UUID
  taskId: string; // Reference to DailyTask id
  date: string; // Format: YYYY-MM-DD
  difficultyId: string; // Reference to DailyTaskDifficulty id
  rewardEarned: number; // Whole hryvnias. Reward earned for this completion
  completedAt: number; // Timestamp of completion
}
```

#### `dailyScores`

**Primary Key**: `date`  
**Description**: Daily self-assessment score tracking and streak bonuses.

```typescript
export interface DailyScore {
  date: string; // Format: YYYY-MM-DD
  score: number; // Rating 1-10
  rewardEarned: number; // Whole hryvnias
  streakAtThisDay: number;
  createdAt: number; // Timestamp
}
```

#### `pomodoroSessions`

**Primary Key**: `id`  
**Indexed Properties**: `id`, `startTime`, `status`  
**Description**: Tracks Pomodoro focus sessions, duration, engagement type, completion status, and rewards earned.
A completed session is credited on the local day of its `endTime`, or of its `startTime` when it has none;
`DashboardEarningsService` and `PomodoroStatsService` both rely on this.

```typescript
export type PomodoroSessionStatus = 'active' | 'completed' | 'cancelled';
export type EngagementType = 'work' | 'study';

export interface PomodoroSession {
  id: string; // UUID
  durationMinutes: number; // 15-120
  engagementType: EngagementType;
  startTime: number; // timestamp
  endTime?: number; // timestamp
  status: PomodoroSessionStatus;
  rewardEarned?: number; // Whole hryvnias; absent unless completed
}
```

#### `pomodoroRewardRates` _(Version 11)_

**Primary Key**: `engagementType`  
**Description**: What a 25-minute pomodoro session pays, per engagement type, as set in Settings.
`PomodoroRewardRateService` (`features/pomodoro/`) owns it. A type without a row pays its default,
100 ₴ for work and 125 ₴ for study, so nothing is seeded and a purge restores the defaults. A
session's reward is this rate times its duration tier (15 minutes ×0.5, 25 ×1, 50 ×2, 80 ×3),
truncated to whole hryvnias, using the rate in effect when the session completes.

```typescript
export interface PomodoroRewardRate {
  engagementType: EngagementType; // 'work' | 'study'
  baseReward: number; // Whole hryvnias (1 or more) for a 25-minute session
}
```

#### `tasks` _(One-Off Tasks)_

**Primary Key**: `id`  
**Indexed Properties**: `id`, `type`, `isCompleted`  
**Description**: Single-completion one-off tasks (`DisciplineItem`) managed by `TaskService` (`features/tasks/`). New tasks always store `type: 'ONEOFF'`.

```typescript
export interface DisciplineItem {
  id: string;
  title: string;
  type: 'HABIT' | 'ONEOFF';
  rewardValue: number; // Whole hryvnias
  isCompleted: boolean;
  lastCompletedAt: number | null;
  createdAt: number;
}
```

#### `withdrawals` _(Version 8)_

**Primary Key**: `id`  
**Indexed Properties**: `id`, `date`, `categoryId`, `rewardId`, `timestamp`  
**Description**: Financial ledger records tracking money withdrawals/deductions (Quick Spends and claimed rewards).

```typescript
export interface WithdrawalRecord {
  id: string; // UUID
  amount: number; // Whole hryvnias deducted (1 or more)
  title: string; // Name/title of withdrawal or snapshot of reward title
  categoryId: string; // Foreign key to RewardCategory id. Always an existing category, see `rewardCategories`
  notes?: string; // Optional user notes/description
  date: string; // Format: YYYY-MM-DD
  timestamp: number; // Epoch timestamp (ms)
  rewardId?: string | null; // Optional foreign key to RewardItem id if claimed from store
}
```

#### `rewards` _(Version 8)_

**Primary Key**: `id`  
**Indexed Properties**: `id`, `categoryId`, `status`, `type`, `createdAt`  
**Description**: Reward store catalog items defining repeatable or one-time milestone rewards and their costs.

Rows written by older builds can also hold optional `description` and `icon` strings and the status
`archived`. The model no longer has them, but a restore accepts and keeps them. Stored money can be zero
after the version 9 rounding, including reward costs and withdrawal amounts, so a restore validates
against what can be stored rather than the limits of the creation forms.

```typescript
export type RewardType = 'repeatable' | 'one-time';
export type RewardStatus = 'active' | 'claimed';

export interface RewardItem {
  id: string; // UUID
  title: string; // Reward title/name
  cost: number; // Whole hryvnias (1 or more)
  categoryId: string; // Foreign key to RewardCategory id. Always an existing category, see `rewardCategories`
  type: RewardType; // 'repeatable' or 'one-time'
  status: RewardStatus; // 'active' | 'claimed'
  claimCount: number; // Number of times claimed (for repeatable)
  claimedAt?: number | null; // Timestamp of first/milestone claim
  createdAt: number; // Creation timestamp
  updatedAt?: number; // Absent on some persisted rewards
}
```

#### `rewardCategories` _(Version 8)_

**Primary Key**: `id`  
**Indexed Properties**: `id`, `name`, `isProtected`  
**Description**: Categories for organizing rewards and withdrawals. Includes the protected default fallback category `cat-general` (`General`).

Every reward and withdrawal must name an existing category. Deleting one moves its rows to `cat-general`,
and a service that stores a category picked in a form passes it through
`CategoryService.storableCategoryId()` inside the write transaction, because another tab may have deleted
it since.

```typescript
export interface RewardCategory {
  id: string; // UUID or fixed ID ('cat-general')
  name: string; // Category display name
  color: string; // Hex color code (e.g. #6b7280)
  icon: string; // Material icon name
  isDefault: boolean; // Built-in seed category flag
  isProtected: boolean; // Protected from deletion flag (true for 'cat-general')
  createdAt: number; // Creation timestamp
}
```

#### `ledger` _(Version 13)_

**Primary Key**: `id`, auto-incremented, so entries sort in the order they were written  
**Indexed Properties**: `date`, `[source+sourceId]`  
**Description**: One entry for every change of the balance, naming the row it came from (spec 018). The Today
page's earnings chart and monthly summary add these up; no screen lists them yet.

Entries are only ever added: taking a change back adds one with the opposite amount, counted on the day of the
entry it takes back. Only a purge and a restore remove any. Write through `UserService`, never to the table:
`LedgerService` keeps `balanceAfter`, the running total, which after the last entry equals `users.balance`.

`LedgerReconciliationService` (`database/ledger-reconciliation.service.ts`) adds the entries the stored rows
call for and the ledger lacks, then one `adjustment` if the total still differs from the balance. It runs:

- in the version 13 upgrade and the matching backup transformation, for the history from before the ledger;
- at the end of the jar and Telegram imports, which write history without changing the balance;
- when the app opens and the last `balanceAfter` is not the balance, or old pomodoro sessions were copied in. A
  tab still running version 12 changes the balance without an entry (see the version 12 upgrade above).

It leaves the entries of a row that is gone alone. **A new way to earn or spend needs** a `LedgerSource`, an
origin function in `core/ledger/ledger-origin.ts`, a line in the reconciliation, and, when it is an earning, a
field in `DashboardEarningsService`.

```typescript
export interface LedgerEntry {
  id: number; // Auto-incremented
  source: LedgerSource; // 'goal' | 'dailyTask' | 'oneOffTask' | 'pomodoro' | 'dailyScore' | 'withdrawal' | 'balanceSetup' | 'adjustment'
  sourceId: string | null; // Key of the source row (a dailyTaskCompletions id for 'dailyTask', a date for 'dailyScore'); null for the last two
  title: string; // Snapshot, does not follow a rename
  amount: number; // Signed whole hryvnias, never 0
  date: string; // Local date key (YYYY-MM-DD) the entry counts on, fixed when it is written
  timestamp: number; // When the change happened
  balanceAfter: number; // Running total of the amounts in id order
}
```
