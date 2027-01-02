/**
 * Reusable offline (ZERO TMDB calls) historical awards seed builder.
 *
 * Usage:
 *   node scripts/build-awards-seed.mjs [--min-year 1970] [--max-year 1995] [--base-max-year 2026]
 *
 * Sources (all routed via data/config.json proxyUrl with compliant Wikimedia User-Agent):
 *   1. Oscars (42nd-67th / 1970-1995): Wikidata SPARQL (primary, rich nominees + IDs)
 *   2. Emmys (22nd-47th / 1970-1995): Wikipedia wikitext tables + Wikidata wbgetentities
 *   3. Golden Globes (27th-52nd / 1970-1995): Wikipedia wikitext tables + Wikidata wbgetentities
 *   4. Existing local SQLite DB (read-only) + existing 1996-2026 seed JSONs (preserved verbatim)
 *
 * NEVER calls api.themoviedb.org.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { ProxyAgent } = require('../apps/server/node_modules/undici');

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const DATA_DIR = path.join(ROOT, 'data');
const SEED_DIR = path.join(ROOT, 'apps', 'server', 'src', 'data');
const DB_PATH = path.join(DATA_DIR, 'cinebox.db');
const CFG_PATH = path.join(DATA_DIR, 'config.json');
const CACHE_DIR = path.join(DATA_DIR, '_awards_build_cache');

const UA = 'CineboxMediaLibrary/1.0 (https://cinebox.neoqiqi.com; local-personal-archive)';

// CLI args
const args = process.argv.slice(2);
function getArg(name, fallback) {
  const idx = args.indexOf(name);
  if (idx >= 0 && args[idx + 1]) return args[idx + 1];
  return fallback;
}
const MIN_YEAR = Number(getArg('--min-year', '1970'));
const MAX_FETCH_YEAR = Number(getArg('--max-year', '1995'));
const BASE_MAX_YEAR = Number(getArg('--base-max-year', '2026'));

if (!Number.isInteger(MIN_YEAR) || !Number.isInteger(MAX_FETCH_YEAR) || MIN_YEAR > MAX_FETCH_YEAR) {
  throw new Error(`Invalid year range: ${MIN_YEAR}..${MAX_FETCH_YEAR}`);
}

const cfg = fs.existsSync(CFG_PATH) ? JSON.parse(fs.readFileSync(CFG_PATH, 'utf-8')) : {};
const dispatcher = cfg.proxyUrl ? new ProxyAgent(cfg.proxyUrl) : undefined;
fs.mkdirSync(CACHE_DIR, { recursive: true });

// --- Network helpers with persistent cache & retry ---
async function fetchJsonWithRetry(url, opts = {}, retries = 4) {
  let lastErr;
  for (let i = 0; i < retries; i++) {
    try {
      const controller = new AbortController();
      const t = setTimeout(() => controller.abort(), opts.timeoutMs || 40000);
      const res = await fetch(url, {
        dispatcher,
        signal: controller.signal,
        headers: { 'User-Agent': UA, ...(opts.headers || {}) },
      });
      clearTimeout(t);
      if (res.status === 429 || res.status >= 500) {
        const wait = 1500 * (i + 1);
        await new Promise((r) => setTimeout(r, wait));
        lastErr = new Error(`HTTP ${res.status} for ${url.slice(0, 100)}`);
        continue;
      }
      if (!res.ok) {
        throw new Error(`HTTP ${res.status} for ${url.slice(0, 120)}`);
      }
      return await res.json();
    } catch (err) {
      lastErr = err;
      await new Promise((r) => setTimeout(r, 1200 * (i + 1)));
    }
  }
  throw lastErr;
}

async function runSparql(query, cacheKey) {
  const cachePath = cacheKey ? path.join(CACHE_DIR, `sparql_${cacheKey}.json`) : null;
  if (cachePath && fs.existsSync(cachePath)) {
    return JSON.parse(fs.readFileSync(cachePath, 'utf-8'));
  }
  const url = 'https://query.wikidata.org/sparql?format=json&query=' + encodeURIComponent(query);
  const json = await fetchJsonWithRetry(url, {
    timeoutMs: 60000,
    headers: { Accept: 'application/sparql-results+json' },
  });
  const bindings = json?.results?.bindings ?? [];
  if (cachePath) fs.writeFileSync(cachePath, JSON.stringify(bindings));
  return bindings;
}

async function fetchWikiPagesWikitext(titles, cacheKey) {
  const cachePath = path.join(CACHE_DIR, `wiki_${cacheKey}.json`);
  if (fs.existsSync(cachePath)) {
    return JSON.parse(fs.readFileSync(cachePath, 'utf-8'));
  }
  const out = {};
  for (let i = 0; i < titles.length; i += 20) {
    const batch = titles.slice(i, i + 20);
    const url =
      'https://en.wikipedia.org/w/api.php?action=query&prop=revisions&rvprop=content&rvslots=main&redirects=1&format=json&titles=' +
      encodeURIComponent(batch.join('|'));
    const json = await fetchJsonWithRetry(url, { timeoutMs: 45000 });
    const normMap = new Map();
    for (const n of json?.query?.normalized ?? []) normMap.set(n.from, n.to);
    const redirMap = new Map();
    for (const r of json?.query?.redirects ?? []) redirMap.set(r.from, r.to);
    const pageByTitle = new Map();
    for (const p of Object.values(json?.query?.pages ?? {})) {
      const content = p?.revisions?.[0]?.slots?.main?.['*'];
      if (p?.title && typeof content === 'string') pageByTitle.set(p.title, content);
    }
    for (const t of batch) {
      let cur = t.replace(/_/g, ' ');
      cur = normMap.get(cur) || cur;
      let hops = 0;
      while (redirMap.has(cur) && hops < 5) {
        cur = redirMap.get(cur);
        hops++;
      }
      out[t] = pageByTitle.get(cur) || '';
    }
    await new Promise((r) => setTimeout(r, 200));
  }
  fs.writeFileSync(cachePath, JSON.stringify(out));
  return out;
}

// --- Load taxonomy dynamically from compiled shared or parse directly ---
const {
  OSCAR_CATEGORIES,
  OSCAR_WIKIDATA_QID_MAP,
  EMMY_CATEGORIES,
  EMMY_CATEGORY_MAP,
  GOLDEN_GLOBE_CATEGORIES,
  GOLDEN_GLOBE_CATEGORY_MAP,
  formatCeremonyOrdinal,
  getAwardCategoryDef,
} = await import('../packages/shared/dist/index.js');

// --- Canonicalization & helpers ---
const NETWORK_CANON = new Map([
  ['hbo', 'HBO'],
  ['home box office', 'HBO'],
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
  ['national broadcasting company', 'NBC'],
  ['cbs', 'CBS'],
  ['columbia broadcasting system', 'CBS'],
  ['fox', 'FOX'],
  ['fox broadcasting company', 'FOX'],
  ['disney+', 'Disney+'],
  ['peacock', 'Peacock'],
  ['paramount+', 'Paramount+'],
  ['pbs', 'PBS'],
  ['public broadcasting service', 'PBS'],
  ['net', 'NET'],
  ['national educational television', 'NET'],
  ['tnt', 'TNT'],
  ['usa', 'USA'],
  ['usa network', 'USA'],
  ['comedy central', 'Comedy Central'],
  ['starz', 'Starz'],
  ['bbc', 'BBC'],
  ['bbc one', 'BBC'],
  ['bbc two', 'BBC'],
  ['bbc america', 'BBC America'],
  ['itv', 'ITV'],
  ['channel 4', 'Channel 4'],
  ['upn', 'UPN'],
  ['wb', 'The WB'],
  ['the wb', 'The WB'],
  ['syndication', 'Syndication'],
  ['first-run syndication', 'Syndication'],
  ['broadcast syndication', 'Syndication'],
  ['a&e', 'A&E'],
  ['lifetime', 'Lifetime'],
  ['tbs', 'TBS'],
  ['nickelodeon', 'Nickelodeon'],
  ['universal', 'Universal'],
  ['universal pictures', 'Universal'],
  ['warner bros.', 'Warner Bros.'],
  ['warner bros', 'Warner Bros.'],
  ['paramount', 'Paramount'],
  ['paramount pictures', 'Paramount'],
  ['columbia', 'Sony Pictures'],
  ['columbia pictures', 'Sony Pictures'],
  ['sony pictures', 'Sony Pictures'],
  ['tristar', 'Sony Pictures'],
  ['tristar pictures', 'Sony Pictures'],
  ['20th century fox', '20th Century Fox'],
  ['20th century studios', '20th Century Fox'],
  ['mgm', 'MGM'],
  ['metro-goldwyn-mayer', 'MGM'],
  ['united artists', 'United Artists'],
  ['miramax', 'Miramax'],
  ['new line cinema', 'New Line Cinema'],
  ['orion pictures', 'Orion Pictures'],
  ['buena vista', 'Disney'],
  ['walt disney pictures', 'Disney'],
  ['disney', 'Disney'],
  ['fox searchlight', 'Searchlight'],
  ['searchlight', 'Searchlight'],
]);

function normalizeNetwork(raw) {
  if (!raw) return null;
  let s = String(raw)
    .replace(/\[\[([^|\]]+\|)?([^\]]+)\]\]/g, '$2')
    .replace(/\{\{[^}]*\}\}/g, '')
    .replace(/<[^>]+>/g, '')
    .replace(/['"]/g, '')
    .trim()
    .replace(/\s+/g, ' ');
  if (!s) return null;
  const hit = NETWORK_CANON.get(s.toLowerCase());
  if (hit) return hit;
  // check first segment before / or ,
  const first = s.split(/[\/,]/)[0].trim();
  const hit2 = NETWORK_CANON.get(first.toLowerCase());
  if (hit2) return hit2;
  return s.length <= 24 ? s : null;
}

function normText(s) {
  return String(s ?? '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ');
}

function isQidLabel(s) {
  return !s || /^Q\d+$/.test(String(s).trim());
}

function cleanZhLabel(s) {
  if (!s || isQidLabel(s)) return null;
  let out = String(s).trim();
  // Remove Wikipedia disambiguation suffixes like （电影）、（电视剧）、(1974年电影)
  out = out.replace(/\s*[（(][^（）()]*(?:电影|電視劇|电视剧|劇集|剧集|動畫|动画|影片|美國|美国|英國|英国|電視|电视|系列|小说|小說|演員|演员|导演|導演|人物|作品|\d{4}年)[^（）()]*[）)]\s*$/g, '').trim();
  // Filter out pure Latin labels masquerading as zh
  if (!/[\u4e00-\u9fff]/.test(out)) return null;
  return out || null;
}

function normalizeDateStr(raw) {
  if (!raw) return null;
  const s = String(raw).replace(/<[^>]+>/g, '').replace(/\{\{[^}]+\}\}/g, '').replace(/\[\[|\]\]/g, '').trim();
  if (/^\d{4}-\d{2}-\d{2}/.test(s)) return s.slice(0, 10);
  const m = s.match(/\b(January|February|March|April|May|June|July|August|September|October|November|December)\s+(\d{1,2}),?\s+(\d{4})\b/i);
  if (m) {
    const months = {
      january: '01', february: '02', march: '03', april: '04', may: '05', june: '06',
      july: '07', august: '08', september: '09', october: '10', november: '11', december: '12',
    };
    const mm = months[m[1].toLowerCase()];
    const dd = String(Number(m[2])).padStart(2, '0');
    return `${m[3]}-${mm}-${dd}`;
  }
  const m2 = s.match(/\b(\d{1,2})\s+(January|February|March|April|May|June|July|August|September|October|November|December)\s+(\d{4})\b/i);
  if (m2) {
    const months = {
      january: '01', february: '02', march: '03', april: '04', may: '05', june: '06',
      july: '07', august: '08', september: '09', october: '10', november: '11', december: '12',
    };
    const mm = months[m2[2].toLowerCase()];
    const dd = String(Number(m2[1])).padStart(2, '0');
    return `${m2[3]}-${mm}-${dd}`;
  }
  return null;
}

function extractInfoboxDate(wikitext) {
  const m = wikitext.match(/^\|\s*(?:date|airdate|ceremony_date)\s*=\s*(.+)$/im);
  return m ? normalizeDateStr(m[1]) : null;
}

function buildAwardDedupeKey(input) {
  const awardBody = input.awardBody ?? 'oscars';
  const isTv = input.mediaType === 'tv';
  const filmPart = input.tmdbId
    ? isTv ? `tmdb-tv:${input.tmdbId}` : `tmdb:${input.tmdbId}`
    : input.imdbId
      ? `imdb:${normText(input.imdbId)}`
      : `title:${normText(input.filmTitleEn || input.filmTitleZh || 'unknown')}`;

  const catDef = input.categoryKey ? getAwardCategoryDef(awardBody, input.categoryKey) : undefined;
  const catKeyLower = normText(input.categoryKey);
  const groupLower = normText(input.categoryGroup);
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
    catDef?.allowMultiplePerTitle === true ||
    (input.categoryGroup === 'acting_directing' && input.categoryKey !== 'best_director') ||
    multiForNonOscars;

  if (needsPerson) {
    const personPart = input.personTmdbId
      ? `p:${input.personTmdbId}`
      : `n:${normText(input.recipientName || '')}`;
    const notePart =
      (awardBody !== 'oscars' || catKeyLower === 'best_original_song') && input.characterOrNote
        ? `:e:${normText(input.characterOrNote)}`
        : '';
    return `${filmPart}:${personPart}${notePart}`;
  }
  return filmPart;
}

// --- Load existing 1996-2026 seeds & local DB lookup (READ-ONLY) ---
function findExistingSeed(body) {
  const prefix = body === 'emmys' ? 'emmys-seed' : body === 'golden_globes' ? 'golden-globes-seed' : 'oscars-seed';
  const files = fs
    .readdirSync(SEED_DIR)
    .filter((f) => f.startsWith(`${prefix}-`) && f.endsWith('.json'))
    .sort((a, b) => a.localeCompare(b));
  // Prefer highest start year (e.g. 1996-2026) as untouched baseline if 1970-2026 already exists
  const exact96 = `${prefix}-1996-2026.json`;
  if (files.includes(exact96)) return path.join(SEED_DIR, exact96);
  if (files.length > 0) return path.join(SEED_DIR, files[0]);
  throw new Error(`No existing seed file found for ${body}`);
}

const existingSeeds = {
  oscars: JSON.parse(fs.readFileSync(findExistingSeed('oscars'), 'utf-8')),
  emmys: JSON.parse(fs.readFileSync(findExistingSeed('emmys'), 'utf-8')),
  golden_globes: JSON.parse(fs.readFileSync(findExistingSeed('golden_globes'), 'utf-8')),
};

// Build read-only local lookup maps from DB + existing seeds
const localMediaByTmdb = new Map();
const localMediaByImdb = new Map();
const localPersonByTmdb = new Map();
const localPersonByNameEn = new Map();

if (fs.existsSync(DB_PATH)) {
  const roDb = new DatabaseSync(DB_PATH, { readOnly: true });
  for (const r of roDb.prepare('SELECT tmdb_id, media_type, imdb_id, title_zh, title_original, release_year FROM media_items').all()) {
    localMediaByTmdb.set(`${r.media_type}:${r.tmdb_id}`, r);
    if (r.imdb_id) localMediaByImdb.set(r.imdb_id.toLowerCase(), r);
  }
  for (const p of roDb.prepare('SELECT tmdb_person_id, name_zh, name_original FROM people').all()) {
    localPersonByTmdb.set(Number(p.tmdb_person_id), p);
    if (p.name_original && !/[\u4e00-\u9fff]/.test(p.name_original)) {
      localPersonByNameEn.set(normText(p.name_original), Number(p.tmdb_person_id));
    }
  }
  roDb.close();
}

const seedTitleZhByTmdb = new Map();
const seedTitleZhByImdb = new Map();
const seedPersonZhByTmdb = new Map();
for (const s of Object.values(existingSeeds)) {
  for (const a of s.awards) {
    if (a.tmdbId && a.filmTitleZh && /[\u4e00-\u9fff]/.test(a.filmTitleZh)) {
      seedTitleZhByTmdb.set(`${a.mediaType}:${a.tmdbId}`, a.filmTitleZh);
    }
    if (a.imdbId && a.filmTitleZh && /[\u4e00-\u9fff]/.test(a.filmTitleZh)) {
      seedTitleZhByImdb.set(a.imdbId.toLowerCase(), a.filmTitleZh);
    }
    if (a.personTmdbId && a.recipientName && /[\u4e00-\u9fff]/.test(a.recipientName)) {
      seedPersonZhByTmdb.set(a.personTmdbId, a.recipientName);
    }
  }
}

// --- Wikidata batch entity resolver (zero TMDB calls!) ---
const entityCachePath = path.join(CACHE_DIR, 'wikidata_entities_by_enwiki.json');
const entityCache = fs.existsSync(entityCachePath)
  ? JSON.parse(fs.readFileSync(entityCachePath, 'utf-8'))
  : {};
const qidLabelCachePath = path.join(CACHE_DIR, 'wikidata_qid_labels.json');
const qidLabelCache = fs.existsSync(qidLabelCachePath)
  ? JSON.parse(fs.readFileSync(qidLabelCachePath, 'utf-8'))
  : {};

function saveEntityCaches() {
  fs.writeFileSync(entityCachePath, JSON.stringify(entityCache));
  fs.writeFileSync(qidLabelCachePath, JSON.stringify(qidLabelCache));
}

function extractClaimYear(claims, prop) {
  const arr = claims?.[prop];
  if (!Array.isArray(arr)) return null;
  let minY = null;
  for (const st of arr) {
    const t = st?.mainsnak?.datavalue?.value?.time;
    if (typeof t === 'string') {
      const m = t.match(/^[+-]?(\d{4})/);
      if (m) {
        const y = Number(m[1]);
        if (y >= 1880 && y <= 2035 && (minY === null || y < minY)) minY = y;
      }
    }
  }
  return minY;
}

function parseEntity(ent) {
  const c = ent.claims || {};
  const strClaim = (p) => {
    const v = c[p]?.[0]?.mainsnak?.datavalue?.value;
    return typeof v === 'string' ? v : null;
  };
  const idClaim = (p) => {
    const v = c[p]?.[0]?.mainsnak?.datavalue?.value?.id;
    return typeof v === 'string' ? v : null;
  };
  const p31 = (c.P31 || []).map((s) => s?.mainsnak?.datavalue?.value?.id).filter(Boolean);
  const tmdbMovie = strClaim('P4947');
  const tmdbTv = strClaim('P4983');
  const tmdbPerson = strClaim('P4985');
  const imdb = strClaim('P345');
  const netQids = (c.P449 || []).map((s) => s?.mainsnak?.datavalue?.value?.id).filter(Boolean);
  const distQids = (c.P750 || []).map((s) => s?.mainsnak?.datavalue?.value?.id).filter(Boolean);
  const releaseYear = extractClaimYear(c, 'P577') ?? extractClaimYear(c, 'P580');
  const labelEn = ent.labels?.en?.value || ent.sitelinks?.enwiki?.title || null;
  const labelZh =
    cleanZhLabel(ent.labels?.['zh-cn']?.value) ||
    cleanZhLabel(ent.labels?.['zh-hans']?.value) ||
    cleanZhLabel(ent.labels?.zh?.value) ||
    cleanZhLabel(ent.sitelinks?.zhwiki?.title) ||
    null;

  return {
    qid: ent.id,
    isHuman: p31.includes('Q5'),
    isFilm: p31.some((x) => ['Q11424', 'Q506240', 'Q24869', 'Q226730', 'Q1261214', 'Q93204'].includes(x)),
    isTv: p31.some((x) => ['Q5398426', 'Q1259759', 'Q581714', 'Q3464665'].includes(x)),
    tmdbMovieId: tmdbMovie && /^\d+$/.test(tmdbMovie) ? Number(tmdbMovie) : null,
    tmdbTvId: tmdbTv && /^\d+$/.test(tmdbTv) ? Number(tmdbTv) : null,
    tmdbPersonId: tmdbPerson && /^\d+$/.test(tmdbPerson) ? Number(tmdbPerson) : null,
    imdbId: imdb && /^tt\d+$/i.test(imdb) ? imdb.toLowerCase() : null,
    netQids,
    distQids,
    releaseYear,
    labelEn,
    labelZh,
  };
}

function normWikiTitleKey(t) {
  return String(t ?? '').trim().replace(/_/g, ' ').replace(/\s+/g, ' ');
}

async function resolveEnwikiTitles(rawTitles) {
  const unique = [...new Set(rawTitles.map(normWikiTitleKey).filter(Boolean))];
  const missing = unique.filter((t) => !(t in entityCache));
  if (missing.length > 0) {
    console.log(`[wikidata] Resolving ${missing.length} enwiki titles in batches of 50...`);
    for (let i = 0; i < missing.length; i += 50) {
      const batch = missing.slice(i, i + 50);
      const url =
        'https://www.wikidata.org/w/api.php?action=wbgetentities&sites=enwiki&titles=' +
        encodeURIComponent(batch.join('|')) +
        '&props=claims|labels|sitelinks&languages=en|zh-cn|zh-hans|zh&sitefilter=enwiki|zhwiki&redirects=yes&format=json';
      const json = await fetchJsonWithRetry(url, { timeoutMs: 45000 });
      // Map normalized/redirected titles
      const normalized = new Map();
      for (const n of json?.normalized ?? []) normalized.set(n.from, n.to);
      const foundByTitle = new Map();
      for (const [id, ent] of Object.entries(json?.entities ?? {})) {
        if (id.startsWith('-') || ent.missing !== undefined) continue;
        const parsed = parseEntity(ent);
        const siteTitle = ent.sitelinks?.enwiki?.title;
        if (siteTitle) {
          foundByTitle.set(normWikiTitleKey(siteTitle).toLowerCase(), parsed);
        }
        if (parsed.labelEn) {
          const k = normWikiTitleKey(parsed.labelEn).toLowerCase();
          if (!foundByTitle.has(k)) foundByTitle.set(k, parsed);
        }
      }
      for (const orig of batch) {
        const norm = normWikiTitleKey(normalized.get(orig) || orig).toLowerCase();
        entityCache[orig] = foundByTitle.get(norm) ?? null;
      }
      if ((i / 50) % 10 === 0) {
        saveEntityCaches();
        process.stdout.write(`  ${Math.min(i + 50, missing.length)}/${missing.length}\r`);
      }
      await new Promise((r) => setTimeout(r, 120));
    }
    console.log(`  resolved ${missing.length}/${missing.length} titles.`);
    saveEntityCaches();
  }

  // Fallback for titles that didn't resolve directly via enwiki redirects on Wikipedia
  const stillNull = unique.filter((t) => entityCache[t] === null);
  const needRedir = stillNull.filter((t) => !(t + '::__redir_checked' in entityCache));
  if (needRedir.length > 0 && needRedir.length <= 2500) {
    console.log(`[wikipedia] Resolving ${needRedir.length} redirects for unmatched titles...`);
    const redirTarget = new Map();
    for (let i = 0; i < needRedir.length; i += 50) {
      const batch = needRedir.slice(i, i + 50);
      const url =
        'https://en.wikipedia.org/w/api.php?action=query&redirects=1&format=json&titles=' +
        encodeURIComponent(batch.join('|'));
      try {
        const json = await fetchJsonWithRetry(url, { timeoutMs: 30000 });
        const normMap = new Map();
        for (const n of json?.query?.normalized ?? []) normMap.set(n.from, n.to);
        const rMap = new Map();
        for (const r of json?.query?.redirects ?? []) rMap.set(r.from, r.to);
        for (const orig of batch) {
          let cur = normMap.get(orig) || orig;
          let hops = 0;
          while (rMap.has(cur) && hops < 5) {
            cur = rMap.get(cur);
            hops++;
          }
          if (cur !== orig) redirTarget.set(orig, cur);
          entityCache[orig + '::__redir_checked'] = true;
        }
      } catch {
        // skip batch on transient error
      }
      await new Promise((r) => setTimeout(r, 120));
    }
    const targetList = [...new Set([...redirTarget.values()].filter((t) => !(t in entityCache)))];
    if (targetList.length > 0) {
      for (let i = 0; i < targetList.length; i += 50) {
        const batch = targetList.slice(i, i + 50);
        const url =
          'https://www.wikidata.org/w/api.php?action=wbgetentities&sites=enwiki&titles=' +
          encodeURIComponent(batch.join('|')) +
          '&props=claims|labels|sitelinks&languages=en|zh-cn|zh-hans|zh&sitefilter=enwiki|zhwiki&redirects=yes&format=json';
        try {
          const json = await fetchJsonWithRetry(url, { timeoutMs: 40000 });
          const foundByTitle = new Map();
          for (const [id, ent] of Object.entries(json?.entities ?? {})) {
            if (id.startsWith('-') || ent.missing !== undefined) continue;
            const parsed = parseEntity(ent);
            const siteTitle = ent.sitelinks?.enwiki?.title;
            if (siteTitle) foundByTitle.set(normWikiTitleKey(siteTitle).toLowerCase(), parsed);
          }
          for (const orig of batch) {
            entityCache[orig] = foundByTitle.get(normWikiTitleKey(orig).toLowerCase()) ?? null;
          }
        } catch {
          // ignore
        }
        await new Promise((r) => setTimeout(r, 120));
      }
    }
    for (const [orig, tgt] of redirTarget.entries()) {
      if (entityCache[tgt]) entityCache[orig] = entityCache[tgt];
    }
    saveEntityCaches();
  }
}

async function resolveNetworkQids(qids) {
  const unique = [...new Set(qids.filter((q) => /^Q\d+$/.test(q) && !(q in qidLabelCache)))];
  if (unique.length === 0) return;
  console.log(`[wikidata] Resolving ${unique.length} network/studio QIDs...`);
  for (let i = 0; i < unique.length; i += 50) {
    const batch = unique.slice(i, i + 50);
    const url =
      'https://www.wikidata.org/w/api.php?action=wbgetentities&ids=' +
      batch.join('|') +
      '&props=labels&languages=en&format=json';
    const json = await fetchJsonWithRetry(url, { timeoutMs: 30000 });
    for (const q of batch) {
      const ent = json?.entities?.[q];
      qidLabelCache[q] = ent?.labels?.en?.value || null;
    }
    await new Promise((r) => setTimeout(r, 100));
  }
  saveEntityCaches();
}

function getEntity(title) {
  if (!title) return null;
  return entityCache[normWikiTitleKey(title)] ?? null;
}

function resolveNetworkFromEntity(ent) {
  if (!ent) return null;
  for (const q of ent.netQids || []) {
    const label = qidLabelCache[q];
    const norm = normalizeNetwork(label);
    if (norm) return norm;
  }
  for (const q of ent.distQids || []) {
    const label = qidLabelCache[q];
    const norm = normalizeNetwork(label);
    if (norm) return norm;
  }
  return null;
}

// --- Wikitext parsing helpers ---
function stripRefsAndComments(s) {
  return s
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<ref[^>]*>[\s\S]*?<\/ref>/gi, '')
    .replace(/<ref[^>]*\/>/gi, '')
    .replace(/\{\{(?:efn|sfn|note|refn|cite)[^}]*\}\}/gi, '');
}

function extractWikiLinks(s) {
  const out = [];
  const re = /\[\[([^\]|#]+)(?:#[^\]|]*)?(?:\|([^\]]+))?\]\]/g;
  let m;
  while ((m = re.exec(s)) !== null) {
    const target = m[1].trim();
    const display = (m[2] ?? m[1]).trim().replace(/['"]/g, '');
    // Ignore file/category links
    if (/^(File|Image|Category|Special|Help|Template):/i.test(target)) continue;
    out.push({ target, display, index: m.index, raw: m[0] });
  }
  return out;
}

function extractQuotedText(s) {
  const m = s.match(/["“]([^"”]{2,80})["”]/);
  return m ? m[1].trim() : null;
}

function cleanDisplayText(s) {
  return s
    .replace(/\[\[([^|\]]+\|)?([^\]]+)\]\]/g, '$2')
    .replace(/\{\{[^}]*\}\}/g, '')
    .replace(/<[^>]+>/g, '')
    .replace(/'{2,}/g, '')
    .trim();
}

// --- 1. OSCARS (Wikidata SPARQL, 1970-1995 / 42nd-67th) ---
async function buildOscars() {
  console.log(`\n=== Building Oscars ${MIN_YEAR}-${MAX_FETCH_YEAR} ===`);
  const minEd = MIN_YEAR - 1928;
  const maxEd = MAX_FETCH_YEAR - 1928;

  const cerRows = await runSparql(
    `SELECT DISTINCT ?ceremony ?edition ?date WHERE {
      ?ceremony wdt:P31 wd:Q16913666 .
      ?ceremony wdt:P393 ?edition .
      OPTIONAL { ?ceremony wdt:P585 ?date . }
      FILTER(xsd:integer(?edition) >= ${minEd} && xsd:integer(?edition) <= ${maxEd})
    } ORDER BY xsd:integer(?edition)`,
    `oscars_cer_${minEd}_${maxEd}`
  );

  const awardValues = OSCAR_CATEGORIES.flatMap((c) => c.wikidataQids).map((q) => `wd:${q}`).join(' ');
  const ceremonies = [];
  const rawAwards = [];

  // Process ceremonies in chunks to avoid SPARQL timeout
  for (let i = 0; i < cerRows.length; i += 5) {
    const chunk = cerRows.slice(i, i + 5);
    const qidValues = chunk.map((r) => `wd:${r.ceremony.value.split('/').pop()}`).join(' ');
    const edByQid = new Map();
    for (const r of chunk) {
      const qid = r.ceremony.value.split('/').pop();
      const edition = Number(r.edition.value);
      const dateStr = r.date?.value ? String(r.date.value).slice(0, 10) : null;
      const year = dateStr ? Number(dateStr.slice(0, 4)) : edition + 1928;
      edByQid.set(qid, { edition, year, dateStr });
      ceremonies.push({
        awardBody: 'oscars',
        ceremonyNumber: edition,
        ceremonyYear: year,
        ceremonyDate: dateStr,
        status: 'finalized',
        editorialTagline: null,
      });
    }

    const fetchSide = async (prop) =>
      runSparql(
        `SELECT DISTINCT ?ceremony ?item ?itemEn ?itemZhCn ?itemZhHans ?itemZh ?isHuman ?award ?work ?workEn ?workZhCn ?workZhHans ?workZh ?workTmdb ?workImdb ?itemTmdb ?itemImdb ?itemPersonTmdb ?recip ?recipEn ?recipZhCn ?recipZhHans ?recipZh ?recipTmdb ?workYear ?itemYear WHERE {
          VALUES ?ceremony { ${qidValues} }
          VALUES ?award { ${awardValues} }
          ?item p:${prop} ?st .
          ?st ps:${prop} ?award ; pq:P805 ?ceremony .
          BIND(EXISTS { ?item wdt:P31 wd:Q5 } AS ?isHuman)
          OPTIONAL { ?item wdt:P4947 ?itemTmdb . }
          OPTIONAL { ?item wdt:P345 ?itemImdb . }
          OPTIONAL { ?item wdt:P4985 ?itemPersonTmdb . }
          OPTIONAL { ?item wdt:P577 ?itemPub . BIND(YEAR(?itemPub) AS ?itemYear) }
          OPTIONAL {
            ?st pq:P1686 ?work .
            OPTIONAL { ?work wdt:P4947 ?workTmdb . }
            OPTIONAL { ?work wdt:P345 ?workImdb . }
            OPTIONAL { ?work wdt:P577 ?workPub . BIND(YEAR(?workPub) AS ?workYear) }
            OPTIONAL { ?work rdfs:label ?workEn . FILTER(LANG(?workEn) = "en") }
            OPTIONAL { ?work rdfs:label ?workZhCn . FILTER(LANG(?workZhCn) = "zh-cn") }
            OPTIONAL { ?work rdfs:label ?workZhHans . FILTER(LANG(?workZhHans) = "zh-hans") }
            OPTIONAL { ?work rdfs:label ?workZh . FILTER(LANG(?workZh) = "zh") }
          }
          OPTIONAL {
            ?st pq:P1346 ?recip .
            OPTIONAL { ?recip wdt:P4985 ?recipTmdb . }
            OPTIONAL { ?recip rdfs:label ?recipEn . FILTER(LANG(?recipEn) = "en") }
            OPTIONAL { ?recip rdfs:label ?recipZhCn . FILTER(LANG(?recipZhCn) = "zh-cn") }
            OPTIONAL { ?recip rdfs:label ?recipZhHans . FILTER(LANG(?recipZhHans) = "zh-hans") }
            OPTIONAL { ?recip rdfs:label ?recipZh . FILTER(LANG(?recipZh) = "zh") }
          }
          OPTIONAL {
            ?item rdfs:label ?itemEn .
            FILTER(LANG(?itemEn) = "en")
          }
          OPTIONAL {
            ?item rdfs:label ?itemZhCn .
            FILTER(LANG(?itemZhCn) = "zh-cn")
          }
          OPTIONAL {
            ?item rdfs:label ?itemZhHans .
            FILTER(LANG(?itemZhHans) = "zh-hans")
          }
          OPTIONAL {
            ?item rdfs:label ?itemZh .
            FILTER(LANG(?itemZh) = "zh")
          }
        }`,
        `oscars_${prop}_${minEd}_${maxEd}_v2_c${i}`
      );

    const [wins, noms] = await Promise.all([fetchSide('P166'), fetchSide('P1411')]);
    const handleRows = (rows, isWinner) => {
      for (const r of rows) {
        const cerQid = r.ceremony.value.split('/').pop();
        const meta = edByQid.get(cerQid);
        if (!meta) continue;
        const awardQid = r.award.value.split('/').pop();
        const cat = OSCAR_WIKIDATA_QID_MAP.get(awardQid);
        if (!cat) continue;

        const isHuman = r.isHuman?.value === 'true';
        let tmdbId = null;
        let imdbId = null;
        let filmTitleEn = null;
        let filmTitleZh = null;
        let personTmdbId = null;
        let recipientName = null;
        let filmYear = null;
        let songNote = null;

        if (isHuman) {
          personTmdbId = r.itemPersonTmdb?.value && /^\d+$/.test(r.itemPersonTmdb.value) ? Number(r.itemPersonTmdb.value) : null;
          const pZh = cleanZhLabel(r.itemZhCn?.value) || cleanZhLabel(r.itemZhHans?.value) || cleanZhLabel(r.itemZh?.value);
          recipientName = pZh || (!isQidLabel(r.itemEn?.value) ? r.itemEn?.value : null) || null;
          tmdbId = r.workTmdb?.value && /^\d+$/.test(r.workTmdb.value) ? Number(r.workTmdb.value) : null;
          imdbId = r.workImdb?.value || null;
          filmTitleEn = !isQidLabel(r.workEn?.value) ? r.workEn?.value : null;
          filmTitleZh = cleanZhLabel(r.workZhCn?.value) || cleanZhLabel(r.workZhHans?.value) || cleanZhLabel(r.workZh?.value);
          filmYear = r.workYear?.value ? Number(r.workYear.value) : null;
          if (!filmTitleEn && !filmTitleZh && !tmdbId && !imdbId) continue;
        } else if (cat.key === 'best_original_song' && r.work) {
          // Song node is ?item, film is ?work
          songNote = !isQidLabel(r.itemEn?.value) ? r.itemEn?.value : null;
          tmdbId = r.workTmdb?.value && /^\d+$/.test(r.workTmdb.value) ? Number(r.workTmdb.value) : null;
          imdbId = r.workImdb?.value || null;
          filmTitleEn = !isQidLabel(r.workEn?.value) ? r.workEn?.value : null;
          filmTitleZh = cleanZhLabel(r.workZhCn?.value) || cleanZhLabel(r.workZhHans?.value) || cleanZhLabel(r.workZh?.value);
          filmYear = r.workYear?.value ? Number(r.workYear.value) : null;
          if (r.recip) {
            personTmdbId = r.recipTmdb?.value && /^\d+$/.test(r.recipTmdb.value) ? Number(r.recipTmdb.value) : null;
            const rZh = cleanZhLabel(r.recipZhCn?.value) || cleanZhLabel(r.recipZhHans?.value) || cleanZhLabel(r.recipZh?.value);
            recipientName = rZh || (!isQidLabel(r.recipEn?.value) ? r.recipEn?.value : null) || null;
          }
        } else {
          const useWork = !r.itemTmdb && !r.itemImdb && (r.workTmdb || r.workImdb);
          tmdbId = (useWork ? r.workTmdb?.value : r.itemTmdb?.value);
          tmdbId = tmdbId && /^\d+$/.test(tmdbId) ? Number(tmdbId) : null;
          imdbId = (useWork ? r.workImdb?.value : r.itemImdb?.value) || null;
          filmTitleEn = !isQidLabel((useWork ? r.workEn?.value : r.itemEn?.value)) ? (useWork ? r.workEn?.value : r.itemEn?.value) : null;
          filmTitleZh = useWork
            ? cleanZhLabel(r.workZhCn?.value) || cleanZhLabel(r.workZhHans?.value) || cleanZhLabel(r.workZh?.value)
            : cleanZhLabel(r.itemZhCn?.value) || cleanZhLabel(r.itemZhHans?.value) || cleanZhLabel(r.itemZh?.value);
          filmYear = (useWork ? r.workYear?.value : r.itemYear?.value) ? Number(useWork ? r.workYear?.value : r.itemYear?.value) : null;
          if (r.recip) {
            personTmdbId = r.recipTmdb?.value && /^\d+$/.test(r.recipTmdb.value) ? Number(r.recipTmdb.value) : null;
            const rZh = cleanZhLabel(r.recipZhCn?.value) || cleanZhLabel(r.recipZhHans?.value) || cleanZhLabel(r.recipZh?.value);
            recipientName = rZh || (!isQidLabel(r.recipEn?.value) ? r.recipEn?.value : null) || null;
          }
        }

        if (imdbId && !/^tt\d+$/i.test(imdbId)) imdbId = null;
        else if (imdbId) imdbId = imdbId.toLowerCase();

        // Guard against future remakes
        if (filmYear && filmYear > meta.year + 1) {
          tmdbId = null;
          imdbId = null;
        }
        // Align with local DB/seed Chinese names
        if (!tmdbId && imdbId && localMediaByImdb.has(imdbId) && localMediaByImdb.get(imdbId).media_type === 'movie') {
          const m = localMediaByImdb.get(imdbId);
          if (!m.release_year || m.release_year <= meta.year + 1) tmdbId = m.tmdb_id;
        }
        if (tmdbId) {
          const lm = localMediaByTmdb.get(`movie:${tmdbId}`);
          if (!filmTitleEn && lm?.title_original) filmTitleEn = lm.title_original;
          if (!filmTitleZh) {
            filmTitleZh = lm?.title_zh || seedTitleZhByTmdb.get(`movie:${tmdbId}`) || null;
          }
        }
        if (imdbId) {
          const lm = localMediaByImdb.get(imdbId);
          if (!filmTitleEn && lm?.title_original) filmTitleEn = lm.title_original;
          if (!filmTitleZh) {
            filmTitleZh = lm?.title_zh || seedTitleZhByImdb.get(imdbId) || null;
          }
        }
        if (personTmdbId) {
          const lp = localPersonByTmdb.get(personTmdbId);
          if (lp?.name_zh) recipientName = lp.name_zh;
          else if (seedPersonZhByTmdb.has(personTmdbId)) recipientName = seedPersonZhByTmdb.get(personTmdbId);
        }

        // Filter out non-film entities mistakenly returned for best_picture (e.g. producers tagged with P166 best_picture)
        if (cat.key === 'best_picture' && !tmdbId && !imdbId) continue;

        if (!filmTitleEn && !filmTitleZh) continue;
        // Skip impossible future-only categories
        if (cat.key === 'best_animated_feature' && meta.year < 2002) continue;
        if (cat.key === 'best_casting' && meta.year < 2026) continue;

        rawAwards.push({
          ceremonyYear: meta.year,
          ceremonyNumber: meta.edition,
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
          characterOrNote: songNote,
          source: 'wikidata',
        });
      }
    };

    handleRows(wins, true);
    handleRows(noms, false);
  }

  // Backfill missing tmdbId/imdbId/filmTitleZh on Oscars rows (e.g. songs/scores) from resolved same-year films
  const oscarFilmByYearTitle = new Map();
  const oscarFilmByTitle = new Map();
  for (const a of rawAwards) {
    if (a.tmdbId && a.filmTitleEn) {
      oscarFilmByYearTitle.set(`${a.ceremonyYear}|${normText(a.filmTitleEn)}`, a);
      if (!oscarFilmByTitle.has(normText(a.filmTitleEn))) oscarFilmByTitle.set(normText(a.filmTitleEn), a);
    }
  }
  for (const a of rawAwards) {
    if (a.tmdbId) continue;
    const hit =
      (a.filmTitleEn && oscarFilmByYearTitle.get(`${a.ceremonyYear}|${normText(a.filmTitleEn)}`)) ||
      (a.filmTitleEn && oscarFilmByTitle.get(normText(a.filmTitleEn))) ||
      null;
    if (hit) {
      a.tmdbId = hit.tmdbId;
      a.imdbId = a.imdbId ?? hit.imdbId;
      a.filmTitleZh = a.filmTitleZh ?? hit.filmTitleZh;
      a.filmTitleEn = a.filmTitleEn ?? hit.filmTitleEn;
    }
  }

  // Merge & deduplicate 1970-1995 awards (preferring winner=true and richest metadata)
  const merged = new Map();
  for (const a of rawAwards) {
    const dk = buildAwardDedupeKey({ awardBody: 'oscars', ...a });
    const k = `${a.ceremonyYear}|${a.categoryKey}|${dk}`;
    const prev = merged.get(k);
    if (!prev) {
      merged.set(k, { ...a, dedupeKey: dk });
    } else {
      prev.isWinner = prev.isWinner || a.isWinner;
      prev.tmdbId = prev.tmdbId ?? a.tmdbId;
      prev.imdbId = prev.imdbId ?? a.imdbId;
      prev.filmTitleZh = prev.filmTitleZh ?? a.filmTitleZh;
      prev.filmTitleEn = prev.filmTitleEn ?? a.filmTitleEn;
      prev.personTmdbId = prev.personTmdbId ?? a.personTmdbId;
      prev.recipientName =
        prev.recipientName && /[\u4e00-\u9fff]/.test(prev.recipientName)
          ? prev.recipientName
          : a.recipientName ?? prev.recipientName;
      prev.characterOrNote = prev.characterOrNote ?? a.characterOrNote;
    }
  }

  // Secondary dedupe: collapse rows that share (year, category, tmdbId, person/title) when one had NULL tmdbId
  const oldAwards = existingSeeds.oscars.awards;
  const oldCers = existingSeeds.oscars.ceremonies;

  const finalCerMap = new Map();
  for (const c of [...ceremonies, ...oldCers]) finalCerMap.set(c.ceremonyYear, c);
  const finalCers = [...finalCerMap.values()].sort((a, b) => b.ceremonyYear - a.ceremonyYear);

  const newAwards = [...merged.values()].filter((a) => a.ceremonyYear <= MAX_FETCH_YEAR);
  const finalAwards = [...oldAwards, ...newAwards].sort(
    (a, b) =>
      b.ceremonyYear - a.ceremonyYear ||
      a.categoryKey.localeCompare(b.categoryKey) ||
      (b.isWinner ? 1 : 0) - (a.isWinner ? 1 : 0)
  );

  // Dedupe final safety check
  const seenKeys = new Set();
  const dedupedFinal = [];
  for (const a of finalAwards) {
    const dk = a.dedupeKey || buildAwardDedupeKey({ awardBody: 'oscars', ...a });
    const k = `${a.ceremonyYear}|${a.categoryKey}|${dk}`;
    if (seenKeys.has(k)) continue;
    seenKeys.add(k);
    dedupedFinal.push({ ...a, dedupeKey: dk });
  }

  const outPath = path.join(SEED_DIR, `oscars-seed-${MIN_YEAR}-${BASE_MAX_YEAR}.json`);
  fs.writeFileSync(
    outPath,
    JSON.stringify(
      {
        version: 1,
        generatedAt: new Date().toISOString(),
        source: 'wikidata-sparql-verified',
        ceremonies: finalCers,
        awards: dedupedFinal,
      },
      null,
      2
    )
  );
  console.log(`[oscars] Wrote ${outPath}: ${finalCers.length} ceremonies, ${dedupedFinal.length} awards (+${newAwards.length} new)`);
  return { ceremonies: finalCers, awards: dedupedFinal };
}

// --- 2. EMMYS (Wikipedia wikitext + Wikidata wbgetentities, 1970-1995 / 22nd-47th) ---
function mapEmmyCategoryHeader(rawHeader) {
  const s = rawHeader
    .replace(/\[\[([^|\]]+\|)?([^\]]+)\]\]/g, '$2')
    .replace(/<br\s*\/?>/gi, ' ')
    .replace(/<[^>]+>/g, '')
    .replace(/\{\{[^}]*\}\}/g, '')
    .trim()
    .replace(/\s+/g, ' ')
    .toLowerCase();

  // Check explicit non-target genres to skip
  if (
    s.includes('variety') ||
    s.includes('music program') ||
    s.includes('classical music') ||
    s.includes('daytime') ||
    s.includes('sports') ||
    s.includes('children') ||
    s.includes('news') ||
    s.includes('documentary') ||
    s.includes('animation') ||
    s.includes('animated') ||
    s.includes('new series') ||
    s.includes('program of the year') ||
    s.includes('informational') ||
    s.includes('nonfiction') ||
    s.includes('reality') ||
    s.includes('game show')
  ) {
    return null;
  }

  // Series top categories (handles 1971/1972 "Outstanding Series - Comedy / Drama")
  if (
    (/outstanding (?:comedy|comic) series/.test(s) || /outstanding series\s*[-–—]\s*comedy/.test(s)) &&
    !s.includes('special') &&
    !s.includes('movie')
  ) {
    return EMMY_CATEGORY_MAP.get('best_comedy_series');
  }
  if (
    (/outstanding (?:drama|dramatic) series/.test(s) || /outstanding series\s*[-–—]\s*drama/.test(s)) &&
    !s.includes('special') &&
    !s.includes('movie')
  ) {
    return EMMY_CATEGORY_MAP.get('best_drama_series');
  }
  if (
    /outstanding (?:limited|miniseries|mini-series|limited or anthology) series/.test(s) ||
    s === 'outstanding limited series'
  ) {
    return EMMY_CATEGORY_MAP.get('best_limited_series');
  }
  if (/outstanding (?:made for television movie|television movie|drama or comedy special|special\s*[-–]\s*drama)/.test(s)) {
    return EMMY_CATEGORY_MAP.get('best_limited_series');
  }

  // Acting
  const isActor = /\bactor\b/.test(s) && !/\bactress\b/.test(s);
  const isActress = /\bactress\b/.test(s);
  const isGuest = /\bguest\b/.test(s);
  const isSupporting = /\bsupporting\b/.test(s);
  const isLead = /\blead(?:ing)?\b/.test(s) || (!isGuest && !isSupporting && (isActor || isActress));

  const isDrama = /\bdrama(?:tic)?\b/.test(s) && !/\bcomedy\b/.test(s);
  const isComedy = /\bcomedy\b/.test(s) && !/\bdrama(?:tic)?\b/.test(s);
  const isLimited =
    /\blimited\b/.test(s) ||
    /\bminiseries\b/.test(s) ||
    /\bmini-series\b/.test(s) ||
    /\bspecial\b/.test(s) ||
    /\bmovie\b/.test(s) ||
    /\bsingle performance\b/.test(s);

  if (isActor || isActress) {
    if (isLimited) {
      if (isSupporting) return EMMY_CATEGORY_MAP.get(isActor ? 'best_limited_supporting_actor' : 'best_limited_supporting_actress');
      return EMMY_CATEGORY_MAP.get(isActor ? 'best_limited_actor' : 'best_limited_actress');
    }
    if (isDrama) {
      if (isGuest) return EMMY_CATEGORY_MAP.get(isActor ? 'best_drama_guest_actor' : 'best_drama_guest_actress');
      if (isSupporting) return EMMY_CATEGORY_MAP.get(isActor ? 'best_drama_supporting_actor' : 'best_drama_supporting_actress');
      if (isLead) return EMMY_CATEGORY_MAP.get(isActor ? 'best_drama_actor' : 'best_drama_actress');
    }
    if (isComedy) {
      if (isGuest) return EMMY_CATEGORY_MAP.get(isActor ? 'best_comedy_guest_actor' : 'best_comedy_guest_actress');
      if (isSupporting) return EMMY_CATEGORY_MAP.get(isActor ? 'best_comedy_supporting_actor' : 'best_comedy_supporting_actress');
      if (isLead) return EMMY_CATEGORY_MAP.get(isActor ? 'best_comedy_actor' : 'best_comedy_actress');
    }
  }

  // Directing
  if (/directing|directorial/.test(s)) {
    if (isLimited) return EMMY_CATEGORY_MAP.get('best_limited_directing');
    if (isDrama) return EMMY_CATEGORY_MAP.get('best_drama_directing');
    if (isComedy) return EMMY_CATEGORY_MAP.get('best_comedy_directing');
  }

  // Writing
  if (/writing/.test(s)) {
    if (isLimited) return EMMY_CATEGORY_MAP.get('best_limited_writing');
    if (isDrama) return EMMY_CATEGORY_MAP.get('best_drama_writing');
    if (isComedy) return EMMY_CATEGORY_MAP.get('best_comedy_writing');
  }

  return null;
}

function extractItalicWork(cleaned) {
  // Remove bold-only quotes ('''...''') after converting 5-quote bold+italic ('''''...''''')
  // so `'''[[Actor]] as Role in ''Show'''''` never confuses `'''` with `''`.
  const noBold = cleaned.replace(/'''''/g, "''").replace(/'''/g, '');
  const italLink = noBold.match(/''\s*\[\[([^\]|#]+)(?:#[^\]|]*)?(?:\|([^\]]+))?\]\]\s*''/);
  if (italLink) {
    return {
      workTitle: italLink[1].trim(),
      workDisplay: (italLink[2] ?? italLink[1]).trim(),
      rawIndex: cleaned.indexOf(italLink[1].trim()),
    };
  }
  const italPlain = noBold.match(/''([^']{1,100}?)''/);
  if (italPlain) {
    const val = italPlain[1].replace(/\[\[([^|\]]+\|)?([^\]]+)\]\]/g, '$2').trim();
    if (val && !/\bas\b.+\bin$/i.test(val)) {
      return {
        workTitle: null,
        workDisplay: val,
        rawIndex: cleaned.indexOf(val),
      };
    }
  }
  return null;
}

function parseEmmyEntryLine(line, cat) {
  const cleaned = stripRefsAndComments(line).trim();
  if (!cleaned) return null;
  const links = extractWikiLinks(cleaned);
  // Extract trailing network in parentheses: (NBC), (ABC), (HBO)
  let network = null;
  const netMatch = cleaned.match(/\(([^()]{2,45})\)\s*(?:'{2,})?\s*$/);
  if (netMatch) {
    network = normalizeNetwork(netMatch[1]);
  }
  const isSeriesCat = cat.group === 'top';
  let workTitle = null;
  let workDisplay = null;
  let personTitle = null;
  let personDisplay = null;

  if (isSeriesCat) {
    if (links.length > 0) {
      workTitle = links[0].target;
      workDisplay = links[0].display;
    } else {
      const iw = extractItalicWork(cleaned);
      if (iw) workDisplay = iw.workDisplay;
    }
    if (!workDisplay) return null;
  } else {
    const iw = extractItalicWork(cleaned);
    if (iw) {
      workTitle = iw.workTitle;
      workDisplay = iw.workDisplay;
    }
    // Check if there is an inline `in [[Show]]` link right after `in `
    if (!workTitle && !workDisplay) {
      const inLink = cleaned.match(/\bin\s+\[\[([^\]|#]+)(?:#[^\]|]*)?(?:\|([^\]]+))?\]\]/i);
      if (inLink) {
        workTitle = inLink[1].trim();
        workDisplay = (inLink[2] ?? inLink[1]).trim();
      }
    }
    const workPos = iw && iw.rawIndex >= 0 ? iw.rawIndex : cleaned.length;
    for (const l of links) {
      if (workTitle && normText(l.target) === normText(workTitle)) continue;
      if (network && normText(l.display) === normText(network)) continue;
      if (l.index < workPos) {
        personTitle = l.target;
        personDisplay = l.display;
        break;
      }
    }
    if (!personDisplay && links.length > 0 && normText(links[0].target) !== normText(workTitle)) {
      personTitle = links[0].target;
      personDisplay = links[0].display;
    }
    if (!workDisplay) return null;
  }

  return { workTitle, workDisplay, personTitle, personDisplay, network };
}

async function buildEmmys() {
  console.log(`\n=== Building Emmys ${MIN_YEAR}-${MAX_FETCH_YEAR} ===`);
  const titles = [];
  for (let y = MIN_YEAR; y <= MAX_FETCH_YEAR; y++) {
    const ed = y - 1948;
    titles.push(`${formatCeremonyOrdinal(ed)}_Primetime_Emmy_Awards`);
  }
  const pages = await fetchWikiPagesWikitext(titles, `emmys_${MIN_YEAR}_${MAX_FETCH_YEAR}`);

  const ceremonies = [];
  const parsedItems = [];
  const wikiTitlesToResolve = [];

  for (let y = MIN_YEAR; y <= MAX_FETCH_YEAR; y++) {
    const ed = y - 1948;
    const title = `${formatCeremonyOrdinal(ed)}_Primetime_Emmy_Awards`;
    const wt = pages[title] || '';
    if (!wt) {
      console.warn(`[emmys] Missing Wikipedia page for ${y} (${title})`);
      continue;
    }
    ceremonies.push({
      awardBody: 'emmys',
      ceremonyNumber: ed,
      ceremonyYear: y,
      ceremonyDate: extractInfoboxDate(wt),
      status: 'finalized',
      editorialTagline: null,
    });

    // Split by `{{Award category|...|...}}` blocks
    const blocks = wt.split(/\{\{Award category\|[^|]*\|([^}]+)\}\}/i);
    // blocks[0] is preamble; then pairs (header, body)
    let foundCats = 0;
    for (let i = 1; i + 1 < blocks.length; i += 2) {
      const cat = mapEmmyCategoryHeader(blocks[i]);
      if (!cat) continue;
      // Cut body at next cell/row/table/heading
      let body = blocks[i + 1];
      const cutIdx = body.search(/\n(?:\||\}|==)/);
      if (cutIdx >= 0) body = body.slice(0, cutIdx);

      const lines = body.split(/\r?\n/);
      let sawWinner = false;
      for (const line of lines) {
        const trimmed = line.trim();
        if (!trimmed.startsWith('*')) continue;
        // Skip episode sub-bullets (*** or lines starting with "Episode:")
        if (trimmed.startsWith('***')) continue;
        const isWinner =
          /^[*]\s*(?:'''|'')/.test(trimmed) ||
          (!trimmed.startsWith('**') && !sawWinner);
        if (trimmed.startsWith('**') && isWinner === false) {
          // nominee
        }
        const entry = parseEmmyEntryLine(trimmed.replace(/^\*+\s*/, ''), cat);
        if (!entry) continue;
        const realWinner = !trimmed.startsWith('**');
        if (realWinner) sawWinner = true;
        parsedItems.push({
          ceremonyYear: y,
          ceremonyNumber: ed,
          cat,
          isWinner: realWinner,
          ...entry,
        });
        if (entry.workTitle) wikiTitlesToResolve.push(entry.workTitle);
        if (entry.personTitle) wikiTitlesToResolve.push(entry.personTitle);
      }
      foundCats++;
    }
    if (foundCats < 5) {
      console.warn(`[emmys] Low category count (${foundCats}) in ${y} (${title})`);
    }
  }

  // Backfill unlinked plain-italic workTitle using per-ceremony & global linked-title maps
  // (Wikipedia only wikilinks a show the first time it appears on a ceremony page)
  const emmyTitleMapByYear = new Map();
  const emmyTitleMapGlobal = new Map();
  for (const it of parsedItems) {
    if (it.workTitle && it.workDisplay) {
      const k = normText(it.workDisplay);
      emmyTitleMapByYear.set(`${it.ceremonyYear}|${k}`, it.workTitle);
      if (!emmyTitleMapGlobal.has(k)) emmyTitleMapGlobal.set(k, it.workTitle);
    }
  }
  for (const it of parsedItems) {
    if (!it.workTitle && it.workDisplay) {
      const k = normText(it.workDisplay);
      const mapped = emmyTitleMapByYear.get(`${it.ceremonyYear}|${k}`) || emmyTitleMapGlobal.get(k);
      if (mapped) {
        it.workTitle = mapped;
        wikiTitlesToResolve.push(mapped);
      }
    }
  }

  await resolveEnwikiTitles(wikiTitlesToResolve);

  // Collect network QIDs for resolution
  const netQids = [];
  for (const it of parsedItems) {
    const ent = getEntity(it.workTitle);
    if (ent?.netQids) netQids.push(...ent.netQids);
  }
  await resolveNetworkQids(netQids);

  const newAwards = [];
  for (const it of parsedItems) {
    const workEnt = getEntity(it.workTitle);
    const personEnt = getEntity(it.personTitle);

    let mediaType = 'tv';
    let tmdbId = null;
    let imdbId = workEnt?.imdbId ?? null;
    let filmTitleEn = it.workDisplay;
    let filmTitleZh = workEnt?.labelZh ?? null;
    let network = it.network || resolveNetworkFromEntity(workEnt);

    if (workEnt) {
      const yearOk = !workEnt.releaseYear || workEnt.releaseYear <= it.ceremonyYear + 1;
      if (yearOk) {
        if (workEnt.tmdbTvId) {
          tmdbId = workEnt.tmdbTvId;
          mediaType = 'tv';
        } else if (workEnt.tmdbMovieId && it.cat.track === 'limited') {
          tmdbId = workEnt.tmdbMovieId;
          mediaType = 'movie';
        }
      } else {
        imdbId = null;
      }
    }

    if (tmdbId) {
      const localM = localMediaByTmdb.get(`${mediaType}:${tmdbId}`);
      if (localM?.title_zh) filmTitleZh = localM.title_zh;
      else if (seedTitleZhByTmdb.has(`${mediaType}:${tmdbId}`)) filmTitleZh = seedTitleZhByTmdb.get(`${mediaType}:${tmdbId}`);
      if (!imdbId && localM?.imdb_id) imdbId = localM.imdb_id.toLowerCase();
    } else if (imdbId && localMediaByImdb.has(imdbId)) {
      const lm = localMediaByImdb.get(imdbId);
      if (!lm.release_year || lm.release_year <= it.ceremonyYear + 1) {
        tmdbId = lm.tmdb_id;
        mediaType = lm.media_type;
        if (lm.title_zh) filmTitleZh = lm.title_zh;
      }
    }

    let personTmdbId = personEnt?.tmdbPersonId ?? null;
    if (!personTmdbId && it.personDisplay) {
      personTmdbId = localPersonByNameEn.get(normText(it.personDisplay)) ?? null;
    }
    let recipientName = personEnt?.labelZh ?? it.personDisplay ?? null;
    if (personTmdbId) {
      const lp = localPersonByTmdb.get(personTmdbId);
      if (lp?.name_zh) recipientName = lp.name_zh;
      else if (seedPersonZhByTmdb.has(personTmdbId)) recipientName = seedPersonZhByTmdb.get(personTmdbId);
    }

    newAwards.push({
      awardBody: 'emmys',
      ceremonyYear: it.ceremonyYear,
      ceremonyNumber: it.ceremonyNumber,
      categoryKey: it.cat.key,
      categoryNameZh: it.cat.nameZh,
      categoryGroup: it.cat.group,
      isWinner: it.isWinner,
      tmdbId,
      mediaType,
      imdbId,
      filmTitleZh,
      filmTitleEn,
      personTmdbId,
      recipientName,
      characterOrNote: null,
      track: it.cat.track ?? null,
      network,
      seasonNumber: null,
      source: 'seed',
    });
  }

  // Merge with existing 1996-2026 verbatim
  const oldCers = existingSeeds.emmys.ceremonies;
  const oldAwards = existingSeeds.emmys.awards;

  const finalCerMap = new Map();
  for (const c of [...ceremonies, ...oldCers]) finalCerMap.set(c.ceremonyYear, c);
  const finalCers = [...finalCerMap.values()].sort((a, b) => b.ceremonyYear - a.ceremonyYear);

  const seen = new Map();
  for (const a of oldAwards) {
    const dk = a.dedupeKey || buildAwardDedupeKey({ awardBody: 'emmys', ...a });
    seen.set(`${a.ceremonyYear}|${a.categoryKey}|${dk}`, { ...a, dedupeKey: dk });
  }
  let added = 0;
  for (const a of newAwards) {
    const dk = buildAwardDedupeKey({ awardBody: 'emmys', ...a });
    const k = `${a.ceremonyYear}|${a.categoryKey}|${dk}`;
    const prev = seen.get(k);
    if (!prev) {
      seen.set(k, { ...a, dedupeKey: dk });
      added++;
    } else if (a.ceremonyYear <= MAX_FETCH_YEAR) {
      prev.isWinner = prev.isWinner || a.isWinner;
      prev.tmdbId = prev.tmdbId ?? a.tmdbId;
      prev.imdbId = prev.imdbId ?? a.imdbId;
      prev.filmTitleZh = prev.filmTitleZh ?? a.filmTitleZh;
      prev.personTmdbId = prev.personTmdbId ?? a.personTmdbId;
      prev.network = prev.network ?? a.network;
    }
  }

  const finalAwards = [...seen.values()].sort(
    (a, b) =>
      b.ceremonyYear - a.ceremonyYear ||
      a.categoryKey.localeCompare(b.categoryKey) ||
      (b.isWinner ? 1 : 0) - (a.isWinner ? 1 : 0)
  );

  const outPath = path.join(SEED_DIR, `emmys-seed-${MIN_YEAR}-${BASE_MAX_YEAR}.json`);
  fs.writeFileSync(
    outPath,
    JSON.stringify(
      {
        version: 1,
        generatedAt: new Date().toISOString(),
        source: 'wikipedia-wikitext-wikidata-local-verified',
        ceremonies: finalCers,
        awards: finalAwards,
      },
      null,
      2
    )
  );
  console.log(`[emmys] Wrote ${outPath}: ${finalCers.length} ceremonies, ${finalAwards.length} awards (+${added} new)`);
  return { ceremonies: finalCers, awards: finalAwards };
}

