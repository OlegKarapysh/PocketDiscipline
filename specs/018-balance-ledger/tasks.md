# Tasks: Balance Ledger

**Input**: [spec.md](./spec.md), [plan.md](./plan.md), [data-model.md](./data-model.md), [research.md](./research.md)

## Foundation

- [X] T001 Add `LedgerSource`, `LedgerEntry` and `LedgerOrigin` in `src/app/core/models/`, and the row-to-origin functions in `src/app/core/ledger/ledger-origin.ts` with a spec (FR-002)
- [X] T002 Add `LedgerReconciliationService` in `src/app/database/` with a spec: history of every source, the adjustment, a second run, changed and undone rows, unusable old values (FR-005, FR-007, FR-010)
- [X] T003 Add schema version 13 and the check on opening to `src/app/database/db.service.ts`; cover the upgrade from 12, a balance changed without an entry, and a failing check in `db.service.spec.ts` (FR-007, FR-011)

## User Story 1 - Every balance change leaves a trace

- [X] T004 [US1] Add `LedgerService` in `src/app/core/services/` and have `UserService` call it in `addBalance`, `spend` and `setUpBalance`; update `user.service.spec.ts` (FR-001, FR-004, FR-006)
- [X] T005 [US1] Pass the origin and widen the transaction in the goal, one-off task, daily task, daily score, pomodoro, withdrawal and reward services; assert the entry in each spec (FR-001, SC-003)

## User Story 2 - The past is in the ledger too

- [X] T006 [US2] Read the ledger in `DashboardEarningsService`; keep the existing cases of its spec, which describe the previous figures (FR-008, FR-009)
- [X] T007 [US2] Compare the previous calculation with the new one over random histories, in a probe outside the repository (SC-001, SC-002)

## User Story 3 - Imports and backups

- [X] T008 [US3] Reconcile inside the jar and Telegram import transactions; extend their specs (FR-010)
- [X] T009 [US3] Add the table, its fields and the 12 → 13 transformation to the backup slice; update the fixtures and the version numbers in specs (FR-012, SC-005)

## Finish

- [X] T010 Update `docs/schema.md` and the documents that name the schema version or list the tables (specs 014 and 015)
- [X] T011 Extend the e2e specs: an entry per action, the import, and the update of an older database
- [X] T012 Measure the update and the start of the app on the large fixture (SC-004)
- [X] T013 Run lint, typecheck, unit tests and the full e2e suite
