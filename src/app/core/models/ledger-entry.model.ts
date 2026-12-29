import type { LedgerSource } from './ledger-source.enum';

export interface LedgerEntry {
  id: number;
  source: LedgerSource;
  // Key of the row the entry came from; null for a balance setup or an adjustment.
  sourceId: string | null;
  // A snapshot: it does not follow a rename.
  title: string;
  // Signed whole hryvnias, never 0.
  amount: number;
  // The YYYY-MM-DD day the entry counts on. One that takes another back counts on that entry's day.
  date: string;
  // When the change happened, which for an entry that takes another back is later than its day.
  timestamp: number;
  // Running total of the amounts in id order: after the last entry it equals the user's balance.
  balanceAfter: number;
}
