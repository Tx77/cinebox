import { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { AnimatePresence, motion } from 'motion/react';
import { ArrowRight, RefreshCw, RotateCcw, Star } from 'lucide-react';
import type { DiscoverSpotlight } from '@cinebox/shared';
import { resolveMediaUrl } from '../../lib/api';
import { clampAmbientColor } from '../../lib/color';
import { CINEMA_EASE } from '../../lib/motion';
import { CinemaImage } from '../CinemaImage';

const HERO_SLIDE_MS = 7600;

interface DiscoverDailyHeroProps {
  spotlights: DiscoverSpotlight[];
  curatedDay: string;
  seed?: string;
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
  seed = '',
  isCustomSeed,
  isFetching,
  lang,
  onShuffle,
  onResetDay,
  resolveTargetUrl = (s) => s.catalogFallbackUrl || s.targetUrl,
}: DiscoverDailyHeroProps) {
  const [heroIdx, setHeroIdx] = useState(0);
  const [heroDir, setHeroDir] = useState<1 | -1>(1);
  const [dragOffset, setDragOffset] = useState(0);
  const [paused, setPaused] = useState(false);

  const heroSectionRef = useRef<HTMLElement | null>(null);
  const touchRef = useRef<{ x: number; y: number; time: number; lock: 'h' | 'v' | null } | null>(null);
  const slideRemainingRef = useRef<number>(HERO_SLIDE_MS);
  const slideStartedAtRef = useRef<number>(Date.now());
  const prevHeroKeyRef = useRef<string>('');

  const spotlightsSig = `${curatedDay}|${seed}|${spotlights.map((s) => s.id).join(',')}`;
  const count = spotlights.length;
  const safeIdx = count > 0 ? heroIdx % count : 0;
  const active = spotlights[safeIdx];
  const heroProgressKey = `${active?.id ?? 'none'}-${safeIdx}-${curatedDay}-${seed}`;

  const jumpHero = useCallback(
    (nextIdx: number) => {
      if (count <= 1) return;
      const target = ((nextIdx % count) + count) % count;
      if (target === safeIdx) return;
      setHeroDir(target > safeIdx ? 1 : -1);
      slideRemainingRef.current = HERO_SLIDE_MS;
      setHeroIdx(target);
    },
    [count, safeIdx]
  );

  const stepHero = useCallback(
    (delta: 1 | -1) => {
      if (count <= 1) return;
      setHeroDir(delta);
      slideRemainingRef.current = HERO_SLIDE_MS;
      setHeroIdx((prev) => (prev + delta + count) % count);
    },
    [count]
  );

  useEffect(() => {
    setHeroIdx(0);
    slideRemainingRef.current = HERO_SLIDE_MS;
  }, [spotlightsSig]);

  // Synchronized pause/resume timer matching the GPU scaleX light-filament progress
  useEffect(() => {
    if (prevHeroKeyRef.current !== heroProgressKey) {
      prevHeroKeyRef.current = heroProgressKey;
      slideRemainingRef.current = HERO_SLIDE_MS;
    }
    if (count <= 1 || paused) return;

    const remaining = Math.max(80, slideRemainingRef.current);
    slideStartedAtRef.current = Date.now();

    const timer = window.setTimeout(() => {
      slideRemainingRef.current = HERO_SLIDE_MS;
      setHeroDir(1);
      setHeroIdx((prev) => (prev + 1) % count);
    }, remaining);

    return () => {
      window.clearTimeout(timer);
      const elapsed = Date.now() - slideStartedAtRef.current;
      slideRemainingRef.current = Math.max(80, remaining - elapsed);
    };
  }, [count, paused, heroProgressKey]);

  // Keyboard ArrowLeft / ArrowRight when near top of page
  useEffect(() => {
    if (count <= 1) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }
      const insideHero = Boolean(heroSectionRef.current && target && heroSectionRef.current.contains(target));
      if (!insideHero && window.scrollY >= 480) return;
      e.preventDefault();
      stepHero(e.key === 'ArrowRight' ? 1 : -1);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [count, stepHero]);

  // Preload next slide backdrop after active slide settles
  useEffect(() => {
    if (count <= 1) return;
    const nextSpot = spotlights[(safeIdx + 1) % count];
    const url = resolveMediaUrl(nextSpot?.backdropUrl ?? null, 1600);
    if (!url) return;
    const timer = window.setTimeout(() => {
      const preload = new Image();
      preload.src = url;
    }, 600);
    return () => window.clearTimeout(timer);
  }, [spotlights, count, safeIdx]);

  const handleTouchStart = (e: React.TouchEvent<HTMLElement>) => {
    if (count <= 1 || e.touches.length !== 1) return;
    const t = e.touches[0];
    touchRef.current = { x: t.clientX, y: t.clientY, time: Date.now(), lock: null };
    setPaused(true);
  };

  const handleTouchMove = (e: React.TouchEvent<HTMLElement>) => {
    const start = touchRef.current;
    if (!start || e.touches.length !== 1) return;
    const t = e.touches[0];
    const dx = t.clientX - start.x;
    const dy = t.clientY - start.y;

    if (start.lock === null && (Math.abs(dx) > 8 || Math.abs(dy) > 8)) {
      start.lock = Math.abs(dx) > Math.abs(dy) * 1.15 ? 'h' : 'v';
    }
    if (start.lock === 'h') {
      const clamped = Math.max(-68, Math.min(68, dx * 0.3));
      setDragOffset(clamped);
    }
  };

  const handleTouchEnd = (e: React.TouchEvent<HTMLElement>) => {
    const start = touchRef.current;
    touchRef.current = null;
    setDragOffset(0);
    setPaused(false);
    if (!start || start.lock !== 'h' || count <= 1) return;
    const t = e.changedTouches[0];
    if (!t) return;
    const dx = t.clientX - start.x;
    const elapsed = Math.max(1, Date.now() - start.time);
    const velocity = Math.abs(dx) / elapsed;
    if (Math.abs(dx) >= 40 || (Math.abs(dx) >= 20 && velocity > 0.32)) {
      stepHero(dx < 0 ? 1 : -1);
    }
  };

  if (!active) return null;

  const targetUrl = resolveTargetUrl(active);
  const title = lang === 'zh' ? active.titleZh : active.titleEn;
  const secondaryEn =
    lang === 'zh' && active.titleEn && active.titleEn !== active.titleZh ? active.titleEn : null;

  return (
    <section
      ref={heroSectionRef}
      tabIndex={-1}
      className="relative isolate min-h-[calc(100dvh-104px)] w-full overflow-hidden bg-[#0B0C10] touch-pan-y select-none focus:outline-none md:h-[64vh] md:min-h-[500px] md:max-h-[680px]"
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      onTouchStart={handleTouchStart}
      onTouchMove={handleTouchMove}
      onTouchEnd={handleTouchEnd}
      onTouchCancel={() => {
        touchRef.current = null;
        setDragOffset(0);
        setPaused(false);
      }}
    >
      {/* Alpha-masked full-bleed backdrop layer (GPU drag follow on mobile touch) */}
      <div
        className="pointer-events-none absolute inset-x-0 top-0 bottom-2 overflow-hidden"
        style={{
          maskImage: 'linear-gradient(to bottom, #000 0%, #000 66%, transparent 95%, transparent 100%)',
          WebkitMaskImage:
            'linear-gradient(to bottom, #000 0%, #000 66%, transparent 95%, transparent 100%)',
          transform: dragOffset ? `translateX(${dragOffset}px)` : undefined,
          transition: dragOffset ? 'none' : 'transform 260ms cubic-bezier(0.22, 1, 0.36, 1)',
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
                keepPreviousImage
                className="h-full w-full"
                imgClassName="object-cover object-[center_22%] md:object-center"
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

      {/* Desktop readability scrims */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 z-10 hidden bg-gradient-to-r from-[#0B0C10]/94 via-[#0B0C10]/62 to-[#0B0C10]/18 md:block"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 z-10 hidden md:block"
        style={{
          background:
            'linear-gradient(to bottom, rgba(11,12,16,0.62) 0%, rgba(11,12,16,0.12) 26%, rgba(11,12,16,0.34) 56%, rgba(11,12,16,0.88) 82%, #0B0C10 97%, #0B0C10 100%)',
        }}
      />
      {/* Mobile crystal-clear upper-middle cinema window fading into #0B0C10 */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 z-10 md:hidden"
        style={{
          background:
            'linear-gradient(to bottom, rgba(11,12,16,0.56) 0%, rgba(11,12,16,0.10) 20%, rgba(11,12,16,0.08) 42%, rgba(11,12,16,0.74) 66%, rgba(11,12,16,0.95) 84%, #0B0C10 100%)',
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

      {/* Main editorial content + living light-filament progress indicators */}
      <div className="relative z-20 mx-auto flex min-h-[calc(100dvh-104px)] max-w-[1600px] flex-col justify-end px-4 pb-6 pt-[260px] md:h-full md:min-h-0 md:flex-row md:items-end md:justify-between md:px-10 md:pb-14 md:pt-28">
        <AnimatePresence mode="wait" initial={false}>
          <motion.div
            key={active.id}
            initial={{ opacity: 0, x: heroDir * 20 }}
            animate={{ opacity: 1, x: 0 }}
            exit={{ opacity: 0, x: heroDir * -14 }}
            transition={{ duration: 0.34, ease: CINEMA_EASE }}
            className="max-w-2xl"
            style={{
              transform: dragOffset ? `translateX(${dragOffset * 0.4}px)` : undefined,
            }}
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

        {/* PC: Vertical living light-filament selector 01 / 02 / 03 */}
        {count > 1 && (
          <div className="hidden flex-col items-end gap-3.5 pb-2 md:flex" role="tablist" aria-label="Spotlights">
            {spotlights.map((spot, idx) => {
              const isActive = idx === safeIdx;
              const num = String(idx + 1).padStart(2, '0');
              return (
                <button
                  key={spot.id}
                  type="button"
                  role="tab"
                  aria-selected={isActive}
                  onClick={() => jumpHero(idx)}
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
                  <span
                    className={`relative block overflow-hidden rounded-full transition-all duration-300 ${
                      isActive
                        ? 'h-[2px] w-14 bg-white/[0.18]'
                        : 'h-[1.5px] w-7 bg-white/[0.16] group-hover:w-9 group-hover:bg-white/[0.32]'
                    }`}
                  >
                    {isActive && (
                      <span
                        key={heroProgressKey}
                        className="discover-hero-progress-bar block h-full w-full rounded-full bg-white shadow-[0_0_8px_rgba(255,255,255,0.65)]"
                        style={{ animationPlayState: paused ? 'paused' : 'running' }}
                      />
                    )}
                  </span>
                </button>
              );
            })}
          </div>
        )}

        {/* Mobile H5: Borderless bottom living light-filament bar (01 / 02 / 03) */}
        {count > 1 && (
          <div className="mt-6 flex flex-col gap-2.5 md:hidden" role="tablist" aria-label="Spotlights">
            <div className="flex items-center gap-3 font-['Outfit',sans-serif] text-[13px] tabular-nums">
              {spotlights.map((spot, idx) => {
                const isActive = idx === safeIdx;
                return (
                  <button
                    key={spot.id}
                    type="button"
                    role="tab"
                    aria-selected={isActive}
                    onClick={() => jumpHero(idx)}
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
                const isPast = idx < safeIdx;
                return (
                  <button
                    key={spot.id}
                    type="button"
                    aria-label={`Slide ${idx + 1}`}
                    onClick={() => jumpHero(idx)}
                    className={`relative h-[2px] w-full overflow-hidden rounded-full ${
                      isActive ? 'bg-white/[0.16]' : isPast ? 'bg-white/45' : 'bg-white/[0.14]'
                    }`}
                  >
                    {isActive && (
                      <span
                        key={heroProgressKey}
                        className="discover-hero-progress-bar block h-full w-full bg-white shadow-[0_0_6px_rgba(255,255,255,0.6)]"
                        style={{ animationPlayState: paused ? 'paused' : 'running' }}
                      />
                    )}
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </div>
    </section>
  );
}
