import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { runMigrations } from './migrations.js';
import { runUserDataMigrations } from './user-migrations.js';

export type CineboxDb = DatabaseSync;

export function resolveUserDataDbPath(dbPath: string): string {
  if (dbPath === ':memory:') return ':memory:';
  return path.join(path.dirname(dbPath), 'user_data.db');
}

export function openDatabase(dbPath: string, userDataDbPath?: string): CineboxDb {
  const db = new DatabaseSync(dbPath);
  db.exec('PRAGMA journal_mode = WAL;');
  db.exec('PRAGMA foreign_keys = ON;');
  db.exec('PRAGMA busy_timeout = 5000;');
  runMigrations(db);

  const udPath = userDataDbPath ?? resolveUserDataDbPath(dbPath);
  const escaped = udPath.replace(/'/g, "''");
  db.exec(`ATTACH DATABASE '${escaped}' AS userdata;`);
  if (udPath !== ':memory:') {
    db.exec('PRAGMA userdata.journal_mode = WAL;');
  }
  db.exec('PRAGMA userdata.foreign_keys = ON;');
  db.exec('PRAGMA userdata.busy_timeout = 5000;');
  runUserDataMigrations(db);

  return db;
}

/**
 * Node's built-in node:sqlite does not expose a .transaction() helper.
 * Always wrap multi-step writes in this helper.
 */
export function withTransaction<T>(db: CineboxDb, fn: () => T): T {
  db.exec('BEGIN');
  try {
    const result = fn();
    db.exec('COMMIT');
    return result;
  } catch (err) {
    try {
      db.exec('ROLLBACK');
    } catch {
      // ignore rollback failure if connection closed
    }
    throw err;
  }
}
