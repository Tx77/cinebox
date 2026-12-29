import {
  EMMY_CATEGORIES,
  EMMY_WIKIDATA_QID_MAP,
  GOLDEN_GLOBE_CATEGORIES,
  GOLDEN_GLOBE_WIKIDATA_QID_MAP,
  OSCAR_CATEGORIES,
  OSCAR_WIKIDATA_QID_MAP,
  formatCeremonyOrdinal,
  getAwardBodyMeta,
  getDefaultMediaTypeForAward,
  type AwardBody,
} from '@cinebox/shared';
import type { ConfigManager } from '../config.js';
import type { CineboxDb } from '../db/index.js';
import { fetchExternal } from './http.js';
import type { TmdbService } from './tmdb.js';
import type { JobWorker } from './job-worker.js';
import {
  upsertCeremonyAndAwards,
  type SeedAwardRecord,
  type SeedCeremonyRecord,
} from './awards-seed.js';

export const WIKIMEDIA_USER_AGENT =
  'CineboxMediaLibrary/1.0 (https://cinebox.neoqiqi.com; local-personal-archive)';

export const AWARDS_MEDIA_SYNC_QUOTA_RESERVE = 80;

export interface TmdbTvSearchCandidate {
  id: number;
  name?: string;
  original_name?: string;
  first_air_date?: string;
}

/**
 * Pick the best TMDB TV search candidate for an Emmy ceremony year while rejecting
 * future reboots/remakes whose premiere year is strictly greater than `ceremonyYear`.
 */
export function pickBestEmmyTvCandidate(
  results: TmdbTvSearchCandidate[],
  titleEn: string,
  ceremonyYear: number
): number | null {
  if (!Array.isArray(results) || results.length === 0) return null;
  const targetNorm = titleEn.trim().toLowerCase().replace(/\s+/g, ' ');

  const scored: { id: number; exact: boolean; gap: number; hasDate: boolean; idx: number }[] = [];
  for (let i = 0; i < results.length; i++) {
    const r = results[i];
    if (!r || !Number.isFinite(r.id) || r.id <= 0) continue;
    const rawYear = r.first_air_date && r.first_air_date.length >= 4 ? Number(r.first_air_date.slice(0, 4)) : NaN;
    const hasDate = Number.isFinite(rawYear) && rawYear >= 1900 && rawYear <= 2100;
    if (hasDate && rawYear > ceremonyYear) continue;

    const nameNorm = (r.name ?? '').trim().toLowerCase().replace(/\s+/g, ' ');
    const origNorm = (r.original_name ?? '').trim().toLowerCase().replace(/\s+/g, ' ');
    const exact = Boolean(targetNorm && (nameNorm === targetNorm || origNorm === targetNorm));
    const gap = hasDate ? ceremonyYear - rawYear : Number.POSITIVE_INFINITY;
    scored.push({ id: r.id, exact, gap, hasDate, idx: i });
  }

  if (scored.length === 0) return null;
  scored.sort((a, b) => {
    if (a.exact !== b.exact) return a.exact ? -1 : 1;
    if (a.hasDate !== b.hasDate) return a.hasDate ? -1 : 1;
    if (a.gap !== b.gap) return a.gap - b.gap;
    return a.idx - b.idx;
  });
  return scored[0].id;
}

const AWARD_VALUES_SPARQL = OSCAR_CATEGORIES.flatMap((c) => c.wikidataQids)
  .map((q) => `wd:${q}`)
  .join(' ');

const EMMY_AWARD_VALUES_SPARQL = EMMY_CATEGORIES.flatMap((c) => c.wikidataQids)
  .map((q) => `wd:${q}`)
  .join(' ');

const GLOBE_AWARD_VALUES_SPARQL = GOLDEN_GLOBE_CATEGORIES.flatMap((c) => c.wikidataQids)
  .map((q) => `wd:${q}`)
  .join(' ');

const EMMY_NETWORK_CANON = new Map<string, string>([
  ['hbo', 'HBO'],
  ['hbo max', 'HBO Max'],
  ['max', 'HBO Max'],
  ['fx', 'FX'],
  ['fx networks', 'FX'],
  ['fx on hulu', 'FX'],
  ['netflix', 'Netflix'],
  ['apple tv+', 'Apple TV+'],
  ['apple tv', 'Apple TV+'],
  ['hulu', 'Hulu'],
  ['amazon', 'Prime Video'],
  ['amazon prime video', 'Prime Video'],
  ['prime video', 'Prime Video'],
  ['amc', 'AMC'],
  ['showtime', 'Showtime'],
  ['abc', 'ABC'],
  ['american broadcasting company', 'ABC'],
  ['nbc', 'NBC'],
  ['cbs', 'CBS'],
  ['fox', 'FOX'],
  ['fox broadcasting company', 'FOX'],
  ['disney+', 'Disney+'],
  ['peacock', 'Peacock'],
  ['paramount+', 'Paramount+'],
  ['pbs', 'PBS'],
  ['tnt', 'TNT'],
  ['usa network', 'USA'],
  ['usa', 'USA'],
  ['comedy central', 'Comedy Central'],
  ['starz', 'Starz'],
  ['bbc america', 'BBC America'],
]);

function normalizeEmmyNetwork(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const cleaned = String(raw).trim().replace(/\s+/g, ' ');
  const key = cleaned.toLowerCase();
  return EMMY_NETWORK_CANON.get(key) ?? (cleaned.length <= 24 ? cleaned : null);
}

function isQidLabel(s: string | undefined): boolean {
  return !s || /^Q\d+$/.test(s);
}

function normKey(s: string | null | undefined): string {
  return String(s ?? '').trim().toLowerCase().replace(/\s+/g, ' ');
}

export interface AwardsSyncResult {
  ceremonyYear: number;
  ceremonyNumber: number;
  source: 'wikidata' | 'wikipedia' | 'skipped';
  status: 'upcoming' | 'partial' | 'finalized';
  awardsCount: number;
  winnersCount: number;
  enqueuedMedia: number;
  message: string;
}

/**
 * Automated Oscars ceremony sync service (2027+ annual catch-up + manual resync).
 * Primary: Wikidata SPARQL (P4947 TMDB movie / P345 IMDb / P4985 TMDB person).
 * Fallback: Wikipedia ceremony article + OpenAI-compatible JSON extraction + TMDB lookup.
 * Always routes overseas requests through fetchExternal(..., { proxyUrl }) with compliant Wikimedia User-Agent.
 */
export class AwardsSyncService {
  private onSyncCompleted: ((info: { added: number; year: number }) => void) | null = null;

  constructor(
    private db: CineboxDb,
    private configManager: ConfigManager,
    private tmdb: TmdbService,
    private jobWorker: JobWorker
  ) {}

  setOnSyncCompleted(cb: (info: { added: number; year: number }) => void): void {
    this.onSyncCompleted = cb;
  }

  hasSyncedCeremonyToday(year: number, body: AwardBody = 'oscars'): boolean {
    const label = getAwardBodyMeta(body).nameZh;
    const row = this.db
      .prepare(
        `SELECT 1 FROM sync_logs
         WHERE action = 'awards_sync'
           AND status = 'ok'
           AND message LIKE ?
           AND message LIKE ?
           AND date(created_at, 'localtime') = date('now', 'localtime')
         LIMIT 1`
      )
      .get(`%${label}%`, `%${year}%`);
    return Boolean(row);
  }

