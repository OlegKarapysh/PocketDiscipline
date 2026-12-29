# Feature Specification: Google Drive Backup

**Feature Branch**: `017-google-drive-backup`

**Created**: 2026-12-16

**Status**: Implemented; the real-account checks (T003, T040) have no recorded results

**Input**: User description: "upload backups to google drive"

## Clarifications

### Session 2026-12-16

- Q: Are Drive backups made only when the user taps, or also automatically while the app is open? → A: Manual only, from the "Back up to Drive" action (FR-008).
- Q: Where in Drive do the backups go: a hidden app-only area or a visible folder? → A: A visible "PocketDiscipline Backups" folder in My Drive, which the user can browse, download from and clean up themselves (FR-007).
- Q: Is the uploaded file plain, or must Drive backup wait for passphrase encryption (spec 016)? → A: Plain, like today's export; uploads become encrypted once spec 016 ships (FR-009).

## Later changes

- 2026-12-18 (PR #46): the feature was merged and deployed from `main` while T003 and T040, the checks against a real Google account, were still open. The plan's merge gate asked for T040 first. No results are recorded for either.
- 2026-12-20 (spec 016, PR #47): uploads follow "Encrypt backups", and an encrypted Drive backup is restored by entering its passphrase.

## User Scenarios & Testing _(mandatory)_

### User Story 1 - Back Up to Google Drive (Priority: P1)

The user opens Settings and, in the Backup section, chooses "Connect Google Drive". Google asks them to sign in and to allow PocketDiscipline to keep its backups in their Drive. Once connected, the section shows which Google account is connected and offers "Back up to Drive". One tap produces the same backup file as "Export data" (spec 014) and stores it in their Drive, without a share sheet or a download. A confirmation says the backup was saved, and "Last backup" reads "today".

**Why this priority**: All data lives only on the device. Today a backup reaches safety only if the user remembers to share or download the file and then put it somewhere. A one-tap backup into storage they already own, reachable from every device, is the purpose of the feature.

**Independent Test**: On a populated install, connect a test Google account, back up to Drive, then fetch the stored file from that account by other means and compare it with a local export taken at the same moment: same tables, same rows, same header fields. Check "Last backup" updated.

**Acceptance Scenarios**:

1. **Given** Drive is not connected, **When** the user opens Settings, **Then** the Backup section offers "Connect Google Drive" with a short note saying that backups go to a "PocketDiscipline Backups" folder in their Drive and whether they are encrypted (FR-001, FR-009).
2. **Given** the user chose "Connect Google Drive", **When** Google's consent screen appears, **Then** it asks only for access to PocketDiscipline's own backup files, not to the rest of the user's Drive.
3. **Given** the user grants access, **When** the consent screen closes, **Then** the section shows the connected account and the "Back up to Drive" action.
4. **Given** the user declines or closes the consent screen, **When** control returns to Settings, **Then** no error is shown, nothing is stored, and the section still offers "Connect Google Drive".
5. **Given** Drive is connected, **When** the user taps "Back up to Drive", **Then** the app shows progress, stores one backup file named like `pocket-discipline-2026-12-16-1930.txt` in the "PocketDiscipline Backups" folder of the user's Drive, where they can see it (FR-007), and shows "Backed up to Google Drive".
6. **Given** a backup reached Drive, **When** the user looks at "Last backup", **Then** it reads "today" without reloading, exactly as after a successful local export.
7. **Given** a backup is in progress, **When** the user taps "Back up to Drive", "Export data" or "Download" again, **Then** no second backup starts.
8. **Given** Google's permission granted earlier has expired, **When** the user taps "Back up to Drive", **Then** the app renews it from that tap (a quick Google confirmation at most) and continues the backup, without asking the user to connect again from scratch.

---

### User Story 2 - Restore from Google Drive (Priority: P2)

On a new or reset device, the user connects the same Google account, chooses "Restore a backup" and then "Show Drive backups" on the import page. The app lists the PocketDiscipline backups in their Drive, newest first, with each one's export date and time. The user picks one and lands on the same review page as importing a file (spec 015): counts and balance beside this device's, the optional safety export, and the destructive confirmation. Everything after the pick behaves exactly as importing that file from the device.

**Why this priority**: A backup is only worth as much as the restore. The user could download a file from Drive and import it through spec 015, but restoring from inside the app removes the steps where a phone user gets lost. The upload (P1) is useful without it.

**Independent Test**: Populate the device, back up to Drive, purge, connect, restore the newest Drive backup through the review and confirmation, and compare every table with the backed-up state, allowing only spec 015's last-backup override.

**Acceptance Scenarios**:

1. **Given** Drive is connected, **When** the user chooses "Restore a backup" and then "Show Drive backups" on the import page, **Then** a list of the app's backups in Drive appears, newest first, each showing its export date and time; the list holds nothing but files this app stored.
2. **Given** the list, **When** the user picks a backup, **Then** the app fetches it and opens spec 015's review for it; fetching and reviewing change nothing on the device.
3. **Given** the review of a Drive backup, **When** the user restores, **Then** spec 015's safety export, confirmation, validation, refusals (newer app, invalid), passphrase step (spec 016) and atomic replacement apply unchanged.
4. **Given** Drive holds no backups from this app, **When** the user asks for the Drive list, **Then** the app says so, explains that files it did not store itself can be imported as a file, and points to "Back up to Drive" and to "Choose backup".
5. **Given** the fetch fails part-way, **When** control returns, **Then** a clear error is shown, nothing on the device has changed, and the user can retry or choose another backup.

---

### User Story 3 - Disconnect Google Drive (Priority: P3)

The user can disconnect Google Drive from Settings. The app forgets the connected account on this device and asks Google to withdraw its access to their Drive. If Google cannot confirm that, the app says how to remove the access from the Google Account. Backups already stored in Drive stay there.

**Why this priority**: The user must stay in control of what can reach their Google account, and must be able to switch accounts. It is not needed to make a backup.

**Independent Test**: Connect, back up, disconnect; check Settings offers "Connect Google Drive" again, that the app's access no longer appears among the account's connected apps, and that the stored backup is still in Drive.

**Acceptance Scenarios**:

1. **Given** Drive is connected, **When** the user chooses "Disconnect", **Then** Settings returns to "Connect Google Drive", the device holds no access to the account, and Google withdraws the app's access.
2. **Given** the user chooses "Disconnect" and Google cannot confirm the withdrawal (the user closes Google's window, or the request fails), **When** control returns, **Then** Settings still returns to "Connect Google Drive", and a message says how to remove the app's access from the Google Account.
3. **Given** the user disconnected, **When** they look in their Drive, **Then** the backups already stored are still there.
4. **Given** the user removed PocketDiscipline's access from their Google account settings instead, **When** they next tap "Back up to Drive", **Then** the app says Google needs them to confirm access again and no backup is reported as made; their next tap shows Google's consent, and granting it connects again.

---

### Edge Cases

- **Offline**: "Back up to Drive", the Drive list and "Connect" are unavailable while offline, with a short explanation; "Export data", "Download" and importing a file keep working as in specs 014 and 015.
- **Connection drops mid-upload**: The app reports the backup as failed, "Last backup" is unchanged, and Drive never ends up holding a partial file that looks like a complete backup.
- **Drive storage full**: The app says the Drive is full and offers "Download" instead; "Last backup" changes only if that download happens.
- **Consent popup blocked**: The browser may block Google's window unless it opens straight from a tap. The app opens it from the user's tap; if it is blocked anyway, the app says so and the user can try again.
- **Permission expires during a long upload**: The upload still finishes or fails as a whole; it is never reported as successful unless the file is stored.
- **Two devices, same account**: Phone and desktop both back up to the same Drive. Their backups sit side by side; neither replaces the other. Two backups within the same minute share a file name; both are kept and the restore list tells them apart by their export time.
- **User tidies the folder in Drive**: The user may delete, rename or move backups, or delete the whole folder. Deleted backups disappear from the restore list; renamed or moved backups the app stored stay listed; a deleted folder is recreated on the next backup. None of this is an error.
- **Files the app did not store**: A backup file the user put into the folder by hand (for example one downloaded on another device) is outside the app's access, so it does not appear in the restore list; the user imports it as a file through spec 015. The restore list's empty state says so.
- **Plain file in a visible folder**: Anyone the user shares the folder or a file with can read a backup made with "Encrypt backups" off. The Settings note states whether the files are encrypted; the app never shares the folder itself.
- **Account switch**: Disconnecting and connecting another account shows the new account; the restore list shows only that account's backups.
- **Never connected**: A user who never connects Google Drive sees no Google sign-in prompts, and the app makes no contact with Google at any time.
- **Restored data and the connection**: The connection belongs to this device, not to the backed-up data. Restoring a backup (from Drive or a file) neither connects nor disconnects Drive, and a backup file never contains the connected account or any Google access.
- **Large history**: Years of history back up and restore without freezing the app; progress is shown during preparation, upload and download.
- **Encrypted backups in Drive**: A Drive backup that is encrypted is handed to spec 015's import, which asks for its passphrase (spec 016) before the review.
- **Narrow and wide screens**: The connected account (including a long email address), the Drive actions, progress states, errors and the restore list fit from 360px to a wide desktop, in light and dark themes.

## Requirements _(mandatory)_

### Architectural Constraints

- **AC-001**: Keep this feature in the existing backup vertical slice (`src/app/features/backup/`) and preserve the project's dependency direction.
- **AC-002**: Do not introduce unnecessary external dependencies. Talking to Google may use Google's own published sign-in script and web service; no npm package is added for it.
- **AC-003**: Follow SOLID principles and `docs/code_style.md`.
- **AC-004**: Follow `docs/design_system.md` and the `pocketdiscipline-ui` skill; reuse shared components before plain Material and use the shared theme and tokens.
- **AC-005**: Follow `docs/security.md`: this is the app's first feature that sends personal data off the device, so it happens only after the user's explicit choice, and no secret is placed in the frontend.

### Functional Requirements

**Connecting**

- **FR-001**: Settings MUST offer "Connect Google Drive" in the Backup section, with a short note stating what is stored in the user's Drive, where it is stored, and whether it is encrypted.
- **FR-002**: Connecting MUST request access only to the backup files this app stores, never to the user's other Drive files.
- **FR-003**: The app MUST NOT contact Google, load anything from Google, or show any Google prompt before the user chooses "Connect Google Drive".
- **FR-004**: Declining or closing Google's consent MUST NOT show an error and MUST leave the device as it was.
- **FR-005**: Once connected, Settings MUST show the connected Google account and the Drive actions. The connection is a setting of this device: it MUST NOT be written into backup files, and restoring a backup MUST NOT change it.
- **FR-006**: The app MUST NOT store the access Google grants in its database or in any backup; it holds that access only while the app is open and renews it from a user tap when needed.

**Backing up**

- **FR-007**: "Back up to Drive" MUST store exactly the backup file that "Export data" would produce at that moment (spec 014's content, envelope and file name) in a folder named "PocketDiscipline Backups" at the top of the user's My Drive, visible to the user. The app MUST create the folder on the first backup and again if it is missing.
- **FR-008**: Backups to Drive MUST be made only when the user taps "Back up to Drive". The app MUST NOT upload anything on its own.
- **FR-009**: The uploaded file MUST be the same file "Export data" would produce: plain, or encrypted when "Encrypt backups" (spec 016) is on. This spec makes no format change.
- **FR-010**: While a Drive backup is in progress, the app MUST show progress and MUST NOT start another backup or export.
- **FR-011**: A Drive backup MUST count as a backup only once Drive confirms the file is stored. Then, and only then, the app records the last-backup time exactly as spec 014's FR-017 does for an export, and "Last backup" updates without reloading.
- **FR-012**: A failed or interrupted upload MUST NOT leave a file in Drive that looks like a complete backup, MUST NOT change "Last backup", and MUST show a short error. When the cause is the network or Drive (offline, Drive full, Drive busy, upload failed), the error offers "Download" instead; when Google needs the user's permission again, it asks for that tap instead.
- **FR-013**: Each Drive backup MUST be stored as a new file; the app MUST NOT overwrite or delete earlier backups in Drive.

**Restoring**

- **FR-014**: The Drive list on the import page MUST list only backups this app stored in the connected account, newest first, each with its export date and time.
- **FR-015**: Picking a backup MUST fetch it and open spec 015's review for it. From that point every rule of spec 015 applies unchanged; fetching and reviewing MUST NOT write device data.

**Disconnecting and failures**

- **FR-016**: "Disconnect" MUST forget the connected account on this device and drop any access the device holds, whatever happens next. It MUST then ask Google to withdraw the app's access from the Google account; when Google does not confirm that, the app MUST say how to remove the access from the Google Account. It MUST NOT delete backups stored in Drive.
- **FR-017**: When Google refuses the access the app holds (it expired, or the user removed it on Google's side; the app cannot tell which), the Drive action MUST say that Google needs the user to confirm access again, and the user's next tap MUST let them grant it again without disconnecting first.
- **FR-018**: While the device is offline, Drive actions MUST be unavailable with a short explanation; local export and import MUST work as before.
- **FR-019**: Errors MUST name the problem in plain words (offline, Drive full, access removed, popup blocked, upload failed) and MUST NOT log or display backup contents.
- **FR-020**: Register the Drive states (not connected, connected, in progress, error, restore list, empty restore list) in the layout audit and support the design system's phone and desktop widths.

### Key Entities _(include if feature involves data)_

- **Backup file**: Unchanged from spec 014. The same document is stored in Drive as is shared or downloaded.
- **Drive connection**: A setting of this device: whether Google Drive is connected and which account it shows. Not part of the backed-up data, not exported, not restored.
- **Drive backup entry**: One stored backup as listed for restore: its file, export date and time, and size.
- **User profile (existing)**: Its last-backup time is updated by a successful Drive backup, as by an export. No schema change.

## Success Criteria _(mandatory)_

### Measurable Outcomes

- **SC-001**: With Drive connected, a user starting on Settings makes a Drive backup in one tap (two if Google asks to confirm), and for spec 014's five-year synthetic workload it completes within 15 seconds on a connection with 10 Mbit/s upload, measured from the tap to the "Backed up" confirmation.
- **SC-002**: A back up to Drive → purge → restore from Drive round trip reproduces 100% of rows and stored values, balance and streaks included, with only spec 015's last-backup override.
- **SC-003**: Over a full session by a user who never connects Drive, the app makes zero requests to Google.
- **SC-004**: In 100% of declined consents, failed uploads and interrupted uploads, "Last backup" is unchanged and Drive holds no file reported as a backup.
- **SC-005**: The app can read none of the user's Drive files other than its own backups, as shown on Google's consent screen and the account's connected-apps page.
- **SC-006**: No Drive control, account label, message or restore list overflows or clips from 360px to 1920px, in light and dark themes.

## Assumptions

- **Scope**: Google Drive only, manual backups only. Automatic or scheduled backups, other cloud storage, merging, multi-device sync, and a reminder when the backup is old are out of scope. Pruning old backups from Drive is out of scope: the app never deletes them, and the user cleans up the visible folder themselves.
- **Encryption**: Uploads are plain unless "Encrypt backups" (spec 016) is on, the same as shared and downloaded files.
- **Restore is included**: Restoring from Drive (Story 2) is in scope because it reuses spec 015 entirely; the user can drop it at planning by deprioritising Story 2.
- **Dependency on specs 014 and 015**: The backup file, its name and "Last backup" come from spec 014; the review, validation and atomic replacement come from spec 015. This feature adds a destination and a source, not a format.
- **Spec numbering**: Spec 016 is passphrase encryption, as specs 014 and 015 already refer to it; this spec is 017. It shipped before 016.
- **No backend**: The app stays a static, offline-first web app. Without a server it cannot hold long-lived access to the user's Drive, so every Drive action happens while the app is open, and Google may occasionally ask the user to confirm again.
- **Google setup**: The app needs its own Google Cloud project with a public sign-in client identifier (not a secret) registered for the deployed address, plus a local development address. The client identifier is injected at build time (from a GitHub Actions repository variable in production and an untracked local `.env.local` in development) rather than committed to the repository, and deployments fail if it is unset. While the project is in Google's testing mode, only listed test accounts can connect; opening it to anyone requires Google's app review. The deployment's address and owner are decided at planning.
- **Success boundary**: A Drive backup counts once Drive confirms the file is stored, mirroring spec 014's rule that the app can only know a share or download was handed over.

### Notes for planning

- Google's browser sign-in library issues short-lived access tokens with no refresh token; Drive's REST API accepts a multipart upload of the file with its metadata. Prefer plain `fetch` over Google's general API client library.
- Request the `drive.file` scope (only files and folders the app created or the user opened with it), a non-sensitive scope. It is what makes FR-002 and the "files the app did not store" edge case true; do not request broader Drive scopes.
- Find the backup folder by listing app-visible folders named "PocketDiscipline Backups" that are not trashed; recreate it when none is found. List restore candidates by the app's files rather than by folder, so moved files stay listed.
- Load Google's sign-in script only on the user's first connect action (FR-003). If a Content Security Policy is added, it must allow Google's sign-in and API hosts.
- Keep the device connection outside the Dexie database so it is neither exported nor replaced by a restore; check spec 014's "nothing is kept in other browser storage" assumption and update it where this changes.
- Reuse `BackupExportService.createBackup()` for the file and spec 015's import page for the restore review; Drive becomes another destination and source in the backup slice.
- e2e cannot reach real Google: stub the sign-in and Drive endpoints at the network layer in Playwright, and keep one manual check against a real test account in `quickstart.md`.
- Done = `npm run lint`, `npm run typecheck`, unit tests and the full `npm run e2e`, including the layout audit.