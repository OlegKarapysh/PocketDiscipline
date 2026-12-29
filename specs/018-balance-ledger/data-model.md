# Data Model: Balance Ledger

Schema version 13 adds one table. No existing table changes.

## `ledger`

**Primary key**: `id`, auto-incremented, so the entries sort in the order they were written.
**Indexes**: `date` (statistics), `[source+sourceId]` (the entries of one record).

| Field          | Type             | Rule                                                                                       |
| -------------- | ---------------- | ------------------------------------------------------------------------------------------ |
| `id`           | number           | Assigned by the database.                                                                  |
| `source`       | `LedgerSource`   | See below.                                                                                 |
| `sourceId`     | string or `null` | Key of the source row; `null` for a balance setup or an adjustment.                        |
| `title`        | string           | Snapshot; does not follow a rename.                                                        |
| `amount`       | number           | Signed whole hryvnias, never 0.                                                            |
| `date`         | `YYYY-MM-DD`     | Local day the entry counts on.                                                             |
| `timestamp`    | number           | When the change happened. For copied history, the time stored on the row.                  |
| `balanceAfter` | number           | Running total of `amount` in `id` order. After the last entry it equals `users.balance`.   |

## Sources

| `source`       | `sourceId`                | Amount           | Day                                              | Title                         |
| -------------- | ------------------------- | ---------------- | ------------------------------------------------ | ----------------------------- |
| `goal`         | `goals.id`                | `rewardValue`    | of `completedAt`                                 | goal title                    |
| `oneOffTask`   | `tasks.id`                | `rewardValue`    | of `lastCompletedAt`                             | task title                    |
| `dailyTask`    | `dailyTaskCompletions.id` | `rewardEarned`   | `date`                                           | task title (difficulty name)  |
| `pomodoro`     | `pomodoroSessions.id`     | `rewardEarned`   | of `endTime`, or `startTime` when there is none  | "Work session, 25 min"        |
| `dailyScore`   | `dailyScores.date`        | `rewardEarned`   | `date`                                           | "Score 9/10"                  |
| `withdrawal`   | `withdrawals.id`          | minus `amount`   | `date`                                           | withdrawal title              |
| `balanceSetup` | `null`                    | new minus old    | today                                            | "Balance setup"               |
| `adjustment`   | `null`                    | balance minus sum | today                                           | why it was needed             |

The first five are earnings. A taken-back change has the same `source` and `sourceId` as the entry it takes back, the opposite amount and the same `date`.

## Reconciliation

One rule serves the version 13 upgrade, the 12 → 13 backup transformation, both imports and the check on opening:

1. For each source row, compare what it should have added (0 when it is not completed) with the sum of its entries. When they differ, add an entry for the difference.
2. When the entries then do not add up to `users.balance`, add one `adjustment` for the rest.

It adds nothing when run twice. A source row that no longer exists is left alone: deleting a completed goal never took its reward back.