  isCeremonyFinalized(year: number, body: AwardBody = 'oscars'): boolean {
    const row = this.db
      .prepare(
        `SELECT status FROM award_ceremonies WHERE award_body = ? AND ceremony_year = ? LIMIT 1`
      )
      .get(body, year) as { status: string } | undefined;
    return row?.status === 'finalized';
  }

  private logSync(status: string, message: string, itemsAdded = 0): void {
    this.db
      .prepare(`INSERT INTO sync_logs (action, status, message, items_added) VALUES ('awards_sync', ?, ?, ?)`)
      .run(status, message, itemsAdded);
  }

  private async runSparql(query: string): Promise<any[]> {
    const proxyUrl = this.configManager.get().proxyUrl;
    const url = 'https://query.wikidata.org/sparql?format=json&query=' + encodeURIComponent(query);
    const res = await fetchExternal(url, {
      proxyUrl,
      timeoutMs: 35000,
      headers: {
        'User-Agent': WIKIMEDIA_USER_AGENT,
        Accept: 'application/sparql-results+json',
      },
    });
    if (!res.ok) {
      throw new Error(`Wikidata SPARQL HTTP ${res.status}`);
    }
    const json = (await res.json()) as { results?: { bindings?: any[] } };
    return json.results?.bindings ?? [];
  }

  async fetchCeremonyFromWikidata(targetYear: number): Promise<{
    ceremony: SeedCeremonyRecord;
    awards: SeedAwardRecord[];
  } | null> {
    const targetEdition = targetYear - 1928;
    const listRows = await this.runSparql(`
SELECT DISTINCT ?ceremony ?edition ?date WHERE {
  ?ceremony wdt:P31 wd:Q16913666 .
  ?ceremony wdt:P393 ?edition .
  OPTIONAL { ?ceremony wdt:P585 ?date . }
  FILTER(STR(?edition) = "${targetEdition}")
} LIMIT 5`);

    const meta = listRows[0];
    if (!meta?.ceremony?.value) return null;
    const qid = String(meta.ceremony.value).split('/').pop()!;
    const ceremonyDate = meta.date?.value ? String(meta.date.value).slice(0, 10) : null;
    const ceremonyYear = ceremonyDate ? Number(ceremonyDate.slice(0, 4)) : targetYear;

    const fetchSide = async (prop: 'P166' | 'P1411') => {
      return this.runSparql(`
SELECT DISTINCT ?item ?itemEn ?itemZh ?isHuman ?award ?work ?workEn ?workZh ?workTmdb ?workImdb ?itemTmdb ?itemImdb ?itemPersonTmdb ?recip ?recipEn ?recipZh ?recipTmdb WHERE {
  VALUES ?award { ${AWARD_VALUES_SPARQL} }
  ?item p:${prop} ?st .
  ?st ps:${prop} ?award ; pq:P805 wd:${qid} .
  BIND(EXISTS { ?item wdt:P31 wd:Q5 } AS ?isHuman)
  OPTIONAL { ?item wdt:P4947 ?itemTmdb . }
  OPTIONAL { ?item wdt:P345 ?itemImdb . }
  OPTIONAL { ?item wdt:P4985 ?itemPersonTmdb . }
  OPTIONAL {
    ?st pq:P1686 ?work .
    OPTIONAL { ?work wdt:P4947 ?workTmdb . }
    OPTIONAL { ?work wdt:P345 ?workImdb . }
    OPTIONAL { ?work rdfs:label ?workEn . FILTER(LANG(?workEn) = "en") }
    OPTIONAL { ?work rdfs:label ?workZh . FILTER(LANG(?workZh) = "zh-hans" || LANG(?workZh) = "zh-cn" || LANG(?workZh) = "zh") }
  }
  OPTIONAL {
    ?st pq:P1346 ?recip .
    OPTIONAL { ?recip wdt:P4985 ?recipTmdb . }
    OPTIONAL { ?recip rdfs:label ?recipEn . FILTER(LANG(?recipEn) = "en") }
    OPTIONAL { ?recip rdfs:label ?recipZh . FILTER(LANG(?recipZh) = "zh-hans" || LANG(?recipZh) = "zh-cn" || LANG(?recipZh) = "zh") }
  }
  OPTIONAL { ?item rdfs:label ?itemEn . FILTER(LANG(?itemEn) = "en") }
  OPTIONAL { ?item rdfs:label ?itemZh . FILTER(LANG(?itemZh) = "zh-hans" || LANG(?itemZh) = "zh-cn" || LANG(?itemZh) = "zh") }
}`);
    };

    const [winRows, nomRows] = await Promise.all([fetchSide('P166'), fetchSide('P1411')]);
    const awards = this.normalizeWikidataRows(ceremonyYear, targetEdition, winRows, nomRows);

    const hasBestPictureWinner = awards.some((a) => a.categoryKey === 'best_picture' && a.isWinner);
    const winningCategories = new Set(awards.filter((a) => a.isWinner).map((a) => a.categoryKey)).size;
    const status: SeedCeremonyRecord['status'] =
      hasBestPictureWinner && winningCategories >= 15
        ? 'finalized'
        : awards.length > 0
          ? 'partial'
          : 'upcoming';

    return {
      ceremony: {
        awardBody: 'oscars',
        ceremonyNumber: targetEdition,
        ceremonyYear,
        ceremonyDate,
        status,
      },
      awards,
    };
  }