// --- 3. GOLDEN GLOBES (Wikipedia wikitext + Wikidata wbgetentities, 1970-1995 / 27th-52nd) ---
function mapGlobeCategory(section, groupHeader, subHeader) {
  const sec = (section || '').toLowerCase();
  const grp = cleanDisplayText(groupHeader || '').toLowerCase();
  const sub = cleanDisplayText(subHeader || '').toLowerCase();
  const both = `${grp} ${sub}`;

  // Ignore honorary / retired non-mapped categories
  if (
    both.includes('cecil b. demille') ||
    both.includes('new star') ||
    both.includes('documentary') ||
    both.includes('henrietta') ||
    both.includes('world film favorite') ||
    both.includes('podcast')
  ) {
    return null;
  }

  const isTv = sec === 'tv' || /television|tv series|miniseries|mini-series/.test(both);

  if (!isTv) {
    // Film
    if (/best motion picture/.test(grp) || /best picture/.test(grp) || (sub === 'drama' && /motion picture/.test(grp))) {
      if (/comedy|musical/.test(sub)) return GOLDEN_GLOBE_CATEGORY_MAP.get('best_motion_picture_musical_comedy');
      if (/drama/.test(sub)) return GOLDEN_GLOBE_CATEGORY_MAP.get('best_motion_picture_drama');
    }
    if (/motion picture.*drama/.test(sub) && /best motion picture/.test(sub)) return GOLDEN_GLOBE_CATEGORY_MAP.get('best_motion_picture_drama');
    if (/motion picture.*(?:musical|comedy)/.test(sub) && /best motion picture/.test(sub)) return GOLDEN_GLOBE_CATEGORY_MAP.get('best_motion_picture_musical_comedy');

    if (/best director/.test(sub) || sub === 'director') return GOLDEN_GLOBE_CATEGORY_MAP.get('best_director');
    if (/best screenplay/.test(sub) || sub === 'screenplay') return GOLDEN_GLOBE_CATEGORY_MAP.get('best_screenplay');
    if (/best original score/.test(sub) || sub === 'original score') return GOLDEN_GLOBE_CATEGORY_MAP.get('best_original_score');
    if (/best original song/.test(sub) || sub === 'original song') return GOLDEN_GLOBE_CATEGORY_MAP.get('best_original_song');
    if (/foreign.*film|non-english/.test(sub) || /english-language foreign/.test(sub)) {
      // Skip English-language foreign film duplicates if separate
      if (/english-language foreign/.test(sub)) return null;
      return GOLDEN_GLOBE_CATEGORY_MAP.get('best_non_english_film');
    }
    if (/supporting/.test(both)) {
      if (/\bactor\b/.test(sub)) return GOLDEN_GLOBE_CATEGORY_MAP.get('best_film_supporting_actor');
      if (/\bactress\b/.test(sub)) return GOLDEN_GLOBE_CATEGORY_MAP.get('best_film_supporting_actress');
    }
    if (/comedy|musical/.test(grp) || /comedy|musical/.test(sub)) {
      if (/\bactor\b/.test(sub)) return GOLDEN_GLOBE_CATEGORY_MAP.get('best_film_actor_comedy');
      if (/\bactress\b/.test(sub)) return GOLDEN_GLOBE_CATEGORY_MAP.get('best_film_actress_comedy');
    }
    if (/drama/.test(grp) || /drama/.test(sub)) {
      if (/\bactor\b/.test(sub)) return GOLDEN_GLOBE_CATEGORY_MAP.get('best_film_actor_drama');
      if (/\bactress\b/.test(sub)) return GOLDEN_GLOBE_CATEGORY_MAP.get('best_film_actress_drama');
    }
    return null;
  }

  // Television
  if (/best miniseries|miniseries or (?:motion picture|television film)|made for television/.test(sub) && !/actor|actress|performance/.test(both)) {
    return GOLDEN_GLOBE_CATEGORY_MAP.get('best_tv_limited');
  }
  if (/supporting/.test(both)) {
    if (/\bactor\b/.test(sub)) return GOLDEN_GLOBE_CATEGORY_MAP.get('best_tv_supporting_actor');
    if (/\bactress\b/.test(sub)) return GOLDEN_GLOBE_CATEGORY_MAP.get('best_tv_supporting_actress');
  }
  if (/miniseries|mini-series|television film|motion picture made for television/.test(grp) || /miniseries|television film/.test(sub)) {
    if (/\bactor\b/.test(sub)) return GOLDEN_GLOBE_CATEGORY_MAP.get('best_tv_actor_limited');
    if (/\bactress\b/.test(sub)) return GOLDEN_GLOBE_CATEGORY_MAP.get('best_tv_actress_limited');
  }
  if (/best television series|best series/.test(grp) || (/series/.test(sub) && !/actor|actress/.test(sub))) {
    if (/comedy|musical/.test(sub)) return GOLDEN_GLOBE_CATEGORY_MAP.get('best_tv_comedy');
    if (/drama/.test(sub)) return GOLDEN_GLOBE_CATEGORY_MAP.get('best_tv_drama');
  }
  if (/comedy|musical/.test(grp) || /comedy|musical/.test(sub)) {
    if (/\bactor\b/.test(sub)) return GOLDEN_GLOBE_CATEGORY_MAP.get('best_tv_actor_comedy');
    if (/\bactress\b/.test(sub)) return GOLDEN_GLOBE_CATEGORY_MAP.get('best_tv_actress_comedy');
  }
  if (/drama/.test(grp) || /drama/.test(sub)) {
    if (/\bactor\b/.test(sub)) return GOLDEN_GLOBE_CATEGORY_MAP.get('best_tv_actor_drama');
    if (/\bactress\b/.test(sub)) return GOLDEN_GLOBE_CATEGORY_MAP.get('best_tv_actress_drama');
  }
  return null;
}

