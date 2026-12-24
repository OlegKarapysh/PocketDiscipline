import { addDays, parseDateKey, toDateKey } from './date-key';

describe('toDateKey', () => {
  it('pads single-digit months and days', () => {
    expect(toDateKey(new Date(2026, 0, 5))).toBe('2026-01-05');
  });

  it('uses the local day, not the UTC one, on both sides of midnight', () => {
    expect(toDateKey(new Date(2026, 10, 12, 0, 0, 1))).toBe('2026-11-12');
    expect(toDateKey(new Date(2026, 10, 12, 23, 59, 59))).toBe('2026-11-12');
  });

  it('rolls over months and years with the date', () => {
    expect(toDateKey(new Date(2026, 11, 32))).toBe('2027-01-01');
  });
});

describe('parseDateKey', () => {
  it('reads a day as its local midnight', () => {
    expect(parseDateKey('2026-01-05')).toEqual(new Date(2026, 0, 5));
  });

  it('gives an invalid date for text that is not a day', () => {
    expect(parseDateKey('').getTime()).toBeNaN();
    expect(parseDateKey('soon').getTime()).toBeNaN();
  });
});

describe('addDays', () => {
  it('steps forward and back across months and years', () => {
    expect(addDays('2026-08-28', 0)).toBe('2026-08-28');
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
    expect(addDays('2028-03-01', -1)).toBe('2028-02-29');
    expect(addDays('2026-08-28', -29)).toBe('2026-07-30');
  });

  // Kyiv moves its clocks on 29 March and 25 October 2026. Beirut moves them at midnight, so
  // 29 March 2026 has no 00:00 there.
  describe.each(['Europe/Kyiv', 'Asia/Beirut'])('across the clock changes in %s', (timeZone) => {
    beforeEach(() => {
      vi.stubEnv('TZ', timeZone);
    });

    afterEach(() => {
      vi.unstubAllEnvs();
    });

    it.each([
      ['2026-03-28', '2026-03-29', '2026-03-30'],
      ['2026-10-24', '2026-10-25', '2026-10-26'],
    ])('counts %s, %s and %s as neighbours', (before, changeDay, after) => {
      expect(addDays(before, 1)).toBe(changeDay);
      expect(addDays(changeDay, 1)).toBe(after);
      expect(addDays(after, -1)).toBe(changeDay);
      expect(addDays(changeDay, -1)).toBe(before);
    });
  });
});
