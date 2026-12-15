# Security guidance

PocketDiscipline is an offline-first, single-user PWA. Personal data lives in the browser's
IndexedDB through Dexie. Local storage is neither an application-level encryption guarantee nor
protection against someone with access to the browser profile. Describe only protections that exist.

## Protect local data

Users' local history may be their only copy. Preserve it through upgrades, failed operations, and
retries. Follow [schema.md](schema.md) for database versioning and data invariants. Never reset or
recreate a database to recover from an error. Destructive user actions must be explicit and confirmed.

Keep related writes atomic, imports safe to retry, and failures free of partial changes. Test migrations
against populated earlier schemas and verify that existing records and relationships survive.

A browser may evict the database under storage pressure, and Safari deletes a site's script-written
storage after seven days of Safari use without interaction on it, unless it runs as a Home Screen web
app. The app asks for persistent storage (`StoragePersistenceService`): at startup in Chromium and
WebKit browsers, which decide without a prompt, and only from the Backup card's "Keep my data" tap in
Firefox and unknown engines, which may ask the user. The browser may refuse. The Backup card shows
whether the data is kept and says nothing where the Storage API is missing. Either way an export is
the only copy off the device.

## Personal data and imports

- Keep real bank statements, Telegram exports, database dumps, and personal records out of commits,
  logs, screenshots, and test fixtures. Use synthetic data for development and tests.
- Treat imported files as untrusted. Bound their size and validate structure, types, dates, amounts,
  and references before writing. A filename or TypeScript type is not runtime validation.
- Do not transmit personal data or add telemetry without an explicit product requirement and clear
  user consent.

## Browser rendering and secrets

- Render user and imported text through Angular's safe bindings. Never bypass sanitization for
  untrusted values, construct executable templates from input, or inject it through unsafe DOM APIs.
- Never put credentials in source, frontend bundles, fixtures, or logs. Browser configuration is
  public; distinguish public identifiers from secrets.

## Dependencies and deployment

- Review dependency changes for trust, security advisories, and necessity; commit lockfile changes.
- Deploy production builds over HTTPS, exclude development tools and test data, and give CI jobs only
  the permissions they need.
- Apply hosting security controls supported by the deployment platform, including an appropriate
  Content Security Policy where feasible. Verify compatibility with Angular and the PWA; document
  limitations rather than claiming unsupported protections.