  private normalizeWikidataRows(
    ceremonyYear: number,
    ceremonyNumber: number,
    winRows: any[],
    nomRows: any[]
  ): SeedAwardRecord[] {
    const merged = new Map<string, SeedAwardRecord>();
    const process = (rows: any[], isWinner: boolean) => {
      for (const r of rows) {
        const awardQid = String(r.award?.value ?? '').split('/').pop() ?? '';
        const cat = OSCAR_WIKIDATA_QID_MAP.get(awardQid);
        if (!cat) continue;

        const isHuman = r.isHuman?.value === 'true';
        let tmdbId: number | null = null;
        let imdbId: string | null = null;
        let filmTitleEn: string | null = null;
        let filmTitleZh: string | null = null;
        let personTmdbId: number | null = null;
        let recipientName: string | null = null;

        if (isHuman) {
          personTmdbId = r.itemPersonTmdb?.value ? Number(r.itemPersonTmdb.value) : null;
          recipientName = (!isQidLabel(r.itemZh?.value) ? r.itemZh.value : null) || r.itemEn?.value || null;
          tmdbId = r.workTmdb?.value ? Number(r.workTmdb.value) : null;
          imdbId = r.workImdb?.value || null;
          filmTitleEn = r.workEn?.value || null;
          filmTitleZh = !isQidLabel(r.workZh?.value) ? r.workZh.value : null;
          if (!filmTitleEn && !filmTitleZh && !tmdbId && !imdbId) continue;
        } else {
          if (!r.itemTmdb && !r.itemImdb && (r.workTmdb || r.workImdb)) {
            tmdbId = r.workTmdb?.value ? Number(r.workTmdb.value) : null;
            imdbId = r.workImdb?.value || null;
            filmTitleEn = r.workEn?.value || null;
            filmTitleZh = !isQidLabel(r.workZh?.value) ? r.workZh.value : null;
          } else {
            tmdbId = r.itemTmdb?.value ? Number(r.itemTmdb.value) : null;
            imdbId = r.itemImdb?.value || null;
            filmTitleEn = r.itemEn?.value || null;
            filmTitleZh = !isQidLabel(r.itemZh?.value) ? r.itemZh.value : null;
          }
          if (r.recip) {
            personTmdbId = r.recipTmdb?.value ? Number(r.recipTmdb.value) : null;
            recipientName = (!isQidLabel(r.recipZh?.value) ? r.recipZh.value : null) || r.recipEn?.value || null;
          }
        }

        if (imdbId && !/^tt\d+$/i.test(imdbId)) imdbId = null;
        if (tmdbId && !Number.isFinite(tmdbId)) tmdbId = null;
        if (personTmdbId && !Number.isFinite(personTmdbId)) personTmdbId = null;
        if (!filmTitleEn && !filmTitleZh) continue;

        const filmKey = tmdbId
          ? `t:${tmdbId}`
          : imdbId
            ? `i:${imdbId.toLowerCase()}`
            : `n:${normKey(filmTitleEn || filmTitleZh)}`;
        const key =
          cat.group === 'acting_directing'
            ? `${cat.key}|${filmKey}|${personTmdbId || normKey(recipientName)}`
            : `${cat.key}|${filmKey}`;

        const prev = merged.get(key);
        if (!prev) {
          merged.set(key, {
            ceremonyYear,
            ceremonyNumber,
            categoryKey: cat.key,
            categoryNameZh: cat.nameZh,
            categoryGroup: cat.group,
            isWinner,
            tmdbId,
            mediaType: 'movie',
            imdbId,
            filmTitleZh,
            filmTitleEn,
            personTmdbId,
            recipientName,
            characterOrNote: null,
            source: 'wikidata',
          });
        } else {
          prev.isWinner = prev.isWinner || isWinner;
          prev.tmdbId = prev.tmdbId ?? tmdbId;
          prev.imdbId = prev.imdbId ?? imdbId;
          prev.filmTitleZh = prev.filmTitleZh ?? filmTitleZh;
          prev.filmTitleEn = prev.filmTitleEn ?? filmTitleEn;
          prev.personTmdbId = prev.personTmdbId ?? personTmdbId;
          prev.recipientName = prev.recipientName ?? recipientName;
        }
      }
    };

    process(winRows, true);
    process(nomRows, false);
    return [...merged.values()];
  }

