import { TestBed } from '@angular/core/testing';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DailyScoreReminderSettingService } from './daily-score-reminder-setting.service';

describe('DailyScoreReminderSettingService', () => {
  const create = () => TestBed.inject(DailyScoreReminderSettingService);
  const restart = () => {
    TestBed.resetTestingModule();
    return create();
  };

  afterEach(() => {
    vi.restoreAllMocks();
    localStorage.clear();
  });

  it('should be on until the user turns it off', () => {
    expect(create().enabled()).toBe(true);
  });

  it('should remember across a restart that it was turned off, and on again', () => {
    create().setEnabled(false);
    expect(restart().enabled()).toBe(false);

    create().setEnabled(true);
    expect(restart().enabled()).toBe(true);
  });

  it('should follow a change made in another tab', () => {
    create().setEnabled(false);
    const service = restart();

    // What another tab's change looks like from here: the shared storage differs and the browser says so.
    localStorage.clear();
    window.dispatchEvent(new StorageEvent('storage'));

    expect(service.enabled()).toBe(true);
  });

  it('should keep the setting for the session when browser storage throws', () => {
    for (const method of ['getItem', 'setItem', 'removeItem'] as const)
      vi.spyOn(Storage.prototype, method).mockImplementation(() => {
        throw new DOMException('Blocked', 'SecurityError');
      });
    const service = create();
    expect(service.enabled()).toBe(true);

    service.setEnabled(false);
    expect(service.enabled()).toBe(false);

    service.setEnabled(true);
    expect(service.enabled()).toBe(true);
  });
});
