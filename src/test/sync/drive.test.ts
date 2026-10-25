import { describe, expect, it } from 'vitest';
import { DriveError, GoogleDrive, VAULT_FILE_NAME } from '../../sync/drive';

interface Call { url: string; init: RequestInit | undefined }

function client(responses: Response[], token: string | null = 'tok') {
  const calls: Call[] = [];
  const drive = new GoogleDrive({
    accessToken: () => token,
    fetch: async (url, init) => {
      calls.push({ url, init });
      const next = responses.shift();
      if (next === undefined) throw new TypeError('Failed to fetch');
      return next;
    },
  });
  return { drive, calls };
}

const json = (body: unknown, status = 200): Response => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
const file = { id: 'f1', name: VAULT_FILE_NAME, headRevisionId: 'r1', modifiedTime: '2026-10-08T00:00:00Z' };

describe('Google Drive client', () => {
  it('lists replacement locks in appDataFolder with creation times and app properties', async () => {
    const lock = { ...file, name: 'meridian-lock-attempt.msync', createdTime: '2026-10-25T12:00:00Z', appProperties: { purpose: 'replace-key', holder: 'attempt' } };
    const { drive, calls } = client([json({ files: [lock] })]);
    expect(await drive.listLocks()).toEqual([lock]);
    const url = new URL(calls[0]!.url);
    expect(url.searchParams.get('spaces')).toBe('appDataFolder');
    expect(url.searchParams.get('q')).toBe("name contains 'meridian-lock-' and trashed = false");
    expect(url.searchParams.get('fields')).toContain('createdTime');
    expect(url.searchParams.get('fields')).toContain('appProperties');
    expect(url.searchParams.get('orderBy')).toBe('createdTime');
  });

  it('looks for the vault only in the app data folder, with the bearer token', async () => {
    const { drive, calls } = client([json({ files: [file] })]);
    expect(await drive.findVault()).toEqual(file);
    const url = new URL(calls[0]!.url);
    expect(url.searchParams.get('spaces')).toBe('appDataFolder');
    expect(url.searchParams.get('q')).toBe(`name = '${VAULT_FILE_NAME}' and trashed = false`);
    expect(new Headers(calls[0]!.init!.headers).get('Authorization')).toBe('Bearer tok');
  });

  it('follows pages when listing', async () => {
    const { drive, calls } = client([json({ files: [file], nextPageToken: 'p2' }), json({ files: [{ ...file, id: 'f2' }] })]);
    expect((await drive.listConflictCopies()).map((f) => f.id)).toEqual(['f1', 'f2']);
    expect(new URL(calls[1]!.url).searchParams.get('pageToken')).toBe('p2');
  });

  it('creates files in the app folder with a multipart upload', async () => {
    const { drive, calls } = client([json(file)]);
    await drive.createFile(VAULT_FILE_NAME, new Uint8Array([1, 2, 3]), { source: 'this-device' });
    expect(calls[0]!.url).toContain('/upload/drive/v3/files?uploadType=multipart');
    const body = calls[0]!.init!.body as FormData;
    const metadata = JSON.parse(await (body.get('metadata') as Blob).text()) as unknown;
    expect(metadata).toEqual({ name: VAULT_FILE_NAME, parents: ['appDataFolder'], appProperties: { source: 'this-device' } });
    expect(new Uint8Array(await (body.get('file') as Blob).arrayBuffer())).toEqual(new Uint8Array([1, 2, 3]));
  });

  it('replaces content with a PATCH media upload', async () => {
    const { drive, calls } = client([json({ ...file, headRevisionId: 'r2' })]);
    expect((await drive.updateFile('f1', new Uint8Array([9]))).headRevisionId).toBe('r2');
    expect(calls[0]!.init!.method).toBe('PATCH');
    expect(calls[0]!.url).toContain('/upload/drive/v3/files/f1?uploadType=media');
  });

  it('types failures: no token, 401, 404, offline and other statuses', async () => {
    await expect(client([], null).drive.findVault()).rejects.toMatchObject({ kind: 'auth' });
    await expect(client([json({}, 401)]).drive.getFile('f1')).rejects.toMatchObject({ kind: 'auth', status: 401 });
    await expect(client([json({}, 404)]).drive.getFile('f1')).rejects.toMatchObject({ kind: 'not-found' });
    await expect(client([]).drive.getFile('f1')).rejects.toMatchObject({ kind: 'offline' });
    await expect(client([json({}, 503)]).drive.getFile('f1')).rejects.toBeInstanceOf(DriveError);
  });
});
