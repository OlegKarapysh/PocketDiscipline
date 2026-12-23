# Research: Pomodoro Timer

All technical questions and dependencies are well-understood based on the current stack (Angular + Dexie for IndexedDB). No further unknowns require investigation.

- **Decision**: Use Dexie.js for IndexedDB storage.
  - **Rationale**: Dexie is already present in `package.json` (`"dexie": "^4.4.5"`) and provides a clean Promise-based API over IndexedDB, which is ideal for persisting session history and user balance across offline PWA usage.
- **Decision**: Use `@angular/service-worker` for background notifications.
  - **Rationale**: The project is already configured as a PWA (`ngsw-config.json` exists), allowing us to leverage the Service Worker for local notifications when the timer fires while backgrounded.
- **Decision** (2026-12-24): No alert while the app is closed. The page's own timer raises the notification, so it comes only while the app is open.
  - **Rationale**: Showing a notification at a set time with no page open needs the Notification Triggers API (`showTrigger`). Chrome [ended its development](https://developer.chrome.com/docs/web-platform/notification-triggers/) after the origin trials and never launched it. Checked on 2026-12-24: `'showTrigger' in Notification.prototype` is false in Chrome 159 and Chromium 161 unless the experimental web platform features flag is on. The scheduler built on it (T020) therefore never ran for users and was removed.
  - **Alternatives considered**: Web Push needs a server to send the message at the right time, and a connection; the app is offline-first with no backend. Periodic Background Sync lets the browser choose when it runs, so it cannot meet a deadline.
