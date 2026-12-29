import { memo } from 'react';
import type { RatingsBundle } from '@cinebox/shared';

export interface CriticsVsAudienceResult {
  /** Normalized 0..100 critics score (MC first, RT fallback) */
  criticsScore: number | null;
  criticsSource: 'Metacritic' | 'Rotten Tomatoes' | null;
  /** Raw values for detail sub-captions */
  mc: number | null;
  rt: number | null;
  /** Normalized 0..100 audience score (avg of IMDb*10, Douban*10, RT Audience, Letterboxd*20) */
  audienceScore: number | null;
  /** Audience display on 10-point scale (e.g. 7.9) */
  audienceDisplay10: string | null;
  audienceSources: string[];
  imdb: number | null;
  douban: number | null;
  rtAudience: number | null;
  letterboxd: number | null;
  /** Signed delta: critics - audience (0..100 scale) */
  delta: number | null;
  verdictZh: string | null;
  verdictEn: string | null;
}

/**
 * Strictly honest critics vs. audience score calculator.
 * Never fabricates missing scores: returns null for any missing axis.
 */
export function computeCriticsAndAudience(
  ratings: RatingsBundle | null | undefined
): CriticsVsAudienceResult {
  if (!ratings) {
    return {
      criticsScore: null,
      criticsSource: null,
      mc: null,
      rt: null,
      audienceScore: null,
      audienceDisplay10: null,
      audienceSources: [],
      imdb: null,
      douban: null,
      rtAudience: null,
      letterboxd: null,
      delta: null,
      verdictZh: null,
      verdictEn: null,
    };
  }

  const mc = ratings.mc != null && ratings.mc > 0 ? Math.min(100, Math.round(ratings.mc)) : null;
  const rt = ratings.rt != null && ratings.rt > 0 ? Math.min(100, Math.round(ratings.rt)) : null;

  let criticsScore: number | null = null;
  let criticsSource: 'Metacritic' | 'Rotten Tomatoes' | null = null;
  if (mc != null) {
    criticsScore = mc;
    criticsSource = 'Metacritic';
  } else if (rt != null) {
    criticsScore = rt;
    criticsSource = 'Rotten Tomatoes';
  }

  const imdb = ratings.imdb != null && ratings.imdb > 0 ? Number(ratings.imdb.toFixed(1)) : null;
  const douban = ratings.douban != null && ratings.douban > 0 ? Number(ratings.douban.toFixed(1)) : null;
  const rtAudience =
    ratings.rtAudience != null && ratings.rtAudience > 0 ? Math.min(100, Math.round(ratings.rtAudience)) : null;
  const letterboxd =
    ratings.letterboxd != null && ratings.letterboxd > 0 ? Number(ratings.letterboxd.toFixed(2)) : null;

  const audVals: number[] = [];
  const audienceSources: string[] = [];
  if (imdb != null) {
    audVals.push(imdb * 10);
    audienceSources.push('IMDb');
  }
  if (douban != null) {
    audVals.push(douban * 10);
    audienceSources.push('豆瓣');
  }
  if (rtAudience != null) {
    audVals.push(rtAudience);
    audienceSources.push('RT 观众');
  }
  if (letterboxd != null) {
    audVals.push(letterboxd * 20);
    audienceSources.push('Letterboxd');
  }

  const audienceScore =
    audVals.length > 0
      ? Math.min(100, Math.round(audVals.reduce((a, b) => a + b, 0) / audVals.length))
      : null;
  const audienceDisplay10 = audienceScore != null ? (audienceScore / 10).toFixed(1) : null;

  let delta: number | null = null;
  let verdictZh: string | null = null;
  let verdictEn: string | null = null;
  if (criticsScore != null && audienceScore != null) {
    delta = criticsScore - audienceScore;
    if (delta >= 9) {
      verdictZh = '媒体偏爱';
      verdictEn = 'Critics Lean';
    } else if (delta <= -9) {
      verdictZh = '观众偏爱';
      verdictEn = 'Crowd Favorite';
    } else {
      verdictZh = '口碑一致';
      verdictEn = 'Broad Acclaim';
    }
  }

  return {
    criticsScore,
    criticsSource,
    mc,
    rt,
    audienceScore,
    audienceDisplay10,
    audienceSources,
    imdb,
    douban,
    rtAudience,
    letterboxd,
    delta,
    verdictZh,
    verdictEn,
  };
}

