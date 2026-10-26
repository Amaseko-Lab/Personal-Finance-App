/**
 * A simulated Google for the sync E2E suite: the OAuth authorization
 * endpoint (signs in at once and redirects back with a token) and the slice
 * of the Drive v3 REST API the app uses, held in memory and shared by every
 * browser context attached to it — like two devices on one Google account.
 *
 * Never contacts the real Google. Requests are answered with permissive CORS
 * headers, as Google's APIs do for browser clients.
 */

import type { BrowserContext, Request, Route } from '@playwright/test';

interface FakeFile {
  id: string;
  name: string;
  createdTime: string;
  appProperties?: Record<string, string>;
  revisions: { id: string; modifiedTime: string; bytes: Buffer }[];
}

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, content-type',
  'Access-Control-Allow-Methods': 'GET, POST, PATCH, DELETE, OPTIONS',
};

export class FakeGoogle {
  readonly files = new Map<string, FakeFile>();
  private counter = 0;
  private readonly tokens = new Set<string>();
  /** Every Drive/userinfo request, as "METHOD path". */
  readonly requests: string[] = [];
  /** The `prompt` of every sign-in request (null when absent). */
  readonly signIns: (string | null)[] = [];

  async attach(context: BrowserContext): Promise<void> {
    await context.route('https://accounts.google.com/**', (route) => this.authorize(route));
    await context.route('https://www.googleapis.com/**', (route, request) => this.api(route, request));
  }

  /** Invalidate every issued token (as if they all expired). */
  revokeAllTokens(): void {
    this.tokens.clear();
  }

  vault(): FakeFile | undefined {
    return [...this.files.values()].find((f) => f.name === 'meridian-vault.msync');
  }

  private next(prefix: string): string {
    this.counter += 1;
    return `${prefix}${this.counter}`;
  }

  private async authorize(route: Route): Promise<void> {
    const url = new URL(route.request().url());
    const redirect = url.searchParams.get('redirect_uri');
    const state = url.searchParams.get('state');
    if (redirect === null || state === null) return route.fulfill({ status: 400, body: 'bad request' });
    this.signIns.push(url.searchParams.get('prompt'));
    const token = this.next('fake-token-');
    this.tokens.add(token);
    const fragment = new URLSearchParams({
      state,
      access_token: token,
      expires_in: '3599',
      token_type: 'Bearer',
      scope: 'email openid https://www.googleapis.com/auth/drive.appdata',
    });
    return route.fulfill({ status: 302, headers: { Location: `${redirect}#${fragment.toString()}` } });
  }

  private view(file: FakeFile): Record<string, unknown> {
    const head = file.revisions[file.revisions.length - 1]!;
    return { id: file.id, name: file.name, headRevisionId: head.id, createdTime: file.createdTime, modifiedTime: head.modifiedTime, ...(file.appProperties ? { appProperties: file.appProperties } : {}) };
  }

  private async api(route: Route, request: Request): Promise<void> {
    const method = request.method();
    if (method === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS });
    const url = new URL(request.url());
    this.requests.push(`${method} ${url.pathname}`);
    const json = (body: unknown, status = 200): Promise<void> =>
      route.fulfill({ status, headers: { ...CORS, 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    const bytes = (body: Buffer): Promise<void> =>
      route.fulfill({ status: 200, headers: { ...CORS, 'Content-Type': 'application/octet-stream' }, body });

    if (url.pathname === '/drive/v3/about') return json({ error: 'unauthenticated' }, 401); // reachability probe
    const auth = request.headers()['authorization'] ?? '';
    if (!this.tokens.has(auth.replace(/^Bearer /, ''))) return json({ error: { code: 401 } }, 401);
    if (url.pathname === '/oauth2/v3/userinfo') return json({ email: 'person@example.com' });

    const path = url.pathname;
    const fileMatch = /^\/(?:upload\/)?drive\/v3\/files\/([^/]+)(?:\/revisions(?:\/([^/]+))?)?$/.exec(path);
    if (path === '/drive/v3/files' && method === 'GET') {
      const q = url.searchParams.get('q') ?? '';
      const eq = /name = '([^']+)'/.exec(q);
      const contains = /name contains '([^']+)'/.exec(q);
      const files = [...this.files.values()]
        .filter((f) => (eq ? f.name === eq[1] : contains ? f.name.includes(contains[1]!) : true))
        .sort((a, b) => a.createdTime.localeCompare(b.createdTime) || a.id.localeCompare(b.id, 'en', { numeric: true }));
      return json({ files: files.map((f) => this.view(f)) });
    }
    if (path === '/upload/drive/v3/files' && method === 'POST') {
      const { metadata, content } = parseMultipart(request);
      const now = new Date().toISOString();
      const file: FakeFile = {
        id: this.next('file-'),
        name: String(metadata.name),
        createdTime: now,
        ...(metadata.appProperties ? { appProperties: metadata.appProperties as Record<string, string> } : {}),
        revisions: [{ id: this.next('rev-'), modifiedTime: now, bytes: content }],
      };
      this.files.set(file.id, file);
      return json(this.view(file));
    }
    if (fileMatch !== null) {
      const file = this.files.get(decodeURIComponent(fileMatch[1]!));
      if (file === undefined) return json({ error: { code: 404 } }, 404);
      const revisionId = fileMatch[2];
      if (path.includes('/revisions')) {
        if (revisionId === undefined) return json({ revisions: file.revisions.map(({ id, modifiedTime }) => ({ id, modifiedTime })) });
        const revision = file.revisions.find((r) => r.id === decodeURIComponent(revisionId));
        return revision === undefined ? json({ error: { code: 404 } }, 404) : bytes(revision.bytes);
      }
      if (method === 'GET') return url.searchParams.get('alt') === 'media' ? bytes(file.revisions[file.revisions.length - 1]!.bytes) : json(this.view(file));
      if (method === 'PATCH') {
        file.revisions.push({ id: this.next('rev-'), modifiedTime: new Date().toISOString(), bytes: request.postDataBuffer() ?? Buffer.alloc(0) });
        return json(this.view(file));
      }
      if (method === 'DELETE') {
        this.files.delete(file.id);
        return route.fulfill({ status: 204, headers: CORS });
      }
    }
    return json({ error: { code: 400, message: `unhandled ${method} ${path}` } }, 400);
  }
}

function parseMultipart(request: Request): { metadata: Record<string, unknown>; content: Buffer } {
  const type = request.headers()['content-type'] ?? '';
  const boundary = /boundary=(?:"([^"]+)"|([^;]+))/.exec(type);
  const body = request.postDataBuffer();
  if (boundary === null || body === null) throw new Error('not a multipart upload');
  const delimiter = Buffer.from(`--${boundary[1] ?? boundary[2]}`);
  const parts: Buffer[] = [];
  let start = body.indexOf(delimiter);
  while (start >= 0) {
    const next = body.indexOf(delimiter, start + delimiter.length);
    if (next < 0) break;
    parts.push(body.subarray(start + delimiter.length + 2, next - 2)); // skip CRLF after delimiter and before next
    start = next;
  }
  let metadata: Record<string, unknown> = {};
  let content = Buffer.alloc(0);
  for (const part of parts) {
    const split = part.indexOf('\r\n\r\n');
    const headers = part.subarray(0, split).toString('utf8');
    const value = part.subarray(split + 4);
    if (/name="metadata"/.test(headers)) metadata = JSON.parse(value.toString('utf8')) as Record<string, unknown>;
    if (/name="file"/.test(headers)) content = Buffer.from(value);
  }
  return { metadata, content };
}
