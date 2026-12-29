import { memo } from 'react';
import { motion } from 'motion/react';
import { CINEMA_EASE } from '../../lib/motion';

const MAJOR_ANGLES = [0, 30, 60, 90, 120, 150, 180, 210, 240, 270, 300, 330];
const MINOR_ANGLES = [
  6, 12, 18, 24, 36, 42, 48, 54, 66, 72, 78, 84, 96, 102, 108, 114, 126, 132, 138, 144,
  156, 162, 168, 174, 186, 192, 198, 204, 216, 222, 228, 234, 246, 252, 258, 264, 276,
  282, 288, 294, 306, 312, 318, 324, 336, 342, 348, 354,
];

/**
 * Static memoized 60-tick Leica aperture dial ring base
 * from docs/design-specs/oscars/assets/leica-aperture-dial-ticks.svg.
 */
const LeicaTicksBase = memo(function LeicaTicksBase() {
  return (
    <g>
      <circle cx="80" cy="80" r="62" stroke="rgba(255,255,255,0.08)" strokeWidth="1" />
      <circle cx="80" cy="80" r="74" stroke="rgba(255,255,255,0.04)" strokeWidth="0.75" />
      <g stroke="rgba(212,180,117,0.38)" strokeWidth="1" strokeLinecap="round">
        {MAJOR_ANGLES.map((deg) => (
          <line key={deg} x1="80" y1="6" x2="80" y2="14" transform={`rotate(${deg} 80 80)`} />
        ))}
      </g>
      <g stroke="rgba(255,255,255,0.14)" strokeWidth="0.75" strokeLinecap="round">
        {MINOR_ANGLES.map((deg) => (
          <line key={deg} x1="80" y1="9" x2="80" y2="13" transform={`rotate(${deg} 80 80)`} />
        ))}
      </g>
    </g>
  );
});

interface ApertureDialProps {
  wins: number;
  nominations: number;
  size?: number;
  lang: 'zh' | 'en';
  compact?: boolean;
}

/**
 * Leica-inspired precision aperture dial (ref 06 · D) calibrated to Oscars champagne gold.
 * Uses dual-layer circle pathLength animation (halo + sharp hairline) — zero expensive SVG blur filters.
 */
export function ApertureDial({
  wins,
  nominations,
  size = 148,
  lang,
  compact = false,
}: ApertureDialProps) {
  const safeNoms = Math.max(0, nominations);
  const safeWins = Math.max(0, Math.min(wins, safeNoms || wins));
  const ratio = safeNoms > 0 ? Math.max(0, Math.min(1, safeWins / safeNoms)) : 0;
  const isLarge = size >= 148;
  const winStr = String(safeWins).padStart(2, '0');
  const nomStr = String(safeNoms).padStart(2, '0');

  return (
    <div
      className="relative flex shrink-0 items-center justify-center select-none"
      style={{ width: size, height: size }}
      aria-label={`${safeWins} wins out of ${safeNoms} nominations`}
    >
      <svg viewBox="0 0 160 160" fill="none" className="h-full w-full -rotate-90">
        <LeicaTicksBase />

        {ratio > 0 && (
          <>
            {/* Subtle wide champagne halo ring (no runtime SVG drop-shadow filter) */}
            <motion.circle
              cx="80"
              cy="80"
              r="62"
              stroke="rgba(212,180,117,0.22)"
              strokeWidth="6"
              strokeLinecap="round"
              initial={{ pathLength: 0 }}
              animate={{ pathLength: ratio }}
              transition={{ duration: 0.9, ease: CINEMA_EASE }}
            />
            {/* Sharp 1.8px architectural champagne gold arc */}
            <motion.circle
              cx="80"
              cy="80"
              r="62"
              stroke="var(--oscar-gold-bright)"
              strokeWidth="1.9"
              strokeLinecap="round"
              initial={{ pathLength: 0 }}
              animate={{ pathLength: ratio }}
              transition={{ duration: 0.9, ease: CINEMA_EASE }}
            />
          </>
        )}
      </svg>

      <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center">
        {compact ? (
          <div className="flex items-baseline gap-0.5 tabular-nums leading-none">
            <span className="text-[24px] font-light tracking-tight text-[var(--oscar-gold-bright)]">
              {winStr}
            </span>
            <span className="text-xs font-light text-zinc-400">
              /{nomStr}
            </span>
          </div>
        ) : (
          <>
            <div className="flex items-baseline gap-1 tabular-nums leading-none">
              <span
                className={`${isLarge ? 'text-[38px]' : 'text-[30px]'} font-extralight tracking-tight text-[var(--oscar-gold-bright)]`}
              >
                {winStr}
              </span>
              <span className={`${isLarge ? 'text-xl' : 'text-base'} font-extralight text-zinc-500`}>
                /
              </span>
              <span className={`${isLarge ? 'text-xl' : 'text-base'} font-extralight text-zinc-300`}>
                {nomStr}
              </span>
            </div>
            <span
              className={`mt-2 ${isLarge ? 'text-xs' : 'text-[11px]'} font-normal uppercase tracking-[0.2em] text-zinc-300/90`}
            >
              {lang === 'zh' ? '获奖 · 提名' : 'HONORS'}
            </span>
          </>
        )}
      </div>
    </div>
  );
}
