import { useState } from 'react';
import { createPortal } from 'react-dom';
import type { AwardBody, AwardFilmQueueItem } from '@cinebox/shared';

interface PrecisionLightSlitsProps {
  slits: AwardFilmQueueItem['slits'];
  lang: 'zh' | 'en';
  awardBody?: AwardBody;
  interactive?: boolean;
  maxVisible?: number;
}

interface HoverTip {
  label: string;
  sub: string;
  isWinner: boolean;
  x: number;
  y: number;
}

/**
 * Swiss-watch 1px precision light slits (ref 06 · B).
 * Winners are always ordered left-first (14px tall, #E8CF9C champagne shimmer),
 * nominees follow (8px tall, subtle hairline). Each slit wraps an 8px transparent hit area
 * and renders its tooltip via Portal so overflow-hidden containers never clip it.
 */
export function PrecisionLightSlits({
  slits,
  lang,
  awardBody = 'oscars',
  interactive = true,
  maxVisible = 14,
}: PrecisionLightSlitsProps) {
  const [tip, setTip] = useState<HoverTip | null>(null);
  const shown = slits.slice(0, maxVisible);
  const overflow = slits.length - shown.length;

  return (
    <div
      className="flex items-center"
      onMouseLeave={() => setTip(null)}
    >
      {shown.map((slit, idx) => {
        const showTip = (el: HTMLElement) => {
          if (!interactive) return;
          const rect = el.getBoundingClientRect();
          setTip({
            label: `${lang === 'zh' ? slit.categoryNameZh : slit.categoryNameEn} · ${slit.isWinner ? 'WON' : 'NOM'}`,
            sub: lang === 'zh' ? slit.categoryNameEn : slit.recipientName || '',
            isWinner: slit.isWinner,
            x: rect.left + rect.width / 2,
            y: rect.top - 8,
          });
        };

        return (
          <span
            key={`${slit.categoryKey}-${idx}`}
            onMouseEnter={interactive ? (e) => showTip(e.currentTarget) : undefined}
            onFocus={interactive ? (e) => showTip(e.currentTarget) : undefined}
            onBlur={interactive ? () => setTip(null) : undefined}
            className={`group/slit flex h-5 items-center justify-center ${
              interactive ? 'w-[9px] cursor-crosshair' : 'w-[5px]'
            }`}
          >
            <span
              className={`block w-[1.25px] rounded-full transition-all duration-150 ${
                slit.isWinner
                  ? 'h-[14px] bg-[var(--award-accent-bright)] shadow-[0_0_6px_var(--award-accent-shadow)] group-hover/slit:h-[17px]'
                  : 'h-[8px] bg-white/[0.2] group-hover/slit:h-[12px] group-hover/slit:bg-white/55'
              }`}
            />
          </span>
        );
      })}
      {overflow > 0 && (
        <span className="ml-1 text-[10px] tabular-nums text-zinc-500">+{overflow}</span>
      )}

      {interactive &&
        tip &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            data-award-theme={awardBody}
            style={{
              left: Math.max(90, Math.min(window.innerWidth - 90, tip.x)),
              top: tip.y,
            }}
            className="pointer-events-none fixed z-[160] -translate-x-1/2 -translate-y-full rounded-lg border border-white/12 bg-[#141720]/96 px-2.5 py-1.5 text-center shadow-[0_12px_32px_rgba(0,0,0,0.8)] backdrop-blur-md"
          >
            <div
              className={`whitespace-nowrap text-[11px] font-medium ${
                tip.isWinner ? 'text-[var(--award-accent-bright)]' : 'text-zinc-200'
              }`}
            >
              {tip.label}
            </div>
            {tip.sub && (
              <div className="mt-0.5 whitespace-nowrap text-[9px] tracking-[0.06em] text-zinc-400">
                {tip.sub}
              </div>
            )}
          </div>,
          document.body
        )}
    </div>
  );
}
