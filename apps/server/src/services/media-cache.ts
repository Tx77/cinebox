import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';
import { encode as encodeBlurhash } from 'blurhash';
import type { MediaCacheStats } from '@cinebox/shared';
import type { CineboxDb } from '../db/index.js';
import { fetchExternal } from './http.js';

export type MediaBucket = 'backdrop' | 'poster' | 'profile' | 'still' | 'yt';

export const MEDIA_WIDTH_TIERS = [320, 420, 680, 1280, 1600] as const;
export type MediaWidthTier = (typeof MEDIA_WIDTH_TIERS)[number];

const ALLOWED_WIDTH_SET = new Set<number>(MEDIA_WIDTH_TIERS);
const RESIZABLE_BUCKETS = new Set<string>(['backdrop', 'poster', 'profile', 'still']);
const inFlightResize = new Map<string, Promise<Buffer | null>>();

export function parseAllowedMediaWidth(raw: string | undefined): MediaWidthTier | null {
  if (!raw) return null;
  if (!/^\d{3,4}$/.test(raw.trim())) return null;
  const n = Number(raw.trim());
  return ALLOWED_WIDTH_SET.has(n) ? (n as MediaWidthTier) : null;
}

function collectFilesRecursive(
  dir: string,
  out: { fullPath: string; size: number; lastUsedMs: number; name: string }[]
): void {
  if (!fs.existsSync(dir)) return;
  let entries: fs.Dirent[];
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return;
  }
  for (const entry of entries) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      collectFilesRecursive(fullPath, out);
    } else if (entry.isFile()) {
      try {
        const stat = fs.statSync(fullPath);
        out.push({
          fullPath,
          size: stat.size,
          lastUsedMs: Math.max(stat.atimeMs, stat.mtimeMs),
          name: entry.name,
        });
      } catch {
        // ignore missing/locked files
      }
    }
  }
}

/**
 * Lazily generate and disk-cache a right-sized WebP variant under `data/media/_opt/<width>/<relPath>`.
 * Original master files are never modified.
 */
export async function getOrCreateResizedMedia(
  mediaDir: string,
  relPath: string,
  sourceFullPath: string,
  width: MediaWidthTier
): Promise<Buffer | null> {
  const normalized = relPath.replace(/^\/+/, '').replace(/\\/g, '/');
  if (!normalized.toLowerCase().endsWith('.webp')) return null;
  const bucket = normalized.split('/')[0] ?? '';
  if (!RESIZABLE_BUCKETS.has(bucket)) return null;

  const cacheRel = `_opt/${width}/${normalized}`;
  const cacheFull = resolveMediaFilePath(mediaDir, cacheRel);
  if (!cacheFull) return null;

  if (fs.existsSync(cacheFull)) {
    try {
      return fs.readFileSync(cacheFull);
    } catch {
      // fall through to regenerate
    }
  }

  const key = `${width}:${normalized}`;
  const pending = inFlightResize.get(key);
  if (pending) return pending;

  const task = (async (): Promise<Buffer | null> => {
    try {
      const srcBuf = fs.readFileSync(sourceFullPath);
      const resized = await sharp(srcBuf)
        .resize({ width, withoutEnlargement: true })
        .webp({
          quality: width <= 420 ? 80 : 82,
          smartSubsample: true,
          effort: 4,
        })
        .toBuffer();

      const outBuf = resized.length < srcBuf.length ? resized : srcBuf;
      fs.mkdirSync(path.dirname(cacheFull), { recursive: true });
      const tmpPath = `${cacheFull}.${process.pid}.${Date.now()}.tmp`;
      try {
        fs.writeFileSync(tmpPath, outBuf);
        fs.renameSync(tmpPath, cacheFull);
      } catch {
        try {
          if (fs.existsSync(tmpPath)) fs.unlinkSync(tmpPath);
        } catch {
          // ignore cleanup failure
        }
        fs.writeFileSync(cacheFull, outBuf);
      }
      return outBuf;
    } catch {
      return null;
    } finally {
      inFlightResize.delete(key);
    }
  })();

  inFlightResize.set(key, task);
  return task;
}

const BUCKET_SPEC: Record<Exclude<MediaBucket, 'yt'>, { tmdbSize: string; width: number; quality: number }> = {
  backdrop: { tmdbSize: 'original', width: 2560, quality: 88 },
  poster: { tmdbSize: 'w780', width: 780, quality: 86 },
  profile: { tmdbSize: 'w300', width: 300, quality: 84 },
  still: { tmdbSize: 'original', width: 960, quality: 85 },
};

