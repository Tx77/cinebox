import fs from 'node:fs';
import path from 'node:path';
import {
  getAwardCategoryDef,
  type AwardBody,
  type AwardCategoryGroup,
  type AwardCuratedTagKey,
  type AwardHighlights,
} from '@cinebox/shared';
import { WORKSPACE_ROOT } from '../config.js';
import { withTransaction, type CineboxDb } from '../db/index.js';

export interface SeedCeremonyRecord {
  awardBody: AwardBody;
  ceremonyNumber: number;
  ceremonyYear: number;
  ceremonyDate: string | null;
  status: 'upcoming' | 'partial' | 'finalized';
  editorialTagline?: string | null;
}

export interface SeedAwardRecord {
  awardBody?: AwardBody;
  ceremonyYear: number;
  ceremonyNumber: number;
  categoryKey: string;
  categoryNameZh: string;
  categoryGroup: AwardCategoryGroup;
  isWinner: boolean;
  tmdbId: number | null;
  mediaType: 'movie' | 'tv';
  imdbId: string | null;
  filmTitleZh: string | null;
  filmTitleEn: string | null;
  personTmdbId: number | null;
  recipientName: string | null;
  characterOrNote: string | null;
  track?: string | null;
  network?: string | null;
  seasonNumber?: number | null;
  dedupeKey?: string;
  source?: 'seed' | 'wikidata' | 'wikipedia';
}

export interface OscarsSeedFile {
  version: number;
  generatedAt: string;
  source: string;
  ceremonies: SeedCeremonyRecord[];
  awards: SeedAwardRecord[];
}

export function normalizeAwardText(raw: string | null | undefined): string {
  return String(raw ?? '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ');
}

/**
 * Deterministic, guaranteed non-empty dedupe key to defeat SQLite's `NULL != NULL` trap
 * while allowing multiple distinct acting nominations for the same film in one category.
 */
export function buildAwardDedupeKey(input: {
  awardBody?: AwardBody;
  mediaType?: 'movie' | 'tv';
  tmdbId?: number | null;
  imdbId?: string | null;
  filmTitleEn?: string | null;
  filmTitleZh?: string | null;
  recipientName?: string | null;
  categoryKey?: string | null;
  categoryGroup?: string | null;
  personTmdbId?: number | null;
  characterOrNote?: string | null;
  allowMultiplePerTitle?: boolean;
}): string {
  const awardBody: AwardBody = input.awardBody ?? 'oscars';
  const isTv = input.mediaType === 'tv';
  const filmPart = input.tmdbId
    ? isTv
      ? `tmdb-tv:${input.tmdbId}`
      : `tmdb:${input.tmdbId}`
    : input.imdbId
      ? `imdb:${normalizeAwardText(input.imdbId)}`
      : `title:${normalizeAwardText(input.filmTitleEn || input.filmTitleZh || 'unknown')}`;

  const catDef = input.categoryKey ? getAwardCategoryDef(awardBody, input.categoryKey) : undefined;
  const catKeyLower = normalizeAwardText(input.categoryKey);
  const groupLower = normalizeAwardText(input.categoryGroup);
  const multiForNonOscars =
    awardBody !== 'oscars' &&
    (groupLower === 'acting_directing' ||
      catKeyLower.includes('director') ||
      catKeyLower.includes('directing') ||
      catKeyLower.includes('writing') ||
      catKeyLower.includes('writer') ||
      catKeyLower.includes('screenplay') ||
      catKeyLower.includes('guest'));

  const needsPerson =
    input.allowMultiplePerTitle === true ||
    catDef?.allowMultiplePerTitle === true ||
    (input.categoryGroup === 'acting_directing' && input.categoryKey !== 'best_director') ||
    multiForNonOscars;

  if (needsPerson) {
    const personPart = input.personTmdbId
      ? `p:${input.personTmdbId}`
      : `n:${normalizeAwardText(input.recipientName || '')}`;
    const notePart =
      (awardBody !== 'oscars' || catKeyLower === 'best_original_song') && input.characterOrNote
        ? `:e:${normalizeAwardText(input.characterOrNote)}`
        : '';
    return `${filmPart}:${personPart}${notePart}`;
  }
  return filmPart;
}

