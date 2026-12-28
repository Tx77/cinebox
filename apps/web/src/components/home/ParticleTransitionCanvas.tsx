import { useEffect, useRef } from 'react';
import { clampAmbientColor } from '../../lib/color';

export interface ParticleTransitionCanvasProps {
  fromImg: HTMLImageElement;
  toImg: HTMLImageElement;
  accentColor?: string | null;
  durationMs?: number;
  onProgress?: (t: number) => void;
  onComplete: () => void;
  onError?: () => void;
}

const imageCache = new Map<string, Promise<HTMLImageElement | null>>();

/**
 * Load and cache an HTMLImageElement ready for Canvas pixel sampling.
 * Same-origin `/media/*` requests skip crossOrigin; external origins request anonymous CORS.
 */
export function loadImageForCanvas(src: string | null | undefined): Promise<HTMLImageElement | null> {
  if (!src) return Promise.resolve(null);
  const existing = imageCache.get(src);
  if (existing) return existing;

  const promise = new Promise<HTMLImageElement | null>((resolve) => {
    const img = new Image();
    img.decoding = 'async';

    try {
      const url = new URL(src, window.location.href);
      if (url.origin !== window.location.origin) {
        img.crossOrigin = 'anonymous';
      }
    } catch {
      // Relative path: same origin
    }

    img.onload = () => {
      if (img.naturalWidth > 0 && img.naturalHeight > 0) {
        resolve(img);
      } else {
        imageCache.delete(src);
        resolve(null);
      }
    };
    img.onerror = () => {
      imageCache.delete(src);
      resolve(null);
    };
    img.src = src;
  });

  imageCache.set(src, promise);
  return promise;
}

function drawCoverSample(
  ctx: CanvasRenderingContext2D,
  img: HTMLImageElement,
  targetW: number,
  targetH: number,
  containerAspect: number
): void {
  const natW = img.naturalWidth || targetW;
  const natH = img.naturalHeight || targetH;
  const imgAspect = natW / natH;

  let sx = 0;
  let sy = 0;
  let sw = natW;
  let sh = natH;

  if (imgAspect > containerAspect) {
    sw = natH * containerAspect;
    sx = (natW - sw) * 0.5;
  } else if (imgAspect < containerAspect) {
    sh = natW / containerAspect;
    sy = (natH - sh) * 0.5;
  }

  ctx.clearRect(0, 0, targetW, targetH);
  ctx.drawImage(img, sx, sy, sw, sh, 0, 0, targetW, targetH);
}