export interface CachedImageMeta {
  localPath: string; // relative to data/media, e.g. "poster/abc.webp"
  blurhash: string | null;
  dominantColor: string | null;
}

function safeFileNameFromRemote(remotePath: string): string {
  const base = remotePath.replace(/^\//, '').replace(/[^a-zA-Z0-9._-]/g, '_');
  const stem = base.replace(/\.[a-zA-Z0-9]+$/, '');
  return `${stem}.webp`;
}

function rgbToHex(r: number, g: number, b: number): string {
  const clamp = (n: number) => Math.max(0, Math.min(255, Math.round(n)));
  return (
    '#' +
    [clamp(r), clamp(g), clamp(b)]
      .map((v) => v.toString(16).padStart(2, '0'))
      .join('')
  );
}

export async function extractVisualMeta(
  buffer: Buffer
): Promise<{ blurhash: string | null; dominantColor: string | null }> {
  try {
    const [{ data, info }, stats] = await Promise.all([
      sharp(buffer).resize(32, 32, { fit: 'inside' }).ensureAlpha().raw().toBuffer({ resolveWithObject: true }),
      sharp(buffer).stats(),
    ]);
    const bh = encodeBlurhash(new Uint8ClampedArray(data), info.width, info.height, 4, 3);
    const dominant = stats.dominant
      ? rgbToHex(stats.dominant.r, stats.dominant.g, stats.dominant.b)
      : null;
    return { blurhash: bh, dominantColor: dominant };
  } catch {
    return { blurhash: null, dominantColor: null };
  }
}

export function getExpectedRelativePath(remotePath: string, bucket: Exclude<MediaBucket, 'yt'>): string {
  return `${bucket}/${safeFileNameFromRemote(remotePath)}`;
}

export async function cacheRemoteImage(
  mediaDir: string,
  remotePath: string,
  bucket: Exclude<MediaBucket, 'yt'>,
  proxyUrl: string
): Promise<CachedImageMeta | null> {
  const spec = BUCKET_SPEC[bucket];
  const relPath = getExpectedRelativePath(remotePath, bucket);
  const fullPath = path.join(mediaDir, relPath);

  if (fs.existsSync(fullPath)) {
    return { localPath: relPath, blurhash: null, dominantColor: null };
  }

  const normalizedRemote = remotePath.startsWith('/') ? remotePath : `/${remotePath}`;
  const url = `https://image.tmdb.org/t/p/${spec.tmdbSize}${normalizedRemote}`;

  try {
    const res = await fetchExternal(url, { proxyUrl, timeoutMs: bucket === 'backdrop' ? 35000 : 25000 });
    if (!res.ok) return null;
    const raw = Buffer.from(await res.arrayBuffer());
    const webp = await sharp(raw)
      .resize({ width: spec.width, withoutEnlargement: true })
      .webp({ quality: spec.quality, smartSubsample: true })
      .toBuffer();

    fs.mkdirSync(path.dirname(fullPath), { recursive: true });
    fs.writeFileSync(fullPath, webp);

    const visual = bucket === 'backdrop' || bucket === 'poster'
      ? await extractVisualMeta(webp)
      : { blurhash: null, dominantColor: null };

    return {
      localPath: relPath,
      blurhash: visual.blurhash,
      dominantColor: visual.dominantColor,
    };
  } catch {
    return null;
  }
}

export function resolveMediaFilePath(mediaDir: string, relPath: string): string | null {
  const cleaned = relPath.replace(/^\/+/, '').replace(/\\/g, '/');
  if (cleaned.includes('..')) return null;
  const full = path.resolve(mediaDir, cleaned);
  if (!full.startsWith(path.resolve(mediaDir))) return null;
  return full;
}

const CACHE_BUCKETS: MediaBucket[] = ['backdrop', 'poster', 'profile', 'still', 'yt'];

export async function cacheYoutubeThumbnail(
  mediaDir: string,
  youtubeKey: string,
  proxyUrl: string
): Promise<string | null> {
  if (!/^[a-zA-Z0-9_-]{6,20}$/.test(youtubeKey)) return null;
  const relPath = `yt/${youtubeKey}.webp`;
  const fullPath = path.join(mediaDir, relPath);
  if (fs.existsSync(fullPath)) return relPath;

  const candidates = [
    `https://i.ytimg.com/vi/${youtubeKey}/maxresdefault.jpg`,
    `https://i.ytimg.com/vi/${youtubeKey}/hqdefault.jpg`,
  ];

  for (const url of candidates) {
    try {
      const res = await fetchExternal(url, { proxyUrl, timeoutMs: 15000 });
      if (!res.ok) continue;
      const raw = Buffer.from(await res.arrayBuffer());
      if (raw.length < 1000) continue;
      const webp = await sharp(raw)
        .resize(640, 360, { fit: 'cover', position: 'centre' })
        .webp({ quality: 80 })
        .toBuffer();

      fs.mkdirSync(path.dirname(fullPath), { recursive: true });
      fs.writeFileSync(fullPath, webp);
      return relPath;
    } catch {
      // try fallback resolution
    }
  }
  return null;
}

function normalizeRelPath(p: string): string {
  return p.trim().replace(/^\/+/, '').replace(/\\/g, '/');
}

export function getReferencedMediaPaths(db: CineboxDb): Set<string> {
  const refs = new Set<string>();
  const mediaRows = db
    .prepare(`SELECT backdrop_path, poster_path FROM media_items`)
    .all() as { backdrop_path: string | null; poster_path: string | null }[];
  for (const r of mediaRows) {
    if (r.backdrop_path) refs.add(normalizeRelPath(r.backdrop_path));
    if (r.poster_path) refs.add(normalizeRelPath(r.poster_path));
  }

  const peopleRows = db
    .prepare(`SELECT profile_path FROM people WHERE profile_path IS NOT NULL`)
    .all() as { profile_path: string }[];
  for (const r of peopleRows) {
    if (r.profile_path) refs.add(normalizeRelPath(r.profile_path));
  }

  const seasonRows = db
    .prepare(`SELECT poster_path, episodes_json FROM tv_seasons`)
    .all() as { poster_path: string | null; episodes_json: string | null }[];
  for (const r of seasonRows) {
    if (r.poster_path) refs.add(normalizeRelPath(r.poster_path));
    if (r.episodes_json) {
      try {
        const eps = JSON.parse(r.episodes_json);
        if (Array.isArray(eps)) {
          for (const ep of eps) {
            if (typeof ep?.stillUrl === 'string' && ep.stillUrl.startsWith('/media/')) {
              refs.add(normalizeRelPath(ep.stillUrl.replace(/^\/media\//, '')));
            }
          }
        }
      } catch {
        // ignore malformed json
      }
    }
  }

  const videoRows = db
    .prepare(`SELECT youtube_key FROM media_videos`)
    .all() as { youtube_key: string }[];
  for (const r of videoRows) {
    if (r.youtube_key) refs.add(normalizeRelPath(`yt/${r.youtube_key}.webp`));
  }

  return refs;
}

function scanCacheFiles(db: CineboxDb, mediaDir: string): {
  totalFiles: number;
  totalBytes: number;
  orphans: { fullPath: string; size: number }[];
} {
  const refs = getReferencedMediaPaths(db);
  let totalFiles = 0;
  let totalBytes = 0;
  const orphans: { fullPath: string; size: number }[] = [];

  for (const bucket of CACHE_BUCKETS) {
    const dir = path.join(mediaDir, bucket);
    if (!fs.existsSync(dir)) continue;
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const entry of entries) {
      if (!entry.isFile()) continue;
      const fullPath = path.join(dir, entry.name);
      let size = 0;
      try {
        size = fs.statSync(fullPath).size;
      } catch {
        continue;
      }
      totalFiles++;
      totalBytes += size;
      const rel = normalizeRelPath(`${bucket}/${entry.name}`);
      if (!refs.has(rel)) {
        orphans.push({ fullPath, size });
      }
    }
  }

  return { totalFiles, totalBytes, orphans };
}

export function getMediaCacheStats(db: CineboxDb, mediaDir: string): MediaCacheStats {
  const scan = scanCacheFiles(db, mediaDir);
  return {
    totalFiles: scan.totalFiles,
    totalBytes: scan.totalBytes,
    orphanFiles: scan.orphans.length,
    orphanBytes: scan.orphans.reduce((acc, o) => acc + o.size, 0),
  };
}

export function pruneOrphanMediaCache(
  db: CineboxDb,
  mediaDir: string
): { removedFiles: number; freedBytes: number } {
  const scan = scanCacheFiles(db, mediaDir);
  let removedFiles = 0;
  let freedBytes = 0;

  for (const o of scan.orphans) {
    try {
      fs.unlinkSync(o.fullPath);
      removedFiles++;
      freedBytes += o.size;
    } catch {
      // ignore missing/locked files
    }
  }

  return { removedFiles, freedBytes };
}

/**
 * Removes legacy low-res non-demo backdrop (<= 1280px) and poster (<= 500px) files
 * so pull-through cache re-fetches crisp HD versions on next view.
 */
export async function clearLowResMediaCache(
  mediaDir: string
): Promise<{ removedFiles: number; freedBytes: number }> {
  const targets: { bucket: 'backdrop' | 'poster'; maxWidth: number }[] = [
    { bucket: 'backdrop', maxWidth: 1280 },
    { bucket: 'poster', maxWidth: 500 },
  ];

  let removedFiles = 0;
  let freedBytes = 0;

  for (const t of targets) {
    const dir = path.join(mediaDir, t.bucket);
    if (!fs.existsSync(dir)) continue;
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const entry of entries) {
      if (!entry.isFile() || !entry.name.endsWith('.webp')) continue;
      if (entry.name.startsWith('demo_')) continue;
      const fullPath = path.join(dir, entry.name);
      try {
        // Read via Buffer so sharp/libvips does not keep the file handle locked on Windows
        const buf = fs.readFileSync(fullPath);
        const meta = await sharp(buf).metadata();
        if (meta.width && meta.width <= t.maxWidth) {
          fs.unlinkSync(fullPath);
          removedFiles++;
          freedBytes += buf.length;
        }
      } catch {
        // ignore unreadable/locked files
      }
    }
  }

  return { removedFiles, freedBytes };
}

/**
 * Evicts least-recently-used non-demo cached files when total cache exceeds maxMb.
 * Targets 85% of maxMb to avoid thrashing on every request.
 */
export function enforceMediaCacheCap(
  mediaDir: string,
  maxMb: number
): { removedFiles: number; freedBytes: number } {
  const maxBytes = Math.max(50, maxMb) * 1024 * 1024;
  const targetBytes = Math.floor(maxBytes * 0.85);
  const files: { fullPath: string; size: number; lastUsedMs: number; name: string }[] = [];
  let totalBytes = 0;

  for (const bucket of [...CACHE_BUCKETS, '_opt']) {
    const bucketFiles: { fullPath: string; size: number; lastUsedMs: number; name: string }[] = [];
    collectFilesRecursive(path.join(mediaDir, bucket), bucketFiles);
    for (const f of bucketFiles) {
      if (bucket !== '_opt' && f.name.startsWith('demo_')) continue;
      totalBytes += f.size;
      files.push(f);
    }
  }

  if (totalBytes <= maxBytes) {
    return { removedFiles: 0, freedBytes: 0 };
  }

  files.sort((a, b) => a.lastUsedMs - b.lastUsedMs);
  let removedFiles = 0;
  let freedBytes = 0;
  for (const f of files) {
    if (totalBytes <= targetBytes) break;
    try {
      fs.unlinkSync(f.fullPath);
      totalBytes -= f.size;
      removedFiles++;
      freedBytes += f.size;
    } catch {
      // ignore missing/locked files
    }
  }

  return { removedFiles, freedBytes };
}

/**
 * Deletes all non-demo cached media files across all buckets.
 * Database records remain intact and images re-download lazily on next view.
 */
export function clearAllMediaCache(mediaDir: string): { removedFiles: number; freedBytes: number } {
  let removedFiles = 0;
  let freedBytes = 0;

  for (const bucket of [...CACHE_BUCKETS, '_opt']) {
    const bucketFiles: { fullPath: string; size: number; lastUsedMs: number; name: string }[] = [];
    collectFilesRecursive(path.join(mediaDir, bucket), bucketFiles);
    for (const f of bucketFiles) {
      if (bucket !== '_opt' && f.name.startsWith('demo_')) continue;
      try {
        fs.unlinkSync(f.fullPath);
        removedFiles++;
        freedBytes += f.size;
      } catch {
        // ignore missing/locked files
      }
    }
  }

  return { removedFiles, freedBytes };
}
