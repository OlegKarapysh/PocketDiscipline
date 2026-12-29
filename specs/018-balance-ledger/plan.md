# Implementation Plan: Balance Ledger

**Branch**: `[018-balance-ledger]` | **Date**: 2026-12-29 | **Spec**: [spec.md](./spec.md)

## Summary

A new `ledger` table (schema 13) gets one entry for every balance change, written by `UserService` in the transaction that changes the balance. `LedgerReconciliationService` fills in history: at the upgrade, for older backups, after imports, and on opening when a tab on the previous version has changed the balance. `DashboardEarningsService` reads the ledger by date instead of five tables.

## Technical Context

**Language/Version**: TypeScript 6, Angular 22. **Dependencies**: Dexie 4.4; no new packages.

**Storage**: `pocket-discipline-db` version 13: `ledger: '++id, date, [source+sourceId]'`. Builds on version 12 (PR #66).

**Testing**: Vitest on the real `DbService` with `fake-indexeddb`; Playwright for the dashboard, the imports and the backup round trip.

**Constraints**: The figures on the Today page do not change (SC-002). Opening the app must not depend on the reconciliation (FR-011).

## Constitution Check

- [x] Vertical slices: no new slice. The model and `LedgerService` are in `core/`, because five slices write entries; the upgrade is in `database/`, like the earlier ones. Features do not import each other.
- [x] Dependencies: none added.
- [x] Code style: `@Service()` classes, one type per file, no `core/` → `features/` import.
- [x] SOLID: `UserService` owns the balance, `LedgerService` appends, `LedgerReconciliationService` fills gaps, `ledger-origin.ts` alone knows how a row maps to an entry.
- [x] UI: none added. The restore review lists the new table through its existing table list.

## Source Code

```text
src/app/core/
├── models/ledger-entry.model.ts, ledger-source.enum.ts, ledger-origin.type.ts
├── ledger/ledger-origin.ts                      # what each kind of row puts in its entry
└── services/ledger.service.ts                   # appends an entry; user.service.ts calls it
src/app/database/
├── ledger-reconciliation.service.ts             # adds what is missing
└── db.service.ts                                # version 13 and the check on opening
src/app/features/
├── goals, tasks, daily-tasks, daily-scores, pomodoro, rewards   # pass the origin, widen the transaction
├── jar-import, daily-scores (Telegram)          # reconcile at the end of the import
├── dashboard/services/dashboard-earnings.service.ts
└── backup/                                      # table, fields and the 12 → 13 transformation
```
