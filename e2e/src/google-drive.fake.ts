import type { Page, Request, Route } from '@playwright/test';
import {
  DRIVE_BACKUP_PROPERTY,
  DRIVE_CONNECTION_STORAGE_KEY,
  DRIVE_EXPORTED_AT_PROPERTY,
  DRIVE_FILE_SCOPE,
  DRIVE_FOLDER_MIME_TYPE,
  DRIVE_FOLDER_NAME,
  DRIVE_FOLDER_PROPERTY,
  GIS_SCRIPT_URL,
} from '../../src/app/features/backup/constants/google-drive.const';

// Google in the browser, without Google: a fake Identity Services script and an in-memory Drive, both
// served through page.route. Tests drive it through the returned GoogleFake. Nothing here reaches the
// real Google, and the app has no switch for it: the fake answers the same URLs Google would.

const FAKE_GIS_ENDPOINT = 'https://accounts.google.com/fake-gis/';

/** What the fake Google window does on the next token request. */
export type TokenOutcome = 'grant' | 'popup_closed' | 'popup_failed_to_open' | 'declined' | 'unticked';
/** A Drive request the fake can fail or hold back. */
export type DriveStep = 'about' | 'find-folder' | 'create-folder' | 'start-upload' | 'put' | 'list' | 'download';
/** How a step fails: an HTTP status with Drive's reason, or the connection dropping. */
export type DriveFailure = { status: number; reason?: string } | 'abort';

export interface FakeFile {
  id: string;
  name: string;
  mimeType: string;
  parents: string[];
  appProperties: Record<string, string>;
  createdTime: string;
  trashed: boolean;
  // A file the user put in Drive by hand: drive.file keeps it invisible to the app.
  createdByApp: boolean;
  content: string;
}

export interface GoogleFakeOptions {
  email?: string;
  displayName?: string;
}

export class GoogleFake {
  /** Every request the page sent to a Google host, routed or not. */
  readonly requests: { method: string; url: string }[] = [];
  /** The options of every token request: one per Google window the app opened. */
  readonly tokenRequests: { prompt?: string; login_hint?: string }[] = [];
  /** The tokens the app asked Google to revoke. */
  readonly revokes: string[] = [];
  readonly files = new Map<string, FakeFile>();
  revokeSucceeds = true;
  private readonly outcomes: TokenOutcome[] = [];
  private readonly validTokens = new Set<string>();
  private readonly failures = new Map<DriveStep, DriveFailure[]>();
  private readonly holds = new Map<DriveStep, Promise<void>>();
  private readonly releases = new Set<() => void>();
  private readonly sessions = new Map<string, Omit<FakeFile, 'id' | 'createdTime' | 'trashed' | 'content'>>();
  private uninstalled = false;
  private lastToken = '';
  private nextId = 1;
  private clock = Date.parse('2026-01-01T00:00:00.000Z');

  constructor(
    readonly email: string,
    readonly displayName: string,
  ) {}

  /** The access token Google issued last; valid until revoked or `removeAccess()`. */
  get currentToken(): string {
    return this.lastToken;
  }

  /** Queues what the next Google windows do; once the queue is empty they grant access. */
  nextTokens(...outcomes: TokenOutcome[]): void {
    this.outcomes.push(...outcomes);
  }

  /** The user removed the app's access in their Google Account: Drive refuses every token so far. */
  removeAccess(): void {
    this.validTokens.clear();
  }

  /** Fails the next request of that step, once per failure given. */
  failNext(step: DriveStep, ...failures: DriveFailure[]): void {
    this.failures.set(step, [...(this.failures.get(step) ?? []), ...failures]);
  }

  /** Holds every request of that step until the returned function is called. */
  hold(step: DriveStep): () => void {
    let release!: () => void;
    this.holds.set(
      step,
      new Promise<void>((resolve) => {
        release = resolve;
      }),
    );
    const releaseHold = () => {
      this.holds.delete(step);
      this.releases.delete(releaseHold);
      release();
    };
    this.releases.add(releaseHold);
    return releaseHold;
  }

