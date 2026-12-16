import { Service } from '@angular/core';
import {
  DRIVE_BACKUP_PROPERTY,
  DRIVE_EXPORTED_AT_PROPERTY,
  DRIVE_FOLDER_NAME,
  DRIVE_FOLDER_PROPERTY,
} from '../constants/google-drive.const';
import type { DriveBackupEntry } from '../models/drive-backup-entry.model';
import type { DriveConnection } from '../models/drive-connection.model';
import { DriveError } from '../models/drive-error.model';

const DRIVE_API = 'https://www.googleapis.com/drive/v3';
const UPLOAD_API = 'https://www.googleapis.com/upload/drive/v3';
const FOLDER_MIME_TYPE = 'application/vnd.google-apps.folder';
const BUSY_REASONS = ['rateLimitExceeded', 'userRateLimitExceeded'];

// Drive REST v3 through fetch (contracts/drive-files.md). Holds no state: every call takes the access token.
// Responses are read as unknown and narrowed field by field, like any other input from outside the app.
@Service()
export class GoogleDriveService {
  /** The connected account's email and name, read with the drive.file scope alone. */
  async about(token: string): Promise<Omit<DriveConnection, 'connectedAt'>> {
    const query = new URLSearchParams({ fields: 'user(emailAddress,displayName)' });
    const user = field(await this.json(token, `${DRIVE_API}/about?${query.toString()}`), 'user');
    const email = text(user, 'emailAddress');
    if (!email) throw new DriveError('failed');
    return { email, displayName: text(user, 'displayName') ?? '' };
  }

  /** The id of the backup folder, found by its tag rather than its name; the oldest when two devices made one. */
  async findFolder(token: string): Promise<string | undefined> {
    const query = new URLSearchParams({
      q: `mimeType = '${FOLDER_MIME_TYPE}' and ${tagged(DRIVE_FOLDER_PROPERTY)} and trashed = false`,
      fields: 'files(id,createdTime)',
      orderBy: 'createdTime',
      pageSize: '10',
      spaces: 'drive',
    });
    const files = list(await this.json(token, `${DRIVE_API}/files?${query.toString()}`), 'files');
    return text(files[0], 'id');
  }

