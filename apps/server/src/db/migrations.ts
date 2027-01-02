import type { CineboxDb } from './index.js';

export function runMigrations(db: CineboxDb): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS media_items (
      id                  INTEGER PRIMARY KEY AUTOINCREMENT,
      tmdb_id             INTEGER NOT NULL,
      media_type          TEXT NOT NULL CHECK (media_type IN ('movie', 'tv')),
      imdb_id             TEXT,
      douban_id           TEXT,

      title_zh            TEXT,
      title_original      TEXT NOT NULL,
      original_language   TEXT,
      release_year        INTEGER,
      release_date        TEXT,
      runtime_minutes     INTEGER,
      certification       TEXT,
      origin_country      TEXT,
      episode_status      TEXT,

      tagline_zh          TEXT,
      tagline_original    TEXT,
      overview_zh         TEXT,
      overview_original   TEXT,
      overview_zh_refined TEXT,
      vibe_tags_json      TEXT NOT NULL DEFAULT '[]',
      llm_model           TEXT,
      refined_at          TEXT,

      rating_tmdb         REAL,
      rating_imdb         REAL,
      rating_rt           INTEGER,
      rating_mc           INTEGER,
      rating_douban       REAL,
      vote_count          INTEGER NOT NULL DEFAULT 0,

      backdrop_path       TEXT,
      backdrop_remote     TEXT,
      poster_path         TEXT,
      poster_remote       TEXT,
      blurhash            TEXT,
      dominant_color      TEXT,

      popularity          REAL NOT NULL DEFAULT 0,
      is_hero_candidate   INTEGER NOT NULL DEFAULT 0,
      source_tag          TEXT,
      created_at          TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at          TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE(tmdb_id, media_type)
    );

    CREATE TABLE IF NOT EXISTS media_genres (
      media_id            INTEGER NOT NULL REFERENCES media_items(id) ON DELETE CASCADE,
      genre_key           TEXT NOT NULL,
      PRIMARY KEY (media_id, genre_key)
    );

    CREATE TABLE IF NOT EXISTS media_providers (
      media_id            INTEGER NOT NULL REFERENCES media_items(id) ON DELETE CASCADE,
      provider_key        TEXT NOT NULL,
      region              TEXT NOT NULL DEFAULT 'US',
      PRIMARY KEY (media_id, provider_key, region)
    );

    CREATE TABLE IF NOT EXISTS people (
      id                  INTEGER PRIMARY KEY AUTOINCREMENT,
      tmdb_person_id      INTEGER UNIQUE NOT NULL,
      name_zh             TEXT,
      name_original       TEXT NOT NULL,
      profile_path        TEXT,
      profile_remote      TEXT,
      biography           TEXT,
      birthday            TEXT,
      place_of_birth      TEXT,
      known_for_role      TEXT,
      updated_at          TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS media_credits (
      media_id            INTEGER NOT NULL REFERENCES media_items(id) ON DELETE CASCADE,
      person_id           INTEGER NOT NULL REFERENCES people(id) ON DELETE CASCADE,
      role_type           TEXT NOT NULL CHECK (role_type IN ('cast', 'director', 'writer', 'cinematography')),
      character_name      TEXT,
      display_order       INTEGER NOT NULL DEFAULT 0,
      PRIMARY KEY (media_id, person_id, role_type)
    );

    CREATE TABLE IF NOT EXISTS media_videos (
      id                  INTEGER PRIMARY KEY AUTOINCREMENT,
      media_id            INTEGER NOT NULL REFERENCES media_items(id) ON DELETE CASCADE,
      youtube_key         TEXT NOT NULL,
      title               TEXT NOT NULL,
      video_type          TEXT,
      language            TEXT,
      published_at        TEXT,
      UNIQUE(media_id, youtube_key)
    );

    CREATE TABLE IF NOT EXISTS media_relations (
      source_media_id     INTEGER NOT NULL REFERENCES media_items(id) ON DELETE CASCADE,
      target_tmdb_id      INTEGER NOT NULL,
      target_media_type   TEXT NOT NULL CHECK (target_media_type IN ('movie', 'tv')),
      target_media_id     INTEGER REFERENCES media_items(id) ON DELETE SET NULL,
      relation_type       TEXT NOT NULL DEFAULT 'recommended',
      rank                INTEGER NOT NULL DEFAULT 0,
      PRIMARY KEY (source_media_id, target_tmdb_id, target_media_type, relation_type)
    );

    CREATE TABLE IF NOT EXISTS tv_seasons (
      media_id            INTEGER NOT NULL REFERENCES media_items(id) ON DELETE CASCADE,
      season_number       INTEGER NOT NULL,
      name                TEXT NOT NULL,
      episode_count       INTEGER NOT NULL DEFAULT 0,
      air_date            TEXT,
      overview            TEXT,
      poster_path         TEXT,
      poster_remote       TEXT,
      episodes_json       TEXT,
      updated_at          TEXT NOT NULL DEFAULT (datetime('now')),
      PRIMARY KEY (media_id, season_number)
    );

    CREATE TABLE IF NOT EXISTS user_states (
      media_id            INTEGER PRIMARY KEY REFERENCES media_items(id) ON DELETE CASCADE,
      status              TEXT NOT NULL CHECK (status IN ('watching', 'watchlist', 'watched', 'skipped')),
      progress_text       TEXT,
      personal_rating     INTEGER,
      note                TEXT,
      updated_at          TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS collections (
      id                  INTEGER PRIMARY KEY AUTOINCREMENT,
      name                TEXT NOT NULL,
      description         TEXT,
      created_at          TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at          TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS collection_items (
      collection_id       INTEGER NOT NULL REFERENCES collections(id) ON DELETE CASCADE,
      media_id            INTEGER NOT NULL REFERENCES media_items(id) ON DELETE CASCADE,
      added_at            TEXT NOT NULL DEFAULT (datetime('now')),
      PRIMARY KEY (collection_id, media_id)
    );

    CREATE TABLE IF NOT EXISTS jobs (
      id                  INTEGER PRIMARY KEY AUTOINCREMENT,
      job_type            TEXT NOT NULL,
      priority            INTEGER NOT NULL DEFAULT 10,
      payload_json        TEXT NOT NULL,
      status              TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'running', 'done', 'failed')),
      attempts            INTEGER NOT NULL DEFAULT 0,
      error               TEXT,
      created_at          TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at          TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS sync_logs (
      id                  INTEGER PRIMARY KEY AUTOINCREMENT,
      action              TEXT NOT NULL,
      status              TEXT NOT NULL,
      message             TEXT NOT NULL,
      items_added         INTEGER NOT NULL DEFAULT 0,
      created_at          TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS api_usage (
      provider            TEXT NOT NULL,
      day_utc             TEXT NOT NULL,
      request_count       INTEGER NOT NULL DEFAULT 0,
      blocked_until       TEXT,
      last_error          TEXT,
      updated_at          TEXT NOT NULL DEFAULT (datetime('now')),
      PRIMARY KEY (provider, day_utc)
    );

    CREATE TABLE IF NOT EXISTS expand_cursors (
      track_key           TEXT PRIMARY KEY,
      next_page           INTEGER NOT NULL DEFAULT 1,
      last_run_at         TEXT,
      items_added         INTEGER NOT NULL DEFAULT 0
    );

    CREATE TABLE IF NOT EXISTS media_vibe_tags (
      media_id            INTEGER NOT NULL REFERENCES media_items(id) ON DELETE CASCADE,
      tag                 TEXT NOT NULL,
      PRIMARY KEY (media_id, tag)
    );

    CREATE VIRTUAL TABLE IF NOT EXISTS media_fts USING fts5(
      media_id UNINDEXED,
      search_text,
      tokenize = 'trigram'
    );

    CREATE INDEX IF NOT EXISTS idx_media_type_year ON media_items(media_type, release_year DESC);
    CREATE INDEX IF NOT EXISTS idx_media_origin_country ON media_items(origin_country);
    CREATE INDEX IF NOT EXISTS idx_media_tmdb_rating ON media_items(rating_tmdb DESC);
    CREATE INDEX IF NOT EXISTS idx_media_imdb_rating ON media_items(rating_imdb DESC);
    CREATE INDEX IF NOT EXISTS idx_media_popularity ON media_items(popularity DESC);
    CREATE INDEX IF NOT EXISTS idx_media_source_tag ON media_items(source_tag);
    CREATE INDEX IF NOT EXISTS idx_genres_key ON media_genres(genre_key);
    CREATE INDEX IF NOT EXISTS idx_genres_key_media ON media_genres(genre_key, media_id);
    CREATE INDEX IF NOT EXISTS idx_providers_key ON media_providers(provider_key);
    CREATE INDEX IF NOT EXISTS idx_providers_key_media ON media_providers(provider_key, media_id);
    CREATE INDEX IF NOT EXISTS idx_vibe_tag_media ON media_vibe_tags(tag, media_id);
    CREATE INDEX IF NOT EXISTS idx_user_states_status ON user_states(status);
    CREATE INDEX IF NOT EXISTS idx_credits_person ON media_credits(person_id);
    CREATE INDEX IF NOT EXISTS idx_credits_role_media
      ON media_credits(role_type, media_id, display_order, person_id);
    CREATE INDEX IF NOT EXISTS idx_relations_target ON media_relations(target_tmdb_id, target_media_type);
  `);

  // Idempotent migration: precomputed effective_rating column for indexed sorting & filtering at scale
  const cols = db.prepare(`PRAGMA table_info(media_items)`).all() as { name: string }[];
  const hasEffectiveRating = cols.some((c) => c.name === 'effective_rating');
  if (!hasEffectiveRating) {
    db.exec(`ALTER TABLE media_items ADD COLUMN effective_rating REAL NOT NULL DEFAULT 0;`);
  }

  // Idempotent migration: original networks / production studios JSON array for detail page
  if (!cols.some((c) => c.name === 'studios_json')) {
    db.exec(`ALTER TABLE media_items ADD COLUMN studios_json TEXT NOT NULL DEFAULT '[]';`);
  }

  // Idempotent migration: timestamp of last external multi-source ratings refresh
  if (!cols.some((c) => c.name === 'ratings_updated_at')) {
    db.exec(`ALTER TABLE media_items ADD COLUMN ratings_updated_at TEXT;`);
  }

  // Idempotent migration: extended multi-source rating columns (RT audience, Letterboxd, IMDb votes)
  if (!cols.some((c) => c.name === 'rating_rt_audience')) {
    db.exec(`ALTER TABLE media_items ADD COLUMN rating_rt_audience INTEGER;`);
  }
  if (!cols.some((c) => c.name === 'rating_letterboxd')) {
    db.exec(`ALTER TABLE media_items ADD COLUMN rating_letterboxd REAL;`);
  }
  if (!cols.some((c) => c.name === 'imdb_votes')) {
    db.exec(`ALTER TABLE media_items ADD COLUMN imdb_votes INTEGER;`);
  }

  // Idempotent migration: decouple TMDB metadata sync time from AI refine / ratings updates
  if (!cols.some((c) => c.name === 'tmdb_synced_at')) {
    db.exec(`ALTER TABLE media_items ADD COLUMN tmdb_synced_at TEXT;`);
    db.exec(`UPDATE media_items SET tmdb_synced_at = updated_at WHERE tmdb_synced_at IS NULL;`);
  }

  // Backfill effective_rating by blending authoritative sources (IMDb, Douban, Letterboxd * 2),
  // falling back to TMDB only when none of those are present.
  db.exec(`
    UPDATE media_items
    SET effective_rating = CASE
      WHEN (CASE WHEN rating_imdb > 0 THEN 1 ELSE 0 END
          + CASE WHEN rating_douban > 0 THEN 1 ELSE 0 END
          + CASE WHEN rating_letterboxd > 0 THEN 1 ELSE 0 END) > 0
      THEN ROUND(
        (COALESCE(CASE WHEN rating_imdb > 0 THEN rating_imdb END, 0)
       + COALESCE(CASE WHEN rating_douban > 0 THEN rating_douban END, 0)
       + COALESCE(CASE WHEN rating_letterboxd > 0 THEN rating_letterboxd * 2.0 END, 0))
        /
        (CASE WHEN rating_imdb > 0 THEN 1 ELSE 0 END
       + CASE WHEN rating_douban > 0 THEN 1 ELSE 0 END
       + CASE WHEN rating_letterboxd > 0 THEN 1 ELSE 0 END),
        2
      )
      ELSE COALESCE(rating_tmdb, 0)
    END
    WHERE effective_rating = 0 OR effective_rating IS NULL OR rating_imdb > 0 OR rating_douban > 0 OR rating_letterboxd > 0;
  `);

  db.exec(`
    CREATE INDEX IF NOT EXISTS idx_media_effective_rating ON media_items(effective_rating DESC, popularity DESC);
    CREATE INDEX IF NOT EXISTS idx_media_type_effective_rating ON media_items(media_type, effective_rating DESC);
    CREATE INDEX IF NOT EXISTS idx_media_created_at ON media_items(created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_media_release_date ON media_items(release_date);
    CREATE INDEX IF NOT EXISTS idx_media_tmdb_synced_at ON media_items(tmdb_synced_at);
    CREATE INDEX IF NOT EXISTS idx_media_videos_media_type ON media_videos(media_id, video_type);

    -- Phase 5.8+: Multi-Award Showcase (Oscars / Emmys / Golden Globes)
    CREATE TABLE IF NOT EXISTS award_ceremonies (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      award_body TEXT NOT NULL CHECK (award_body IN ('oscars', 'emmys', 'golden_globes')),
      ceremony_number INTEGER NOT NULL,
      ceremony_year INTEGER NOT NULL,
      ceremony_date TEXT,
      status TEXT NOT NULL DEFAULT 'finalized',
      editorial_tagline TEXT,
      highlights_json TEXT,
      synced_at TEXT NOT NULL,
      UNIQUE(award_body, ceremony_year)
    );

    CREATE TABLE IF NOT EXISTS media_awards (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      award_body TEXT NOT NULL CHECK (award_body IN ('oscars', 'emmys', 'golden_globes')),
      ceremony_year INTEGER NOT NULL,
      ceremony_number INTEGER NOT NULL,
      category_key TEXT NOT NULL,
      category_name_zh TEXT NOT NULL,
      category_group TEXT NOT NULL,
      is_winner INTEGER NOT NULL DEFAULT 0,
      tmdb_id INTEGER,
      media_type TEXT NOT NULL DEFAULT 'movie',
      imdb_id TEXT,
      film_title_zh TEXT,
      film_title_en TEXT,
      person_tmdb_id INTEGER,
      recipient_name TEXT,
      character_or_note TEXT,
      track TEXT,
      network TEXT,
      season_number INTEGER,
      dedupe_key TEXT NOT NULL,
      source TEXT DEFAULT 'seed',
      created_at TEXT NOT NULL,
      UNIQUE(award_body, ceremony_year, category_key, dedupe_key)
    );

    CREATE TABLE IF NOT EXISTS award_film_notes (
      award_body TEXT NOT NULL CHECK (award_body IN ('oscars', 'emmys', 'golden_globes')),
      ceremony_year INTEGER NOT NULL,
      tmdb_id INTEGER NOT NULL,
      media_type TEXT NOT NULL DEFAULT 'movie',
      citation_zh TEXT,
      llm_model TEXT,
      updated_at TEXT NOT NULL,
      PRIMARY KEY (award_body, ceremony_year, tmdb_id, media_type)
    );
  `);

  // Idempotent table rebuild for legacy DBs whose CHECK constraint only allowed ('oscars', 'emmys')
  const getTableSql = (name: string): string => {
    const row = db
      .prepare(`SELECT sql FROM sqlite_master WHERE type = 'table' AND name = ?`)
      .get(name) as { sql: string | null } | undefined;
    return row?.sql ?? '';
  };

  const needsCeremoniesRebuild = !getTableSql('award_ceremonies').includes('golden_globes');
  const needsAwardsRebuild = !getTableSql('media_awards').includes('golden_globes');
  const needsNotesRebuild = !getTableSql('award_film_notes').includes('golden_globes');

  if (needsCeremoniesRebuild || needsAwardsRebuild || needsNotesRebuild) {
    db.exec('BEGIN');
    try {
      if (needsCeremoniesRebuild) {
        db.exec(`
          CREATE TABLE award_ceremonies_v2 (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            award_body TEXT NOT NULL CHECK (award_body IN ('oscars', 'emmys', 'golden_globes')),
            ceremony_number INTEGER NOT NULL,
            ceremony_year INTEGER NOT NULL,
            ceremony_date TEXT,
            status TEXT NOT NULL DEFAULT 'finalized',
            editorial_tagline TEXT,
            highlights_json TEXT,
            synced_at TEXT NOT NULL,
            UNIQUE(award_body, ceremony_year)
          );
          INSERT INTO award_ceremonies_v2 (
            id, award_body, ceremony_number, ceremony_year, ceremony_date,
            status, editorial_tagline, highlights_json, synced_at
          )
          SELECT
            id, award_body, ceremony_number, ceremony_year, ceremony_date,
            status, editorial_tagline, highlights_json, synced_at
          FROM award_ceremonies;
          DROP TABLE award_ceremonies;
          ALTER TABLE award_ceremonies_v2 RENAME TO award_ceremonies;
        `);
      }

      if (needsAwardsRebuild) {
        const oldCols = db.prepare(`PRAGMA table_info(media_awards)`).all() as { name: string }[];
        const hasTrack = oldCols.some((c) => c.name === 'track');
        const hasNetwork = oldCols.some((c) => c.name === 'network');
        const hasSeasonNumber = oldCols.some((c) => c.name === 'season_number');
        db.exec(`
          CREATE TABLE media_awards_v2 (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            award_body TEXT NOT NULL CHECK (award_body IN ('oscars', 'emmys', 'golden_globes')),
            ceremony_year INTEGER NOT NULL,
            ceremony_number INTEGER NOT NULL,
            category_key TEXT NOT NULL,
            category_name_zh TEXT NOT NULL,
            category_group TEXT NOT NULL,
            is_winner INTEGER NOT NULL DEFAULT 0,
            tmdb_id INTEGER,
            media_type TEXT NOT NULL DEFAULT 'movie',
            imdb_id TEXT,
            film_title_zh TEXT,
            film_title_en TEXT,
            person_tmdb_id INTEGER,
            recipient_name TEXT,
            character_or_note TEXT,
            track TEXT,
            network TEXT,
            season_number INTEGER,
            dedupe_key TEXT NOT NULL,
            source TEXT DEFAULT 'seed',
            created_at TEXT NOT NULL,
            UNIQUE(award_body, ceremony_year, category_key, dedupe_key)
          );
          INSERT INTO media_awards_v2 (
            id, award_body, ceremony_year, ceremony_number, category_key, category_name_zh, category_group,
            is_winner, tmdb_id, media_type, imdb_id, film_title_zh, film_title_en,
            person_tmdb_id, recipient_name, character_or_note, track, network, season_number,
            dedupe_key, source, created_at
          )
          SELECT
            id, award_body, ceremony_year, ceremony_number, category_key, category_name_zh, category_group,
            is_winner, tmdb_id, media_type, imdb_id, film_title_zh, film_title_en,
            person_tmdb_id, recipient_name, character_or_note,
            ${hasTrack ? 'track' : 'NULL'},
            ${hasNetwork ? 'network' : 'NULL'},
            ${hasSeasonNumber ? 'season_number' : 'NULL'},
            dedupe_key, source, created_at
          FROM media_awards;
          DROP TABLE media_awards;
          ALTER TABLE media_awards_v2 RENAME TO media_awards;
        `);
      }

      if (needsNotesRebuild) {
        db.exec(`
          CREATE TABLE award_film_notes_v2 (
            award_body TEXT NOT NULL CHECK (award_body IN ('oscars', 'emmys', 'golden_globes')),
            ceremony_year INTEGER NOT NULL,
            tmdb_id INTEGER NOT NULL,
            media_type TEXT NOT NULL DEFAULT 'movie',
            citation_zh TEXT,
            llm_model TEXT,
            updated_at TEXT NOT NULL,
            PRIMARY KEY (award_body, ceremony_year, tmdb_id, media_type)
          );
          INSERT INTO award_film_notes_v2 (
            award_body, ceremony_year, tmdb_id, media_type, citation_zh, llm_model, updated_at
          )
          SELECT
            award_body, ceremony_year, tmdb_id, media_type, citation_zh, llm_model, updated_at
          FROM award_film_notes;
          DROP TABLE award_film_notes;
          ALTER TABLE award_film_notes_v2 RENAME TO award_film_notes;
        `);
      }

      db.exec('COMMIT');
    } catch (err) {
      try {
        db.exec('ROLLBACK');
      } catch {
        // ignore rollback error
      }
      throw err;
    }
  }

  // Idempotent column additions in case media_awards already had the new CHECK constraint without these columns
  const mediaAwardCols = db.prepare(`PRAGMA table_info(media_awards)`).all() as { name: string }[];
  if (!mediaAwardCols.some((c) => c.name === 'track')) {
    db.exec(`ALTER TABLE media_awards ADD COLUMN track TEXT;`);
  }
  if (!mediaAwardCols.some((c) => c.name === 'network')) {
    db.exec(`ALTER TABLE media_awards ADD COLUMN network TEXT;`);
  }
  if (!mediaAwardCols.some((c) => c.name === 'season_number')) {
    db.exec(`ALTER TABLE media_awards ADD COLUMN season_number INTEGER;`);
  }

  db.exec(`
    CREATE INDEX IF NOT EXISTS idx_media_awards_body_year
      ON media_awards(award_body, ceremony_year DESC, is_winner DESC);
    CREATE INDEX IF NOT EXISTS idx_media_awards_category
      ON media_awards(award_body, category_key, ceremony_year DESC);
    CREATE INDEX IF NOT EXISTS idx_media_awards_tmdb_type
      ON media_awards(tmdb_id, media_type, award_body);
    CREATE INDEX IF NOT EXISTS idx_media_awards_person
      ON media_awards(person_tmdb_id, award_body, ceremony_year ASC);
    CREATE INDEX IF NOT EXISTS idx_media_items_imdb_id
      ON media_items(imdb_id) WHERE imdb_id IS NOT NULL;
  `);

  // Idempotent backfill of normalized media_vibe_tags from vibe_tags_json
  const tagRows = db
    .prepare(
      `SELECT m.id, m.vibe_tags_json
       FROM media_items m
       WHERE m.vibe_tags_json IS NOT NULL
         AND m.vibe_tags_json != '[]'
         AND NOT EXISTS (SELECT 1 FROM media_vibe_tags vt WHERE vt.media_id = m.id)`
    )
    .all() as { id: number; vibe_tags_json: string }[];
  if (tagRows.length > 0) {
    const insertTag = db.prepare(
      `INSERT OR IGNORE INTO media_vibe_tags (media_id, tag) VALUES (?, ?)`
    );
    for (const r of tagRows) {
      try {
        const parsed = JSON.parse(r.vibe_tags_json);
        if (Array.isArray(parsed)) {
          for (const t of parsed) {
            if (typeof t === 'string' && t.trim()) insertTag.run(r.id, t.trim());
          }
        }
      } catch {
        // ignore malformed JSON
      }
    }
  }
}

/**
 * Rebuild a single media item's FTS5 index row.
 */
export function refreshMediaFts(db: CineboxDb, mediaId: number): void {
  const row = db
    .prepare(
      `SELECT id, title_zh, title_original, overview_zh, imdb_id FROM media_items WHERE id = ?`
    )
    .get(mediaId) as
    | { id: number; title_zh: string | null; title_original: string; overview_zh: string | null; imdb_id: string | null }
    | undefined;

  db.prepare(`DELETE FROM media_fts WHERE media_id = ?`).run(mediaId);
  if (!row) return;

  const people = db
    .prepare(
      `SELECT p.name_zh, p.name_original
       FROM media_credits mc
       JOIN people p ON p.id = mc.person_id
       WHERE mc.media_id = ?`
    )
    .all(mediaId) as { name_zh: string | null; name_original: string }[];

  const parts = [
    row.title_zh ?? '',
    row.title_original,
    row.imdb_id ?? '',
    ...people.flatMap((p) => [p.name_zh ?? '', p.name_original]),
  ];

  db.prepare(`INSERT INTO media_fts (media_id, search_text) VALUES (?, ?)`).run(
    mediaId,
    parts.filter(Boolean).join(' ')
  );
}
