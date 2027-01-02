import { openDatabase, resolveUserDataDbPath } from '../db/index.js';
import { resolveDataDir } from '../config.js';
import { createAdminUserWithMigration, getUserCount } from '../services/auth.js';
import path from 'node:path';

function parseArgs(argv: string[]): { username: string; password: string; displayName?: string } {
  const map = new Map<string, string>();
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg.startsWith('--')) {
      const eq = arg.indexOf('=');
      if (eq > 0) {
        map.set(arg.slice(2, eq), arg.slice(eq + 1));
      } else if (i + 1 < argv.length) {
        map.set(arg.slice(2), argv[++i]);
      }
    }
  }
  const username = (map.get('username') || process.env.ADMIN_INIT_USERNAME || '').trim();
  const password = map.get('password') || process.env.ADMIN_INIT_PASSWORD || '';
  const displayName = (map.get('display-name') || process.env.ADMIN_INIT_DISPLAY_NAME || '').trim() || undefined;
  return { username, password, displayName };
}

async function main() {
  const { username, password, displayName } = parseArgs(process.argv.slice(2));
  if (!username || !/^[a-zA-Z0-9_.-]{3,32}$/.test(username)) {
    console.error('Usage: pnpm admin:init -- --username <name> --password <min-8-chars> [--display-name <label>]');
    process.exit(1);
  }
  if (!password || password.length < 8) {
    console.error('Password must be at least 8 characters.');
    process.exit(1);
  }

  const dataDir = resolveDataDir();
  const dbPath = path.join(dataDir, 'cinebox.db');
  const db = openDatabase(dbPath, resolveUserDataDbPath(dbPath));
  try {
    if (getUserCount(db) > 0) {
      console.error('An account already exists in user_data.db. admin:init only creates the first admin account.');
      process.exit(1);
    }
    const { user, migration } = await createAdminUserWithMigration(db, {
      username,
      password,
      displayName,
    });
    console.log(
      `[admin:init] Created admin "${user.username}" (id=${user.id}). Migrated ${migration.statesMigrated} states, ${migration.collectionsMigrated} collections, ${migration.itemsMigrated} items.`
    );
  } finally {
    db.close();
  }
}

await main();