function parseGlobeWikiSection(wikitext, sectionType) {
  // Find first wikitable inside section
  const tStart = wikitext.indexOf('{|');
  if (tStart < 0) return [];
  const tEnd = wikitext.indexOf('\n|}', tStart);
  const table = wikitext.slice(tStart, tEnd > 0 ? tEnd : wikitext.length);
  const rows = table.split(/\n\|-\s*/);

  let groupHeaders = [];
  let subHeaders = [];
  const entries = [];

  for (const row of rows) {
    const lines = row
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter((l) => l && !l.startsWith('{|'));
    if (lines.length === 0) continue;

    // Header row (`!`)
    if (lines.every((l) => l.startsWith('!'))) {
      const cells = lines.map((l) => l.replace(/^!\s*/, ''));
      const expanded = [];
      let isGroup = false;
      for (const c of cells) {
        const colMatch = c.match(/colspan\s*=\s*"?(\d+)"?/i);
        const span = colMatch ? Number(colMatch[1]) : 1;
        const text = c.replace(/^[^|]*\|/, (m) => (m.includes('[[') ? m : '')).trim();
        // Safer: strip attribute prefix only before a single `|` that is outside `[[...]]`
        let cleanCell = c;
        if (!cleanCell.startsWith('[[') && !cleanCell.startsWith('{{')) {
          const pipeIdx = cleanCell.indexOf('|');
          const linkIdx = cleanCell.indexOf('[[');
          if (pipeIdx > 0 && (linkIdx < 0 || pipeIdx < linkIdx)) {
            cleanCell = cleanCell.slice(pipeIdx + 1).trim();
          }
        }
        if (span > 1) isGroup = true;
        for (let k = 0; k < span; k++) expanded.push(cleanCell);
      }
      if (isGroup || cells.length === 1) {
        groupHeaders = expanded;
        subHeaders = [];
      } else {
        subHeaders = expanded;
      }
      continue;
    }

    // Data row (`|`) - split into columns
    const cells = [];
    let current = null;
    for (const line of lines) {
      if (line.startsWith('|') && !line.startsWith('|-') && !line.startsWith('|}')) {
        let content = line.slice(1).trim();
        // Strip cell style/valign attribute prefix
        if (/^(?:style|valign|width|rowspan|colspan|align)\s*=/i.test(content)) {
          const pIdx = content.indexOf('|');
          const lIdx = content.indexOf('[[');
          if (pIdx >= 0 && (lIdx < 0 || pIdx < lIdx)) {
            content = content.slice(pIdx + 1).trim();
          }
        }
        // Check inline `||` cell splits (ignore inside [[...]])
        current = content;
        cells.push(current);
      } else if (current !== null) {
        cells[cells.length - 1] += '\n' + line;
      }
    }

    for (let colIdx = 0; colIdx < cells.length; colIdx++) {
      const grp = groupHeaders[colIdx] || groupHeaders[0] || '';
      const sub = subHeaders[colIdx] || grp;
      const cat = mapGlobeCategory(sectionType, grp, sub);
      if (!cat) continue;

      const cellText = stripRefsAndComments(cells[colIdx]);
      const rawLines = cellText
        .split(/\r?\n/)
        .map((l) => l.trim())
        .filter(Boolean);

      for (const rl of rawLines) {
        if (!rl.startsWith('*') && !rl.startsWith("'''")) continue;
        // Skip empty bullets or sub-notes
        if (rl.startsWith('***')) continue;
        // In GG tables: winner is `* '''...'''` or unbulleted `'''...'''`; nominees are `** ...` or `* ...` (when not bold)
        const isWinner =
          /^(?:\*\s*)?'''/.test(rl) ||
          (/^'\s*'''/.test(rl));
        const body = rl.replace(/^\*+\s*/, '').trim();
        const links = extractWikiLinks(body);
        if (links.length === 0) continue;

        let workTitle = null;
        let workDisplay = null;
        let personTitle = null;
        let personDisplay = null;
        let note = null;

        const isFilmOrSeriesOnly = cat.group === 'top' || cat.key === 'best_non_english_film' || cat.key === 'best_animated_feature';
        if (isFilmOrSeriesOnly) {
          workTitle = links[0].target;
          workDisplay = links[0].display;
        } else if (cat.key === 'best_original_song') {
          note = extractQuotedText(body);
          const italLink = body.match(/''+\s*\[\[([^\]|#]+)(?:#[^\]|]*)?(?:\|([^\]]+))?\]\]\s*''+/);
          if (italLink) {
            workTitle = italLink[1].trim();
            workDisplay = (italLink[2] ?? italLink[1]).trim();
          } else {
            const last = links[links.length - 1];
            workTitle = last.target;
            workDisplay = last.display;
          }
          if (links[0] && normText(links[0].target) !== normText(workTitle) && !note?.includes(links[0].display)) {
            personTitle = links[0].target;
            personDisplay = links[0].display;
          }
        } else {
          // Person + italicized work (strip bold ''' so '''[[Actor]] - ''Work''''' parses cleanly)
          const iw = extractItalicWork(body);
          if (iw) {
            workTitle = iw.workTitle;
            workDisplay = iw.workDisplay;
            for (const l of links) {
              if (workTitle && normText(l.target) === normText(workTitle)) continue;
              if (l.index < (iw.rawIndex >= 0 ? iw.rawIndex : body.length)) {
                personTitle = l.target;
                personDisplay = l.display;
                break;
              }
            }
          } else if (links.length >= 2) {
            personTitle = links[0].target;
            personDisplay = links[0].display;
            workTitle = links[1].target;
            workDisplay = links[1].display;
          } else {
            workTitle = links[0].target;
            workDisplay = links[0].display;
          }
        }

        if (!workDisplay) continue;
        entries.push({
          cat,
          isWinner,
          workTitle,
          workDisplay,
          personTitle,
          personDisplay,
          note,
        });
      }
    }
  }

  return entries;
}

async function buildGoldenGlobes() {
  console.log(`\n=== Building Golden Globes ${MIN_YEAR}-${MAX_FETCH_YEAR} ===`);
  const titles = [];
  for (let y = MIN_YEAR; y <= MAX_FETCH_YEAR; y++) {
    const ed = y - 1943;
    titles.push(`${formatCeremonyOrdinal(ed)}_Golden_Globe_Awards`);
  }
  const pages = await fetchWikiPagesWikitext(titles, `globes_${MIN_YEAR}_${MAX_FETCH_YEAR}`);

  const ceremonies = [];
  const parsedItems = [];
  const wikiTitlesToResolve = [];

  for (let y = MIN_YEAR; y <= MAX_FETCH_YEAR; y++) {
    const ed = y - 1943;
    const title = `${formatCeremonyOrdinal(ed)}_Golden_Globe_Awards`;
    const wt = pages[title] || '';
    if (!wt) {
      console.warn(`[golden_globes] Missing Wikipedia page for ${y} (${title})`);
      continue;
    }

    // Extract ceremony date from lead sentence or infobox
    const leadDate = normalizeDateStr(wt.slice(0, 1200));
    ceremonies.push({
      awardBody: 'golden_globes',
      ceremonyNumber: ed,
      ceremonyYear: y,
      ceremonyDate: extractInfoboxDate(wt) || leadDate,
      status: 'finalized',
      editorialTagline: null,
    });

    // Split Film and Television sections
    const filmIdx = wt.search(/===\s*Film\s*===/i);
    const tvIdx = wt.search(/===\s*Television\s*===/i);
    if (filmIdx >= 0) {
      const filmEnd = tvIdx > filmIdx ? tvIdx : wt.length;
      const filmEntries = parseGlobeWikiSection(wt.slice(filmIdx, filmEnd), 'film');
      for (const e of filmEntries) {
        parsedItems.push({ ceremonyYear: y, ceremonyNumber: ed, ...e });
        if (e.workTitle) wikiTitlesToResolve.push(e.workTitle);
        if (e.personTitle) wikiTitlesToResolve.push(e.personTitle);
      }
    }
    if (tvIdx >= 0) {
      const tvSection = wt.slice(tvIdx);
      const nextSec = tvSection.slice(10).search(/\n==[^=]/);
      const tvEntries = parseGlobeWikiSection(
        nextSec > 0 ? tvSection.slice(0, nextSec + 10) : tvSection,
        'tv'
      );
      for (const e of tvEntries) {
        parsedItems.push({ ceremonyYear: y, ceremonyNumber: ed, ...e });
        if (e.workTitle) wikiTitlesToResolve.push(e.workTitle);
        if (e.personTitle) wikiTitlesToResolve.push(e.personTitle);
      }
    }
  }

  // Backfill unlinked plain-italic workTitle using per-ceremony & global linked-title maps
  const ggTitleMapByYear = new Map();
  const ggTitleMapGlobal = new Map();
  for (const it of parsedItems) {
    if (it.workTitle && it.workDisplay) {
      const k = normText(it.workDisplay);
      ggTitleMapByYear.set(`${it.ceremonyYear}|${k}`, it.workTitle);
      if (!ggTitleMapGlobal.has(k)) ggTitleMapGlobal.set(k, it.workTitle);
    }
  }
  for (const it of parsedItems) {
    if (!it.workTitle && it.workDisplay) {
      const k = normText(it.workDisplay);
      const mapped = ggTitleMapByYear.get(`${it.ceremonyYear}|${k}`) || ggTitleMapGlobal.get(k);
      if (mapped) {
        it.workTitle = mapped;
        wikiTitlesToResolve.push(mapped);
      }
    }
  }

  await resolveEnwikiTitles(wikiTitlesToResolve);

  // Collect network/distributor QIDs
  const netQids = [];
  for (const it of parsedItems) {
    const ent = getEntity(it.workTitle);
    if (ent?.netQids) netQids.push(...ent.netQids);
    if (ent?.distQids) netQids.push(...ent.distQids);
  }
  await resolveNetworkQids(netQids);

  const newAwards = [];
  for (const it of parsedItems) {
    const workEnt = getEntity(it.workTitle);
    const personEnt = getEntity(it.personTitle);
    const isTvCat = it.cat.mediaType === 'tv';

    let mediaType = isTvCat ? 'tv' : 'movie';
    let tmdbId = null;
    let imdbId = workEnt?.imdbId ?? null;
    let filmTitleEn = it.workDisplay;
    let filmTitleZh = workEnt?.labelZh ?? null;
    let network = resolveNetworkFromEntity(workEnt);

    if (workEnt) {
      const yearOk = !workEnt.releaseYear || workEnt.releaseYear <= it.ceremonyYear + 1;
      if (yearOk) {
        if (isTvCat) {
          if (workEnt.tmdbTvId) {
            tmdbId = workEnt.tmdbTvId;
            mediaType = 'tv';
          } else if (workEnt.tmdbMovieId && it.cat.key === 'best_tv_limited') {
            tmdbId = workEnt.tmdbMovieId;
            mediaType = 'movie';
          }
        } else {
          if (workEnt.tmdbMovieId) {
            tmdbId = workEnt.tmdbMovieId;
            mediaType = 'movie';
          }
        }
      } else {
        imdbId = null;
      }
    }

    if (tmdbId) {
      const localM = localMediaByTmdb.get(`${mediaType}:${tmdbId}`);
      if (localM?.title_zh) filmTitleZh = localM.title_zh;
      else if (seedTitleZhByTmdb.has(`${mediaType}:${tmdbId}`)) filmTitleZh = seedTitleZhByTmdb.get(`${mediaType}:${tmdbId}`);
      if (!imdbId && localM?.imdb_id) imdbId = localM.imdb_id.toLowerCase();
    } else if (imdbId && localMediaByImdb.has(imdbId)) {
      const lm = localMediaByImdb.get(imdbId);
      const allowed = isTvCat ? lm.media_type === 'tv' || it.cat.key === 'best_tv_limited' : lm.media_type === 'movie';
      if (allowed && (!lm.release_year || lm.release_year <= it.ceremonyYear + 1)) {
        tmdbId = lm.tmdb_id;
        mediaType = lm.media_type;
        if (lm.title_zh) filmTitleZh = lm.title_zh;
      }
    }

    let personTmdbId = personEnt?.tmdbPersonId ?? null;
    if (!personTmdbId && it.personDisplay) {
      personTmdbId = localPersonByNameEn.get(normText(it.personDisplay)) ?? null;
    }
    let recipientName = personEnt?.labelZh ?? it.personDisplay ?? null;
    if (personTmdbId) {
      const lp = localPersonByTmdb.get(personTmdbId);
      if (lp?.name_zh) recipientName = lp.name_zh;
      else if (seedPersonZhByTmdb.has(personTmdbId)) recipientName = seedPersonZhByTmdb.get(personTmdbId);
    }

    // Historical guard: skip anachronistic categories
    if (it.cat.key === 'best_animated_feature' && it.ceremonyYear < 2007) continue;
    if ((it.cat.key === 'cinematic_box_office' || it.cat.key === 'best_tv_standup_comedy') && it.ceremonyYear < 2024) continue;

    newAwards.push({
      awardBody: 'golden_globes',
      ceremonyYear: it.ceremonyYear,
      ceremonyNumber: it.ceremonyNumber,
      categoryKey: it.cat.key,
      categoryNameZh: it.cat.nameZh,
      categoryGroup: it.cat.group,
      isWinner: it.isWinner,
      tmdbId,
      mediaType,
      imdbId,
      filmTitleZh,
      filmTitleEn,
      personTmdbId,
      recipientName,
      characterOrNote: it.note ?? null,
      track: it.cat.track ?? null,
      network,
      seasonNumber: null,
      source: 'seed',
    });
  }

  // Merge with existing 1996-2026 verbatim
  const oldCers = existingSeeds.golden_globes.ceremonies;
  const oldAwards = existingSeeds.golden_globes.awards;

  const finalCerMap = new Map();
  for (const c of [...ceremonies, ...oldCers]) finalCerMap.set(c.ceremonyYear, c);
  const finalCers = [...finalCerMap.values()].sort((a, b) => b.ceremonyYear - a.ceremonyYear);

  const seen = new Map();
  for (const a of oldAwards) {
    const dk = a.dedupeKey || buildAwardDedupeKey({ awardBody: 'golden_globes', ...a });
    seen.set(`${a.ceremonyYear}|${a.categoryKey}|${dk}`, { ...a, dedupeKey: dk });
  }
  let added = 0;
  for (const a of newAwards) {
    const dk = buildAwardDedupeKey({ awardBody: 'golden_globes', ...a });
    const k = `${a.ceremonyYear}|${a.categoryKey}|${dk}`;
    const prev = seen.get(k);
    if (!prev) {
      seen.set(k, { ...a, dedupeKey: dk });
      added++;
    } else if (a.ceremonyYear <= MAX_FETCH_YEAR) {
      prev.isWinner = prev.isWinner || a.isWinner;
      prev.tmdbId = prev.tmdbId ?? a.tmdbId;
      prev.imdbId = prev.imdbId ?? a.imdbId;
      prev.filmTitleZh = prev.filmTitleZh ?? a.filmTitleZh;
      prev.personTmdbId = prev.personTmdbId ?? a.personTmdbId;
      prev.network = prev.network ?? a.network;
    }
  }

  const finalAwards = [...seen.values()].sort(
    (a, b) =>
      b.ceremonyYear - a.ceremonyYear ||
      a.categoryKey.localeCompare(b.categoryKey) ||
      (b.isWinner ? 1 : 0) - (a.isWinner ? 1 : 0)
  );

  const outPath = path.join(SEED_DIR, `golden-globes-seed-${MIN_YEAR}-${BASE_MAX_YEAR}.json`);
  fs.writeFileSync(
    outPath,
    JSON.stringify(
      {
        version: 1,
        generatedAt: new Date().toISOString(),
        source: 'wikipedia-wikitext-wikidata-local-verified',
        ceremonies: finalCers,
        awards: finalAwards,
      },
      null,
      2
    )
  );
  console.log(`[golden_globes] Wrote ${outPath}: ${finalCers.length} ceremonies, ${finalAwards.length} awards (+${added} new)`);
  return { ceremonies: finalCers, awards: finalAwards };
}

// --- Verify quality & historical benchmarks ---
function verifyBody(body, data) {
  const { ceremonies, awards } = data;
  const years = new Set(ceremonies.map((c) => c.ceremonyYear));
  const missingYears = [];
  for (let y = MIN_YEAR; y <= BASE_MAX_YEAR; y++) {
    if (!years.has(y)) missingYears.push(y);
  }
  const newRows = awards.filter((a) => a.ceremonyYear <= MAX_FETCH_YEAR);
  const withTmdb = newRows.filter((a) => a.tmdbId != null).length;
  const withImdb = newRows.filter((a) => a.imdbId != null).length;
  const withZh = newRows.filter((a) => a.filmTitleZh != null).length;
  const actRows = newRows.filter((a) => a.categoryGroup === 'acting_directing');
  const withPerson = actRows.filter((a) => a.personTmdbId != null).length;
  const badShorthand = awards.filter((a) => (a.categoryNameZh || '').includes('音喜')).length;

  console.log(
    `[verify:${body}] total=${awards.length}, ceremonies=${ceremonies.length}, missingYears=${missingYears.length}` +
      (missingYears.length ? `(${missingYears.join(',')})` : '') +
      `, new(${MIN_YEAR}-${MAX_FETCH_YEAR})=${newRows.length}` +
      `, tmdb=${withTmdb}/${newRows.length} (${((withTmdb / Math.max(1, newRows.length)) * 100).toFixed(1)}%)` +
      `, imdb=${withImdb}/${newRows.length}` +
      `, zh=${withZh}/${newRows.length}` +
      `, personTmdb=${withPerson}/${actRows.length}` +
      `, badShorthand=${badShorthand}`
  );

  // Per-year winner count check for 1970-1995
  const winByYear = new Map();
  for (const a of newRows) {
    if (a.isWinner) winByYear.set(a.ceremonyYear, (winByYear.get(a.ceremonyYear) || 0) + 1);
  }
  const lowYears = [];
  for (let y = MIN_YEAR; y <= MAX_FETCH_YEAR; y++) {
    const wc = winByYear.get(y) || 0;
    if (wc < 8) lowYears.push(`${y}:${wc}`);
  }
  if (lowYears.length > 0) {
    console.warn(`  [WARN] Low winner count years in ${body}: ${lowYears.join(', ')}`);
  }
}

async function main() {
  const oscars = await buildOscars();
  const emmys = await buildEmmys();
  const globes = await buildGoldenGlobes();

  console.log('\n=== Verification Summary ===');
  verifyBody('oscars', oscars);
  verifyBody('emmys', emmys);
  verifyBody('golden_globes', globes);

  // Historical landmark checks
  console.log('\n=== Historical Benchmark Checks ===');
  const dnOscars = oscars.awards.filter((a) => a.personTmdbId === 380 || /De Niro|德尼罗/.test(a.recipientName || ''));
  console.log(
    'De Niro Oscars:',
    dnOscars.map((a) => `${a.ceremonyYear} ${a.categoryKey} win=${a.isWinner} tmdb=${a.tmdbId} p=${a.personTmdbId} ${a.filmTitleEn}`)
  );
  const dnGlobes = globes.awards.filter((a) => a.personTmdbId === 380 || /De Niro|德尼罗/.test(a.recipientName || ''));
  console.log(
    'De Niro Globes:',
    dnGlobes.map((a) => `${a.ceremonyYear} ${a.categoryKey} win=${a.isWinner} tmdb=${a.tmdbId} p=${a.personTmdbId} ${a.filmTitleEn}`)
  );
  for (const [yr, expected] of [[1973, 'Godfather'], [1975, 'Godfather'], [1976, 'Cuckoo'], [1985, 'Amadeus'], [1992, 'Silence'], [1994, 'Schindler'], [1995, 'Forrest']]) {
    const hit = oscars.awards.find((a) => a.ceremonyYear === yr && a.categoryKey === 'best_picture' && a.isWinner);
    console.log(`Oscar BP ${yr}:`, hit ? `${hit.filmTitleEn} / ${hit.filmTitleZh} (tmdb=${hit.tmdbId})` : 'MISSING!', expected);
  }
  for (const yr of [1971, 1972, 1973, 1974, 1981, 1982, 1983, 1984, 1989, 1991, 1993, 1994, 1995]) {
    const cHit = emmys.awards.filter((a) => a.ceremonyYear === yr && (a.categoryKey === 'best_comedy_series' || a.categoryKey === 'best_drama_series') && a.isWinner);
    console.log(`Emmy Top ${yr}:`, cHit.map((x) => `${x.categoryKey}=${x.filmTitleEn}(tmdb=${x.tmdbId})`).join(' | '));
  }
  for (const yr of [1973, 1975, 1981, 1991, 1994]) {
    const gHit = globes.awards.filter((a) => a.ceremonyYear === yr && (a.categoryKey === 'best_motion_picture_drama' || a.categoryKey === 'best_tv_drama' || a.categoryKey === 'best_tv_comedy') && a.isWinner);
    console.log(`Globe Top ${yr}:`, gHit.map((x) => `${x.categoryKey}=${x.filmTitleEn}(tmdb=${x.tmdbId})`).join(' | '));
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