  /**
   * Fallback when Wikidata hasn't finished populating the ceremony within 24–48h after broadcast.
   * Pulls Wikipedia article wikitext extract and parses structured JSON via OpenAI-compatible client.
   */
  async fetchCeremonyFromWikipediaFallback(targetYear: number): Promise<{
    ceremony: SeedCeremonyRecord;
    awards: SeedAwardRecord[];
  } | null> {
    const cfg = this.configManager.get();
    if (!cfg.ai.baseUrl || !cfg.ai.model || (!cfg.ai.apiKey && cfg.ai.preset !== 'ollama')) {
      return null;
    }
    const edition = targetYear - 1928;
    const title = `${formatCeremonyOrdinal(edition)}_Academy_Awards`;
    const apiUrl = `https://en.wikipedia.org/w/api.php?action=query&prop=extracts&explaintext=1&titles=${encodeURIComponent(title)}&format=json`;
    const res = await fetchExternal(apiUrl, {
      proxyUrl: cfg.proxyUrl,
      timeoutMs: 25000,
      headers: { 'User-Agent': WIKIMEDIA_USER_AGENT },
    });
    if (!res.ok) return null;
    const data = (await res.json()) as {
      query?: { pages?: Record<string, { extract?: string }> };
    };
    const pages = Object.values(data.query?.pages ?? {});
    const extract = pages[0]?.extract ?? '';
    if (extract.length < 400) return null;

    const cleanBase = cfg.ai.baseUrl.trim().replace(/\/+$/, '');
    const chatUrl = cleanBase.endsWith('/chat/completions')
      ? cleanBase
      : `${cleanBase}/chat/completions`;
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (cfg.ai.apiKey) headers.Authorization = `Bearer ${cfg.ai.apiKey}`;

    const aiRes = await fetch(chatUrl, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        model: cfg.ai.model,
        temperature: 0,
        response_format: { type: 'json_object' },
        messages: [
          {
            role: 'system',
            content:
              'Extract Academy Awards winners & key nominees from the Wikipedia text. Return strict JSON: {"ceremonyDate":"YYYY-MM-DD|null","items":[{"categoryKey":"best_picture|best_director|best_actor|best_actress|best_supporting_actor|best_supporting_actress|best_animated_feature|best_international_feature|best_documentary_feature|best_original_screenplay|best_adapted_screenplay|best_cinematography|best_film_editing|best_original_score|best_original_song|best_production_design|best_costume_design|best_makeup_hairstyling|best_sound|best_visual_effects|best_casting","isWinner":true,"filmTitleEn":"...","recipientName":"...|null"}]}',
          },
          { role: 'user', content: extract.slice(0, 14000) },
        ],
      }),
    });
    if (!aiRes.ok) return null;
    const aiBody = (await aiRes.json()) as { choices?: { message?: { content?: string } }[] };
    const content = aiBody.choices?.[0]?.message?.content;
    if (!content) return null;
    const parsed = JSON.parse(content) as {
      ceremonyDate?: string | null;
      items?: { categoryKey: string; isWinner: boolean; filmTitleEn: string; recipientName?: string | null }[];
    };
    const items = parsed.items ?? [];
    if (items.length === 0) return null;

    const validCatMap = new Map(OSCAR_CATEGORIES.map((c) => [c.key, c]));
    const awards: SeedAwardRecord[] = [];
    for (const item of items) {
      const cat = validCatMap.get(item.categoryKey);
      if (!cat || !item.filmTitleEn) continue;
      let tmdbId: number | null = null;
      if (cfg.tmdbApiKey) {
        try {
          const sr = await this.tmdb.request<{ results?: { id: number; release_date?: string }[] }>(
            '/search/movie',
            { query: item.filmTitleEn, year: targetYear - 1, language: 'en-US' }
          );
          const match = sr.results?.[0];
          if (match?.id) tmdbId = match.id;
        } catch {
          // leave null on quota or lookup miss
        }
      }
      awards.push({
        ceremonyYear: targetYear,
        ceremonyNumber: edition,
        categoryKey: cat.key,
        categoryNameZh: cat.nameZh,
        categoryGroup: cat.group,
        isWinner: Boolean(item.isWinner),
        tmdbId,
        mediaType: 'movie',
        imdbId: null,
        filmTitleZh: null,
        filmTitleEn: item.filmTitleEn,
        personTmdbId: null,
        recipientName: item.recipientName ?? null,
        characterOrNote: null,
        source: 'wikipedia',
      });
    }

    const hasBpWinner = awards.some((a) => a.categoryKey === 'best_picture' && a.isWinner);
    return {
      ceremony: {
        awardBody: 'oscars',
        ceremonyNumber: edition,
        ceremonyYear: targetYear,
        ceremonyDate: parsed.ceremonyDate ?? null,
        status: hasBpWinner ? 'partial' : 'upcoming',
      },
      awards,
    };
  }

  enqueueMissingWinningFilms(ceremonyYear: number, limit = 15, body: AwardBody = 'oscars'): number {
    if (!this.configManager.get().tmdbApiKey) return 0;
    const defaultMediaType = getDefaultMediaTypeForAward(body);
    const missing = (
      defaultMediaType !== null
        ? this.db
            .prepare(
              `SELECT DISTINCT ma.tmdb_id, ma.media_type
               FROM media_awards ma
               LEFT JOIN media_items m ON m.tmdb_id = ma.tmdb_id AND m.media_type = ma.media_type
               WHERE ma.award_body = ?
                 AND ma.ceremony_year = ?
                 AND ma.is_winner = 1
                 AND ma.media_type = ?
                 AND ma.tmdb_id IS NOT NULL
                 AND m.id IS NULL
               LIMIT ?`
            )
            .all(body, ceremonyYear, defaultMediaType, limit)
        : this.db
            .prepare(
              `SELECT DISTINCT ma.tmdb_id, ma.media_type
               FROM media_awards ma
               LEFT JOIN media_items m ON m.tmdb_id = ma.tmdb_id AND m.media_type = ma.media_type
               WHERE ma.award_body = ?
                 AND ma.ceremony_year = ?
                 AND ma.is_winner = 1
                 AND ma.tmdb_id IS NOT NULL
                 AND m.id IS NULL
               LIMIT ?`
            )
            .all(body, ceremonyYear, limit)
    ) as { tmdb_id: number; media_type: 'movie' | 'tv' }[];

    let enqueued = 0;
    for (const row of missing) {
      if (
        this.jobWorker.enqueue(
          'awards_media_sync',
          { awardBody: body, tmdbId: row.tmdb_id, mediaType: row.media_type, year: ceremonyYear },
          15
        )
      ) {
        enqueued++;
      }
    }
    return enqueued;
  }

  async fetchEmmyCeremonyFromWikidata(targetYear: number): Promise<{
    ceremony: SeedCeremonyRecord;
    awards: SeedAwardRecord[];
  } | null> {
    const targetEdition = targetYear - 1948;
    const listRows = await this.runSparql(`
SELECT DISTINCT ?ceremony ?edition ?date WHERE {
  ?ceremony wdt:P31 wd:Q18640746 .
  ?ceremony wdt:P393 ?edition .
  OPTIONAL { ?ceremony wdt:P585 ?date . }
  FILTER(STR(?edition) = "${targetEdition}")
} LIMIT 5`);

    const meta = listRows[0];
    if (!meta?.ceremony?.value) return null;
    const qid = String(meta.ceremony.value).split('/').pop()!;
    const ceremonyDate = meta.date?.value ? String(meta.date.value).slice(0, 10) : null;
    // Always store season year (targetYear) to prevent 2024 dual-ceremony strike collisions
    const ceremonyYear = targetYear;

    const fetchSide = async (prop: 'P166' | 'P1411') => {
      return this.runSparql(`
SELECT DISTINCT ?item ?itemEn ?itemZh ?isHuman ?award ?work ?workEn ?workZh ?workTmdb ?workImdb ?workNet ?itemTmdb ?itemImdb ?itemNet ?itemPersonTmdb ?recip ?recipEn ?recipZh ?recipTmdb WHERE {
  VALUES ?award { ${EMMY_AWARD_VALUES_SPARQL} }
  ?item p:${prop} ?st .
  ?st ps:${prop} ?award ; pq:P805 wd:${qid} .
  BIND(EXISTS { ?item wdt:P31 wd:Q5 } AS ?isHuman)
  OPTIONAL { ?item wdt:P4983 ?itemTmdb . }
  OPTIONAL { ?item wdt:P345 ?itemImdb . }
  OPTIONAL { ?item wdt:P4985 ?itemPersonTmdb . }
  OPTIONAL { ?item wdt:P449 ?itemNetNode . ?itemNetNode rdfs:label ?itemNet . FILTER(LANG(?itemNet) = "en") }
  OPTIONAL {
    ?st pq:P1686 ?work .
    OPTIONAL { ?work wdt:P4983 ?workTmdb . }
    OPTIONAL { ?work wdt:P345 ?workImdb . }
    OPTIONAL { ?work wdt:P449 ?workNetNode . ?workNetNode rdfs:label ?workNet . FILTER(LANG(?workNet) = "en") }
    OPTIONAL { ?work rdfs:label ?workEn . FILTER(LANG(?workEn) = "en") }
    OPTIONAL { ?work rdfs:label ?workZh . FILTER(LANG(?workZh) = "zh-hans" || LANG(?workZh) = "zh-cn" || LANG(?workZh) = "zh") }
  }
  OPTIONAL {
    ?st pq:P1346 ?recip .
    OPTIONAL { ?recip wdt:P4985 ?recipTmdb . }
    OPTIONAL { ?recip rdfs:label ?recipEn . FILTER(LANG(?recipEn) = "en") }
    OPTIONAL { ?recip rdfs:label ?recipZh . FILTER(LANG(?recipZh) = "zh-hans" || LANG(?recipZh) = "zh-cn" || LANG(?recipZh) = "zh") }
  }
  OPTIONAL { ?item rdfs:label ?itemEn . FILTER(LANG(?itemEn) = "en") }
  OPTIONAL { ?item rdfs:label ?itemZh . FILTER(LANG(?itemZh) = "zh-hans" || LANG(?itemZh) = "zh-cn" || LANG(?itemZh) = "zh") }
}`);
    };

    const [winRows, nomRows] = await Promise.all([fetchSide('P166'), fetchSide('P1411')]);
    const merged = new Map<string, SeedAwardRecord>();

    const process = (rows: any[], isWinner: boolean) => {
      for (const r of rows) {
        const awardQid = String(r.award?.value ?? '').split('/').pop() ?? '';
        const cat = EMMY_WIKIDATA_QID_MAP.get(awardQid);
        if (!cat) continue;

        const isHuman = r.isHuman?.value === 'true';
        let tmdbId: number | null = null;
        let imdbId: string | null = null;
        let filmTitleEn: string | null = null;
        let filmTitleZh: string | null = null;
        let personTmdbId: number | null = null;
        let recipientName: string | null = null;
        let network: string | null = null;

        if (isHuman) {
          personTmdbId = r.itemPersonTmdb?.value ? Number(r.itemPersonTmdb.value) : null;
          recipientName = (!isQidLabel(r.itemZh?.value) ? r.itemZh.value : null) || r.itemEn?.value || null;
          tmdbId = r.workTmdb?.value ? Number(r.workTmdb.value) : null;
          imdbId = r.workImdb?.value || null;
          filmTitleEn = r.workEn?.value || null;
          filmTitleZh = !isQidLabel(r.workZh?.value) ? r.workZh.value : null;
          network = normalizeEmmyNetwork(r.workNet?.value);
          if (!filmTitleEn && !filmTitleZh && !tmdbId && !imdbId) continue;
        } else {
          if (!r.itemTmdb && !r.itemImdb && (r.workTmdb || r.workImdb)) {
            tmdbId = r.workTmdb?.value ? Number(r.workTmdb.value) : null;
            imdbId = r.workImdb?.value || null;
            filmTitleEn = r.workEn?.value || null;
            filmTitleZh = !isQidLabel(r.workZh?.value) ? r.workZh.value : null;
            network = normalizeEmmyNetwork(r.workNet?.value);
          } else {
            tmdbId = r.itemTmdb?.value ? Number(r.itemTmdb.value) : null;
            imdbId = r.itemImdb?.value || null;
            filmTitleEn = r.itemEn?.value || null;
            filmTitleZh = !isQidLabel(r.itemZh?.value) ? r.itemZh.value : null;
            network = normalizeEmmyNetwork(r.itemNet?.value);
          }
          if (r.recip) {
            personTmdbId = r.recipTmdb?.value ? Number(r.recipTmdb.value) : null;
            recipientName = (!isQidLabel(r.recipZh?.value) ? r.recipZh.value : null) || r.recipEn?.value || null;
          }
        }

        if (imdbId && !/^tt\d+$/i.test(imdbId)) imdbId = null;
        if (tmdbId && !Number.isFinite(tmdbId)) tmdbId = null;
        if (personTmdbId && !Number.isFinite(personTmdbId)) personTmdbId = null;
        if (!filmTitleEn && !filmTitleZh) continue;

        const showKey = tmdbId
          ? `t:tv:${tmdbId}`
          : imdbId
            ? `i:${imdbId.toLowerCase()}`
            : `n:${normKey(filmTitleEn || filmTitleZh)}`;
        const key = cat.allowMultiplePerTitle
          ? `${cat.key}|${showKey}|${personTmdbId || normKey(recipientName)}`
          : `${cat.key}|${showKey}`;

        const prev = merged.get(key);
        if (!prev) {
          merged.set(key, {
            awardBody: 'emmys',
            ceremonyYear,
            ceremonyNumber: targetEdition,
            categoryKey: cat.key,
            categoryNameZh: cat.nameZh,
            categoryGroup: cat.group,
            isWinner,
            tmdbId,
            mediaType: 'tv',
            imdbId,
            filmTitleZh,
            filmTitleEn,
            personTmdbId,
            recipientName,
            characterOrNote: null,
            track: cat.track ?? null,
            network,
            seasonNumber: null,
            source: 'wikidata',
          });
        } else {
          prev.isWinner = prev.isWinner || isWinner;
          prev.tmdbId = prev.tmdbId ?? tmdbId;
          prev.imdbId = prev.imdbId ?? imdbId;
          prev.filmTitleZh = prev.filmTitleZh ?? filmTitleZh;
          prev.filmTitleEn = prev.filmTitleEn ?? filmTitleEn;
          prev.personTmdbId = prev.personTmdbId ?? personTmdbId;
          prev.recipientName = prev.recipientName ?? recipientName;
          prev.network = prev.network ?? network;
        }
      }
    };

    process(winRows, true);
    process(nomRows, false);
    const awards = [...merged.values()];
    const topWon = ['best_drama_series', 'best_comedy_series', 'best_limited_series'].every((k) =>
      awards.some((a) => a.categoryKey === k && a.isWinner)
    );
    const winningCategories = new Set(awards.filter((a) => a.isWinner).map((a) => a.categoryKey)).size;
    const status: SeedCeremonyRecord['status'] =
      topWon && winningCategories >= 10 ? 'finalized' : awards.length > 0 ? 'partial' : 'upcoming';

    return {
      ceremony: {
        awardBody: 'emmys',
        ceremonyNumber: targetEdition,
        ceremonyYear,
        ceremonyDate,
        status,
      },
      awards,
    };
  }

  async fetchEmmyCeremonyFromWikipediaFallback(targetYear: number): Promise<{
    ceremony: SeedCeremonyRecord;
    awards: SeedAwardRecord[];
  } | null> {
    const cfg = this.configManager.get();
    if (!cfg.ai.baseUrl || !cfg.ai.model || (!cfg.ai.apiKey && cfg.ai.preset !== 'ollama')) {
      return null;
    }
    const edition = targetYear - 1948;
    const title = `${formatCeremonyOrdinal(edition)}_Primetime_Emmy_Awards`;
    const apiUrl = `https://en.wikipedia.org/w/api.php?action=query&prop=extracts&explaintext=1&titles=${encodeURIComponent(title)}&format=json`;
    const res = await fetchExternal(apiUrl, {
      proxyUrl: cfg.proxyUrl,
      timeoutMs: 25000,
      headers: { 'User-Agent': WIKIMEDIA_USER_AGENT },
    });
    if (!res.ok) return null;
    const data = (await res.json()) as {
      query?: { pages?: Record<string, { extract?: string }> };
    };
    const pages = Object.values(data.query?.pages ?? {});
    const extract = pages[0]?.extract ?? '';
    if (extract.length < 400) return null;

    const cleanBase = cfg.ai.baseUrl.trim().replace(/\/+$/, '');
    const chatUrl = cleanBase.endsWith('/chat/completions')
      ? cleanBase
      : `${cleanBase}/chat/completions`;
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (cfg.ai.apiKey) headers.Authorization = `Bearer ${cfg.ai.apiKey}`;

    const catKeys = EMMY_CATEGORIES.map((c) => c.key).join('|');
    const aiRes = await fetch(chatUrl, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        model: cfg.ai.model,
        temperature: 0,
        response_format: { type: 'json_object' },
        messages: [
          {
            role: 'system',
            content: `Extract Primetime Emmy Awards winners & key nominees from the Wikipedia text. Return strict JSON: {"ceremonyDate":"YYYY-MM-DD|null","items":[{"categoryKey":"${catKeys}","isWinner":true,"filmTitleEn":"...","recipientName":"...|null","network":"HBO|HBO Max|FX|Netflix|Apple TV+|Hulu|Prime Video|AMC|Showtime|ABC|NBC|CBS|FOX|Disney+|Peacock|null","seasonNumber":null}]}`,
          },
          { role: 'user', content: extract.slice(0, 14000) },
        ],
      }),
    });
    if (!aiRes.ok) return null;
    const aiBody = (await aiRes.json()) as { choices?: { message?: { content?: string } }[] };
    const content = aiBody.choices?.[0]?.message?.content;
    if (!content) return null;
    const parsed = JSON.parse(content) as {
      ceremonyDate?: string | null;
      items?: {
        categoryKey: string;
        isWinner: boolean;
        filmTitleEn: string;
        recipientName?: string | null;
        network?: string | null;
        seasonNumber?: number | null;
      }[];
    };
    const items = parsed.items ?? [];
    if (items.length === 0) return null;

    const validCatMap = new Map(EMMY_CATEGORIES.map((c) => [c.key, c]));
    const awards: SeedAwardRecord[] = [];
    for (const item of items) {
      const cat = validCatMap.get(item.categoryKey);
      if (!cat || !item.filmTitleEn) continue;
      let tmdbId: number | null = null;
      if (cfg.tmdbApiKey) {
        try {
          const sr = await this.tmdb.request<{ results?: TmdbTvSearchCandidate[] }>('/search/tv', {
            query: item.filmTitleEn,
            language: 'en-US',
          });
          tmdbId = pickBestEmmyTvCandidate(sr.results ?? [], item.filmTitleEn, targetYear);
        } catch {
          // leave null on quota or lookup miss
        }
      }
      const seasonNumber =
        typeof item.seasonNumber === 'number' &&
        Number.isInteger(item.seasonNumber) &&
        item.seasonNumber > 0
          ? item.seasonNumber
          : null;
      awards.push({
        awardBody: 'emmys',
        ceremonyYear: targetYear,
        ceremonyNumber: edition,
        categoryKey: cat.key,
        categoryNameZh: cat.nameZh,
        categoryGroup: cat.group,
        isWinner: Boolean(item.isWinner),
        tmdbId,
        mediaType: 'tv',
        imdbId: null,
        filmTitleZh: null,
        filmTitleEn: item.filmTitleEn,
        personTmdbId: null,
        recipientName: item.recipientName ?? null,
        characterOrNote: null,
        track: cat.track ?? null,
        network: normalizeEmmyNetwork(item.network),
        seasonNumber,
        source: 'wikipedia',
      });
    }

    const hasTop = ['best_drama_series', 'best_comedy_series', 'best_limited_series'].some((k) =>
      awards.some((a) => a.categoryKey === k && a.isWinner)
    );
    return {
      ceremony: {
        awardBody: 'emmys',
        ceremonyNumber: edition,
        ceremonyYear: targetYear,
        ceremonyDate: parsed.ceremonyDate ?? null,
        status: hasTop ? 'partial' : 'upcoming',
      },
      awards,
    };
  }

  async fetchGoldenGlobesCeremonyFromWikidata(targetYear: number): Promise<{
    ceremony: SeedCeremonyRecord;
    awards: SeedAwardRecord[];
  } | null> {
    const targetEdition = targetYear - 1943;
    const listRows = await this.runSparql(`
SELECT DISTINCT ?ceremony ?edition ?date WHERE {
  ?ceremony wdt:P31 wd:Q1011547 .
  ?ceremony wdt:P393 ?edition .
  OPTIONAL { ?ceremony wdt:P585 ?date . }
  FILTER(STR(?edition) = "${targetEdition}")
} LIMIT 5`);

    const meta = listRows[0];
    if (!meta?.ceremony?.value) return null;
    const qid = String(meta.ceremony.value).split('/').pop()!;
    const ceremonyDate = meta.date?.value ? String(meta.date.value).slice(0, 10) : null;
    const ceremonyYear = targetYear;

    const fetchSide = async (prop: 'P166' | 'P1411') => {
      return this.runSparql(`
SELECT DISTINCT ?item ?itemEn ?itemZh ?isHuman ?award ?work ?workEn ?workZh ?workTmdbMovie ?workTmdbTv ?workImdb ?workNet ?itemTmdbMovie ?itemTmdbTv ?itemImdb ?itemNet ?itemPersonTmdb ?recip ?recipEn ?recipZh ?recipTmdb WHERE {
  VALUES ?award { ${GLOBE_AWARD_VALUES_SPARQL} }
  ?item p:${prop} ?st .
  ?st ps:${prop} ?award ; pq:P805 wd:${qid} .
  BIND(EXISTS { ?item wdt:P31 wd:Q5 } AS ?isHuman)
  OPTIONAL { ?item wdt:P4947 ?itemTmdbMovie . }
  OPTIONAL { ?item wdt:P4983 ?itemTmdbTv . }
  OPTIONAL { ?item wdt:P345 ?itemImdb . }
  OPTIONAL { ?item wdt:P4985 ?itemPersonTmdb . }
  OPTIONAL { ?item wdt:P449 ?itemNetNode . ?itemNetNode rdfs:label ?itemNet . FILTER(LANG(?itemNet) = "en") }
  OPTIONAL {
    ?st pq:P1686 ?work .
    OPTIONAL { ?work wdt:P4947 ?workTmdbMovie . }
    OPTIONAL { ?work wdt:P4983 ?workTmdbTv . }
    OPTIONAL { ?work wdt:P345 ?workImdb . }
    OPTIONAL { ?work wdt:P449 ?workNetNode . ?workNetNode rdfs:label ?workNet . FILTER(LANG(?workNet) = "en") }
    OPTIONAL { ?work rdfs:label ?workEn . FILTER(LANG(?workEn) = "en") }
    OPTIONAL { ?work rdfs:label ?workZh . FILTER(LANG(?workZh) = "zh-hans" || LANG(?workZh) = "zh-cn" || LANG(?workZh) = "zh") }
  }
  OPTIONAL {
    ?st pq:P1346 ?recip .
    OPTIONAL { ?recip wdt:P4985 ?recipTmdb . }
    OPTIONAL { ?recip rdfs:label ?recipEn . FILTER(LANG(?recipEn) = "en") }
    OPTIONAL { ?recip rdfs:label ?recipZh . FILTER(LANG(?recipZh) = "zh-hans" || LANG(?recipZh) = "zh-cn" || LANG(?recipZh) = "zh") }
  }
  OPTIONAL { ?item rdfs:label ?itemEn . FILTER(LANG(?itemEn) = "en") }
  OPTIONAL { ?item rdfs:label ?itemZh . FILTER(LANG(?itemZh) = "zh-hans" || LANG(?itemZh) = "zh-cn" || LANG(?itemZh) = "zh") }
}`);
    };

    const [winRows, nomRows] = await Promise.all([fetchSide('P166'), fetchSide('P1411')]);
    const merged = new Map<string, SeedAwardRecord>();

    const process = (rows: any[], isWinner: boolean) => {
      for (const r of rows) {
        const awardQid = String(r.award?.value ?? '').split('/').pop() ?? '';
        const cat = GOLDEN_GLOBE_WIKIDATA_QID_MAP.get(awardQid);
        if (!cat) continue;

        const isTvCat = cat.mediaType === 'tv';
        const isHuman = r.isHuman?.value === 'true';
        let tmdbId: number | null = null;
        let resolvedMediaType: 'movie' | 'tv' = cat.mediaType ?? 'movie';
        let imdbId: string | null = null;
        let filmTitleEn: string | null = null;
        let filmTitleZh: string | null = null;
        let personTmdbId: number | null = null;
        let recipientName: string | null = null;
        let network: string | null = null;

        const pickId = (movieVal: any, tvVal: any) => {
          if (isTvCat) {
            if (tvVal?.value) return { id: Number(tvVal.value), mt: 'tv' as const };
            if (movieVal?.value && (cat.key === 'best_tv_limited' || cat.key === 'best_tv_standup_comedy')) {
              return { id: Number(movieVal.value), mt: 'movie' as const };
            }
            return { id: null, mt: 'tv' as const };
          }
          return movieVal?.value ? { id: Number(movieVal.value), mt: 'movie' as const } : { id: null, mt: 'movie' as const };
        };

        if (isHuman) {
          personTmdbId = r.itemPersonTmdb?.value ? Number(r.itemPersonTmdb.value) : null;
          recipientName = (!isQidLabel(r.itemZh?.value) ? r.itemZh.value : null) || r.itemEn?.value || null;
          const picked = pickId(r.workTmdbMovie, r.workTmdbTv);
          tmdbId = picked.id;
          resolvedMediaType = picked.mt;
          imdbId = r.workImdb?.value || null;
          filmTitleEn = r.workEn?.value || null;
          filmTitleZh = !isQidLabel(r.workZh?.value) ? r.workZh.value : null;
          network = normalizeEmmyNetwork(r.workNet?.value);
          if (!filmTitleEn && !filmTitleZh && !tmdbId && !imdbId) continue;
        } else {
          const useWork = !r.itemTmdbMovie && !r.itemTmdbTv && !r.itemImdb && (r.workTmdbMovie || r.workTmdbTv || r.workImdb);
          const picked = useWork ? pickId(r.workTmdbMovie, r.workTmdbTv) : pickId(r.itemTmdbMovie, r.itemTmdbTv);
          tmdbId = picked.id;
          resolvedMediaType = picked.mt;
          imdbId = (useWork ? r.workImdb?.value : r.itemImdb?.value) || null;
          filmTitleEn = (useWork ? r.workEn?.value : r.itemEn?.value) || null;
          const rawZh = useWork ? r.workZh?.value : r.itemZh?.value;
          filmTitleZh = !isQidLabel(rawZh) ? rawZh : null;
          network = normalizeEmmyNetwork(useWork ? r.workNet?.value : r.itemNet?.value);
          if (r.recip) {
            personTmdbId = r.recipTmdb?.value ? Number(r.recipTmdb.value) : null;
            recipientName = (!isQidLabel(r.recipZh?.value) ? r.recipZh.value : null) || r.recipEn?.value || null;
          }
        }

        if (imdbId && !/^tt\d+$/i.test(imdbId)) imdbId = null;
        if (tmdbId && !Number.isFinite(tmdbId)) tmdbId = null;
        if (personTmdbId && !Number.isFinite(personTmdbId)) personTmdbId = null;
        if (!filmTitleEn && !filmTitleZh) continue;

        const workKey = tmdbId
          ? `t:${resolvedMediaType}:${tmdbId}`
          : imdbId
            ? `i:${imdbId.toLowerCase()}`
            : `n:${normKey(filmTitleEn || filmTitleZh)}`;
        const key = cat.allowMultiplePerTitle
          ? `${cat.key}|${workKey}|${personTmdbId || normKey(recipientName)}`
          : `${cat.key}|${workKey}`;

        const prev = merged.get(key);
        if (!prev) {
          merged.set(key, {
            awardBody: 'golden_globes',
            ceremonyYear,
            ceremonyNumber: targetEdition,
            categoryKey: cat.key,
            categoryNameZh: cat.nameZh,
            categoryGroup: cat.group,
            isWinner,
            tmdbId,
            mediaType: resolvedMediaType,
            imdbId,
            filmTitleZh,
            filmTitleEn,
            personTmdbId,
            recipientName,
            characterOrNote: null,
            track: cat.track ?? null,
            network,
            seasonNumber: null,
            source: 'wikidata',
          });
        } else {
          prev.isWinner = prev.isWinner || isWinner;
          prev.tmdbId = prev.tmdbId ?? tmdbId;
          prev.imdbId = prev.imdbId ?? imdbId;
          prev.filmTitleZh = prev.filmTitleZh ?? filmTitleZh;
          prev.filmTitleEn = prev.filmTitleEn ?? filmTitleEn;
          prev.personTmdbId = prev.personTmdbId ?? personTmdbId;
          prev.recipientName = prev.recipientName ?? recipientName;
          prev.network = prev.network ?? network;
        }
      }
    };

    process(winRows, true);
    process(nomRows, false);
    const awards = [...merged.values()];
    const topWon = getAwardBodyMeta('golden_globes').topCategoryKeys.every((k) =>
      awards.some((a) => a.categoryKey === k && a.isWinner)
    );
    const winningCategories = new Set(awards.filter((a) => a.isWinner).map((a) => a.categoryKey)).size;
    const status: SeedCeremonyRecord['status'] =
      topWon && winningCategories >= 20 ? 'finalized' : awards.length > 0 ? 'partial' : 'upcoming';

    return {
      ceremony: {
        awardBody: 'golden_globes',
        ceremonyNumber: targetEdition,
        ceremonyYear,
        ceremonyDate,
        status,
      },
      awards,
    };
  }

  async fetchGoldenGlobesCeremonyFromWikipediaFallback(targetYear: number): Promise<{
    ceremony: SeedCeremonyRecord;
    awards: SeedAwardRecord[];
  } | null> {
    const cfg = this.configManager.get();
    if (!cfg.ai.baseUrl || !cfg.ai.model || (!cfg.ai.apiKey && cfg.ai.preset !== 'ollama')) {
      return null;
    }
    const edition = targetYear - 1943;
    const title = `${formatCeremonyOrdinal(edition)}_Golden_Globe_Awards`;
    const apiUrl = `https://en.wikipedia.org/w/api.php?action=query&prop=extracts&explaintext=1&titles=${encodeURIComponent(title)}&format=json`;
    const res = await fetchExternal(apiUrl, {
      proxyUrl: cfg.proxyUrl,
      timeoutMs: 25000,
      headers: { 'User-Agent': WIKIMEDIA_USER_AGENT },
    });
    if (!res.ok) return null;
    const data = (await res.json()) as {
      query?: { pages?: Record<string, { extract?: string }> };
    };
    const pages = Object.values(data.query?.pages ?? {});
    const extract = pages[0]?.extract ?? '';
    if (extract.length < 400) return null;

    const cleanBase = cfg.ai.baseUrl.trim().replace(/\/+$/, '');
    const chatUrl = cleanBase.endsWith('/chat/completions')
      ? cleanBase
      : `${cleanBase}/chat/completions`;
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (cfg.ai.apiKey) headers.Authorization = `Bearer ${cfg.ai.apiKey}`;

    const catKeys = GOLDEN_GLOBE_CATEGORIES.map((c) => c.key).join('|');
    const aiRes = await fetch(chatUrl, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        model: cfg.ai.model,
        temperature: 0,
        response_format: { type: 'json_object' },
        messages: [
          {
            role: 'system',
            content: `Extract Golden Globe Awards film & TV winners/nominees (excluding podcasting/honorary awards) from Wikipedia text. Return strict JSON: {"ceremonyDate":"YYYY-MM-DD|null","items":[{"categoryKey":"${catKeys}","isWinner":true,"filmTitleEn":"...","recipientName":"...|null","network":"A24|Searchlight|Universal|Warner Bros.|Netflix|HBO|HBO Max|FX|Apple TV+|Hulu|Prime Video|AMC|Showtime|ABC|NBC|CBS|FOX|Disney+|Peacock|null"}]}`,
          },
          { role: 'user', content: extract.slice(0, 14000) },
        ],
      }),
    });
    if (!aiRes.ok) return null;
    const aiBody = (await aiRes.json()) as { choices?: { message?: { content?: string } }[] };
    const content = aiBody.choices?.[0]?.message?.content;
    if (!content) return null;
    const parsed = JSON.parse(content) as {
      ceremonyDate?: string | null;
      items?: {
        categoryKey: string;
        isWinner: boolean;
        filmTitleEn: string;
        recipientName?: string | null;
        network?: string | null;
      }[];
    };
    const items = parsed.items ?? [];
    if (items.length === 0) return null;

    const validCatMap = new Map(GOLDEN_GLOBE_CATEGORIES.map((c) => [c.key, c]));
    const awards: SeedAwardRecord[] = [];
    for (const item of items) {
      const cat = validCatMap.get(item.categoryKey);
      if (!cat || !item.filmTitleEn) continue;
      let tmdbId: number | null = null;
      let mediaType: 'movie' | 'tv' = cat.mediaType ?? 'movie';
      if (cfg.tmdbApiKey) {
        try {
          if (mediaType === 'tv') {
            const sr = await this.tmdb.request<{ results?: TmdbTvSearchCandidate[] }>('/search/tv', {
              query: item.filmTitleEn,
              language: 'en-US',
            });
            tmdbId = pickBestEmmyTvCandidate(sr.results ?? [], item.filmTitleEn, targetYear);
            if (!tmdbId && (cat.key === 'best_tv_limited' || cat.key === 'best_tv_standup_comedy')) {
              const mr = await this.tmdb.request<{ results?: { id: number }[] }>('/search/movie', {
                query: item.filmTitleEn,
                year: targetYear - 1,
                language: 'en-US',
              });
              if (mr.results?.[0]?.id) {
                tmdbId = mr.results[0].id;
                mediaType = 'movie';
              }
            }
          } else {
            const sr = await this.tmdb.request<{ results?: { id: number }[] }>('/search/movie', {
              query: item.filmTitleEn,
              year: targetYear - 1,
              language: 'en-US',
            });
            if (sr.results?.[0]?.id) tmdbId = sr.results[0].id;
          }
        } catch {
          // leave null on quota or lookup miss
        }
      }
      awards.push({
        awardBody: 'golden_globes',
        ceremonyYear: targetYear,
        ceremonyNumber: edition,
        categoryKey: cat.key,
        categoryNameZh: cat.nameZh,
        categoryGroup: cat.group,
        isWinner: Boolean(item.isWinner),
        tmdbId,
        mediaType,
        imdbId: null,
        filmTitleZh: null,
        filmTitleEn: item.filmTitleEn,
        personTmdbId: null,
        recipientName: item.recipientName ?? null,
        characterOrNote: null,
        track: cat.track ?? null,
        network: normalizeEmmyNetwork(item.network),
        seasonNumber: null,
        source: 'wikipedia',
      });
    }

    const hasTop = getAwardBodyMeta('golden_globes').topCategoryKeys.some((k) =>
      awards.some((a) => a.categoryKey === k && a.isWinner)
    );
    return {
      ceremony: {
        awardBody: 'golden_globes',
        ceremonyNumber: edition,
        ceremonyYear: targetYear,
        ceremonyDate: parsed.ceremonyDate ?? null,
        status: hasTop ? 'partial' : 'upcoming',
      },
      awards,
    };
  }

  async syncCeremony(
    targetYear = new Date().getFullYear(),
    opts: { force?: boolean; body?: AwardBody } = {}
  ): Promise<AwardsSyncResult> {
    const body: AwardBody = opts.body ?? 'oscars';
    const meta = getAwardBodyMeta(body);
    const edition = meta.estimateCeremonyNumber(targetYear);

    if (!opts.force && this.isCeremonyFinalized(targetYear, body)) {
      return {
        ceremonyYear: targetYear,
        ceremonyNumber: edition,
        source: 'skipped',
        status: 'finalized',
        awardsCount: 0,
        winnersCount: 0,
        enqueuedMedia: 0,
        message: `第 ${edition} 届（${targetYear}）${meta.nameZh}已定稿，跳过重复抓取`,
      };
    }

    let source: 'wikidata' | 'wikipedia' = 'wikidata';
    const wdPromise =
      body === 'emmys'
        ? this.fetchEmmyCeremonyFromWikidata(targetYear)
        : body === 'golden_globes'
          ? this.fetchGoldenGlobesCeremonyFromWikidata(targetYear)
          : this.fetchCeremonyFromWikidata(targetYear);
    let fetched = await wdPromise.catch((err) => {
      console.warn(`[AwardsSync] Wikidata failed for ${body} ${targetYear}:`, err instanceof Error ? err.message : err);
      return null;
    });

    if (!fetched || fetched.awards.length === 0) {
      const wpPromise =
        body === 'emmys'
          ? this.fetchEmmyCeremonyFromWikipediaFallback(targetYear)
          : body === 'golden_globes'
            ? this.fetchGoldenGlobesCeremonyFromWikipediaFallback(targetYear)
            : this.fetchCeremonyFromWikipediaFallback(targetYear);
      const fallback = await wpPromise.catch(() => null);
      if (fallback && fallback.awards.length > 0) {
        fetched = fallback;
        source = 'wikipedia';
      }
    }

    if (!fetched || fetched.awards.length === 0) {
      this.logSync('ok', `${meta.nameZh} ${targetYear} 届次暂无可入库结果（可能尚未公布）`, 0);
      return {
        ceremonyYear: targetYear,
        ceremonyNumber: edition,
        source: 'skipped',
        status: 'upcoming',
        awardsCount: 0,
        winnersCount: 0,
        enqueuedMedia: 0,
        message: `第 ${edition} 届（${targetYear}）${meta.nameZh}暂无最新获奖数据`,
      };
    }

    const summary = upsertCeremonyAndAwards(this.db, [fetched.ceremony], fetched.awards, {
      defaultSource: source,
      awardBody: body,
    });
    const enqueuedMedia = this.enqueueMissingWinningFilms(targetYear, 15, body);
    const winnersCount = fetched.awards.filter((a) => a.isWinner).length;
    const msg = `${meta.nameZh}第 ${edition} 届（${targetYear}）已同步：新增 ${summary.awardsInserted} / 更新 ${summary.awardsUpdated}（来源 ${source}），排队补全 ${enqueuedMedia} 部作品`;
    this.logSync('ok', msg, summary.awardsInserted);

    if (summary.awardsInserted > 0) {
      this.onSyncCompleted?.({ added: summary.awardsInserted, year: targetYear });
    }

    return {
      ceremonyYear: targetYear,
      ceremonyNumber: edition,
      source,
      status: fetched.ceremony.status,
      awardsCount: fetched.awards.length,
      winnersCount,
      enqueuedMedia,
      message: msg,
    };
  }
}

export function isInAwardWindow(body: AwardBody, date: Date = new Date()): boolean {
  const month = date.getMonth() + 1; // 1..12
  const day = date.getDate();
  if (body === 'emmys') {
    return month === 9 && day >= 10 && day <= 30;
  }
  if (body === 'golden_globes') {
    return month === 1 && day >= 1 && day <= 20;
  }
  return (month === 2 && day >= 25) || month === 3;
}

export function isInOscarWindow(date: Date = new Date()): boolean {
  return isInAwardWindow('oscars', date);
}