const MAJOR_X = [0.5, 40, 80, 120, 160, 200, 240, 280, 320, 360, 399.5];
const MINOR_X = [
  10, 20, 30, 50, 60, 70, 90, 100, 110, 130, 140, 150, 170, 180, 190, 210, 220, 230, 250, 260,
  270, 290, 300, 310, 330, 340, 350, 370, 380, 390,
];

/**
 * Precision 0-100 Leica-style single-axis focus ruler base
 * from docs/design-specs/oscars/assets/focus-scale-ruler-ticks.svg.
 */
const FocusRulerTicksSvg = memo(function FocusRulerTicksSvg() {
  return (
    <svg viewBox="0 0 400 28" fill="none" className="h-7 w-full" preserveAspectRatio="none">
      <line x1="0" y1="14" x2="400" y2="14" stroke="rgba(255,255,255,0.12)" strokeWidth="1" />
      <g stroke="var(--award-accent-tick)" strokeWidth="1">
        {MAJOR_X.map((x) => (
          <line
            key={x}
            x1={x}
            y1={x === 0.5 || x === 200 || x === 399.5 ? 6 : 8}
            x2={x}
            y2={x === 0.5 || x === 200 || x === 399.5 ? 22 : 20}
          />
        ))}
      </g>
      <g stroke="rgba(255,255,255,0.14)" strokeWidth="0.75">
        {MINOR_X.map((x) => (
          <line
            key={x}
            x1={x}
            y1={x % 20 === 0 ? 10 : 11}
            x2={x}
            y2={x % 20 === 0 ? 18 : 17}
          />
        ))}
      </g>
    </svg>
  );
});

function clampLabelPct(val: number): number {
  return Math.max(8, Math.min(92, val));
}

/**
 * Single-axis precision focus scale (ref 07 · 1).
 * Strictly honest: renders only markers with real scores; moves delta label outside axis when |Δ| < 12;
 * clamps marker labels within [8%, 92%] to avoid edge clipping.
 */
