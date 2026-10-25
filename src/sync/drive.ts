/**
 * A minimal Google Drive v3 client for the app's hidden data folder.
 *
 * Only the `drive.appdata` scope is used: the app can see the files it put in
 * its own hidden folder and nothing else in the person's Drive. Snapshot
 * content is an encrypted envelope (see `envelope.ts`); intent locks are empty.
 *
 * Files:
 *   - `meridian-vault.msync` — the current snapshot. Drive keeps its earlier
 *     revisions, which the engine uses to notice a write it raced with.
 *   - `meridian-conflict-*.msync` — copies set aside when a conflict was
 *     resolved, so the side that was not chosen is never simply discarded.
 *   - `meridian-lock-*.msync` — empty replacement intent, with no secrets.
 *
 * Errors are typed so the engine can tell "sign in again" (401), "offline"
 * (the request never reached Google) and other failures apart.
 */

const API = 'https://www.googleapis.com/drive/v3';
const UPLOAD = 'https://www.googleapis.com/upload/drive/v3';
const USERINFO = 'https://www.googleapis.com/oauth2/v3/userinfo';

export const VAULT_FILE_NAME = 'meridian-vault.msync';
export const CONFLICT_FILE_PREFIX = 'meridian-conflict-';
export const LOCK_FILE_PREFIX = 'meridian-lock-';

export type DriveErrorKind = 'auth' | 'offline' | 'not-found' | 'remote';

export class DriveError extends Error {
  readonly kind: DriveErrorKind;
  readonly status: number | null;
  constructor(kind: DriveErrorKind, message: string, status: number | null = null) {
    super(message);
    this.name = 'DriveError';
    this.kind = kind;
    this.status = status;
  }
}

export interface DriveFile {
  readonly id: string;
  readonly name: string;
  /** Changes on every content upload. */
  readonly headRevisionId: string;
  readonly modifiedTime: string;
  readonly createdTime: string;
  readonly appProperties?: Readonly<Record<string, string>>;
}

export interface DriveRevision {
  readonly id: string;
  readonly modifiedTime: string;
}

/** The Drive operations the sync engine needs (a fake implements it in tests). */
export interface DriveApi {
  findVault(): Promise<DriveFile | null>;
  getFile(fileId: string): Promise<DriveFile>;
  download(fileId: string): Promise<Uint8Array>;
  createFile(name: string, bytes: Uint8Array, appProperties?: Readonly<Record<string, string>>): Promise<DriveFile>;
  updateFile(fileId: string, bytes: Uint8Array): Promise<DriveFile>;
  /** Oldest first. */
  listRevisions(fileId: string): Promise<DriveRevision[]>;
  downloadRevision(fileId: string, revisionId: string): Promise<Uint8Array>;
  listConflictCopies(): Promise<DriveFile[]>;
  listLocks(): Promise<DriveFile[]>;
  deleteFile(fileId: string): Promise<void>;
}

const FILE_FIELDS = 'id,name,headRevisionId,modifiedTime,createdTime,appProperties';

export type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

export interface GoogleDriveOptions {
  /** Returns a current access token, or null when the person must sign in again. */
  readonly accessToken: () => string | null;
  readonly fetch?: FetchLike;
}

