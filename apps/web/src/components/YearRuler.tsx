import { useRef } from 'react';
import { YEAR_RULER_STOPS } from '@cinebox/shared';

interface YearRulerProps {
  value: string;
  onChange: (next: string) => void;
  lang: 'zh' | 'en';
  compact?: boolean;
}

/**
 * Magnetic horizontal year timeline ruler matching 02-pc-catalog-genre-year.jpg & 04-mobile-catalog-and-year-filter.jpg.
 * Supports clicking any tick, dragging/scrubbing across stops, and clicking the active stop to reset to 'all'.
 */
export function YearRuler({ value, onChange, lang, compact = false }: YearRulerProps) {
  const trackRef = useRef<HTMLDivElement | null>(null);
  const draggingRef = useRef(false);

  const activeIdx = Math.max(
    0,
    YEAR_RULER_STOPS.findIndex((s) => s.key === value)
  );

  const pickStopFromClientX = (clientX: number) => {
    const el = trackRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
    const idx = Math.round(ratio * (YEAR_RULER_STOPS.length - 1));
    const stop = YEAR_RULER_STOPS[idx];
    if (stop && stop.key !== value) onChange(stop.key);
  };

  return (
    <div className="w-full select-none">
      {/* Labels row */}
      <div className="relative mb-2 flex items-end justify-between px-1">
        {YEAR_RULER_STOPS.map((stop, idx) => {
          const isActive = idx === activeIdx;
          const showLabel = isActive || stop.major;
          return (
            <button
              key={stop.key}
              type="button"
              onClick={() => onChange(isActive && stop.key !== 'all' ? 'all' : stop.key)}
              className={`relative z-10 min-w-0 cursor-pointer whitespace-nowrap px-0.5 text-center transition-all tabular-nums ${
                isActive
                  ? 'text-xs font-semibold text-white'
                  : compact
                    ? showLabel && idx % 2 === 0
                      ? 'text-[10px] text-zinc-500 hover:text-zinc-300'
                      : 'text-[10px] text-transparent'
                    : showLabel
                      ? 'text-[11px] text-zinc-400 hover:text-white'
                      : 'text-[11px] text-transparent hover:text-zinc-400'
              }`}
            >
              {lang === 'zh' ? stop.labelZh : stop.labelEn}
            </button>
          );
        })}
      </div>

      {/* Tick track */}
      <div
        ref={trackRef}
        role="slider"
        aria-label={lang === 'zh' ? '发行年份时间轴' : 'Release year timeline'}
        aria-valuemin={0}
        aria-valuemax={YEAR_RULER_STOPS.length - 1}
        aria-valuenow={activeIdx}
        aria-valuetext={
          lang === 'zh' ? YEAR_RULER_STOPS[activeIdx].labelZh : YEAR_RULER_STOPS[activeIdx].labelEn
        }
        tabIndex={0}
        onKeyDown={(e) => {
          if (e.key === 'ArrowRight') {
            e.preventDefault();
            onChange(YEAR_RULER_STOPS[Math.min(YEAR_RULER_STOPS.length - 1, activeIdx + 1)].key);
          } else if (e.key === 'ArrowLeft') {
            e.preventDefault();
            onChange(YEAR_RULER_STOPS[Math.max(0, activeIdx - 1)].key);
          }
        }}
        onPointerDown={(e) => {
          draggingRef.current = true;
          e.currentTarget.setPointerCapture(e.pointerId);
          pickStopFromClientX(e.clientX);
        }}
        onPointerMove={(e) => {
          if (draggingRef.current) pickStopFromClientX(e.clientX);
        }}
        onPointerUp={() => {
          draggingRef.current = false;
        }}
        onPointerCancel={() => {
          draggingRef.current = false;
        }}
        className="relative flex h-8 cursor-ew-resize touch-none items-center justify-between px-2"
      >
        <div className="pointer-events-none absolute inset-x-2 top-1/2 h-px -translate-y-1/2 bg-white/15" />
        {YEAR_RULER_STOPS.map((stop, idx) => {
          const isActive = idx === activeIdx;
          return (
            <span
              key={stop.key}
              className="pointer-events-none relative flex h-full w-1 items-center justify-center"
            >
              <span
                className={`rounded-full transition-all duration-150 ${
                  isActive
                    ? 'h-6 w-1 bg-white shadow-[0_0_12px_rgba(255,255,255,0.8)]'
                    : stop.major
                      ? 'h-3.5 w-px bg-white/40'
                      : 'h-2 w-px bg-white/20'
                }`}
              />
            </span>
          );
        })}
      </div>
    </div>
  );
}
