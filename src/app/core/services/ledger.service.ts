import { Service, inject } from '@angular/core';
import { DbService } from '../../database/db.service';
import type { LedgerOrigin } from '../models/ledger-origin.type';

/** Appends to the ledger. Entries are never edited or deleted: taking a change back adds one. */
@Service()
export class LedgerService {
  private readonly db = inject(DbService);

  /** Call it in the transaction that changes the balance, so neither is stored without the other. */
  async record(amount: number, origin: LedgerOrigin): Promise<void> {
    if (amount === 0) return;

    await this.db.transaction('rw', this.db.ledger, async () => {
      // Counted from the entry before, not from the balance: a change that left no entry then stays
      // noticeable until DbService adds it.
      const previous = await this.db.ledger.toCollection().last();
      await this.db.ledger.add({
        ...origin,
        amount,
        timestamp: Date.now(),
        balanceAfter: (previous?.balanceAfter ?? 0) + amount,
      });
    });
  }

  /**
   * As `record`, for an amount that takes an earlier one back: it counts on that entry's day. The day is read
   * rather than worked out from the row again, which gives another one once the device's time zone has changed.
   */
  async recordReversal(amount: number, origin: LedgerOrigin): Promise<void> {
    await this.db.transaction('rw', this.db.ledger, async () => {
      const reversed = await this.db.ledger
        .where('[source+sourceId]')
        .equals([origin.source, origin.sourceId ?? ''])
        .last();
      await this.record(amount, { ...origin, date: reversed?.date ?? origin.date });
    });
  }
}
