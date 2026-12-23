import { DatabaseSync } from 'node:sqlite';
import { runMigrations } from './migrations.js';

export type CineboxDb = DatabaseSync;

export function openDatabase(dbPath: string): CineboxDb {
  const db = new DatabaseSync(dbPath);
  db.exec('PRAGMA journal_mode = WAL;');
  db.exec('PRAGMA foreign_keys = ON;');
  db.exec('PRAGMA busy_timeout = 5000;');
  runMigrations(db);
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
