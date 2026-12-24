import { useEffect, useRef, useState } from 'react';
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
  fallbackText?: string;
}

const HASH_W = 32;
const HASH_H = 24;

/**
 * Cinematic image component with BlurHash canvas / dominant-color shimmer placeholder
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
  fallbackText,
}: CinemaImageProps) {
  const [loadedSrc, setLoadedSrc] = useState<string | null>(null);
  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  const imgRef = useRef<HTMLImageElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  const isLoaded = Boolean(src) && loadedSrc === src;
  const isFailed = Boolean(src) && failedSrc === src;

  // Immediately recognize browser-cached images to avoid stuck placeholders
  useEffect(() => {
    const img = imgRef.current;
    if (src && img && img.complete && img.naturalWidth > 0) {
      setLoadedSrc(src);
    }
  }, [src]);

  // Paint BlurHash onto a tiny canvas once per blurhash
  useEffect(() => {
    if (!blurhash || !canvasRef.current) return;
    try {
      const pixels = decodeBlurhash(blurhash, HASH_W, HASH_H);
      const ctx = canvasRef.current.getContext('2d');
      if (!ctx) return;
      const imageData = ctx.createImageData(HASH_W, HASH_H);
      imageData.data.set(pixels);
      ctx.putImageData(imageData, 0, 0);
    } catch {
      // Ignore malformed blurhash strings
    }
  }, [blurhash]);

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
      {/* Persistent placeholder layer that crossfades smoothly out when the real image is ready */}
      <div
        aria-hidden="true"
        className={`pointer-events-none absolute inset-0 transition-opacity duration-500 ease-out ${
          isLoaded ? 'opacity-0' : 'opacity-100'
        } ${blurhash || kenBurns ? '' : 'cinema-img-pulse'}`}
      >
        {blurhash && (
          <canvas
            ref={canvasRef}
            width={HASH_W}
            height={HASH_H}
            className="h-full w-full scale-110 object-cover opacity-90 blur-sm"
          />
        )}
      </div>

      {/* Optional text fallback when image missing or failed */}
      {(!src || isFailed) && fallbackText && (
        <div className="absolute inset-0 flex items-center justify-center px-3 text-center text-xs text-zinc-400">
          {fallbackText}
        </div>
      )}

      {/* Actual image fades and settles smoothly only after decoding completes */}
      {src && !isFailed && (
        <img
          ref={imgRef}
          src={src}
          alt={alt}
          loading={priority ? 'eager' : 'lazy'}
          decoding="async"
          fetchPriority={priority ? 'high' : 'auto'}
          onLoad={() => setLoadedSrc(src)}
          onError={() => setFailedSrc(src)}
          className={`h-full w-full transition-[opacity,transform,scale] ${settleTiming} ${
            isLoaded ? 'scale-100 opacity-100' : `${hiddenScale} opacity-0`
          } ${imgClassName}`}
        />
      )}
    </div>
  );
}
