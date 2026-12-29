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

  describe('permission', () => {
    it.each(['default', 'granted', 'denied'])('should be what the browser reports: %s', (permission) => {
      vi.stubGlobal('Notification', { permission });

      expect(service.permission).toBe(permission);
    });

    it('should be undefined where notifications are not supported', () => {
      Reflect.deleteProperty(window, 'Notification');

      expect(service.permission).toBeUndefined();
    });
  });

  describe('permissionChanges$', () => {
    const stubPermissions = (permissions: unknown) => {
      Object.defineProperty(navigator, 'permissions', { configurable: true, value: permissions });
    };

    afterEach(() => {
      Reflect.deleteProperty(navigator, 'permissions');
    });

    it('should emit each time the browser reports a change', async () => {
      const status = new EventTarget();
      const query = vi.fn().mockResolvedValue(status);
      stubPermissions({ query });
      const changed = vi.fn();
      service.permissionChanges$.subscribe(changed);
      await Promise.resolve();
      expect(query).toHaveBeenCalledWith({ name: 'notifications' });
      expect(changed).not.toHaveBeenCalled();

      status.dispatchEvent(new Event('change'));
      status.dispatchEvent(new Event('change'));

      expect(changed).toHaveBeenCalledTimes(2);
    });

    it.each([
      ['has no Permissions API', undefined],
      ['does not know this permission', { query: () => Promise.reject(new TypeError('Unknown permission')) }],
    ])('should stay silent in a browser that %s', async (_case, permissions) => {
      stubPermissions(permissions);
      const failed = vi.fn();

      await new Promise<void>((resolve) => {
        service.permissionChanges$.subscribe({ error: failed, complete: resolve });
      });

      expect(failed).not.toHaveBeenCalled();
    });
  });

  describe('requestPermission', () => {
    it('should return false if Notification API is not supported in window', async () => {
      Reflect.deleteProperty(window, 'Notification');

      const result = await service.requestPermission();
      expect(result).toBe(false);
    });

    it('should not ask again when the permission is already granted', async () => {
      const requestPermissionMock = vi.fn();
      vi.stubGlobal('Notification', { permission: 'granted', requestPermission: requestPermissionMock });

      expect(await service.requestPermission()).toBe(true);
      expect(requestPermissionMock).not.toHaveBeenCalled();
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
