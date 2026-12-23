import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';
import { encode as encodeBlurhash } from 'blurhash';
import { fetchExternal } from './http.js';

export type MediaBucket = 'backdrop' | 'poster' | 'profile' | 'still';

const BUCKET_SPEC: Record<MediaBucket, { tmdbSize: string; width: number; quality: number }> = {
  backdrop: { tmdbSize: 'w1280', width: 1280, quality: 82 },
  poster: { tmdbSize: 'w500', width: 500, quality: 82 },
  profile: { tmdbSize: 'w185', width: 185, quality: 80 },
  still: { tmdbSize: 'w500', width: 500, quality: 80 },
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

export function getExpectedRelativePath(remotePath: string, bucket: MediaBucket): string {
  return `${bucket}/${safeFileNameFromRemote(remotePath)}`;
}

export async function cacheRemoteImage(
  mediaDir: string,
  remotePath: string,
  bucket: MediaBucket,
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
    const res = await fetchExternal(url, { proxyUrl, timeoutMs: 25000 });
    if (!res.ok) return null;
    const raw = Buffer.from(await res.arrayBuffer());
    const webp = await sharp(raw)
      .resize({ width: spec.width, withoutEnlargement: true })
      .webp({ quality: spec.quality })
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