function hash01(seed: number): number {
  const x = Math.sin(seed * 127.1 + 311.7) * 43758.5453123;
  return x - Math.floor(x);
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

export function ParticleTransitionCanvas({
  fromImg,
  toImg,
  accentColor,
  durationMs = 1100,
  onProgress,
  onComplete,
  onError,
}: ParticleTransitionCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const onProgressRef = useRef(onProgress);
  const onCompleteRef = useRef(onComplete);
  const onErrorRef = useRef(onError);

  onProgressRef.current = onProgress;
  onCompleteRef.current = onComplete;
  onErrorRef.current = onError;

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const parent = canvas.parentElement;
    if (!parent) {
      onCompleteRef.current();
      return;
    }

    const rect = parent.getBoundingClientRect();
    const width = Math.round(rect.width);
    const height = Math.round(rect.height);
    if (width <= 0 || height <= 0) {
      onCompleteRef.current();
      return;
    }

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.round(width * dpr);
    canvas.height = Math.round(height * dpr);
    canvas.style.opacity = '1';

    const ctx = canvas.getContext('2d');
    if (!ctx) {
      onErrorRef.current?.();
      onCompleteRef.current();
      return;
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const cols = width >= 768 ? 76 : 48;
    const rows = width >= 768 ? 42 : 27;
    const count = cols * rows;
    const containerAspect = width / height;

    let fromData: Uint8ClampedArray;
    let toData: Uint8ClampedArray;
    try {
      const sampleCanvas = document.createElement('canvas');
      sampleCanvas.width = cols;
      sampleCanvas.height = rows;
      const sctx = sampleCanvas.getContext('2d', { willReadFrequently: true });
      if (!sctx) {
        onErrorRef.current?.();
        onCompleteRef.current();
        return;
      }

      drawCoverSample(sctx, fromImg, cols, rows, containerAspect);
      fromData = sctx.getImageData(0, 0, cols, rows).data;

      drawCoverSample(sctx, toImg, cols, rows, containerAspect);
      toData = sctx.getImageData(0, 0, cols, rows).data;
    } catch {
      onErrorRef.current?.();
      onCompleteRef.current();
      return;
    }

    // Pre-allocate TypedArrays for zero-GC 60fps animation
    const sx = new Float32Array(count);
    const sy = new Float32Array(count);
    const dx = new Float32Array(count);
    const dy = new Float32Array(count);
    const delay = new Float32Array(count);
    const depth = new Float32Array(count);
    const isEmber = new Uint8Array(count);

    const r1 = new Uint8Array(count);
    const g1 = new Uint8Array(count);
    const b1 = new Uint8Array(count);
    const r2 = new Uint8Array(count);
    const g2 = new Uint8Array(count);
    const b2 = new Uint8Array(count);

    const cellW = width / cols;
    const cellH = height / rows;
    const minDim = Math.min(width, height);
    const maxDelay = 0.28;
    const assembleEnd = 0.84;
    const activeSpan = assembleEnd - maxDelay;

    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const i = r * cols + c;
        const pIdx = i * 4;
        const u = (c + 0.5) / cols;
        const v = (r + 0.5) / rows;

        sx[i] = u * width;
        sy[i] = v * height;

        const cr1 = fromData[pIdx];
        const cg1 = fromData[pIdx + 1];
        const cb1 = fromData[pIdx + 2];
        const cr2 = toData[pIdx];
        const cg2 = toData[pIdx + 1];
        const cb2 = toData[pIdx + 2];

        r1[i] = cr1;
        g1[i] = cg1;
        b1[i] = cb1;
        r2[i] = cr2;
        g2[i] = cg2;
        b2[i] = cb2;

        const rand1 = hash01(i * 1.37 + 0.13);
        const rand2 = hash01(i * 2.91 + 7.77);
        const rand3 = hash01(i * 4.19 + 19.3);
        const d = 0.25 + rand3 * 0.75;
        depth[i] = d;

        const rawDelay = u * 0.16 + (1 - Math.abs(v - 0.5) * 2) * 0.04 + rand1 * 0.08;
        delay[i] = Math.min(maxDelay, rawDelay);

        // Radial swirl vortex vector + organic turbulence
        const rx = u - 0.5;
        const ry = v - 0.5;
        const radius = Math.hypot(rx, ry) + 0.001;
        const angle = 1.25 * (0.45 + radius);
        const cosA = Math.cos(angle);
        const sinA = Math.sin(angle);
        const vx = (rx * cosA - ry * sinA) / radius;
        const vy = (rx * sinA + ry * cosA) / radius;

        const amp = minDim * (0.18 + 0.28 * d);
        dx[i] = (vx * 0.68 + (rand1 - 0.5) * 1.15) * amp;
        dy[i] = (vy * 0.68 + (rand2 - 0.5) * 1.15) * amp;

        // Tag ~5% of brighter particles as luminous embers with soft bokeh halo
        const luma = 0.299 * Math.max(cr1, cr2) + 0.587 * Math.max(cg1, cg2) + 0.114 * Math.max(cb1, cb2);
        if (luma > 105 && rand2 > 0.91) {
          isEmber[i] = 1;
        }
      }
    }

    const glowBase = clampAmbientColor(accentColor ?? null, 0.22);
    const dotSize = width >= 768 ? 2.6 : 2.2;
    let rafId = 0;
    let cancelled = false;
    let drawnSettledFrame = false;
    const startTime = performance.now();

    const frame = (now: number) => {
      if (cancelled) return;
      const elapsed = now - startTime;
      const t = Math.min(1, elapsed / durationMs);

      onProgressRef.current?.(t);

      // Once all particles finish landing at t >= assembleEnd, draw one final crisp settled frame
      // and only animate canvas opacity to 0 so the sharp HD image underneath takes over seamlessly.
      if (t < assembleEnd || !drawnSettledFrame) {
        if (t >= assembleEnd) {
          drawnSettledFrame = true;
        }

        // Clear to cinema dark base
        ctx.globalAlpha = 1;
        ctx.fillStyle = '#0B0C10';
        ctx.fillRect(0, 0, width, height);

        // Subtle mid-flight ambient radial glow tied to target film's dominant color
        const midEnv = t < assembleEnd ? Math.sin(Math.PI * (t / assembleEnd)) : 0;
        if (midEnv > 0.02) {
          const grad = ctx.createRadialGradient(
            width * 0.5,
            height * 0.48,
            minDim * 0.05,
            width * 0.5,
            height * 0.48,
            Math.max(width, height) * 0.62
          );
          ctx.globalAlpha = midEnv;
          grad.addColorStop(0, glowBase);
          grad.addColorStop(1, 'rgba(11, 12, 16, 0)');
          ctx.fillStyle = grad;
          ctx.fillRect(0, 0, width, height);
        }

        for (let i = 0; i < count; i++) {
          const rawP = (t - delay[i]) / activeSpan;
          const p = rawP <= 0 ? 0 : rawP >= 1 ? 1 : rawP;
          const pe = p < 0.5 ? 2 * p * p : 1 - Math.pow(-2 * p + 2, 2) * 0.5;
          const burst = Math.pow(Math.sin(Math.PI * pe), 1.12);

          const x = sx[i] + dx[i] * burst;
          const y = sy[i] + dy[i] * burst;

          const cm = smoothstep(0.26, 0.74, pe);
          const rr = Math.min(255, Math.round(r1[i] + (r2[i] - r1[i]) * cm + burst * 42));
          const gg = Math.min(255, Math.round(g1[i] + (g2[i] - g1[i]) * cm + burst * 36));
          const bb = Math.min(255, Math.round(b1[i] + (b2[i] - b1[i]) * cm + burst * 32));

          const targetW = dotSize + depth[i] * 1.6;
          const pw = cellW + 0.8 + (targetW - (cellW + 0.8)) * burst;
          const ph = cellH + 0.8 + (targetW - (cellH + 0.8)) * burst;

          const alpha = 1 - burst * (0.35 - 0.35 * depth[i]);
          ctx.globalAlpha = alpha;
          ctx.fillStyle = `rgb(${rr},${gg},${bb})`;
          ctx.fillRect(x - pw * 0.5, y - ph * 0.5, pw, ph);

          if (isEmber[i] && burst > 0.25) {
            ctx.globalAlpha = burst * 0.32 * depth[i];
            ctx.beginPath();
            ctx.arc(x, y, targetW * 1.9, 0, Math.PI * 2);
            ctx.fill();
          }
        }

        ctx.globalAlpha = 1;
      }

      if (t > assembleEnd) {
        const fadeT = Math.max(0, Math.min(1, (t - assembleEnd) / (1 - assembleEnd)));
        const easedFade = fadeT * fadeT * (3 - 2 * fadeT);
        canvas.style.opacity = String(Math.max(0, 1 - easedFade));
      } else {
        canvas.style.opacity = '1';
      }

      if (t >= 1) {
        onCompleteRef.current();
        return;
      }

      rafId = requestAnimationFrame(frame);
    };

    rafId = requestAnimationFrame(frame);

    return () => {
      cancelled = true;
      cancelAnimationFrame(rafId);
    };
  }, [fromImg, toImg, accentColor, durationMs]);

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 z-[1] h-full w-full"
    />
  );
}