const INDIE_STUDIO_RE =
  /\b(A24|NEON|Searchlight|Fox Searchlight|Focus Features|Plan B|Annapurna|Sony Pictures Classics|Miramax|IFC|MUBI|Janus|Bleecker Street|Lionsgate|New Line|Film4|Pathé|See-Saw|Killer Films)\b/i;

export function classifyAwardFilmTags(input: {
  winsCount: number;
  nominationsCount: number;
  isBiggestSnub: boolean;
  originalLanguage: string | null;
  studios: string[];
  isBestPictureWinner: boolean;
  wonInternationalFeature: boolean;
}): AwardCuratedTagKey[] {
  const tags: AwardCuratedTagKey[] = [];
  if (input.winsCount >= 5) {
    tags.push('sweep');
  }
  if (input.isBiggestSnub && input.nominationsCount >= 5 && input.winsCount <= 2) {
    tags.push('biggest_snub');
  }
  const hasIndieStudio = input.studios.some((s) => INDIE_STUDIO_RE.test(s));
  if (hasIndieStudio && (input.isBestPictureWinner || input.winsCount >= 2)) {
    tags.push('indie_miracle');
  }
  if (
    (input.originalLanguage && input.originalLanguage !== 'en') ||
    input.wonInternationalFeature
  ) {
    tags.push('non_english');
  }
  return tags;
}

function parseSeedRange(filename: string, prefix: string): { start: number; end: number } | null {
  const re = new RegExp(`^${prefix}-(\\d{4})-(\\d{4})\\.json$`);
  const m = filename.match(re);
  if (!m) return null;
  return { start: Number(m[1]), end: Number(m[2]) };
}

export function resolveAwardSeedPath(body: AwardBody): string {
  const prefix = body === 'emmys' ? 'emmys-seed' : body === 'golden_globes' ? 'golden-globes-seed' : 'oscars-seed';
  const dirs = [
    path.join(WORKSPACE_ROOT, 'apps', 'server', 'src', 'data'),
    path.join(WORKSPACE_ROOT, 'apps', 'server', 'dist', 'data'),
  ];
  for (const dir of dirs) {
    if (!fs.existsSync(dir)) continue;
    const candidates = fs
      .readdirSync(dir)
      .filter((f) => f.startsWith(`${prefix}-`) && f.endsWith('.json'))
      .map((file) => ({ file, range: parseSeedRange(file, prefix) }));
    if (candidates.length === 0) continue;
    candidates.sort((a, b) => {
      if (a.range && b.range) {
        // Prefer earliest start year, then latest end year
        if (a.range.start !== b.range.start) return a.range.start - b.range.start;
        return b.range.end - a.range.end;
      }
      return b.file.localeCompare(a.file);
    });
    return path.join(dir, candidates[0].file);
  }
  return path.join(dirs[0], `${prefix}-1970-2026.json`);
}

export function getAwardSeedMinYear(body: AwardBody): number | null {
  const seedPath = resolveAwardSeedPath(body);
  const prefix = body === 'emmys' ? 'emmys-seed' : body === 'golden_globes' ? 'golden-globes-seed' : 'oscars-seed';
  const range = parseSeedRange(path.basename(seedPath), prefix);
  if (range) return range.start;
  if (!fs.existsSync(seedPath)) return null;
  try {
    const raw = JSON.parse(fs.readFileSync(seedPath, 'utf-8')) as Partial<OscarsSeedFile>;
    const years = (raw.ceremonies ?? []).map((c) => c.ceremonyYear).filter((y) => Number.isFinite(y));
    return years.length > 0 ? Math.min(...years) : null;
  } catch {
    return null;
  }
}