  /** Creates the tagged backup folder at the top of My Drive and returns its id. */
  async createFolder(token: string): Promise<string> {
    const created = await this.json(token, `${DRIVE_API}/files?fields=id`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: DRIVE_FOLDER_NAME,
        mimeType: FOLDER_MIME_TYPE,
        appProperties: { [DRIVE_FOLDER_PROPERTY]: '1' },
      }),
    });
    const id = text(created, 'id');
    if (!id) throw new DriveError('failed');
    return id;
  }

  /**
   * Stores the file as a new tagged backup in the folder with a resumable upload, and returns its id.
   * Resolves only once Drive confirms the stored file; Drive keeps nothing from an unfinished session.
   */
  async upload(token: string, file: File, exportedAt: string, folderId: string): Promise<string> {
    const started = await this.send(token, `${UPLOAD_API}/files?uploadType=resumable&fields=id`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json; charset=UTF-8',
        'X-Upload-Content-Type': 'text/plain',
        'X-Upload-Content-Length': String(file.size),
      },
      body: JSON.stringify({
        name: file.name,
        mimeType: 'text/plain',
        parents: [folderId],
        appProperties: { [DRIVE_BACKUP_PROPERTY]: '1', [DRIVE_EXPORTED_AT_PROPERTY]: exportedAt },
      }),
    });
    const session = started.headers.get('Location');
    if (!session) throw new DriveError('failed');
    const stored = await this.json(token, session, {
      method: 'PUT',
      headers: { 'Content-Type': 'text/plain' },
      body: file,
    });
    const id = text(stored, 'id');
    if (!id) throw new DriveError('failed');
    return id;
  }

  /** Every untrashed backup this app stored, wherever the user moved it, newest export first. */
  async listBackups(token: string): Promise<DriveBackupEntry[]> {
    const entries: DriveBackupEntry[] = [];
    let pageToken: string | undefined;
    do {
      const query = new URLSearchParams({
        q: `${tagged(DRIVE_BACKUP_PROPERTY)} and trashed = false`,
        fields: 'nextPageToken,files(id,name,size,createdTime,appProperties)',
        orderBy: 'createdTime desc',
        pageSize: '100',
        spaces: 'drive',
      });
      if (pageToken) query.set('pageToken', pageToken);
      const page = await this.json(token, `${DRIVE_API}/files?${query.toString()}`);
      for (const file of list(page, 'files')) {
        const id = text(file, 'id');
        if (id) entries.push({ id, name: text(file, 'name') ?? '', exportedAt: exportTime(file), size: size(file) });
      }
      pageToken = text(page, 'nextPageToken');
    } while (pageToken);
    return entries.sort((a, b) => Date.parse(b.exportedAt) - Date.parse(a.exportedAt));
  }

  /** The backup's content as a text file with its Drive name, for spec 015's import. */
  async download(token: string, entry: DriveBackupEntry): Promise<File> {
    const response = await this.send(token, `${DRIVE_API}/files/${encodeURIComponent(entry.id)}?alt=media`);
    let blob: Blob;
    try {
      blob = await response.blob();
    } catch {
      throw new DriveError('offline');
    }
    return new File([blob], entry.name, { type: 'text/plain' });
  }

  private async json(token: string, url: string, init?: RequestInit): Promise<unknown> {
    const response = await this.send(token, url, init);
    try {
      const body: unknown = await response.json();
      return body;
    } catch {
      throw new DriveError('failed');
    }
  }

  private async send(token: string, url: string, init: RequestInit = {}): Promise<Response> {
    const headers = new Headers(init.headers);
    headers.set('Authorization', `Bearer ${token}`);
    let response: Response;
    try {
      response = await fetch(url, { ...init, headers });
    } catch {
      throw new DriveError('offline');
    }
    if (!response.ok) throw await failure(response);
    return response;
  }
}

function tagged(key: string): string {
  return `appProperties has { key='${key}' and value='1' }`;
}

function field(value: unknown, key: string): unknown {
  if (typeof value !== 'object' || value === null) return undefined;
  const result: unknown = Reflect.get(value, key);
  return result;
}

function text(value: unknown, key: string): string | undefined {
  const result = field(value, key);
  return typeof result === 'string' ? result : undefined;
}

function list(value: unknown, key: string): unknown[] {
  const result = field(value, key);
  return Array.isArray(result) ? (result as unknown[]) : [];
}

function size(file: unknown): number {
  const bytes = Number(text(file, 'size'));
  return Number.isFinite(bytes) ? bytes : 0;
}

function exportTime(file: unknown): string {
  const exportedAt = text(field(file, 'appProperties'), DRIVE_EXPORTED_AT_PROPERTY);
  if (exportedAt !== undefined && Number.isFinite(Date.parse(exportedAt))) return exportedAt;
  return text(file, 'createdTime') ?? '';
}

// Reads only the status and Drive's reason code: never the message or anything else from the body.
async function failure(response: Response): Promise<DriveError> {
  const { status } = response;
  if (status === 401) return new DriveError('access', status);
  if (status === 429 || status >= 500) return new DriveError('busy', status);
  let reason: string | undefined;
  try {
    const body: unknown = await response.json();
    reason = text(list(field(body, 'error'), 'errors')[0], 'reason');
  } catch {
    reason = undefined;
  }
  if (status === 403 && reason === 'storageQuotaExceeded') return new DriveError('full', status);
  if (status === 403 && reason !== undefined && BUSY_REASONS.includes(reason)) return new DriveError('busy', status);
  return new DriveError('failed', status);
}
