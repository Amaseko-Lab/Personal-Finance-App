import { afterEach, describe, expect, it, vi } from 'vitest';
import { WorkerSqliteConnection } from '../../persistence/browser/worker-client';
import { DatabaseOpenError } from '../../persistence/errors';

/** A worker that never answers on its own, so the test decides what goes wrong. */
class SilentWorker {
  onmessage: ((event: MessageEvent) => void) | null = null;
  onerror: ((event: ErrorEvent) => void) | null = null;
  onmessageerror: ((event: MessageEvent) => void) | null = null;
  terminated = false;
  sent: Array<{ id: number; op: string }> = [];
  postMessage(req: { id: number; op: string }): void {
    this.sent.push(req);
  }
  terminate(): void {
    this.terminated = true;
  }
  answerOpen(): void {
    const open = this.sent.find((r) => r.op === 'open')!;
    this.onmessage?.({ data: { id: open.id, ok: true, value: { backend: 'opfs-sahpool' } } } as MessageEvent);
  }
}

const errorEvent = (message: string): ErrorEvent => ({ message, preventDefault() {} }) as unknown as ErrorEvent;

afterEach(() => {
  vi.useRealTimers();
});

describe('worker connection failures', () => {
  it('rejects ready() with a plain error when the worker fires an error event', async () => {
    const worker = new SilentWorker();
    const conn = new WorkerSqliteConnection(worker as unknown as Worker);
    worker.onerror?.(errorEvent('Failed to load module script'));
    const error = await conn.ready().then(() => null, (e: unknown) => e);
    expect(error).toBeInstanceOf(DatabaseOpenError);
    expect((error as Error).message).toContain('has not opened your data');
    expect(worker.terminated).toBe(true);
  });

  it('rejects in-flight and queued requests, and later ones, when the worker errors after opening', async () => {
    const worker = new SilentWorker();
    const conn = new WorkerSqliteConnection(worker as unknown as Worker);
    worker.answerOpen();
    await conn.ready();
    const results = Promise.allSettled([conn.get('select 1'), conn.all('select 2')]);
    await vi.waitFor(() => expect(worker.sent.some((r) => r.op === 'get')).toBe(true));
    worker.onerror?.(errorEvent('boom'));
    for (const r of await results) {
      expect(r.status).toBe('rejected');
      expect((r as PromiseRejectedResult).reason).toBeInstanceOf(DatabaseOpenError);
    }
    await expect(conn.run('select 3')).rejects.toBeInstanceOf(DatabaseOpenError);
  });

  it('uses the mid-session message, not the not-opened one, when the worker fails after open', async () => {
    const worker = new SilentWorker();
    const conn = new WorkerSqliteConnection(worker as unknown as Worker);
    worker.answerOpen();
    await conn.ready();
    const pending = conn.run('insert into t values (1)').then(() => null, (e: unknown) => e);
    await vi.waitFor(() => expect(worker.sent.some((r) => r.op === 'run')).toBe(true));
    worker.onerror?.(errorEvent('worker crashed'));
    const error = (await pending) as Error;
    expect(error).toBeInstanceOf(DatabaseOpenError);
    expect(error.message).toContain('the last change you made may not have been saved');
    expect(error.message).not.toContain('has not opened your data');
    expect(error.message).not.toContain('Your data has not been changed');
  });

  it('keeps the not-opened message for a failure before open completes', async () => {
    const worker = new SilentWorker();
    const conn = new WorkerSqliteConnection(worker as unknown as Worker);
    worker.onmessageerror?.({} as MessageEvent);
    const error = (await conn.ready().then(() => null, (e: unknown) => e)) as Error;
    expect(error.message).toContain('Your data has not been changed');
    expect(error.message).not.toContain('may not have been saved');
  });

  it('rejects ready() on a messageerror event', async () => {
    const worker = new SilentWorker();
    const conn = new WorkerSqliteConnection(worker as unknown as Worker);
    worker.onmessageerror?.({} as MessageEvent);
    await expect(conn.ready()).rejects.toBeInstanceOf(DatabaseOpenError);
    expect(worker.terminated).toBe(true);
  });

  it('rejects ready() after the startup timeout and terminates the worker', async () => {
    vi.useFakeTimers();
    const worker = new SilentWorker();
    const conn = new WorkerSqliteConnection(worker as unknown as Worker);
    const settled = conn.ready().then(() => null, (e: unknown) => e);
    await vi.advanceTimersByTimeAsync(29_999);
    expect(worker.terminated).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    const error = await settled;
    expect(error).toBeInstanceOf(DatabaseOpenError);
    expect((error as Error).message).toContain('30 seconds');
    expect(worker.terminated).toBe(true);
  });

  it('does not time out once open has answered', async () => {
    vi.useFakeTimers();
    const worker = new SilentWorker();
    const conn = new WorkerSqliteConnection(worker as unknown as Worker);
    worker.answerOpen();
    await expect(conn.ready()).resolves.toBe('opfs-sahpool');
    await vi.advanceTimersByTimeAsync(60_000);
    expect(worker.terminated).toBe(false);
  });
});
