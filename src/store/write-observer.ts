/**
 * Write notification for a {@link SqliteConnection}.
 *
 * Wraps a connection so `onWrite` runs after every statement that can change
 * data has completed: a plain `run`/`runMany`/`exec`, or a transaction in
 * which any such statement ran (notified once, after it committed). Reads and
 * read-only transactions never notify, so a listener may itself read — for
 * example export a snapshot — without triggering itself again.
 */

import type { SqliteConnection, SqlValue } from '../persistence/connection';

export function observeWrites(conn: SqliteConnection, onWrite: () => void): SqliteConnection {
  return wrap(conn, () => onWrite());
}

function wrap(conn: SqliteConnection, wrote: () => void): SqliteConnection {
  return {
    get backend() {
      return conn.backend;
    },
    get name() {
      return conn.name;
    },
    exec: async (sql: string) => {
      await conn.exec(sql);
      wrote();
    },
    all: (sql: string, params?: readonly SqlValue[]) => conn.all(sql, params),
    get: (sql: string, params?: readonly SqlValue[]) => conn.get(sql, params),
    run: async (sql: string, params?: readonly SqlValue[]) => {
      await conn.run(sql, params);
      wrote();
    },
    runMany: async (sql: string, rows: ReadonlyArray<readonly SqlValue[]>) => {
      await conn.runMany(sql, rows);
      wrote();
    },
    userVersion: () => conn.userVersion(),
    setUserVersion: async (version: number) => {
      await conn.setUserVersion(version);
      wrote();
    },
    integrityCheck: () => conn.integrityCheck(),
    transaction: async <T>(fn: (tx: SqliteConnection) => Promise<T>): Promise<T> => {
      let changed = false;
      const result = await conn.transaction((tx) => fn(wrap(tx, () => { changed = true; })));
      if (changed) wrote();
      return result;
    },
    close: () => conn.close(),
  };
}
