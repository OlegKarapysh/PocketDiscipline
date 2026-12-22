import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BrowserNotificationService } from './browser-notification.service';

describe('BrowserNotificationService', () => {
  let service: BrowserNotificationService;
  // `onActionClick` is for the Angular service worker, `page` for NotificationTapService in an open app.
  const opensScores = {
    data: {
      page: 'daily-scores',
      onActionClick: { default: { operation: 'focusLastFocusedOrOpen', url: 'daily-scores' } },
    },
  };
  const originalNotificationDescriptor = Object.getOwnPropertyDescriptor(window, 'Notification');

  beforeEach(() => {
    TestBed.configureTestingModule({ providers: [BrowserNotificationService] });
    service = TestBed.inject(BrowserNotificationService);
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    if (originalNotificationDescriptor) {
      Object.defineProperty(window, 'Notification', originalNotificationDescriptor);
    } else {
      Reflect.deleteProperty(window, 'Notification');
    }
  });

  describe('canAsk', () => {
    it.each([
      ['default', true],
      ['granted', false],
      ['denied', false],
    ])('with permission %s should be %s', (permission, expected) => {
      vi.stubGlobal('Notification', { permission });

      expect(service.canAsk).toBe(expected);
    });

    it('should be false where notifications are not supported', () => {
      Reflect.deleteProperty(window, 'Notification');

      expect(service.canAsk).toBe(false);
    });
  });

  describe('requestPermission', () => {
    it('should return false if Notification API is not supported in window', async () => {
      Reflect.deleteProperty(window, 'Notification');

      const result = await service.requestPermission();
      expect(result).toBe(false);
    });

    it('should return true if Notification.permission is already granted', async () => {
      vi.stubGlobal('Notification', {
        permission: 'granted',
        requestPermission: vi.fn().mockResolvedValue('granted'),
      });

      const result = await service.requestPermission();
      expect(result).toBe(true);
    });

    it('should request permission if not already denied', async () => {
      const requestPermissionMock = vi.fn().mockResolvedValue('granted');
      vi.stubGlobal('Notification', {
        permission: 'default',
        requestPermission: requestPermissionMock,
      });

      const result = await service.requestPermission();
      expect(requestPermissionMock).toHaveBeenCalled();
      expect(result).toBe(true);
    });

    it('should return false if requestPermission is denied', async () => {
      const requestPermissionMock = vi.fn().mockResolvedValue('denied');
      vi.stubGlobal('Notification', {
        permission: 'default',
        requestPermission: requestPermissionMock,
      });

      const result = await service.requestPermission();
      expect(result).toBe(false);
    });

    it('should not prompt again once permission is denied', async () => {
      const requestPermissionMock = vi.fn().mockResolvedValue('granted');
      vi.stubGlobal('Notification', {
        permission: 'denied',
        requestPermission: requestPermissionMock,
      });

      const result = await service.requestPermission();
      expect(result).toBe(false);
      expect(requestPermissionMock).not.toHaveBeenCalled();
    });

    it('should return false when requestPermission rejects', async () => {
      const consoleErrorSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined);
      vi.stubGlobal('Notification', {
        permission: 'default',
        requestPermission: vi.fn().mockRejectedValue(new Error('boom')),
      });

      const result = await service.requestPermission();
      expect(result).toBe(false);
      expect(consoleErrorSpy).toHaveBeenCalled();
    });
  });

  describe('show', () => {
    it('should show through the service worker registration where the constructor is unavailable', async () => {
      const illegalConstructor = vi.fn(() => {
        throw new TypeError('Illegal constructor');
      });
      Object.assign(illegalConstructor, { permission: 'granted' });
      vi.stubGlobal('Notification', illegalConstructor);
      const showNotification = vi.fn().mockResolvedValue(undefined);
      vi.stubGlobal('navigator', {
        serviceWorker: { getRegistration: vi.fn().mockResolvedValue({ showNotification }) },
      });

      await service.show('Pocket Discipline', { body: 'Hello', page: 'daily-scores' });

      expect(showNotification).toHaveBeenCalledWith('Pocket Discipline', { body: 'Hello', ...opensScores });
      expect(illegalConstructor).not.toHaveBeenCalled();
    });

    it('should construct a Notification when there is no service worker registration', async () => {
      const notificationSpy = vi.fn();
      Object.assign(notificationSpy, { permission: 'granted' });
      vi.stubGlobal('Notification', notificationSpy);
      vi.stubGlobal('navigator', { serviceWorker: { getRegistration: vi.fn().mockResolvedValue(undefined) } });

      await service.show('Pocket Discipline', { body: 'Hello', page: 'daily-scores' });

      expect(notificationSpy).toHaveBeenCalledWith('Pocket Discipline', { body: 'Hello', ...opensScores });
    });

    it('should not show anything when permission is not granted', async () => {
      const notificationSpy = vi.fn();
      Object.assign(notificationSpy, { permission: 'default' });
      vi.stubGlobal('Notification', notificationSpy);
      const getRegistration = vi.fn();
      vi.stubGlobal('navigator', { serviceWorker: { getRegistration } });

      await service.show('Pocket Discipline', { body: 'Hello', page: 'daily-scores' });

      expect(notificationSpy).not.toHaveBeenCalled();
      expect(getRegistration).not.toHaveBeenCalled();
    });

    it('should do nothing when the Notification API is unsupported', async () => {
      Reflect.deleteProperty(window, 'Notification');

      await expect(service.show('Pocket Discipline', { page: 'daily-scores' })).resolves.toBeUndefined();
    });
  });

  describe('schedule', () => {
    const stubTriggers = (permission: NotificationPermission, withTriggers = true) => {
      const notification = vi.fn();
      Object.assign(notification, { permission });
      notification.prototype = withTriggers ? { showTrigger: null } : {};
      vi.stubGlobal('Notification', notification);
      vi.stubGlobal(
        'TimestampTrigger',
        class {
          constructor(readonly timestamp: number) {}
        },
      );
      const showNotification = vi.fn().mockResolvedValue(undefined);
      const getRegistration = vi.fn().mockResolvedValue({ showNotification });
      vi.stubGlobal('navigator', { serviceWorker: { getRegistration } });
      return { showNotification, getRegistration };
    };

    it('should hand the registration a notification triggered at the given time', async () => {
      const { showNotification } = stubTriggers('granted');

      await service.schedule('Pomodoro complete', { body: 'Done', page: 'daily-scores' }, 1_700_000_000_000);

      expect(showNotification).toHaveBeenCalledWith('Pomodoro complete', {
        body: 'Done',
        ...opensScores,
        showTrigger: { timestamp: 1_700_000_000_000 },
      });
    });

    it('should schedule nothing when the caller no longer wants it once the registration is read', async () => {
      const { showNotification, getRegistration } = stubTriggers('granted');

      await service.schedule('Pomodoro complete', { page: 'pomodoro' }, 1_700_000_000_000, () => false);

      expect(getRegistration).toHaveBeenCalled();
      expect(showNotification).not.toHaveBeenCalled();
    });

    it('should schedule nothing where the browser has no notification triggers', async () => {
      const { showNotification } = stubTriggers('granted', false);

      await service.schedule('Pomodoro complete', { page: 'pomodoro' }, 1_700_000_000_000);

      expect(showNotification).not.toHaveBeenCalled();
    });

    it('should schedule nothing when permission is not granted', async () => {
      const { showNotification } = stubTriggers('default');

      await service.schedule('Pomodoro complete', { page: 'pomodoro' }, 1_700_000_000_000);

      expect(showNotification).not.toHaveBeenCalled();
    });
  });

  describe('close', () => {
    it('should close the notifications with the tag and leave the others', async () => {
      vi.stubGlobal('Notification', Object.assign(vi.fn(), { permission: 'granted' }));
      const shown = [
        { tag: 'pomodoro', close: vi.fn() },
        { tag: '', close: vi.fn() },
      ];
      const getNotifications = ({ tag }: GetNotificationOptions = {}) =>
        Promise.resolve(shown.filter((notification) => !tag || notification.tag === tag));
      vi.stubGlobal('navigator', {
        serviceWorker: { getRegistration: vi.fn().mockResolvedValue({ getNotifications }) },
      });

      await service.close('pomodoro');

      expect(shown.map((notification) => notification.close.mock.calls.length)).toEqual([1, 0]);
    });

    it('should do nothing when there is no service worker registration', async () => {
      vi.stubGlobal('Notification', Object.assign(vi.fn(), { permission: 'granted' }));
      vi.stubGlobal('navigator', { serviceWorker: { getRegistration: vi.fn().mockResolvedValue(undefined) } });

      await expect(service.close('pomodoro')).resolves.toBeUndefined();
    });
  });

  describe('isSupported', () => {
    it('should be false when the Notification API is missing', () => {
      Reflect.deleteProperty(window, 'Notification');
      expect(service.isSupported).toBe(false);
    });

    it('should be false when window.Notification is undefined', () => {
      vi.stubGlobal('Notification', undefined);
      expect(service.isSupported).toBe(false);
    });

    it('should be true when the Notification API is present', () => {
      vi.stubGlobal('Notification', { permission: 'default' });
      expect(service.isSupported).toBe(true);
    });
  });
});
