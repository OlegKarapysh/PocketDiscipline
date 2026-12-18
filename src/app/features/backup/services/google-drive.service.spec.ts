import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MAX_BACKUP_BYTES } from '../constants/backup-import.const';
import { DriveError } from '../models/drive-error.model';
import { GoogleDriveService } from './google-drive.service';

interface Call {
  url: URL;
  method: string;
  headers: Headers;
  body: BodyInit | null | undefined;
}

describe('GoogleDriveService', () => {
  const token = 'token-abc';
  let service: GoogleDriveService;
  let calls: Call[];
  let respond: (call: Call) => Response | Promise<Response>;

  const json = (body: unknown, init: ResponseInit = {}) =>
    new Response(JSON.stringify(body), { status: 200, headers: { 'Content-Type': 'application/json' }, ...init });
  const driveError = (status: number, reason?: string) =>
    json({ error: { code: status, message: 'secret-response-body', errors: reason ? [{ reason }] : [] } }, { status });
  const failure = (promise: Promise<unknown>) =>
    promise.then(
      () => undefined,
      (error: unknown) => error,
    );
  const bodyText = async (body: BodyInit | null | undefined) =>
    body instanceof Blob ? body.text() : typeof body === 'string' ? body : '';

  beforeEach(() => {
    calls = [];
    respond = () => json({});
    vi.stubGlobal(
      'fetch',
      vi.fn((input: string, init: RequestInit = {}) => {
        const call = {
          url: new URL(input),
          method: init.method ?? 'GET',
          headers: new Headers(init.headers),
          body: init.body,
        };
        calls.push(call);
        return Promise.resolve(respond(call));
      }),
    );
    service = TestBed.inject(GoogleDriveService);
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('reads the account email and name', async () => {
    respond = () => json({ user: { emailAddress: 'ada@example.com', displayName: 'Ada' } });
    await expect(service.about(token)).resolves.toEqual({ email: 'ada@example.com', displayName: 'Ada' });
    expect(calls[0].url.pathname).toBe('/drive/v3/about');
    expect(calls[0].url.searchParams.get('fields')).toBe('user(emailAddress,displayName)');
  });

  it('shows a missing account name as empty and fails without an email', async () => {
    respond = () => json({ user: { emailAddress: 'ada@example.com' } });
    await expect(service.about(token)).resolves.toEqual({ email: 'ada@example.com', displayName: '' });
    respond = () => json({ user: {} });
    expect(await failure(service.about(token))).toMatchObject({ kind: 'failed' });
  });

  it('finds the oldest untrashed folder tagged as the backup folder', async () => {
    respond = () => json({ files: [{ id: 'oldest' }, { id: 'newer' }] });
    await expect(service.findFolder(token)).resolves.toBe('oldest');
    const query = calls[0].url.searchParams;
    expect(calls[0].url.pathname).toBe('/drive/v3/files');
    expect(query.get('q')).toContain("mimeType = 'application/vnd.google-apps.folder'");
    expect(query.get('q')).toContain("appProperties has { key='pdBackupFolder' and value='1' }");
    expect(query.get('q')).toContain("'me' in owners");
    expect(query.get('q')).toContain('trashed = false');
    expect(query.get('orderBy')).toBe('createdTime');
  });

  it('reports no folder when none is found or the id is empty', async () => {
    respond = () => json({ files: [] });
    await expect(service.findFolder(token)).resolves.toBeUndefined();
    respond = () => json({ files: [{ id: '' }] });
    await expect(service.findFolder(token)).resolves.toBeUndefined();
  });

  it('creates the tagged folder at the top of My Drive', async () => {
    respond = () => json({ id: 'folder-1' });
    await expect(service.createFolder(token)).resolves.toBe('folder-1');
    expect(calls[0].method).toBe('POST');
    expect(JSON.parse(await bodyText(calls[0].body))).toEqual({
      name: 'PocketDiscipline Backups',
      mimeType: 'application/vnd.google-apps.folder',
      appProperties: { pdBackupFolder: '1' },
    });
  });

  describe('uploading', () => {
    const file = new File(['{"format":"pocket-discipline-backup"}'], 'pocket-discipline-2026-12-16-1930.txt', {
      type: 'text/plain',
    });
    const session = 'https://www.googleapis.com/upload/drive/v3/files?uploadType=resumable&upload_id=xyz';

    it('starts a resumable session with the metadata, then sends the exact bytes', async () => {
      respond = (call) =>
        call.method === 'POST'
          ? new Response(null, { status: 200, headers: { Location: session } })
          : json({ id: 'f1' });
      await expect(service.upload(token, file, '2026-12-16T17:30:00.000Z', 'folder-1')).resolves.toBe('f1');

      const [start, put] = calls;
      expect(start.method).toBe('POST');
      expect(start.url.pathname).toBe('/upload/drive/v3/files');
      expect(start.url.searchParams.get('uploadType')).toBe('resumable');
      expect(start.headers.get('X-Upload-Content-Type')).toBe('text/plain');
      expect(start.headers.get('X-Upload-Content-Length')).toBe(String(file.size));
      expect(JSON.parse(await bodyText(start.body))).toEqual({
        name: 'pocket-discipline-2026-12-16-1930.txt',
        mimeType: 'text/plain',
        parents: ['folder-1'],
        appProperties: { pdBackup: '1', exportedAt: '2026-12-16T17:30:00.000Z' },
      });
      expect(put.method).toBe('PUT');
      expect(put.url.href).toBe(session);
      expect(await bodyText(put.body)).toBe(await file.text());
    });

    it('fails when Drive gives no session address or an untrusted redirect', async () => {
      for (const headers of [
        undefined,
        { Location: '/upload/drive/v3/files' },
        { Location: 'https://evil.example/upload/drive/v3/files' },
        { Location: 'http://www.googleapis.com/upload/drive/v3/files' },
      ]) {
        calls = [];
        respond = () => new Response(null, { status: 200, headers });
        expect(await failure(service.upload(token, file, '2026-12-16T17:30:00.000Z', 'folder-1'))).toMatchObject({
          kind: 'failed',
        });
        expect(calls).toHaveLength(1);
      }
    });

    it('fails when Drive does not confirm a stored file', async () => {
      respond = (call) =>
        call.method === 'POST' ? new Response(null, { status: 200, headers: { Location: session } }) : json({});
      expect(await failure(service.upload(token, file, '2026-12-16T17:30:00.000Z', 'folder-1'))).toMatchObject({
        kind: 'failed',
      });
    });
  });

  it('lists every page of tagged backups, newest export first', async () => {
    respond = (call) =>
      call.url.searchParams.get('pageToken') === 'page-2'
        ? json({
            files: [
              {
                id: 'c',
                name: 'renamed.txt',
                size: '30',
                createdTime: '2026-03-01T00:00:00.000Z',
                appProperties: { pdBackup: '1', exportedAt: 'not a date' },
              },
            ],
          })
        : json({
            nextPageToken: 'page-2',
            files: [
              {
                id: 'a',
                name: 'a.txt',
                size: '10',
                createdTime: '2026-05-01T00:00:00.000Z',
                appProperties: { pdBackup: '1', exportedAt: '2026-01-01T00:00:00.000Z' },
              },
              {
                id: 'b',
                name: 'b.txt',
                size: '20',
                createdTime: '2026-01-01T00:00:00.000Z',
                appProperties: { pdBackup: '1', exportedAt: '2026-04-01T00:00:00.000Z' },
              },
            ],
          });
    await expect(service.listBackups(token)).resolves.toEqual([
      { id: 'b', name: 'b.txt', exportedAt: '2026-04-01T00:00:00.000Z', size: 20 },
      { id: 'c', name: 'renamed.txt', exportedAt: '2026-03-01T00:00:00.000Z', size: 30 },
      { id: 'a', name: 'a.txt', exportedAt: '2026-01-01T00:00:00.000Z', size: 10 },
    ]);
    expect(calls).toHaveLength(2);
    expect(calls[0].url.searchParams.get('q')).toBe(
      "appProperties has { key='pdBackup' and value='1' } and trashed = false",
    );
  });

  it('drops invalid createdTime, sorts undated entries last, deduplicates ids and stops on repeated page tokens', async () => {
    respond = (call) =>
      call.url.searchParams.get('pageToken') === 'loop'
        ? json({
            nextPageToken: 'loop',
            files: [
              { id: 'a', name: 'duplicate.txt', size: '10', createdTime: '2026-01-01T00:00:00.000Z' },
              { id: 'b', name: 'dated.txt', size: '10', createdTime: '2026-02-01T00:00:00.000Z' },
            ],
          })
        : json({
            nextPageToken: 'loop',
            files: [
              { id: 'undated', name: 'bad-date.txt', size: '5', createdTime: 'not-a-date' },
              { id: 'a', name: 'first.txt', size: '10', createdTime: '2026-01-01T00:00:00.000Z' },
            ],
          });
    await expect(service.listBackups(token)).resolves.toEqual([
      { id: 'b', name: 'dated.txt', exportedAt: '2026-02-01T00:00:00.000Z', size: 10 },
      { id: 'a', name: 'first.txt', exportedAt: '2026-01-01T00:00:00.000Z', size: 10 },
      { id: 'undated', name: 'bad-date.txt', exportedAt: '', size: 5 },
    ]);
    expect(calls).toHaveLength(2);
  });

  it('downloads a backup as a text file with its Drive name', async () => {
    respond = () => new Response('backup text', { status: 200 });
    const file = await service.download(token, { id: 'f1', name: 'renamed.txt', exportedAt: '', size: 11 });
    expect(calls[0].url.pathname).toBe('/drive/v3/files/f1');
    expect(calls[0].url.searchParams.get('alt')).toBe('media');
    expect(file.name).toBe('renamed.txt');
    expect(file.type).toBe('text/plain');
    expect(await file.text()).toBe('backup text');
  });

  it('rejects invalid file ids and backups exceeding the 50 MiB bound before buffering', async () => {
    for (const id of ['', '.', '..']) {
      expect(await failure(service.download(token, { id, name: 'x.txt', exportedAt: '', size: 1 }))).toMatchObject({
        kind: 'failed',
      });
    }
    expect(
      await failure(
        service.download(token, { id: 'big', name: 'big.txt', exportedAt: '', size: MAX_BACKUP_BYTES + 1 }),
      ),
    ).toMatchObject({ kind: 'too-large' });
    expect(calls).toHaveLength(0);

    respond = () => new Response('short', { status: 200, headers: { 'Content-Length': String(MAX_BACKUP_BYTES + 1) } });
    expect(
      await failure(service.download(token, { id: 'big-header', name: 'big.txt', exportedAt: '', size: 10 })),
    ).toMatchObject({ kind: 'too-large' });

    const chunk = new Uint8Array(1024 * 1024);
    let sent = 0;
    respond = () =>
      new Response(
        new ReadableStream<Uint8Array>({
          pull(controller) {
            sent += 1;
            if (sent <= 100) controller.enqueue(chunk);
            else controller.close();
          },
        }),
        { status: 200 },
      );
    expect(
      await failure(service.download(token, { id: 'big-stream', name: 'big.txt', exportedAt: '', size: 10 })),
    ).toMatchObject({ kind: 'too-large' });
    expect(sent).toBeLessThan(60);
  });

  it('sends the access token with every request', async () => {
    respond = (call) =>
      call.url.pathname === '/upload/drive/v3/files'
        ? new Response(null, { status: 200, headers: { Location: 'https://www.googleapis.com/upload/session' } })
        : json({ id: 'x', files: [{ id: 'x' }], user: { emailAddress: 'a@b.c' } });
    await service.about(token);
    await service.findFolder(token);
    await service.createFolder(token);
    await service.upload(token, new File(['x'], 'x.txt'), '2026-01-01T00:00:00.000Z', 'x');
    await service.listBackups(token);
    await service.download(token, { id: 'x', name: 'x.txt', exportedAt: '', size: 1 });
    expect(calls).toHaveLength(7);
    for (const call of calls) expect(call.headers.get('Authorization')).toBe(`Bearer ${token}`);
  });

  describe('errors', () => {
    it.each([
      [401, undefined, 'access'],
      [403, 'storageQuotaExceeded', 'full'],
      [403, 'rateLimitExceeded', 'busy'],
      [403, 'userRateLimitExceeded', 'busy'],
      [429, undefined, 'busy'],
      [500, undefined, 'busy'],
      [503, 'backendError', 'busy'],
      [403, 'insufficientPermissions', 'failed'],
      [400, 'badRequest', 'failed'],
      [404, 'notFound', 'failed'],
    ])('maps HTTP %s %s to %s', async (status, reason, kind) => {
      respond = () => driveError(status, reason);
      expect(await failure(service.listBackups(token))).toMatchObject({ kind, status });
    });

    it('maps a request that never reached Drive to offline', async () => {
      vi.mocked(fetch).mockRejectedValue(new TypeError('Failed to fetch'));
      expect(await failure(service.findFolder(token))).toMatchObject({ kind: 'offline' });
    });

    it('maps a failure that is not JSON by its status alone', async () => {
      respond = () => new Response('<html>busy</html>', { status: 502 });
      expect(await failure(service.download(token, { id: 'f', name: 'f', exportedAt: '', size: 0 }))).toMatchObject({
        kind: 'busy',
      });
    });

    it('never puts the token or the response body into the error', async () => {
      respond = () => driveError(403, 'storageQuotaExceeded');
      const error = await failure(service.createFolder(token));
      expect(error).toBeInstanceOf(DriveError);
      expect(String(error)).not.toContain(token);
      expect(String(error)).not.toContain('secret-response-body');
    });
  });
});
