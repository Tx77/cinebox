import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { AnimatePresence, LayoutGroup, motion } from 'motion/react';
import { ArrowRight, RefreshCw, RotateCcw, Star } from 'lucide-react';
import type { DiscoverSpotlight } from '@cinebox/shared';
import { resolveMediaUrl } from '../../lib/api';
import { clampAmbientColor } from '../../lib/color';
import { CINEMA_EASE, TAB_SPRING } from '../../lib/motion';
import { CinemaImage } from '../CinemaImage';

interface DiscoverDailyHeroProps {
  spotlights: DiscoverSpotlight[];
  curatedDay: string;
  isCustomSeed: boolean;
  isFetching: boolean;
  lang: 'zh' | 'en';
  onShuffle: () => void;
  onResetDay: () => void;
  resolveTargetUrl?: (spot: DiscoverSpotlight) => string;
}

function formatIssueDate(day: string, compact = false): string {
  const parts = day.split('-');
  if (parts.length !== 3) return day;
  return compact ? `${parts[1]}.${parts[2]}` : `${parts[0]}.${parts[1]}.${parts[2]}`;
}

export function DiscoverDailyHero({
  spotlights,
  curatedDay,
  isCustomSeed,
  isFetching,
  lang,
  onShuffle,
  onResetDay,
  resolveTargetUrl = (s) => s.catalogFallbackUrl || s.targetUrl,
}: DiscoverDailyHeroProps) {
  const [heroIdx, setHeroIdx] = useState(0);
  const [paused, setPaused] = useState(false);

  const count = spotlights.length;
  const safeIdx = count > 0 ? heroIdx % count : 0;
  const active = spotlights[safeIdx];

  useEffect(() => {
    setHeroIdx(0);
  }, [curatedDay, spotlights[0]?.id]);

  useEffect(() => {
    if (count <= 1 || paused) return;
    const timer = window.setInterval(() => {
      setHeroIdx((prev) => (prev + 1) % count);
    }, 7600);
    return () => window.clearInterval(timer);
  }, [count, paused]);

  if (!active) return null;

  const targetUrl = resolveTargetUrl(active);
  const title = lang === 'zh' ? active.titleZh : active.titleEn;
  const secondaryEn =
    lang === 'zh' && active.titleEn && active.titleEn !== active.titleZh ? active.titleEn : null;

  return (
    <section
      className="relative isolate min-h-[76svh] w-full overflow-hidden bg-[#0B0C10] md:h-[64vh] md:min-h-[500px] md:max-h-[680px]"
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
    >
      {/* Alpha-masked full-bleed backdrop layer (dissolves cleanly before bottom edge) */}
      <div
        className="pointer-events-none absolute inset-x-0 top-0 bottom-2 overflow-hidden"
        style={{
          maskImage: 'linear-gradient(to bottom, #000 0%, #000 60%, transparent 94%, transparent 100%)',
          WebkitMaskImage:
            'linear-gradient(to bottom, #000 0%, #000 60%, transparent 94%, transparent 100%)',
        }}
      >
        <AnimatePresence mode="sync" initial={false}>
          <motion.div
            key={active.id}
            initial={{ opacity: 0, scale: 1.04 }}
            animate={{ opacity: 1, scale: 1.0 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.72, ease: CINEMA_EASE }}
            className="absolute inset-0"
          >
            {active.backdropUrl && (
              <CinemaImage
                src={resolveMediaUrl(active.backdropUrl, 1600)}
                alt={title}
                blurhash={active.blurhash}
                dominantColor={active.dominantColor}
                priority
                className="h-full w-full"
                imgClassName="object-cover object-center"
              />
            )}
          </motion.div>
        </AnimatePresence>

        {/* Subtle dominant-color ambient wash */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 opacity-60 transition-colors duration-700"
          style={{
            background: `radial-gradient(ellipse 62% 72% at 16% 42%, ${clampAmbientColor(active.dominantColor, 0.34)}, transparent 70%)`,
          }}
        />
      </div>

      {/* Readability scrims anchored in exact #0B0C10 */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 z-10 hidden bg-gradient-to-r from-[#0B0C10]/94 via-[#0B0C10]/62 to-[#0B0C10]/18 md:block"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 z-10"
        style={{
          background:
            'linear-gradient(to bottom, rgba(11,12,16,0.62) 0%, rgba(11,12,16,0.12) 26%, rgba(11,12,16,0.34) 56%, rgba(11,12,16,0.88) 82%, #0B0C10 97%, #0B0C10 100%)',
        }}
      />

      {/* Top issue metadata & shuffle control (safely clears 64px fixed navbar) */}
      <div className="pointer-events-none absolute inset-x-0 top-0 z-30 mx-auto flex max-w-[1600px] items-center justify-between px-4 pt-20 md:justify-end md:px-10 md:pt-24">
        <div className="pointer-events-auto flex items-center gap-2.5">
          <span className="font-['Outfit',sans-serif] text-[13px] font-medium tracking-[0.14em] text-zinc-200/90 tabular-nums">
            <span className="hidden md:inline">ISSUE · {formatIssueDate(curatedDay)}</span>
            <span className="inline-flex h-8 items-center rounded-full bg-[#0B0C10]/58 px-3 md:hidden">
              ISSUE · {formatIssueDate(curatedDay, true)}
            </span>
          </span>

          {isCustomSeed && (
            <button
              type="button"
              onClick={onResetDay}
              aria-label={lang === 'zh' ? '恢复今日' : 'Reset today'}
              className="inline-flex h-9 items-center gap-1.5 rounded-full bg-white/[0.10] px-3 text-[13px] font-medium text-zinc-100 transition hover:bg-white/[0.18] md:px-3.5"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              <span className="hidden md:inline">{lang === 'zh' ? '恢复今日' : 'Today'}</span>
            </button>
          )}

          <button
            type="button"
            onClick={onShuffle}
            disabled={isFetching}
            aria-label={lang === 'zh' ? '换一期' : 'Shuffle issue'}
            className="inline-flex h-9 w-9 items-center justify-center gap-1.5 rounded-full bg-[#0B0C10]/62 text-[13px] font-medium text-zinc-100 transition hover:bg-white/[0.18] disabled:opacity-60 md:w-auto md:bg-white/[0.10] md:px-4"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${isFetching ? 'animate-spin' : ''}`} />
            <span className="hidden md:inline">{lang === 'zh' ? '换一期' : 'New Issue'}</span>
          </button>
        </div>
      </div>

      {/* Main editorial content + desktop vertical 01/02/03 indicator */}
      <div className="relative z-20 mx-auto flex min-h-[76svh] max-w-[1600px] flex-col justify-end px-4 pb-8 pt-32 md:h-full md:min-h-0 md:flex-row md:items-end md:justify-between md:px-10 md:pb-14 md:pt-28">
        <AnimatePresence mode="wait" initial={false}>
          <motion.div
            key={active.id}
            initial={{ opacity: 0, y: 16 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -10 }}
            transition={{ duration: 0.34, ease: CINEMA_EASE }}
            className="max-w-2xl"
          >
            <div className="mb-3 flex flex-wrap items-center gap-3 text-[13px] text-zinc-300 tabular-nums">
              <span className="inline-flex items-center gap-2 font-medium tracking-[0.06em] text-zinc-100">
                <span aria-hidden="true" className="h-[1.5px] w-4 rounded-full bg-white/80" />
                {lang === 'zh' ? active.kickerZh : active.kickerEn}
              </span>
              <span className="text-zinc-500">·</span>
              <span>
                {active.count} {lang === 'zh' ? '部收录' : 'titles'}
              </span>
              {active.avgRating != null && (
                <>
                  <span className="text-zinc-500">·</span>
                  <span className="inline-flex items-center gap-1 text-zinc-100">
                    <Star className="h-3.5 w-3.5 fill-amber-200/90 text-amber-200/90" />
                    {active.avgRating.toFixed(1)}
                  </span>
                </>
              )}
            </div>

            <h1 className="text-[clamp(2.2rem,4.5vw,3.9rem)] font-bold leading-[1.08] tracking-tight text-white">
              {title}
            </h1>
            {secondaryEn && (
              <p className="mt-2 font-['Outfit',sans-serif] text-[13px] uppercase tracking-[0.18em] text-zinc-300/80">
                {secondaryEn}
              </p>
            )}
            <p className="mt-3.5 max-w-xl line-clamp-2 text-[14px] leading-relaxed text-zinc-200/90 md:text-[15px]">
              {active.subtitle}
            </p>

            <div className="mt-6 flex items-center gap-3">
              <Link
                to={targetUrl}
                className="inline-flex h-11 items-center gap-2 rounded-full bg-white px-6 text-[14px] font-semibold text-[#0B0C10] shadow-[0_12px_28px_rgba(0,0,0,0.55)] transition hover:bg-zinc-200"
              >
                <span>{lang === 'zh' ? '探索专题' : 'Explore'}</span>
                <ArrowRight className="h-4 w-4" />
              </Link>
            </div>
          </motion.div>
        </AnimatePresence>

        {/* PC: Vertical minimal numbered selector 01 / 02 / 03 */}
        {count > 1 && (
          <LayoutGroup id="discover-hero-rail-pc">
            <div className="hidden flex-col items-end gap-3 pb-2 md:flex" role="tablist" aria-label="Spotlights">
              {spotlights.map((spot, idx) => {
                const isActive = idx === safeIdx;
                const num = String(idx + 1).padStart(2, '0');
                return (
                  <button
                    key={spot.id}
                    type="button"
                    role="tab"
                    aria-selected={isActive}
                    onClick={() => setHeroIdx(idx)}
                    className={`group flex items-center gap-3 py-1 transition ${
                      isActive ? 'text-white' : 'text-zinc-500 hover:text-zinc-200'
                    }`}
                  >
                    <span className="max-w-[168px] truncate text-[13px] opacity-0 transition-opacity duration-300 group-hover:opacity-100">
                      {lang === 'zh' ? spot.titleZh : spot.titleEn}
                    </span>
                    <span className="font-['Outfit',sans-serif] text-[14px] font-light tracking-[0.08em] tabular-nums">
                      {num}
                    </span>
                    <span className="relative flex h-[2px] w-10 items-center justify-end bg-white/[0.14]">
                      {isActive && (
                        <motion.span
                          layoutId="discover-hero-rail-indicator"
                          transition={TAB_SPRING}
                          className="absolute inset-0 bg-white"
                        />
                      )}
                    </span>
                  </button>
                );
              })}
            </div>
          </LayoutGroup>
        )}

        {/* Mobile H5: Borderless bottom hairline slide bar (01 / 02 / 03) */}
        {count > 1 && (
          <LayoutGroup id="discover-hero-rail-mobile">
            <div className="mt-7 flex flex-col gap-2.5 md:hidden" role="tablist" aria-label="Spotlights">
              <div className="flex items-center gap-3 font-['Outfit',sans-serif] text-[13px] tabular-nums">
                {spotlights.map((spot, idx) => {
                  const isActive = idx === safeIdx;
                  return (
                    <button
                      key={spot.id}
                      type="button"
                      role="tab"
                      aria-selected={isActive}
                      onClick={() => setHeroIdx(idx)}
                      className={`py-0.5 transition ${isActive ? 'font-medium text-white' : 'text-zinc-500'}`}
                    >
                      {String(idx + 1).padStart(2, '0')}
                    </button>
                  );
                })}
              </div>
              <div className="grid gap-1.5" style={{ gridTemplateColumns: `repeat(${count}, minmax(0, 1fr))` }}>
                {spotlights.map((spot, idx) => {
                  const isActive = idx === safeIdx;
                  return (
                    <button
                      key={spot.id}
                      type="button"
                      aria-label={`Slide ${idx + 1}`}
                      onClick={() => setHeroIdx(idx)}
                      className="relative h-[2px] w-full bg-white/[0.16]"
                    >
                      {isActive && (
                        <motion.span
                          layoutId="discover-hero-mobile-indicator"
                          transition={TAB_SPRING}
                          className="absolute inset-0 bg-white"
                        />
                      )}
                    </button>
                  );
                })}
              </div>
            </div>
          </LayoutGroup>
        )}
      </div>
    </section>
  );
}
