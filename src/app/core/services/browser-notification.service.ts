import { Service } from '@angular/core';
import { EMPTY, catchError, defer, fromEvent, switchMap } from 'rxjs';
import type { NotificationContent } from '../models/notification-content.model';

@Service()
export class BrowserNotificationService {
  /** Emits when the permission changes, also from the browser's own settings. Silent in browsers that can't tell. */
  readonly permissionChanges$ = defer(() => navigator.permissions.query({ name: 'notifications' })).pipe(
    switchMap((status) => fromEvent(status, 'change')),
    catchError(() => EMPTY),
  );

  get isSupported(): boolean {
    return typeof Notification !== 'undefined';
  }

  /** Undefined where the browser has no notifications at all, such as Safari on an iPhone before the app is installed. */
  get permission(): NotificationPermission | undefined {
    return this.isSupported ? Notification.permission : undefined;
  }

  /** Call it only from a tap: browsers mute a prompt nobody asked for. */
  async requestPermission(): Promise<boolean> {
    if (!this.isSupported) {
      return false;
    }

    if (Notification.permission === 'granted') {
      return true;
    }

    if (Notification.permission === 'denied') {
      return false;
    }

    try {
      const permission = await Notification.requestPermission();
      return permission === 'granted';
    } catch (e) {
      console.error('Error requesting notification permission', e);
      return false;
    }
  }

  /**
   * Shows a notification. A tap on it opens `content.page` once the service worker is registered; until
   * then, and in browsers without one, a tap does nothing.
   */
  async show(title: string, content: NotificationContent): Promise<void> {
    if (!this.isSupported || Notification.permission !== 'granted') {
      return;
    }

    const options = this.withTapTarget(content);
    // Chrome on Android has no Notification constructor ("Illegal constructor"): a page there can
    // only show a notification through its service worker registration.
    const registration = await this.registration();
    if (registration) {
      await registration.showNotification(title, options);
      return;
    }

    new Notification(title, options);
  }

  async close(tag: string): Promise<void> {
    if (!this.isSupported) {
      return;
    }

    const registration = await this.registration();
    if (registration?.getNotifications) {
      for (const notification of await registration.getNotifications({ tag })) {
        notification.close();
      }
    }
  }

  // The Angular service worker only closes a tapped notification unless its data names an operation. This one
  // focuses an open app rather than reloading it, which would close an open dialog and lose what is in it;
  // NotificationTapService then takes the app to the page.
  private withTapTarget({ page, ...options }: NotificationContent): NotificationOptions {
    return {
      ...options,
      data: { page, onActionClick: { default: { operation: 'focusLastFocusedOrOpen', url: page } } },
    };
  }

  private async registration(): Promise<ServiceWorkerRegistration | undefined> {
    return 'serviceWorker' in navigator ? navigator.serviceWorker.getRegistration() : undefined;
  }
}