  /** Stores a backup as the app would, tagged and in the tagged folder, unless told otherwise. */
  seedBackup(
    name: string,
    content: string,
    { exportedAt, createdByApp = true }: { exportedAt?: string; createdByApp?: boolean } = {},
  ): FakeFile {
    const folder = this.folder() ?? this.createFolder();
    return this.add({
      name,
      mimeType: 'text/plain',
      parents: [folder.id],
      appProperties: {
        [DRIVE_BACKUP_PROPERTY]: '1',
        ...(exportedAt ? { [DRIVE_EXPORTED_AT_PROPERTY]: exportedAt } : {}),
      },
      createdByApp,
      content,
    });
  }

  /** The user trashed the backup folder, and with it every backup inside. */
  trashFolder(): void {
    for (const file of this.files.values()) if (file.mimeType === DRIVE_FOLDER_MIME_TYPE) file.trashed = true;
  }

  rename(id: string, name: string): void {
    const file = this.files.get(id);
    if (file) file.name = name;
  }

  /** The user moved the file out of the backup folder, to the top of their Drive. */
  move(id: string): void {
    const file = this.files.get(id);
    if (file) file.parents = [];
  }

  trash(id: string): void {
    const file = this.files.get(id);
    if (file) file.trashed = true;
  }

  /** The backups the app can see, oldest first. */
  backups(): FakeFile[] {
    return [...this.files.values()].filter(
      (file) => this.visible(file) && file.appProperties[DRIVE_BACKUP_PROPERTY] === '1',
    );
  }

  /** The folders the app can see, oldest first. */
  folders(): FakeFile[] {
    return [...this.files.values()].filter((file) => this.visible(file) && file.mimeType === DRIVE_FOLDER_MIME_TYPE);
  }

  async install(page: Page): Promise<void> {
    page.on('request', this.record);
    await page.route(GIS_SCRIPT_URL, (route) =>
      route.fulfill({ status: 200, contentType: 'application/javascript', body: fakeGisScript() }),
    );
    await page.route(`${FAKE_GIS_ENDPOINT}**`, (route) => this.answerGis(route));
    await page.route('https://www.googleapis.com/**', (route) => this.answerDrive(route));
  }

  /** Takes the fake off the page and aborts held requests, for a page that goes on without Google. */
  async uninstall(page: Page): Promise<void> {
    this.uninstalled = true;
    page.off('request', this.record);
    for (const release of [...this.releases]) release();
    await page.unroute(GIS_SCRIPT_URL);
    await page.unroute(`${FAKE_GIS_ENDPOINT}**`);
    await page.unroute('https://www.googleapis.com/**');
  }

  private readonly record = (request: Request): void => {
    const host = new URL(request.url()).hostname;
    if (host.endsWith('google.com') || host.endsWith('googleapis.com'))
      this.requests.push({ method: request.method(), url: request.url() });
  };