function escapeQuery(value: string): string {
  return value.replace(/\\/g, '\\\\').replace(/'/g, "\\'");
}

export class GoogleDrive implements DriveApi {
  private readonly token: () => string | null;
  private readonly fetchFn: FetchLike;

  constructor(options: GoogleDriveOptions) {
    this.token = options.accessToken;
    this.fetchFn = options.fetch ?? ((input, init) => fetch(input, init));
  }

  private async request(url: string, init: RequestInit = {}): Promise<Response> {
    const token = this.token();
    if (token === null) throw new DriveError('auth', 'Sign in to Google to sync.');
    const headers = new Headers(init.headers);
    headers.set('Authorization', `Bearer ${token}`);
    let response: Response;
    try {
      response = await this.fetchFn(url, { ...init, headers, cache: 'no-store' });
    } catch {
      throw new DriveError('offline', 'Google Drive could not be reached.');
    }
    if (response.ok) return response;
    if (response.status === 401) throw new DriveError('auth', 'Your Google sign-in has expired.', 401);
    if (response.status === 404) throw new DriveError('not-found', 'The synced file was not found.', 404);
    throw new DriveError('remote', `Google Drive answered ${response.status}.`, response.status);
  }

  private async json<T>(url: string, init?: RequestInit): Promise<T> {
    return (await (await this.request(url, init)).json()) as T;
  }

  private async bytes(url: string): Promise<Uint8Array> {
    return new Uint8Array(await (await this.request(url)).arrayBuffer());
  }

  private async listFiles(query: string): Promise<DriveFile[]> {
    const files: DriveFile[] = [];
    let pageToken: string | undefined;
    do {
      const params = new URLSearchParams({
        spaces: 'appDataFolder',
        q: `${query} and trashed = false`,
        fields: `nextPageToken,files(${FILE_FIELDS})`,
        pageSize: '100',
        orderBy: 'createdTime',
      });
      if (pageToken !== undefined) params.set('pageToken', pageToken);
      const page = await this.json<{ files?: DriveFile[]; nextPageToken?: string }>(`${API}/files?${params}`);
      files.push(...(page.files ?? []));
      pageToken = page.nextPageToken;
    } while (pageToken !== undefined);
    return files;
  }

  async findVault(): Promise<DriveFile | null> {
    const files = await this.listFiles(`name = '${escapeQuery(VAULT_FILE_NAME)}'`);
    // Should there ever be two (a racing first upload), the oldest is the vault.
    return files[0] ?? null;
  }

  getFile(fileId: string): Promise<DriveFile> {
    return this.json<DriveFile>(`${API}/files/${encodeURIComponent(fileId)}?fields=${FILE_FIELDS}`);
  }

  download(fileId: string): Promise<Uint8Array> {
    return this.bytes(`${API}/files/${encodeURIComponent(fileId)}?alt=media`);
  }

  async createFile(name: string, bytes: Uint8Array, appProperties?: Readonly<Record<string, string>>): Promise<DriveFile> {
    const metadata = { name, parents: ['appDataFolder'], ...(appProperties !== undefined ? { appProperties } : {}) };
    const body = new FormData();
    body.append('metadata', new Blob([JSON.stringify(metadata)], { type: 'application/json' }));
    body.append('file', new Blob([bytes as BlobPart], { type: 'application/octet-stream' }));
    return this.json<DriveFile>(`${UPLOAD}/files?uploadType=multipart&fields=${FILE_FIELDS}`, { method: 'POST', body });
  }

  updateFile(fileId: string, bytes: Uint8Array): Promise<DriveFile> {
    return this.json<DriveFile>(`${UPLOAD}/files/${encodeURIComponent(fileId)}?uploadType=media&fields=${FILE_FIELDS}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/octet-stream' },
      body: bytes as BodyInit,
    });
  }

  async listRevisions(fileId: string): Promise<DriveRevision[]> {
    const revisions: DriveRevision[] = [];
    let pageToken: string | undefined;
    do {
      const params = new URLSearchParams({ fields: 'nextPageToken,revisions(id,modifiedTime)', pageSize: '1000' });
      if (pageToken !== undefined) params.set('pageToken', pageToken);
      const page = await this.json<{ revisions?: DriveRevision[]; nextPageToken?: string }>(
        `${API}/files/${encodeURIComponent(fileId)}/revisions?${params}`,
      );
      revisions.push(...(page.revisions ?? []));
      pageToken = page.nextPageToken;
    } while (pageToken !== undefined);
    return revisions;
  }

  downloadRevision(fileId: string, revisionId: string): Promise<Uint8Array> {
    return this.bytes(`${API}/files/${encodeURIComponent(fileId)}/revisions/${encodeURIComponent(revisionId)}?alt=media`);
  }

  listConflictCopies(): Promise<DriveFile[]> {
    return this.listFiles(`name contains '${escapeQuery(CONFLICT_FILE_PREFIX)}'`);
  }

  listLocks(): Promise<DriveFile[]> {
    return this.listFiles(`name contains '${escapeQuery(LOCK_FILE_PREFIX)}'`);
  }

  async deleteFile(fileId: string): Promise<void> {
    await this.request(`${API}/files/${encodeURIComponent(fileId)}`, { method: 'DELETE' });
  }
}

/** The signed-in Google account's email, for display only. */
export async function fetchGoogleEmail(accessToken: string, fetchFn: FetchLike = (i, init) => fetch(i, init)): Promise<string | null> {
  try {
    const response = await fetchFn(USERINFO, { headers: { Authorization: `Bearer ${accessToken}` }, cache: 'no-store' });
    if (!response.ok) return null;
    const body = (await response.json()) as { email?: unknown };
    return typeof body.email === 'string' ? body.email : null;
  } catch {
    return null;
  }
}
