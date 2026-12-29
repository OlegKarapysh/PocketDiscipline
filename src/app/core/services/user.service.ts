import { Service, inject } from '@angular/core';
import { DbService } from '../../database/db.service';
import { liveQuery } from 'dexie';
import { toDateKey } from '../dates/date-key';
import { InsufficientBalanceError } from '../models/insufficient-balance-error.model';
import type { LedgerOrigin } from '../models/ledger-origin.type';
import { LedgerSource } from '../models/ledger-source.enum';
import { CURRENT_USER_ID, CURRENT_USER_NAME, DEFAULT_INITIAL_BALANCE } from '../models/user.model';
import { LedgerService } from './ledger.service';

@Service()
export class UserService {
  private readonly db = inject(DbService);
  private readonly ledger = inject(LedgerService);

  readonly user$ = liveQuery(async () => {
    let user = await this.db.users.get(CURRENT_USER_ID);
    user ??= {
      id: CURRENT_USER_ID,
      name: CURRENT_USER_NAME,
      balance: DEFAULT_INITIAL_BALANCE,
      createdAt: Date.now(),
      updatedAt: Date.now(),
    };
    return user;
  });

  /**
   * Credits `amount`, a whole number of hryvnias, and records it in the ledger as coming from `origin`. A
   * negative amount takes an earlier credit of that origin back, even if that leaves the balance below zero.
   * Callers that also write their own source row (a completed goal, a completion record) must open a
   * transaction over that table, `users` and `ledger`: this one then joins it, so all commit or, when the
   * amount is rejected, none does.
   */
  async addBalance(amount: number, origin: LedgerOrigin): Promise<void> {
    if (!Number.isInteger(amount)) {
      throw new Error('The amount to add to the balance must be a whole number of hryvnias.');
    }

    await this.db.transaction('rw', this.db.users, this.db.ledger, async () => {
      const user = await this.db.users.get(CURRENT_USER_ID);
      if (user) {
        await this.db.users.update(CURRENT_USER_ID, {
          balance: user.balance + amount,
          updatedAt: Date.now(),
        });
      } else {
        await this.db.users.add({
          id: CURRENT_USER_ID,
          name: CURRENT_USER_NAME,
          balance: amount,
          createdAt: Date.now(),
          updatedAt: Date.now(),
        });
      }

      if (amount < 0) await this.ledger.recordReversal(amount, origin);
      else await this.ledger.record(amount, origin);
    });
  }

  /**
   * Debits `amount`, a whole number of hryvnias from 0, and never takes the balance below zero: it rejects
   * with `InsufficientBalanceError` when the balance is too low or there is no user row. It records the debit
   * and joins the caller's transaction as `addBalance` does, so a rejected debit undoes the caller's writes too.
   */
  async spend(amount: number, origin: LedgerOrigin): Promise<void> {
    if (!Number.isInteger(amount) || amount < 0) {
      throw new Error('The amount to spend must be a whole number of hryvnias, 0 or more.');
    }

    await this.db.transaction('rw', this.db.users, this.db.ledger, async () => {
      const user = await this.db.users.get(CURRENT_USER_ID);
      if (!user || user.balance < amount) {
        throw new InsufficientBalanceError();
      }

      await this.db.users.update(CURRENT_USER_ID, {
        balance: user.balance - amount,
        updatedAt: Date.now(),
      });
      await this.ledger.record(-amount, origin);
    });
  }

  /**
   * Replaces the balance with `amount`, a whole number of hryvnias from 0. Allowed once: a purge
   * reseeds the user row without `balanceSetUpAt`, which makes it available again.
   */
  async setUpBalance(amount: number): Promise<void> {
    if (!Number.isInteger(amount) || amount < 0) {
      throw new Error('The balance must be a whole number of hryvnias, 0 or more.');
    }

    await this.db.transaction('rw', this.db.users, this.db.ledger, async () => {
      const user = await this.db.users.get(CURRENT_USER_ID);
      if (user?.balanceSetUpAt !== undefined) {
        throw new Error('The balance has already been set up.');
      }

      const now = Date.now();
      if (user) {
        await this.db.users.update(CURRENT_USER_ID, { balance: amount, balanceSetUpAt: now, updatedAt: now });
      } else {
        await this.db.users.add({
          id: CURRENT_USER_ID,
          name: CURRENT_USER_NAME,
          balance: amount,
          balanceSetUpAt: now,
          createdAt: now,
          updatedAt: now,
        });
      }

      await this.ledger.record(amount - (user?.balance ?? DEFAULT_INITIAL_BALANCE), {
        source: LedgerSource.BALANCE_SETUP,
        sourceId: null,
        title: 'Balance setup',
        date: toDateKey(new Date(now)),
      });
    });
  }
}