  private answerGis(route: Route): Promise<void> {
    const request = route.request();
    if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors(request) });
    const body = JSON.parse(request.postData() ?? '{}') as Record<string, string | undefined>;
    if (request.url().endsWith('/revoke')) {
      this.revokes.push(body['token'] ?? '');
      if (this.revokeSucceeds) this.validTokens.delete(body['token'] ?? '');
      return json(route, { successful: this.revokeSucceeds });
    }
    this.tokenRequests.push({ prompt: body['prompt'], login_hint: body['login_hint'] });
    const outcome = this.outcomes.shift() ?? 'grant';
    if (outcome === 'popup_closed' || outcome === 'popup_failed_to_open') return json(route, { errorType: outcome });
    if (outcome === 'declined') return json(route, { response: { error: 'access_denied' } });
    const token = `fake-token-${String(this.nextId++)}`;
    this.lastToken = token;
    this.validTokens.add(token);
    return json(route, {
      response: { access_token: token, expires_in: 3599, scope: outcome === 'unticked' ? 'openid' : DRIVE_FILE_SCOPE },
    });
  }

  private async answerDrive(route: Route): Promise<void> {
    const request = route.request();
    if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors(request) });
    const url = new URL(request.url());
    const step = driveStep(request.method(), url);
    if (!step) return json(route, { error: { code: 404, errors: [{ reason: 'notFound' }] } }, 404);
    const authorization = (await request.allHeaders())['authorization'] ?? '';
    if (!this.validTokens.has(authorization.replace(/^Bearer /, '')))
      return json(route, { error: { code: 401, errors: [{ reason: 'authError' }] } }, 401);
    await this.holds.get(step);
    if (this.uninstalled) {
      await route.abort('aborted').catch(() => undefined);
      return;
    }
    const failure = this.failures.get(step)?.shift();
    if (failure === 'abort') return route.abort('connectionreset');
    if (failure)
      return json(route, { error: { code: failure.status, errors: [{ reason: failure.reason }] } }, failure.status);

    switch (step) {
      case 'about':
        return json(route, { user: { emailAddress: this.email, displayName: this.displayName } });
      case 'find-folder':
        return json(route, { files: this.folders().map(({ id, createdTime }) => ({ id, createdTime })) });
      case 'create-folder': {
        const body = JSON.parse(request.postData() ?? '{}') as Partial<FakeFile>;
        return json(route, { id: this.createFolder(body.name, body.appProperties).id });
      }
      case 'start-upload': {
        const body = JSON.parse(request.postData() ?? '{}') as Partial<FakeFile>;
        const session = `session-${String(this.nextId++)}`;
        this.sessions.set(session, {
          name: body.name ?? '',
          mimeType: body.mimeType ?? '',
          parents: body.parents ?? [],
          appProperties: body.appProperties ?? {},
          createdByApp: true,
        });
        return route.fulfill({
          status: 200,
          headers: {
            ...cors(request),
            Location: `https://www.googleapis.com/upload/drive/v3/files?uploadType=resumable&upload_id=${session}`,
          },
        });
      }
      case 'put': {
        const metadata = this.sessions.get(url.searchParams.get('upload_id') ?? '');
        if (!metadata) return json(route, { error: { code: 404, errors: [{ reason: 'notFound' }] } }, 404);
        const file = this.add({ ...metadata, content: request.postDataBuffer()?.toString('utf8') ?? '' });
        return json(route, { id: file.id });
      }
      case 'list':
        return json(route, {
          files: this.listed(url.searchParams.get('q') ?? '')
            .reverse()
            .map(({ id, name, content, createdTime, appProperties }) => ({
              id,
              name,
              size: String(Buffer.byteLength(content)),
              createdTime,
              appProperties,
            })),
        });
      case 'download': {
        const id = url.pathname.split('/').at(-1) ?? '';
        const file = this.files.get(id);
        if (!file || !this.visible(file))
          return json(route, { error: { code: 404, errors: [{ reason: 'notFound' }] } }, 404);
        return route.fulfill({ status: 200, headers: cors(request), contentType: 'text/plain', body: file.content });
      }
    }
  }

  // Honours the two filters a listing can use, so a query by folder instead of by tag shows up in a journey.
  private listed(query: string): FakeFile[] {
    const parent = /'([^']+)' in parents/.exec(query)?.[1];
    const tagged = query.includes(`key='${DRIVE_BACKUP_PROPERTY}'`);
    return [...this.files.values()].filter(
      (file) =>
        this.visible(file) &&
        file.mimeType !== DRIVE_FOLDER_MIME_TYPE &&
        (!tagged || file.appProperties[DRIVE_BACKUP_PROPERTY] === '1') &&
        (parent === undefined || file.parents.includes(parent)),
    );
  }

  private visible(file: FakeFile): boolean {
    if (file.trashed || !file.createdByApp) return false;
    return file.parents.every((parent) => this.files.get(parent)?.trashed !== true);
  }

  private folder(): FakeFile | undefined {
    return this.folders()[0];
  }

  private createFolder(
    name = DRIVE_FOLDER_NAME,
    appProperties: Record<string, string> = { [DRIVE_FOLDER_PROPERTY]: '1' },
  ): FakeFile {
    return this.add({
      name,
      mimeType: DRIVE_FOLDER_MIME_TYPE,
      parents: [],
      appProperties,
      createdByApp: true,
      content: '',
    });
  }

  private add(file: Omit<FakeFile, 'id' | 'createdTime' | 'trashed'>): FakeFile {
    this.clock += 60_000;
    const stored: FakeFile = {
      ...file,
      id: `file-${String(this.nextId++)}`,
      createdTime: new Date(this.clock).toISOString(),
      trashed: false,
    };
    this.files.set(stored.id, stored);
    return stored;
  }
}

