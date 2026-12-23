import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import {
  cacheRemoteImage,
  cacheYoutubeThumbnail,
} from '../apps/server/dist/services/media-cache.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const DATA_DIR = path.resolve(process.env.DATA_DIR || path.join(ROOT, 'data'));
const MEDIA_DIR = path.join(DATA_DIR, 'media');
const DB_PATH = path.join(DATA_DIR, 'cinebox.db');
const CFG_PATH = path.join(DATA_DIR, 'config.json');

const ALL_BUCKETS = ['poster', 'backdrop', 'still', 'profile', 'yt'];

function parseArgs(argv) {
  let buckets = [...ALL_BUCKETS];
  let concurrency = 12;
  for (const arg of argv) {
    if (arg.startsWith('--buckets=')) {
      buckets = arg
        .slice('--buckets='.length)
        .split(',')
        .map((s) => s.trim().toLowerCase())
        .filter((s) => ALL_BUCKETS.includes(s));
    } else if (arg.startsWith('--concurrency=')) {
      const n = Number(arg.slice('--concurrency='.length));
      if (Number.isFinite(n) && n >= 1) concurrency = Math.min(32, Math.round(n));
    }
  }
  return { buckets, concurrency };
}

async function runPool(items, concurrency, label, worker) {
  let index = 0;
  let downloaded = 0;
  let failed = 0;
  const total = items.length;
  if (total === 0) return { downloaded, failed };

  const start = Date.now();
  const next = async () => {
    while (true) {
      const i = index++;
      if (i >= total) return;
      try {
        const ok = await worker(items[i]);
        if (ok) downloaded++;
        else failed++;
      } catch {
        failed++;
      }
      const done = downloaded + failed;
      if (done % 50 === 0 || done === total) {
        const sec = ((Date.now() - start) / 1000).toFixed(1);
        console.log(`[warm:${label}] ${done}/${total} (ok=${downloaded}, fail=${failed}, ${sec}s)`);
      }
    }
  };

  await Promise.all(Array.from({ length: Math.min(concurrency, total) }, () => next()));
  return { downloaded, failed };
}