export function PrecisionFocusScale({
  ratings,
  lang,
  variant = 'card',
}: {
  ratings: RatingsBundle | null | undefined;
  lang: 'zh' | 'en';
  variant?: 'card' | 'editorial';
}) {
  const wrapperClass =
    variant === 'editorial'
      ? 'border-y border-white/[0.08] py-5'
      : 'rounded-2xl border border-white/[0.07] bg-white/[0.02] px-5 py-4';
  const data = computeCriticsAndAudience(ratings);
  const tmdbVal = ratings?.tmdb != null && ratings.tmdb > 0 ? ratings.tmdb.toFixed(1) : null;
  if (data.criticsScore == null && data.audienceScore == null) {
    return (
      <div className={wrapperClass}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-xs xl:text-[13px] font-medium uppercase tracking-[0.12em] text-zinc-300">
            {lang === 'zh' ? '媒体评分 vs 观众评分' : 'Critics vs Audience'}
          </span>
          {tmdbVal && (
            <span className="rounded-full border border-white/12 bg-white/[0.04] px-3 py-0.5 text-xs xl:text-[13px] tabular-nums text-zinc-200">
              TMDB <strong className="font-semibold text-[var(--award-accent-bright)]">{tmdbVal}</strong>
            </span>
          )}
        </div>
        <p className="mt-2 text-xs xl:text-[13px] text-zinc-400">
          {lang === 'zh'
            ? '暂未同步 Metacritic / Rotten Tomatoes / IMDb 评分。'
            : 'Metacritic, Rotten Tomatoes & IMDb scores not yet synced.'}
        </p>
      </div>
    );
  }

  const tightDelta = data.delta != null && Math.abs(data.delta) < 12;
  const spanMin =
    data.criticsScore != null && data.audienceScore != null
      ? Math.min(data.criticsScore, data.audienceScore)
      : null;
  const spanMax =
    data.criticsScore != null && data.audienceScore != null
      ? Math.max(data.criticsScore, data.audienceScore)
      : null;
  const spanMid = spanMin != null && spanMax != null ? (spanMin + spanMax) / 2 : 50;

  return (
    <div className={wrapperClass}>
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className="text-xs xl:text-[13px] font-medium tracking-[0.12em] text-zinc-300 uppercase">
            {lang === 'zh' ? '媒体评分 vs 观众评分' : 'Critics vs Audience'}
          </span>
          {data.verdictZh && (
            <span className="rounded-full border border-white/10 bg-white/[0.04] px-2.5 py-0.5 text-[11px] text-zinc-300">
              {lang === 'zh' ? data.verdictZh : data.verdictEn}
            </span>
          )}
        </div>

        {tightDelta && data.delta != null && (
          <span className="rounded-full border border-[var(--award-accent-border)] bg-[var(--award-accent-glow)] px-2.5 py-0.5 text-[11px] tabular-nums text-[var(--award-accent-bright)]">
            {lang === 'zh' ? '分差' : 'Gap'} {data.delta > 0 ? `+${data.delta}` : data.delta}
          </span>
        )}
      </div>

      {/* Ruler track with top (critics) and bottom (audience) marker bands */}
      <div className="relative pb-9 pt-9">
        <FocusRulerTicksSvg />

        {/* Subtle axis bracket linking the two markers when both exist */}
        {spanMin != null && spanMax != null && (
          <div
            className="pointer-events-none absolute top-[calc(50%-1px)] h-[2px] rounded-full bg-gradient-to-r from-[var(--award-audience-color)]/50 to-[var(--award-accent-bright)]/65"
            style={{
              left: `${spanMin}%`,
              width: `${Math.max(0.5, spanMax - spanMin)}%`,
            }}
          />
        )}

        {/* Inline delta tag only when wide enough (|Δ| >= 12) */}
        {!tightDelta && data.delta != null && (
          <span
            style={{ left: `${clampLabelPct(spanMid)}%` }}
            className="pointer-events-none absolute top-1 -translate-x-1/2 whitespace-nowrap text-[11px] tabular-nums text-zinc-400"
          >
            {lang === 'zh' ? '分差' : 'Gap'} {data.delta > 0 ? `+${data.delta}` : data.delta}
          </span>
        )}

        {/* Critics Marker (top, award accent) */}
        {data.criticsScore != null && (
          <>
            <div
              style={{ left: `${data.criticsScore}%` }}
              className="pointer-events-none absolute top-[22px] bottom-1/2 w-px -translate-x-1/2 bg-[var(--award-accent-bright)]/80"
            />
            <div
              style={{ left: `${data.criticsScore}%` }}
              className="pointer-events-none absolute top-1/2 h-2 w-2 -translate-x-1/2 -translate-y-1/2 rounded-full bg-[var(--award-accent-bright)] shadow-[0_0_8px_var(--award-accent-shadow)]"
            />
            <div
              style={{ left: `${clampLabelPct(data.criticsScore)}%` }}
              className="pointer-events-none absolute top-0 -translate-x-1/2 whitespace-nowrap text-xs xl:text-[13px] font-medium tabular-nums text-[var(--award-accent-bright)]"
            >
              {lang === 'zh' ? '媒体' : 'Critics'} {data.criticsScore}
            </div>
          </>
        )}

        {/* Audience Marker (bottom, semantic audience contrast color) */}
        {data.audienceScore != null && (
          <>
            <div
              style={{ left: `${data.audienceScore}%` }}
              className="pointer-events-none absolute bottom-[22px] top-1/2 w-px -translate-x-1/2 bg-[var(--award-audience-color)]/80"
            />
            <div
              style={{ left: `${data.audienceScore}%` }}
              className="pointer-events-none absolute top-1/2 h-2 w-2 -translate-x-1/2 -translate-y-1/2 rounded-full bg-[var(--award-audience-color)] shadow-[0_0_8px_var(--award-audience-shadow)]"
            />
            <div
              style={{ left: `${clampLabelPct(data.audienceScore)}%` }}
              className="pointer-events-none absolute bottom-0 -translate-x-1/2 whitespace-nowrap text-xs xl:text-[13px] font-medium tabular-nums text-[var(--award-audience-color)]"
            >
              {lang === 'zh' ? '观众' : 'Audience'} {data.audienceDisplay10}
            </div>
          </>
        )}
      </div>

      {/* Numeric scale ticks */}
      <div className="mt-0.5 flex justify-between text-[11px] tabular-nums text-zinc-500">
        <span>0</span>
        <span>20</span>
        <span>40</span>
        <span>60</span>
        <span>80</span>
        <span>100</span>
      </div>

      {/* Raw source breakdown pills */}
      <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1 border-t border-white/[0.05] pt-2.5 text-xs xl:text-[13px] tabular-nums text-zinc-400">
        {data.mc != null && (
          <span>
            MC <strong className="font-medium text-[var(--award-accent-bright)]">{data.mc}</strong>
          </span>
        )}
        {data.rt != null && (
          <span>
            RT <strong className="font-medium text-[var(--award-accent-bright)]">{data.rt}%</strong>
          </span>
        )}
        {data.imdb != null && (
          <span>
            IMDb <strong className="font-medium text-[var(--award-audience-color)]">{data.imdb.toFixed(1)}</strong>
          </span>
        )}
        {data.douban != null && (
          <span>
            {lang === 'zh' ? '豆瓣' : 'Douban'}{' '}
            <strong className="font-medium text-[var(--award-audience-color)]">{data.douban.toFixed(1)}</strong>
          </span>
        )}
        {data.rtAudience != null && (
          <span>
            RT {lang === 'zh' ? '观众' : 'Aud'}{' '}
            <strong className="font-medium text-[var(--award-audience-color)]">{data.rtAudience}%</strong>
          </span>
        )}
        {data.letterboxd != null && (
          <span>
            LB <strong className="font-medium text-[var(--award-audience-color)]">{data.letterboxd.toFixed(1)}</strong>
          </span>
        )}
      </div>
    </div>
  );
}