/** Serves the fake Google script and Drive to the page. Install before the page loads the app. */
export async function installGoogleFake(page: Page, options: GoogleFakeOptions = {}): Promise<GoogleFake> {
  const fake = new GoogleFake(options.email ?? 'synthetic.tester@example.com', options.displayName ?? 'Synthetic');
  await fake.install(page);
  return fake;
}

/** Starts the page connected to Drive as `email`, as after an earlier visit. Only the first load is seeded. */
export async function seedDriveConnection(page: Page, email: string): Promise<void> {
  await page.addInitScript(
    ({ key, value }) => {
      if (sessionStorage.getItem('e2e-drive-connection-seeded')) return;
      sessionStorage.setItem('e2e-drive-connection-seeded', '1');
      localStorage.setItem(key, value);
    },
    {
      key: DRIVE_CONNECTION_STORAGE_KEY,
      value: JSON.stringify({ email, displayName: 'Synthetic', connectedAt: Date.parse('2026-01-01T00:00:00Z') }),
    },
  );
}

function driveStep(method: string, url: URL): DriveStep | undefined {
  const path = url.pathname;
  if (method === 'GET' && path === '/drive/v3/about') return 'about';
  if (method === 'GET' && path === '/drive/v3/files')
    return (url.searchParams.get('q') ?? '').includes(DRIVE_FOLDER_PROPERTY) ? 'find-folder' : 'list';
  if (method === 'POST' && path === '/drive/v3/files') return 'create-folder';
  if (method === 'POST' && path === '/upload/drive/v3/files') return 'start-upload';
  if (method === 'PUT' && path === '/upload/drive/v3/files') return 'put';
  if (method === 'GET' && path.startsWith('/drive/v3/files/') && url.searchParams.get('alt') === 'media')
    return 'download';
  return undefined;
}

function cors(request: Request): Record<string, string> {
  return {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET, POST, PUT, OPTIONS',
    'Access-Control-Allow-Headers': request.headers()['access-control-request-headers'] ?? '*',
    'Access-Control-Expose-Headers': 'Location',
  };
}

function json(route: Route, body: unknown, status = 200): Promise<void> {
  return route.fulfill({
    status,
    headers: cors(route.request()),
    contentType: 'application/json',
    body: JSON.stringify(body),
  });
}

// Mirrors the part of google.accounts.oauth2 the app uses. Each request asks the test's fake what to do.
function fakeGisScript(): string {
  return `(() => {
  const ask = (path, body) =>
    fetch(${JSON.stringify(FAKE_GIS_ENDPOINT)} + path, { method: 'POST', body: JSON.stringify(body) }).then((r) => r.json());
  window.google = { accounts: { oauth2: {
    initTokenClient(config) {
      return {
        requestAccessToken(overrides) {
          ask('token', overrides || {}).then((answer) => {
            if (answer.errorType) config.error_callback({ type: answer.errorType });
            else config.callback(answer.response);
          });
        },
      };
    },
    hasGrantedAllScopes(response, scope) {
      return (response.scope || '').split(' ').includes(scope);
    },
    revoke(token, done) {
      ask('revoke', { token }).then((answer) => done && done(answer));
    },
  } } };
})();`;
}