async function main() {
  const { buckets, concurrency } = parseArgs(process.argv.slice(2));
  if (!fs.existsSync(DB_PATH)) {
    throw new Error(`Database not found: ${DB_PATH}`);
  }

  let proxyUrl = '';
  if (fs.existsSync(CFG_PATH)) {
    try {
      const cfg = JSON.parse(fs.readFileSync(CFG_PATH, 'utf-8'));
      proxyUrl = typeof cfg.proxyUrl === 'string' ? cfg.proxyUrl.trim() : '';
    } catch {
      proxyUrl = '';
    }
  }
  if (process.env.PROXY_URL) proxyUrl = process.env.PROXY_URL.trim();

  console.log(
    `[warm] Starting media cache warm-up (buckets=${buckets.join(',')}, concurrency=${concurrency}, proxy=${Boolean(proxyUrl)})`
  );

  const db = new DatabaseSync(DB_PATH);
  db.exec('PRAGMA busy_timeout = 5000;');

  const summary = {};
  const updateVisualStmt = db.prepare(
    `UPDATE media_items
     SET blurhash = COALESCE(blurhash, ?), dominant_color = COALESCE(dominant_color, ?)
     WHERE id = ?`
  );

  try {
    if (buckets.includes('poster')) {
      const rows = db
        .prepare(
          `SELECT id, poster_path, poster_remote
           FROM media_items
           WHERE poster_path IS NOT NULL AND poster_remote IS NOT NULL`
        )
        .all();
      const missing = [];
      let alreadyCached = 0;
      for (const r of rows) {
        if (fs.existsSync(path.join(MEDIA_DIR, r.poster_path))) alreadyCached++;
        else missing.push(r);
      }
      const res = await runPool(missing, concurrency, 'poster', async (r) => {
        const meta = await cacheRemoteImage(MEDIA_DIR, r.poster_remote, 'poster', proxyUrl);
        if (!meta) return false;
        if (meta.blurhash || meta.dominantColor) {
          updateVisualStmt.run(meta.blurhash, meta.dominantColor, r.id);
        }
        return true;
      });
      summary.poster = { alreadyCached, ...res };
    }

    if (buckets.includes('backdrop')) {
      const rows = db
        .prepare(
          `SELECT id, backdrop_path, backdrop_remote
           FROM media_items
           WHERE backdrop_path IS NOT NULL AND backdrop_remote IS NOT NULL`
        )
        .all();
      const missing = [];
      let alreadyCached = 0;
      for (const r of rows) {
        if (fs.existsSync(path.join(MEDIA_DIR, r.backdrop_path))) alreadyCached++;
        else missing.push(r);
      }
      const res = await runPool(missing, concurrency, 'backdrop', async (r) => {
        const meta = await cacheRemoteImage(MEDIA_DIR, r.backdrop_remote, 'backdrop', proxyUrl);
        if (!meta) return false;
        if (meta.blurhash || meta.dominantColor) {
          updateVisualStmt.run(meta.blurhash, meta.dominantColor, r.id);
        }
        return true;
      });
      summary.backdrop = { alreadyCached, ...res };
    }

    if (buckets.includes('still')) {
      const rows = db
        .prepare(`SELECT episodes_json FROM tv_seasons WHERE episodes_json IS NOT NULL`)
        .all();
      const seen = new Set();
      const missing = [];
      let alreadyCached = 0;
      for (const r of rows) {
        try {
          const eps = JSON.parse(r.episodes_json);
          if (!Array.isArray(eps)) continue;
          for (const ep of eps) {
            if (typeof ep?.stillUrl !== 'string' || !ep.stillUrl.startsWith('/media/')) continue;
            if (typeof ep?.stillRemote !== 'string' || !ep.stillRemote) continue;
            const rel = ep.stillUrl.replace(/^\/media\//, '');
            if (seen.has(rel)) continue;
            seen.add(rel);
            if (fs.existsSync(path.join(MEDIA_DIR, rel))) alreadyCached++;
            else missing.push({ stillRemote: ep.stillRemote });
          }
        } catch {
          // ignore malformed season JSON
        }
      }
      const res = await runPool(missing, concurrency, 'still', async (item) => {
        const meta = await cacheRemoteImage(MEDIA_DIR, item.stillRemote, 'still', proxyUrl);
        return Boolean(meta);
      });
      summary.still = { alreadyCached, ...res };
    }

    if (buckets.includes('profile')) {
      const rows = db
        .prepare(
          `SELECT profile_path, profile_remote
           FROM people
           WHERE profile_path IS NOT NULL AND profile_remote IS NOT NULL`
        )
        .all();
      const seen = new Set();
      const missing = [];
      let alreadyCached = 0;
      for (const r of rows) {
        if (seen.has(r.profile_path)) continue;
        seen.add(r.profile_path);
        if (fs.existsSync(path.join(MEDIA_DIR, r.profile_path))) alreadyCached++;
        else missing.push(r);
      }
      const res = await runPool(missing, concurrency, 'profile', async (r) => {
        const meta = await cacheRemoteImage(MEDIA_DIR, r.profile_remote, 'profile', proxyUrl);
        return Boolean(meta);
      });
      summary.profile = { alreadyCached, ...res };
    }

    if (buckets.includes('yt')) {
      const rows = db.prepare(`SELECT DISTINCT youtube_key FROM media_videos`).all();
      const missing = [];
      let alreadyCached = 0;
      for (const r of rows) {
        const key = r.youtube_key;
        if (!key) continue;
        const rel = path.join('yt', `${key}.webp`);
        if (fs.existsSync(path.join(MEDIA_DIR, rel))) alreadyCached++;
        else missing.push(key);
      }
      const res = await runPool(missing, concurrency, 'yt', async (key) => {
        const out = await cacheYoutubeThumbnail(MEDIA_DIR, key, proxyUrl);
        return Boolean(out);
      });
      summary.yt = { alreadyCached, ...res };
    }
  } finally {
    db.close();
  }

  console.log('[warm] SUMMARY:', JSON.stringify(summary, null, 2));
}

main().catch((err) => {
  console.error('[warm] FAILED:', err?.message || err);
  process.exit(1);
});
