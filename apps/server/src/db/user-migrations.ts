import type { CineboxDb } from './index.js';

export function runUserDataMigrations(db: CineboxDb): void {
  db.exec(`
    -- 1. User accounts
    CREATE TABLE IF NOT EXISTS userdata.users (
      id                  INTEGER PRIMARY KEY AUTOINCREMENT,
      username            TEXT NOT NULL UNIQUE COLLATE NOCASE,
      password_hash       TEXT NOT NULL,
      role                TEXT NOT NULL DEFAULT 'user' CHECK (role IN ('admin', 'user')),
      display_name        TEXT NOT NULL,
      bio                 TEXT,
      avatar_url          TEXT,
      banner_tmdb_id      INTEGER,
      banner_media_type   TEXT CHECK (banner_media_type IS NULL OR banner_media_type IN ('movie', 'tv')),
      favorite_media_json TEXT NOT NULL DEFAULT '[]',
      default_copy_format TEXT NOT NULL DEFAULT 'original_year' CHECK (default_copy_format IN ('original_year', 'zh', 'imdb_id')),
      created_at          TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at          TEXT NOT NULL DEFAULT (datetime('now'))
    );

    -- 2. Multi-device sessions (integer id exposed externally; token_hash never leaves DB)
    CREATE TABLE IF NOT EXISTS userdata.user_sessions (
      id                  INTEGER PRIMARY KEY AUTOINCREMENT,
      token_hash          TEXT NOT NULL UNIQUE,
      user_id             INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      device_label        TEXT,
      ip_hint             TEXT,
      expires_at          TEXT NOT NULL,
      last_seen_at        TEXT NOT NULL DEFAULT (datetime('now')),
      created_at          TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE INDEX IF NOT EXISTS userdata.idx_user_sessions_user ON user_sessions(user_id);
    CREATE INDEX IF NOT EXISTS userdata.idx_user_sessions_expires ON user_sessions(expires_at);

    -- 3. Invite codes
    CREATE TABLE IF NOT EXISTS userdata.invite_codes (
      code                TEXT PRIMARY KEY,
      created_by          INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      used_by             INTEGER REFERENCES users(id) ON DELETE SET NULL,
      expires_at          TEXT,
      created_at          TEXT NOT NULL DEFAULT (datetime('now'))
    );

    -- 4. Auth & migration settings (decoupled from config.json so cloud push never overwrites)
    CREATE TABLE IF NOT EXISTS userdata.auth_settings (
      key                 TEXT PRIMARY KEY,
      value               TEXT NOT NULL,
      updated_at          TEXT NOT NULL DEFAULT (datetime('now'))
    );

    -- 5. Personal media state keyed by stable business key (tmdb_id, media_type)
    CREATE TABLE IF NOT EXISTS userdata.user_states (
      user_id             INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      tmdb_id             INTEGER NOT NULL,
      media_type          TEXT NOT NULL CHECK (media_type IN ('movie', 'tv')),
      status              TEXT NOT NULL CHECK (status IN ('watching', 'watchlist', 'watched', 'skipped')),
      personal_rating     INTEGER CHECK (personal_rating IS NULL OR (personal_rating >= 1 AND personal_rating <= 10)),
      note                TEXT,
      watched_at          TEXT,
      updated_at          TEXT NOT NULL DEFAULT (datetime('now')),
      PRIMARY KEY (user_id, tmdb_id, media_type)
    );
    CREATE INDEX IF NOT EXISTS userdata.idx_user_states_user_status ON user_states(user_id, status, updated_at DESC);
    CREATE INDEX IF NOT EXISTS userdata.idx_user_states_user_watched ON user_states(user_id, watched_at DESC) WHERE status = 'watched';

    -- 6. Custom collections
    CREATE TABLE IF NOT EXISTS userdata.collections (
      id                  INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id             INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      name                TEXT NOT NULL,
      description         TEXT,
      cover_tmdb_id       INTEGER,
      cover_media_type    TEXT CHECK (cover_media_type IS NULL OR cover_media_type IN ('movie', 'tv')),
      is_pinned           INTEGER NOT NULL DEFAULT 0,
      sort_order          INTEGER NOT NULL DEFAULT 0,
      created_at          TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at          TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE INDEX IF NOT EXISTS userdata.idx_collections_user ON collections(user_id, is_pinned DESC, updated_at DESC);

    -- 7. Collection items keyed by stable business key (tmdb_id, media_type)
    CREATE TABLE IF NOT EXISTS userdata.collection_items (
      collection_id       INTEGER NOT NULL REFERENCES collections(id) ON DELETE CASCADE,
      tmdb_id             INTEGER NOT NULL,
      media_type          TEXT NOT NULL CHECK (media_type IN ('movie', 'tv')),
      sort_order          INTEGER NOT NULL DEFAULT 0,
      added_at            TEXT NOT NULL DEFAULT (datetime('now')),
      PRIMARY KEY (collection_id, tmdb_id, media_type)
    );
    CREATE INDEX IF NOT EXISTS userdata.idx_collection_items_order ON collection_items(collection_id, sort_order ASC, added_at DESC);
  `);

  db.prepare(
    `INSERT OR IGNORE INTO userdata.auth_settings (key, value, updated_at)
     VALUES ('registration_mode', 'invite_only', datetime('now'))`
  ).run();
}
