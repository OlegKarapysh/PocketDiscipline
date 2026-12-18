import { TestBed } from '@angular/core/testing';
import { afterEach, describe, expect, it } from 'vitest';
import { OnlineStatusService } from './online-status.service';

describe('OnlineStatusService', () => {
  const setOnLine = (value: boolean) => {
    Object.defineProperty(navigator, 'onLine', { configurable: true, value });
  };
  afterEach(() => {
    Reflect.deleteProperty(navigator, 'onLine');
  });

  it.each([true, false])('starts from what the browser reports: %s', (online) => {
    setOnLine(online);
    expect(TestBed.inject(OnlineStatusService).online()).toBe(online);
  });

  it('follows the offline and online events', () => {
    setOnLine(true);
    const service = TestBed.inject(OnlineStatusService);
    window.dispatchEvent(new Event('offline'));
    expect(service.online()).toBe(false);
    window.dispatchEvent(new Event('online'));
    expect(service.online()).toBe(true);
  });
});