/**
 * Swiss typographic big-numeral score matrix (ref 07 · 2) for compact main stage & mobile.
 * Never fabricates missing axes.
 */
export function TypographicScoreMatrix({
  ratings,
  lang,
}: {
  ratings: RatingsBundle | null | undefined;
  lang: 'zh' | 'en';
}) {
  const data = computeCriticsAndAudience(ratings);
  if (data.criticsScore == null && data.audienceDisplay10 == null) {
    const tmdbVal = ratings?.tmdb != null && ratings.tmdb > 0 ? ratings.tmdb.toFixed(1) : null;
    if (!tmdbVal) return null;
    return (
      <div className="py-1">
        <div className="text-[11px] xl:text-xs font-medium uppercase tracking-[0.2em] text-zinc-400">
          TMDB
        </div>
        <div className="mt-1 text-[38px] font-extralight leading-none tracking-tight tabular-nums text-zinc-100 md:text-[46px]">
          {tmdbVal}
        </div>
        <div className="mt-1 text-xs text-zinc-400">
          {lang === 'zh' ? '社区评分' : 'Community score'}
        </div>
      </div>
    );
  }

  return (
    <div className="relative flex items-center gap-6 py-1 md:gap-9">
      {data.criticsScore != null && (
        <div className="min-w-[82px]">
          <div className="text-[11px] xl:text-xs font-medium uppercase tracking-[0.2em] text-[var(--award-accent-muted)]">
            {lang === 'zh' ? '媒体评分' : 'CRITICS'}
          </div>
          <div className="mt-1 text-[38px] font-extralight leading-none tracking-tight tabular-nums text-[var(--award-accent-bright)] md:text-[46px]">
            {data.criticsScore}
          </div>
          <div className="mt-1 text-xs text-zinc-400">
            {data.criticsSource === 'Metacritic' ? 'Metacritic' : 'Rotten Tomatoes'}
          </div>
        </div>
      )}

      {data.criticsScore != null && data.audienceDisplay10 != null && (
        <div className="relative flex h-14 flex-col items-center justify-center">
          <div className="h-full w-px bg-white/[0.12]" />
          {data.verdictZh && (
            <span className="absolute whitespace-nowrap rounded-full border border-white/10 bg-[#111319] px-2.5 py-0.5 text-[11px] tracking-[0.04em] text-zinc-300">
              {lang === 'zh' ? data.verdictZh : data.verdictEn}
            </span>
          )}
        </div>
      )}

      {data.audienceDisplay10 != null && (
        <div className="min-w-[82px]">
          <div className="text-[11px] xl:text-xs font-medium uppercase tracking-[0.2em] text-[var(--award-audience-color)]/80">
            {lang === 'zh' ? '观众评分' : 'AUDIENCE'}
          </div>
          <div className="mt-1 text-[38px] font-extralight leading-none tracking-tight tabular-nums text-[var(--award-audience-color)] md:text-[46px]">
            {data.audienceDisplay10}
          </div>
          <div className="mt-1 truncate max-w-[160px] text-xs text-zinc-400">
            {data.audienceSources.slice(0, 2).join(' · ')}
          </div>
        </div>
      )}
    </div>
  );
}
