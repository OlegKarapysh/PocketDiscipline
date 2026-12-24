import type { SchemaPath } from '@angular/forms/signals';
import { max, min, required, validate } from '@angular/forms/signals';

export const MAX_MONEY_AMOUNT = 10_000_000;

/**
 * The rule every money input follows; a form adds its own, lower bound if it has one. `minimum` lowers
 * the floor for the one input that may be 0, the balance setup.
 */
export function moneyAmount(path: SchemaPath<number | null>, label: string, minimum = 1): void {
  required(path, { message: `${label} is required` });
  min(path, minimum, { message: `${label} must be at least ${minimum} ₴` });
  max(path, MAX_MONEY_AMOUNT, { message: `${label} is too large` });
  validate(path, ({ value }) => {
    const amount = value();
    return amount === null || Number.isInteger(amount)
      ? null
      : { kind: 'wholeNumber', message: `${label} must be a whole number of hryvnias` };
  });
}