export function needsAwardSeedImport(db: CineboxDb, body: AwardBody): boolean {
  const row = db
    .prepare(`SELECT COUNT(*) AS cnt, MIN(ceremony_year) AS min_year FROM award_ceremonies WHERE award_body = ?`)
    .get(body) as { cnt: number; min_year: number | null };
  if (Number(row.cnt || 0) === 0 || row.min_year == null) return true;
  const seedMinYear = getAwardSeedMinYear(body);
  if (seedMinYear != null && row.min_year > seedMinYear) return true;
  return false;
}

export function resolveOscarsSeedPath(): string {
  return resolveAwardSeedPath('oscars');
}

export function reconcileAndComputeHighlights(
  db: CineboxDb,
  awardBody: AwardBody,
  year: number
): AwardHighlights {
  const rows = db
    .prepare(
      `SELECT ma.tmdb_id, ma.media_type, ma.imdb_id, ma.film_title_zh, ma.film_title_en,
              ma.is_winner, ma.category_key, ma.network,
              m.studios_json, m.title_zh AS m_title_zh, m.title_original AS m_title_en
       FROM media_awards ma
       LEFT JOIN media_items m ON m.tmdb_id = ma.tmdb_id AND m.media_type = ma.media_type
       WHERE ma.award_body = ? AND ma.ceremony_year = ?`
    )
    .all(awardBody, year) as {
    tmdb_id: number | null;
    media_type: 'movie' | 'tv';
    imdb_id: string | null;
    film_title_zh: string | null;
    film_title_en: string | null;
    is_winner: number;
    category_key: string;
    network: string | null;
    studios_json: string | null;
    m_title_zh: string | null;
    m_title_en: string | null;
  }[];

  const films = new Map<
    string,
    {
      tmdbId: number | null;
      titleZh: string | null;
      titleEn: string | null;
      wins: number;
      nominations: number;
      studios: string[];
      networks: string[];
    }
  >();

  for (const r of rows) {
    const key = r.tmdb_id
      ? `t:${r.media_type}:${r.tmdb_id}`
      : r.imdb_id
        ? `i:${r.imdb_id}`
        : `n:${normalizeAwardText(r.film_title_en || r.film_title_zh)}`;
    let studios: string[] = [];
    if (r.studios_json) {
      try {
        const parsed = JSON.parse(r.studios_json);
        if (Array.isArray(parsed)) studios = parsed.filter((s): s is string => typeof s === 'string');
      } catch {
        studios = [];
      }
    }
    const net = r.network?.trim() || null;
    const existing = films.get(key);
    if (!existing) {
      films.set(key, {
        tmdbId: r.tmdb_id,
        titleZh: r.m_title_zh || r.film_title_zh,
        titleEn: r.m_title_en || r.film_title_en,
        wins: r.is_winner ? 1 : 0,
        nominations: 1,
        studios,
        networks: net ? [net] : [],
      });
    } else {
      existing.wins += r.is_winner ? 1 : 0;
      existing.nominations += 1;
      if (!existing.titleZh && (r.m_title_zh || r.film_title_zh)) {
        existing.titleZh = r.m_title_zh || r.film_title_zh;
      }
      if (existing.studios.length === 0 && studios.length > 0) {
        existing.studios = studios;
      }
      if (net && !existing.networks.includes(net)) {
        existing.networks.push(net);
      }
    }
  }

  const allFilms = [...films.values()];
  const winnerSorted = [...allFilms].sort(
    (a, b) => b.wins - a.wins || b.nominations - a.nominations
  );
  const biggestWinner = winnerSorted[0] && winnerSorted[0].wins > 0 ? winnerSorted[0] : null;

  // Biggest snub: most nominations with lowest conversion (wins <= 2, nominations >= 5, excluding biggest winner)
  const snubCandidates = allFilms
    .filter((f) => f.nominations >= 5 && f.wins <= 2 && f !== biggestWinner)
    .sort((a, b) => (b.nominations - b.wins) - (a.nominations - a.wins) || b.nominations - a.nominations);
  const biggestSnub = snubCandidates[0] ?? null;

  const winnersOnly = winnerSorted.filter((x) => x.wins > 0);
  const hasNetworks = winnersOnly.some((x) => x.networks.length > 0);
  const studioCount = new Map<string, number>();
  for (const f of winnersOnly) {
    const labels = hasNetworks && f.networks.length > 0 ? f.networks : f.studios.slice(0, 2);
    for (const st of labels) {
      studioCount.set(st, (studioCount.get(st) ?? 0) + f.wins);
    }
  }
  const topStudios = [...studioCount.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 3)
    .map(([s]) => s);

  const highlights: AwardHighlights = {
    biggestWinner: biggestWinner
      ? {
          tmdbId: biggestWinner.tmdbId,
          titleZh: biggestWinner.titleZh,
          titleEn: biggestWinner.titleEn,
          wins: biggestWinner.wins,
          nominations: biggestWinner.nominations,
        }
      : null,
    biggestSnub: biggestSnub
      ? {
          tmdbId: biggestSnub.tmdbId,
          titleZh: biggestSnub.titleZh,
          titleEn: biggestSnub.titleEn,
          wins: biggestSnub.wins,
          nominations: biggestSnub.nominations,
        }
      : null,
    topStudios,
  };

  db.prepare(
    `UPDATE award_ceremonies SET highlights_json = ?, synced_at = datetime('now')
     WHERE award_body = ? AND ceremony_year = ?`
  ).run(JSON.stringify(highlights), awardBody, year);

  return highlights;
}

