import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import { fetchExternal } from '../apps/server/dist/services/http.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const DATA_DIR = path.resolve(process.env.DATA_DIR || path.join(ROOT, 'data'));
const DB_PATH = path.join(DATA_DIR, 'cinebox.db');
const CFG_PATH = path.join(DATA_DIR, 'config.json');

const TMDB_BASE = 'https://api.themoviedb.org/3';
const CJK_RE = /[\u4e00-\u9fff]/;

function isBearer(key) {
  return key.startsWith('eyJ') || key.length > 64;
}

async function fetchPerson(tmdbPersonId, lang, apiKey, proxyUrl) {
  const url = new URL(`${TMDB_BASE}/person/${tmdbPersonId}`);
  url.searchParams.set('language', lang);
  const headers = { Accept: 'application/json' };
  if (isBearer(apiKey)) headers.Authorization = `Bearer ${apiKey}`;
  else url.searchParams.set('api_key', apiKey);
  const res = await fetchExternal(url.toString(), { proxyUrl, headers, timeoutMs: 15000 });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}

async function main() {
  if (!fs.existsSync(DB_PATH) || !fs.existsSync(CFG_PATH)) {
    throw new Error('Missing data/cinebox.db or data/config.json');
  }
  const cfg = JSON.parse(fs.readFileSync(CFG_PATH, 'utf-8'));
  const apiKey = (process.env.TMDB_API_KEY || cfg.tmdbApiKey || '').trim();
  const proxyUrl = (process.env.PROXY_URL || cfg.proxyUrl || '').trim();
  if (!apiKey) throw new Error('TMDB API Key is not configured.');

  const db = new DatabaseSync(DB_PATH);
  db.exec('PRAGMA busy_timeout = 5000;');

  try {
    const dirs = db
      .prepare(
        `SELECT p.id, p.tmdb_person_id, p.name_zh, p.name_original, COUNT(DISTINCT mc.media_id) AS cnt
         FROM people p
         JOIN media_credits mc ON mc.person_id = p.id AND mc.role_type = 'director'
         WHERE p.biography IS NULL OR TRIM(p.biography) = ''
         GROUP BY p.id
         ORDER BY cnt DESC, p.id ASC
         LIMIT 45`
      )
      .all();

    const actors = db
      .prepare(
        `SELECT p.id, p.tmdb_person_id, p.name_zh, p.name_original, COUNT(DISTINCT mc.media_id) AS cnt
         FROM people p
         JOIN media_credits mc ON mc.person_id = p.id AND mc.role_type = 'cast'
         WHERE p.profile_path IS NOT NULL AND (p.biography IS NULL OR TRIM(p.biography) = '')
         GROUP BY p.id
         HAVING cnt >= 2
         ORDER BY cnt DESC, p.id ASC
         LIMIT 30`
      )
      .all();

    const seen = new Set();
    const targets = [];
    for (const p of [...dirs, ...actors]) {
      if (seen.has(p.id)) continue;
      seen.add(p.id);
      targets.push(p);
    }

    console.log(`[bios] Enriching ${targets.length} featured people (${dirs.length} directors + ${actors.length} actors)...`);
    const updateStmt = db.prepare(
      `UPDATE people
       SET name_zh = COALESCE(?, name_zh),
           biography = COALESCE(?, biography),
           birthday = COALESCE(?, birthday),
           place_of_birth = COALESCE(?, place_of_birth),
           updated_at = datetime('now')
       WHERE id = ?`
    );

    let updated = 0;
    let failed = 0;
    let idx = 0;
    const concurrency = 4;

    const worker = async () => {
      while (true) {
        const i = idx++;
        if (i >= targets.length) return;
        const p = targets[i];
        try {
          await new Promise((r) => setTimeout(r, 120));
          const zh = await fetchPerson(p.tmdb_person_id, 'zh-CN', apiKey, proxyUrl);
          let bio = typeof zh.biography === 'string' && zh.biography.trim() ? zh.biography.trim() : null;
          let birthday = typeof zh.birthday === 'string' && zh.birthday.trim() ? zh.birthday.trim() : null;
          let place = typeof zh.place_of_birth === 'string' && zh.place_of_birth.trim() ? zh.place_of_birth.trim() : null;
          let nameZh = p.name_zh || null;

          if (!nameZh) {
            if (typeof zh.name === 'string' && CJK_RE.test(zh.name)) nameZh = zh.name.trim();
            else if (Array.isArray(zh.also_known_as)) {
              const hit = zh.also_known_as.find((n) => typeof n === 'string' && CJK_RE.test(n) && n.length <= 24);
              if (hit) nameZh = hit.trim();
            }
          }

          if (!bio) {
            await new Promise((r) => setTimeout(r, 120));
            const en = await fetchPerson(p.tmdb_person_id, 'en-US', apiKey, proxyUrl);
            if (typeof en.biography === 'string' && en.biography.trim()) bio = en.biography.trim();
            if (!birthday && typeof en.birthday === 'string' && en.birthday.trim()) birthday = en.birthday.trim();
            if (!place && typeof en.place_of_birth === 'string' && en.place_of_birth.trim()) place = en.place_of_birth.trim();
          }

          if (bio || birthday || place || nameZh !== p.name_zh) {
            updateStmt.run(nameZh, bio, birthday, place, p.id);
            updated++;
          }
        } catch {
          failed++;
        }
        const done = idx > targets.length ? targets.length : idx;
        if (done % 20 === 0 || done === targets.length) {
          console.log(`[bios] progress ${Math.min(updated + failed, targets.length)}/${targets.length} (updated=${updated}, failed=${failed})`);
        }
      }
    };

    await Promise.all(Array.from({ length: concurrency }, () => worker()));
    console.log('[bios] DONE:', JSON.stringify({ targeted: targets.length, updated, failed }));
  } finally {
    db.close();
  }
}

main().catch((err) => {
  console.error('[bios] FAILED:', err?.message || err);
  process.exit(1);
});
