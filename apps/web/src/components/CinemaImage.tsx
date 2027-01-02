import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { decode as decodeBlurhash } from 'blurhash';

interface CinemaImageProps {
  src: string | null | undefined;
  alt: string;
  blurhash?: string | null;
  dominantColor?: string | null;
  className?: string;
  imgClassName?: string;
  priority?: boolean;
  kenBurns?: boolean;
  keepPreviousImage?: boolean;
  fallbackText?: string;
}

const HASH_W = 20;
const HASH_H = 15;
const MAX_LOADED_CACHE = 1000;
const MAX_BLURHASH_CACHE = 300;

const loadedSrcCache = new Set<string>();
const blurhashPixelsCache = new Map<string, Uint8ClampedArray>();

function rememberLoadedSrc(url: string) {
  if (loadedSrcCache.has(url)) return;
  if (loadedSrcCache.size >= MAX_LOADED_CACHE) {
    const oldest = loadedSrcCache.values().next().value;
    if (oldest !== undefined) loadedSrcCache.delete(oldest);
  }
  loadedSrcCache.add(url);
}

function getBlurhashPixels(hash: string): Uint8ClampedArray | null {
  const hit = blurhashPixelsCache.get(hash);
  if (hit) return hit;
  try {
    const pixels = decodeBlurhash(hash, HASH_W, HASH_H);
    if (blurhashPixelsCache.size >= MAX_BLURHASH_CACHE) {
      const oldest = blurhashPixelsCache.keys().next().value;
      if (oldest !== undefined) blurhashPixelsCache.delete(oldest);
    }
    blurhashPixelsCache.set(hash, pixels);
    return pixels;
  } catch {
    return null;
  }
}

/**
 * Cinematic image component with bounded BlurHash canvas / dominant-color shimmer placeholder
 * and smooth crossfade + optional Ken Burns settle strictly after onLoad.
 */
export function CinemaImage({
  src,
  alt,
  blurhash,
  dominantColor,
  className = '',
  imgClassName = 'object-cover',
  priority = false,
  kenBurns = false,
  keepPreviousImage = false,
  fallbackText,
}: CinemaImageProps) {
  const [loadedSrc, setLoadedSrc] = useState<string | null>(() =>
    src && loadedSrcCache.has(src) ? src : null
  );
  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  const [prevSrc, setPrevSrc] = useState<string | null>(() =>
    keepPreviousImage && src && loadedSrcCache.has(src) ? src : null
  );
  const imgRef = useRef<HTMLImageElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  const isLoaded = Boolean(src && (loadedSrc === src || loadedSrcCache.has(src)));
  const isFailed = Boolean(src) && failedSrc === src;
  const showPrevFrame = Boolean(keepPreviousImage && prevSrc && prevSrc !== src);
  const shouldShowCanvas = !isLoaded && !showPrevFrame && Boolean(blurhash);

  // Immediately recognize browser-cached images before paint to avoid stuck placeholders/animations
  useLayoutEffect(() => {
    if (!src) return;
    if (loadedSrcCache.has(src)) {
      if (loadedSrc !== src) setLoadedSrc(src);
      if (keepPreviousImage && prevSrc !== src) {
        setPrevSrc(src);
      }
      return;
    }
    const img = imgRef.current;
    if (img && img.complete && img.naturalWidth > 0) {
      rememberLoadedSrc(src);
      setLoadedSrc(src);
      if (keepPreviousImage && !prevSrc) {
        setPrevSrc(src);
      }
    }
  }, [src, loadedSrc, keepPreviousImage, prevSrc]);

  // Retire the held previous frame only after the new frame completes its crossfade
  useEffect(() => {
    if (!keepPreviousImage || !isLoaded || !src || prevSrc === src) return;
    const ms = kenBurns ? 740 : 540;
    const timer = window.setTimeout(() => setPrevSrc(src), ms);
    return () => window.clearTimeout(timer);
  }, [keepPreviousImage, isLoaded, src, prevSrc, kenBurns]);

  // Paint BlurHash onto a tiny canvas only while the image has not finished loading
  useEffect(() => {
    if (!shouldShowCanvas || !blurhash || !canvasRef.current) return;
    const pixels = getBlurhashPixels(blurhash);
    if (!pixels) return;
    const ctx = canvasRef.current.getContext('2d');
    if (!ctx) return;
    const imageData = ctx.createImageData(HASH_W, HASH_H);
    imageData.data.set(pixels);
    ctx.putImageData(imageData, 0, 0);
  }, [blurhash, shouldShowCanvas]);

  // In Tailwind v4 `.relative` can be emitted after `.absolute`, so never inject `relative`
  // when the caller already positioned the container as `absolute` or `fixed`.
  const hasExplicitPosition = /\b(absolute|fixed)\b/.test(className);
  const positionClass = hasExplicitPosition ? '' : 'relative';

  const bgStyle = dominantColor
    ? {
        background: `linear-gradient(145deg, ${dominantColor}66 0%, #13161E 55%, #0D0F15 100%)`,
      }
    : {
        background: 'linear-gradient(145deg, #181C26 0%, #13161E 55%, #0D0F15 100%)',
      };

  const settleTiming = kenBurns
    ? 'duration-700 ease-[cubic-bezier(0.22,1,0.36,1)]'
    : 'duration-500 ease-[cubic-bezier(0.22,1,0.36,1)]';
  const hiddenScale = kenBurns ? 'scale-[1.06]' : 'scale-[1.03]';

  return (
    <div className={`${positionClass} overflow-hidden ${className}`} style={bgStyle}>
      {/* Lightweight placeholder layer; suppressed while holding a previous decoded frame */}
      {!isLoaded && !showPrevFrame && (
        <div
          aria-hidden="true"
          className={`pointer-events-none absolute inset-0 ${
            blurhash || kenBurns ? '' : 'cinema-img-pulse'
          }`}
        >
          {shouldShowCanvas && (
            <canvas
              ref={canvasRef}
              width={HASH_W}
              height={HASH_H}
              className="h-full w-full scale-110 object-cover opacity-90 blur-sm"
            />
          )}
        </div>
      )}

      {/* Optional retained previous frame prevents black/blank flashes during src swaps */}
      {showPrevFrame && prevSrc && (
        <img
          src={prevSrc}
          alt=""
          aria-hidden="true"
          decoding="async"
          className={`pointer-events-none absolute inset-0 h-full w-full scale-100 opacity-100 ${imgClassName}`}
        />
      )}

      {/* Optional text fallback when image missing or failed */}
      {(!src || isFailed) && !showPrevFrame && fallbackText && (
        <div className="absolute inset-0 flex items-center justify-center px-3 text-center text-xs text-zinc-400">
          {fallbackText}
        </div>
      )}

      {/* Actual image keeps GPU transition active so fade-in and Ken Burns settle smoothly after onLoad */}
      {src && !isFailed && (
        <img
          ref={imgRef}
          src={src}
          alt={alt}
          loading={priority ? 'eager' : 'lazy'}
          decoding="async"
          fetchPriority={priority ? 'high' : 'auto'}
          onLoad={() => {
            rememberLoadedSrc(src);
            setLoadedSrc(src);
            if (keepPreviousImage && !prevSrc) {
              setPrevSrc(src);
            }
          }}
          onError={() => setFailedSrc(src)}
          className={`${showPrevFrame ? 'relative ' : ''}h-full w-full transition-[opacity,transform,scale] ${settleTiming} ${
            isLoaded ? 'scale-100 opacity-100' : `${hiddenScale} opacity-0`
          } ${imgClassName}`}
        />
      )}
    </div>
  );
}