export interface UpsertAwardsSummary {
  ceremoniesUpserted: number;
  awardsInserted: number;
  awardsUpdated: number;
  alignedByTmdb: number;
  alignedByImdb: number;
}

export function upsertCeremonyAndAwards(
  db: CineboxDb,
  ceremonies: SeedCeremonyRecord[],
  awards: SeedAwardRecord[],
  opts: { defaultSource?: 'seed' | 'wikidata' | 'wikipedia'; awardBody?: AwardBody } = {}
): UpsertAwardsSummary {
  const defaultSource = opts.defaultSource ?? 'seed';
  const fallbackBody: AwardBody = opts.awardBody ?? ceremonies[0]?.awardBody ?? 'oscars';

  // Preload media lookup maps for fast reconciliation by (tmdb_id, media_type) and imdb_id
  const mediaByTmdb = new Map<string, { tmdb_id: number; imdb_id: string | null; title_zh: string | null; title_original: string }>();
  const mediaByImdb = new Map<string, { tmdb_id: number; media_type: 'movie' | 'tv'; imdb_id: string; title_zh: string | null; title_original: string }>();
  const mediaRows = db
    .prepare(`SELECT tmdb_id, media_type, imdb_id, title_zh, title_original FROM media_items`)
    .all() as { tmdb_id: number; media_type: 'movie' | 'tv'; imdb_id: string | null; title_zh: string | null; title_original: string }[];

  for (const m of mediaRows) {
    mediaByTmdb.set(`${m.media_type}:${m.tmdb_id}`, m);
    if (m.imdb_id) {
      mediaByImdb.set(m.imdb_id.toLowerCase(), { ...m, imdb_id: m.imdb_id });
    }
  }

  const personByTmdb = new Map<number, { name_zh: string | null; name_original: string }>();
  const peopleRows = db
    .prepare(`SELECT tmdb_person_id, name_zh, name_original FROM people`)
    .all() as { tmdb_person_id: number; name_zh: string | null; name_original: string }[];
  for (const p of peopleRows) {
    personByTmdb.set(Number(p.tmdb_person_id), p);
  }

  let ceremoniesUpserted = 0;
  let awardsInserted = 0;
  let awardsUpdated = 0;
  let alignedByTmdb = 0;
  let alignedByImdb = 0;
  const touchedKeys = new Set<string>();

  withTransaction(db, () => {
    const upsertCeremony = db.prepare(
      `INSERT INTO award_ceremonies (
         award_body, ceremony_number, ceremony_year, ceremony_date, status, editorial_tagline, synced_at
       ) VALUES (?, ?, ?, ?, ?, ?, datetime('now'))
       ON CONFLICT(award_body, ceremony_year) DO UPDATE SET
         ceremony_number = excluded.ceremony_number,
         ceremony_date = COALESCE(excluded.ceremony_date, award_ceremonies.ceremony_date),
         status = CASE
           WHEN award_ceremonies.status = 'finalized' AND excluded.status != 'finalized' THEN award_ceremonies.status
           ELSE excluded.status
         END,
         editorial_tagline = COALESCE(award_ceremonies.editorial_tagline, excluded.editorial_tagline),
         synced_at = datetime('now')`
    );

    for (const c of ceremonies) {
      upsertCeremony.run(
        c.awardBody,
        c.ceremonyNumber,
        c.ceremonyYear,
        c.ceremonyDate,
        c.status,
        c.editorialTagline ?? null
      );
      ceremoniesUpserted++;
      touchedKeys.add(`${c.awardBody}|${c.ceremonyYear}`);
    }

    const findExisting = db.prepare(
      `SELECT id, is_winner FROM media_awards
       WHERE award_body = ? AND ceremony_year = ? AND category_key = ? AND dedupe_key = ?`
    );

    const insertAward = db.prepare(
      `INSERT INTO media_awards (
         award_body, ceremony_year, ceremony_number, category_key, category_name_zh, category_group,
         is_winner, tmdb_id, media_type, imdb_id, film_title_zh, film_title_en,
         person_tmdb_id, recipient_name, character_or_note, track, network, season_number, dedupe_key, source, created_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now'))
       ON CONFLICT(award_body, ceremony_year, category_key, dedupe_key) DO UPDATE SET
         category_name_zh = excluded.category_name_zh,
         is_winner = MAX(media_awards.is_winner, excluded.is_winner),
         tmdb_id = COALESCE(media_awards.tmdb_id, excluded.tmdb_id),
         imdb_id = COALESCE(media_awards.imdb_id, excluded.imdb_id),
         film_title_zh = COALESCE(excluded.film_title_zh, media_awards.film_title_zh),
         film_title_en = COALESCE(media_awards.film_title_en, excluded.film_title_en),
         person_tmdb_id = COALESCE(media_awards.person_tmdb_id, excluded.person_tmdb_id),
         recipient_name = COALESCE(excluded.recipient_name, media_awards.recipient_name),
         character_or_note = COALESCE(excluded.character_or_note, media_awards.character_or_note),
         track = COALESCE(excluded.track, media_awards.track),
         network = COALESCE(excluded.network, media_awards.network),
         season_number = COALESCE(excluded.season_number, media_awards.season_number)`
    );

    for (const raw of awards) {
      const awardBody: AwardBody = raw.awardBody ?? fallbackBody;
      const catDef = getAwardCategoryDef(awardBody, raw.categoryKey);
      const categoryNameZh = raw.categoryNameZh || catDef?.nameZh || raw.categoryKey;
      const categoryGroup = raw.categoryGroup || catDef?.group || 'craft';
      const mediaType: 'movie' | 'tv' = raw.mediaType === 'tv' ? 'tv' : 'movie';

      let tmdbId = raw.tmdbId && Number.isFinite(raw.tmdbId) ? Math.round(raw.tmdbId) : null;
      let imdbId = raw.imdbId && /^tt\d+$/i.test(raw.imdbId.trim()) ? raw.imdbId.trim().toLowerCase() : null;
      let filmTitleZh = raw.filmTitleZh?.trim() || null;
      let filmTitleEn = raw.filmTitleEn?.trim() || null;
      let recipientName = raw.recipientName?.trim() || null;
      const personTmdbId = raw.personTmdbId && Number.isFinite(raw.personTmdbId) ? Math.round(raw.personTmdbId) : null;

      // Reconcile against local media_items by (tmdb_id, media_type) first, then imdb_id
      const byTmdb = tmdbId ? mediaByTmdb.get(`${mediaType}:${tmdbId}`) : undefined;
      if (byTmdb) {
        alignedByTmdb++;
        if (!imdbId && byTmdb.imdb_id) imdbId = byTmdb.imdb_id.toLowerCase();
        if (!filmTitleZh && byTmdb.title_zh) filmTitleZh = byTmdb.title_zh;
        if (!filmTitleEn && byTmdb.title_original) filmTitleEn = byTmdb.title_original;
      } else if (imdbId) {
        const byImdb = mediaByImdb.get(imdbId);
        if (byImdb && byImdb.media_type === mediaType) {
          alignedByImdb++;
          tmdbId = byImdb.tmdb_id;
          if (!filmTitleZh && byImdb.title_zh) filmTitleZh = byImdb.title_zh;
          if (!filmTitleEn && byImdb.title_original) filmTitleEn = byImdb.title_original;
        }
      }

      if (personTmdbId) {
        const localPerson = personByTmdb.get(personTmdbId);
        if (localPerson?.name_zh) recipientName = localPerson.name_zh;
      }

      const track = raw.track?.trim() || catDef?.track || null;
      const network = raw.network?.trim() || null;
      const seasonNumber =
        raw.seasonNumber != null && Number.isFinite(raw.seasonNumber)
          ? Math.round(raw.seasonNumber)
          : null;

      const dedupeKey =
        raw.dedupeKey?.trim() ||
        buildAwardDedupeKey({
          awardBody,
          mediaType,
          tmdbId,
          imdbId,
          filmTitleEn,
          filmTitleZh,
          recipientName,
          categoryKey: raw.categoryKey,
          categoryGroup,
          personTmdbId,
          characterOrNote: raw.characterOrNote,
          allowMultiplePerTitle: catDef?.allowMultiplePerTitle,
        });
      const existing = findExisting.get(awardBody, raw.ceremonyYear, raw.categoryKey, dedupeKey) as
        | { id: number; is_winner: number }
        | undefined;

      insertAward.run(
        awardBody,
        raw.ceremonyYear,
        raw.ceremonyNumber,
        raw.categoryKey,
        categoryNameZh,
        categoryGroup,
        raw.isWinner ? 1 : 0,
        tmdbId,
        mediaType,
        imdbId,
        filmTitleZh,
        filmTitleEn,
        personTmdbId,
        recipientName,
        raw.characterOrNote?.trim() || null,
        track,
        network,
        seasonNumber,
        dedupeKey,
        raw.source ?? defaultSource
      );

      if (existing) awardsUpdated++;
      else awardsInserted++;
      touchedKeys.add(`${awardBody}|${raw.ceremonyYear}`);
    }

    for (const tk of touchedKeys) {
      const [body, yrStr] = tk.split('|');
      reconcileAndComputeHighlights(db, body as AwardBody, Number(yrStr));
    }
  });

  return {
    ceremoniesUpserted,
    awardsInserted,
    awardsUpdated,
    alignedByTmdb,
    alignedByImdb,
  };
}

export function importAwardSeed(
  db: CineboxDb,
  body: AwardBody,
  customSeedPath?: string
): UpsertAwardsSummary {
  const seedPath = customSeedPath ?? resolveAwardSeedPath(body);
  if (!fs.existsSync(seedPath)) {
    throw new Error(`${body} seed file not found: ${seedPath}`);
  }
  const raw = JSON.parse(fs.readFileSync(seedPath, 'utf-8')) as OscarsSeedFile;
  return upsertCeremonyAndAwards(db, raw.ceremonies, raw.awards, {
    defaultSource: 'seed',
    awardBody: body,
  });
}

export function importOscarsSeed(db: CineboxDb, customSeedPath?: string): UpsertAwardsSummary {
  return importAwardSeed(db, 'oscars', customSeedPath);
}

export function hasAwardBodySeeded(db: CineboxDb, body: AwardBody): boolean {
  const row = db
    .prepare(`SELECT COUNT(*) AS cnt FROM award_ceremonies WHERE award_body = ?`)
    .get(body) as { cnt: number };
  return Number(row.cnt || 0) > 0;
}

export function hasOscarsSeeded(db: CineboxDb): boolean {
  return hasAwardBodySeeded(db, 'oscars');
}
