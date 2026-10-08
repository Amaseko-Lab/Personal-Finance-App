/**
 * In-memory Google Drive for sync tests: files with revision history, shared
 * between "devices" the way one Google account is.
 */

import { CONFLICT_FILE_PREFIX, DriveError, VAULT_FILE_NAME, type DriveApi, type DriveFile, type DriveRevision } from '../../sync/drive';

interface StoredFile {
  id: string;
  name: string;
  appProperties?: Record<string, string>;
  createdOrder: number;
  revisions: { id: string; modifiedTime: string; bytes: Uint8Array }[];
}

export class FakeDriveAccount {
  readonly files = new Map<string, StoredFile>();
  private counter = 0;
  order = 0;
  /** Network calls made, by operation name. */
  readonly calls: string[] = [];
  /** When set, every call fails this way. */
  failure: DriveError | null = null;
  /** Runs once, just before the next `updateFile` writes (simulates a racing device). */
  beforeNextUpdate: (() => Promise<void>) | null = null;

  nextId(prefix: string): string {
    this.counter += 1;
    return `${prefix}-${this.counter}`;
  }

  /** A Drive client for one device. */
  client(): DriveApi {
    return new FakeDrive(this);
  }

  vault(): StoredFile | undefined {
    return [...this.files.values()].filter((f) => f.name === VAULT_FILE_NAME).sort((a, b) => a.createdOrder - b.createdOrder)[0];
  }

  conflictCopies(): StoredFile[] {
    return [...this.files.values()].filter((f) => f.name.startsWith(CONFLICT_FILE_PREFIX));
  }
}

function view(file: StoredFile): DriveFile {
  const head = file.revisions[file.revisions.length - 1]!;
  return { id: file.id, name: file.name, headRevisionId: head.id, modifiedTime: head.modifiedTime, ...(file.appProperties ? { appProperties: file.appProperties } : {}) };
}

class FakeDrive implements DriveApi {
  constructor(private readonly account: FakeDriveAccount) {}

  private enter(op: string): void {
    this.account.calls.push(op);
    if (this.account.failure !== null) throw this.account.failure;
  }

  private file(id: string): StoredFile {
    const file = this.account.files.get(id);
    if (file === undefined) throw new DriveError('not-found', 'not found', 404);
    return file;
  }

  async findVault(): Promise<DriveFile | null> {
    this.enter('findVault');
    const vault = this.account.vault();
    return vault === undefined ? null : view(vault);
  }

  async getFile(fileId: string): Promise<DriveFile> {
    this.enter('getFile');
    return view(this.file(fileId));
  }

  async download(fileId: string): Promise<Uint8Array> {
    this.enter('download');
    const file = this.file(fileId);
    return file.revisions[file.revisions.length - 1]!.bytes.slice();
  }

  async createFile(name: string, bytes: Uint8Array, appProperties?: Readonly<Record<string, string>>): Promise<DriveFile> {
    this.enter('createFile');
    const file: StoredFile = {
      id: this.account.nextId('file'),
      name,
      createdOrder: ++this.account.order,
      revisions: [{ id: this.account.nextId('rev'), modifiedTime: new Date().toISOString(), bytes: bytes.slice() }],
      ...(appProperties ? { appProperties: { ...appProperties } } : {}),
    };
    this.account.files.set(file.id, file);
    return view(file);
  }

  async updateFile(fileId: string, bytes: Uint8Array): Promise<DriveFile> {
    this.enter('updateFile');
    const hook = this.account.beforeNextUpdate;
    if (hook !== null) {
      this.account.beforeNextUpdate = null;
      await hook();
    }
    const file = this.file(fileId);
    file.revisions.push({ id: this.account.nextId('rev'), modifiedTime: new Date().toISOString(), bytes: bytes.slice() });
    return view(file);
  }

  async listRevisions(fileId: string): Promise<DriveRevision[]> {
    this.enter('listRevisions');
    return this.file(fileId).revisions.map(({ id, modifiedTime }) => ({ id, modifiedTime }));
  }

  async downloadRevision(fileId: string, revisionId: string): Promise<Uint8Array> {
    this.enter('downloadRevision');
    const revision = this.file(fileId).revisions.find((r) => r.id === revisionId);
    if (revision === undefined) throw new DriveError('not-found', 'not found', 404);
    return revision.bytes.slice();
  }

  async listConflictCopies(): Promise<DriveFile[]> {
    this.enter('listConflictCopies');
    return this.account.conflictCopies().sort((a, b) => a.createdOrder - b.createdOrder).map(view);
  }

  async deleteFile(fileId: string): Promise<void> {
    this.enter('deleteFile');
    this.file(fileId);
    this.account.files.delete(fileId);
  }
}
