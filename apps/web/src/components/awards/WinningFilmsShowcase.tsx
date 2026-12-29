import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { ArrowRight, X } from 'lucide-react';
import {
  EMMY_TRACKS,
  formatCeremonyOrdinal,
  getAwardBodyMeta,
  type AwardBody,
  type AwardFilmQueueItem,
  type EmmyTrackKey,
} from '@cinebox/shared';
import { resolveMediaUrl } from '../../lib/api';
import { CINEMA_EASE } from '../../lib/motion';
import { CinemaImage } from '../CinemaImage';
import { ApertureDial } from './ApertureDial';
import { TypographicScoreMatrix, computeCriticsAndAudience } from './FocusScaleAndMatrix';
import { AwardBodyIcon } from './AwardBodyIcon';

const AUTO_SLIDE_MS = 7500;

function filmKeyOf(tmdbId: number | null, titleOriginal: string): string {
  return tmdbId ? `t:${tmdbId}` : `n:${titleOriginal.toLowerCase()}`;
}

function useDialBreakpoint(): { size: number; compact: boolean; isMobile: boolean } {
  const get = () => {
    if (typeof window === 'undefined') return { size: 152, compact: false, isMobile: false };
    const w = window.innerWidth;
    if (w < 768) return { size: 82, compact: true, isMobile: true };
    if (w < 1024) return { size: 128, compact: false, isMobile: false };
    if (w < 1536) return { size: 152, compact: false, isMobile: false };
    return { size: 168, compact: false, isMobile: false };
  };
  const [bp, setBp] = useState(get);
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const mqs = [
      window.matchMedia('(min-width: 768px)'),
      window.matchMedia('(min-width: 1024px)'),
      window.matchMedia('(min-width: 1536px)'),
    ];
    const onChange = () => setBp(get());
    onChange();
    for (const mq of mqs) mq.addEventListener('change', onChange);
    return () => {
      for (const mq of mqs) mq.removeEventListener('change', onChange);
    };
  }, []);
  return bp;
}

interface WinningFilmsShowcaseProps {
  awardBody?: AwardBody;
  year: number;
  ceremonyNumber: number;
  films: AwardFilmQueueItem[];
  activeFilm: AwardFilmQueueItem;
  onSelectFilmKey: (key: string) => void;
  onHoverFilm: (tmdbId: number | null) => void;
  onOpenDossier: (tmdbId: number | null, year: number, title?: string | null) => void;
  pauseExternally?: boolean;
  activeTrackFilter?: 'all' | EmmyTrackKey;
  onTrackFilterChange?: (track: 'all' | EmmyTrackKey) => void;
  activeNetworkFilter?: string | null;
  onClearNetworkFilter?: () => void;
  lang: 'zh' | 'en';
}

/**
 * Full-width widescreen winning-films showcase + bottom horizontal 16:9 filmstrip dock
 * with a calm, dignified optical film dissolve auto-play transition (zero flashy particles).
 */
export const WinningFilmsShowcase = memo(function WinningFilmsShowcase({
  awardBody = 'oscars',
  year,
  ceremonyNumber,
  films,
  activeFilm,
  onSelectFilmKey,
  onHoverFilm,
  onOpenDossier,
  pauseExternally = false,
  activeTrackFilter = 'all',
  onTrackFilterChange,
  activeNetworkFilter = null,
  onClearNetworkFilter,
  lang,
}: WinningFilmsShowcaseProps) {
  const awardMeta = getAwardBodyMeta(awardBody);
  const dialBp = useDialBreakpoint();
  const containerRef = useRef<HTMLDivElement | null>(null);
  const dockRef = useRef<HTMLDivElement | null>(null);
  const dockDragRef = useRef<{ down: boolean; startX: number; startLeft: number; moved: boolean }>({
    down: false,
    startX: 0,
    startLeft: 0,
    moved: false,
  });
  const touchRef = useRef<{ x: number; y: number; time: number; lock: 'h' | 'v' | null } | null>(null);
  const slideRemainingRef = useRef<number>(AUTO_SLIDE_MS);
  const slideStartedAtRef = useRef<number>(Date.now());
  const prevProgressKeyRef = useRef<string>('');

  const [hovered, setHovered] = useState(false);
  const [touching, setTouching] = useState(false);
  const [inView, setInView] = useState(true);
  const [reducedMotion, setReducedMotion] = useState(false);

  const activeKey = filmKeyOf(activeFilm.tmdbId, activeFilm.titleOriginal);
  const activeIdx = Math.max(
    0,
    films.findIndex((f) => filmKeyOf(f.tmdbId, f.titleOriginal) === activeKey)
  );

  // Respect prefers-reduced-motion
  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    const sync = () => setReducedMotion(mq.matches);
    sync();
    mq.addEventListener('change', sync);
    return () => mq.removeEventListener('change', sync);
  }, []);

  // Pause auto-play when scrolled outside viewport
  useEffect(() => {
    const el = containerRef.current;
    if (!el || typeof IntersectionObserver === 'undefined') return;
    const io = new IntersectionObserver(
      (entries) => {
        const entry = entries[0];
        if (entry) setInView(entry.isIntersecting);
      },
      { threshold: 0.2 }
    );
    io.observe(el);
    return () => io.disconnect();
  }, []);

  const canAutoPlay = films.length > 1 && !reducedMotion;
  const isPaused =
    !canAutoPlay || hovered || touching || pauseExternally || !inView;

  const stepFilm = useCallback(
    (delta: 1 | -1) => {
      if (films.length <= 1) return;
      const nextIdx = (activeIdx + delta + films.length) % films.length;
      const next = films[nextIdx];
      if (next) {
        slideRemainingRef.current = AUTO_SLIDE_MS;
        onSelectFilmKey(filmKeyOf(next.tmdbId, next.titleOriginal));
      }
    },
    [films, activeIdx, onSelectFilmKey]
  );

  // Reset progress bar cleanly when film or ceremony changes
  const progressKey = `${year}-${activeKey}`;
  useEffect(() => {
    if (prevProgressKeyRef.current !== progressKey) {
      prevProgressKeyRef.current = progressKey;
      slideRemainingRef.current = AUTO_SLIDE_MS;
    }
    if (isPaused) return;

    const remaining = Math.max(80, slideRemainingRef.current);
    slideStartedAtRef.current = Date.now();

    const timer = window.setTimeout(() => {
      slideRemainingRef.current = AUTO_SLIDE_MS;
      stepFilm(1);
    }, remaining);

    return () => {
      window.clearTimeout(timer);
      const elapsed = Date.now() - slideStartedAtRef.current;
      slideRemainingRef.current = Math.max(80, remaining - elapsed);
    };
  }, [progressKey, isPaused, stepFilm]);

  // Keep active dock tile horizontally centered inside the dock ONLY (never vertical scrollIntoView)
  useEffect(() => {
    const dock = dockRef.current;
    if (!dock) return;
    const tile = dock.querySelector<HTMLButtonElement>(`[data-film-idx="${activeIdx}"]`);
    if (!tile) return;
    const targetLeft = tile.offsetLeft - dock.clientWidth / 2 + tile.clientWidth / 2;
    dock.scrollTo({ left: Math.max(0, targetLeft), behavior: 'smooth' });
  }, [activeIdx, year]);

  const handleDockWheel = (e: React.WheelEvent<HTMLDivElement>) => {
    const dock = dockRef.current;
    if (!dock) return;
    if (dock.scrollWidth <= dock.clientWidth + 4) return;
    if (Math.abs(e.deltaY) > Math.abs(e.deltaX)) {
      dock.scrollLeft += e.deltaY;
    }
  };

  const handleDockPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.pointerType !== 'mouse' || e.button !== 0 || !dockRef.current) return;
    dockDragRef.current = {
      down: true,
      startX: e.clientX,
      startLeft: dockRef.current.scrollLeft,
      moved: false,
    };
  };

  const handleDockPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dockDragRef.current.down || !dockRef.current) return;
    const dx = e.clientX - dockDragRef.current.startX;
    if (Math.abs(dx) > 5) dockDragRef.current.moved = true;
    dockRef.current.scrollLeft = dockDragRef.current.startLeft - dx;
  };

  const handleDockPointerUp = () => {
    dockDragRef.current.down = false;
    window.setTimeout(() => {
      dockDragRef.current.moved = false;
    }, 30);
  };

  const handleTouchStart = (e: React.TouchEvent<HTMLDivElement>) => {
    if (e.touches.length !== 1) return;
    const t = e.touches[0];
    touchRef.current = { x: t.clientX, y: t.clientY, time: Date.now(), lock: null };
    setTouching(true);
  };

  const handleTouchMove = (e: React.TouchEvent<HTMLDivElement>) => {
    const start = touchRef.current;
    if (!start || e.touches.length !== 1) return;
    const t = e.touches[0];
    const dx = t.clientX - start.x;
    const dy = t.clientY - start.y;
    if (start.lock === null && (Math.abs(dx) > 8 || Math.abs(dy) > 8)) {
      start.lock = Math.abs(dx) > Math.abs(dy) * 1.15 ? 'h' : 'v';
    }
  };

  const handleTouchEnd = (e: React.TouchEvent<HTMLDivElement>) => {
    const start = touchRef.current;
    touchRef.current = null;
    setTouching(false);
    if (!start || start.lock !== 'h' || films.length <= 1) return;
    const t = e.changedTouches[0];
    if (!t) return;
    const dx = t.clientX - start.x;
    const elapsed = Math.max(1, Date.now() - start.time);
    const velocity = Math.abs(dx) / elapsed;
    if (Math.abs(dx) >= 44 || (Math.abs(dx) >= 24 && velocity > 0.35)) {
      stepFilm(dx < 0 ? 1 : -1);
    }
  };

  const displayTitle =
    lang === 'zh' ? activeFilm.titleZh || activeFilm.titleOriginal : activeFilm.titleOriginal;
  const englishSubtitle =
    lang === 'zh' && activeFilm.titleZh && activeFilm.titleOriginal !== activeFilm.titleZh
      ? activeFilm.titleOriginal
      : null;
  const categoriesSummary = useMemo(() => {
    if (activeFilm.wonCategories.length === 0) return '';
    return activeFilm.wonCategories.slice(0, 5).join(' · ') +
      (activeFilm.wonCategories.length > 5 ? ` · +${activeFilm.wonCategories.length - 5}` : '');
  }, [activeFilm.wonCategories]);

  const hasDualScores = useMemo(() => {
    const s = computeCriticsAndAudience(activeFilm.ratings);
    return s.criticsScore != null || s.audienceDisplay10 != null;
  }, [activeFilm.ratings]);

  const idxText = `${String(activeIdx + 1).padStart(2, '0')} / ${String(films.length).padStart(2, '0')}`;

  return (
    <div
      ref={containerRef}
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => {
        setHovered(false);
        onHoverFilm(null);
      }}
      className="relative isolate overflow-hidden rounded-3xl bg-[#0D0F14] [transform:translateZ(0)]"
    >
      {/* =====================================================================
          Full-Width Widescreen Stage (PC & Tablet overlay / Mobile stacked)
          ===================================================================== */}
      <div
        onTouchStart={handleTouchStart}
        onTouchMove={handleTouchMove}
        onTouchEnd={handleTouchEnd}
        onTouchCancel={() => {
          touchRef.current = null;
          setTouching(false);
        }}
        className="relative flex flex-col md:block md:min-h-[480px] lg:min-h-[550px] 2xl:min-h-[610px]"
      >
        {/* Whisper-quiet top-right index counter (Concept 2 style) */}
        <div className="pointer-events-none absolute right-5 top-4 z-20 text-xs font-light tracking-[0.2em] tabular-nums text-zinc-200/80 md:right-9 md:top-7 md:text-sm lg:right-12 lg:top-8">
          {idxText}
        </div>

        {/* Backdrop image layer (stacked 16:9 on mobile, absolute full-bleed on md+) */}
        <div className="relative aspect-video w-full isolate overflow-hidden bg-[#0D0F14] md:absolute md:inset-0 md:aspect-auto md:h-full">
          <div
            className="pointer-events-none absolute inset-x-0 top-0 bottom-1 overflow-hidden md:bottom-2"
            style={{
              maskImage: 'linear-gradient(to bottom, #000 0%, #000 58%, transparent 93%, transparent 100%)',
              WebkitMaskImage: 'linear-gradient(to bottom, #000 0%, #000 58%, transparent 93%, transparent 100%)',
            }}
          >
            <AnimatePresence mode="sync" initial={false}>
              <motion.div
                key={`backdrop-${progressKey}`}
                initial={reducedMotion ? { opacity: 0 } : { opacity: 0, scale: 1.055 }}
                animate={reducedMotion ? { opacity: 1 } : { opacity: 1, scale: 1.01 }}
                exit={{ opacity: 0 }}
                transition={
                  reducedMotion
                    ? { duration: 0.2 }
                    : {
                        opacity: { duration: 0.85, ease: CINEMA_EASE },
                        scale: { duration: 7.5, ease: 'linear' },
                      }
                }
                className="absolute inset-0"
              >
                {activeFilm.backdropUrl || activeFilm.posterUrl ? (
                  <CinemaImage
                    src={resolveMediaUrl(activeFilm.backdropUrl || activeFilm.posterUrl, 1600)}
                    alt={displayTitle}
                    blurhash={activeFilm.blurhash}
                    dominantColor={activeFilm.dominantColor}
                    priority
                    className="h-full w-full"
                    imgClassName="object-cover object-center opacity-100"
                  />
                ) : (
                  <div className="flex h-full w-full items-center justify-center bg-gradient-to-br from-[#191D28] via-[#12151E] to-[#0D0F14]">
                    <AwardBodyIcon body={awardBody} size={108} className="text-[var(--award-accent-muted)]/14" />
                  </div>
                )}
              </motion.div>
            </AnimatePresence>
          </div>

          {/* Desktop & Tablet unified #0D0F14 readability scrims */}
          <div className="pointer-events-none absolute inset-0 z-[5] hidden bg-gradient-to-r from-[#0D0F14]/96 via-[#0D0F14]/82 via-42% to-transparent md:block" />
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 z-[5] hidden md:block"
            style={{
              background:
                'linear-gradient(to bottom, rgba(13,15,20,0.34) 0%, rgba(13,15,20,0.04) 32%, rgba(13,15,20,0.58) 74%, #0D0F14 95%, #0D0F14 100%)',
            }}
          />

          {/* Mobile bottom reinforcement fade into solid #0D0F14 editorial copy band */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 z-[5] md:hidden"
            style={{
              background:
                'linear-gradient(to bottom, transparent 55%, rgba(13,15,20,0.65) 82%, #0D0F14 100%)',
            }}
          />

          {/* Mobile compact Aperture Dial tucked in bottom-right of 16:9 still */}
          {dialBp.isMobile && (
            <div className="absolute bottom-3 right-3 z-10 rounded-full bg-[#0B0C10]/78 p-0.5 ring-1 ring-white/[0.06]">
              <ApertureDial
                wins={activeFilm.winsCount}
                nominations={activeFilm.nominationsCount}
                size={dialBp.size}
                lang={lang}
                compact
              />
            </div>
          )}
        </div>

        {/* Copy & ApertureDial Overlay (stacked band on mobile, absolute overlaid on md+) */}
        <div className="relative z-10 flex w-full flex-col justify-between gap-6 px-5 pt-4 pb-6 md:min-h-[480px] md:flex-row md:items-end md:p-10 lg:min-h-[550px] lg:px-14 lg:py-12 2xl:min-h-[610px] 2xl:px-16 2xl:py-14">
          <AnimatePresence mode="wait" initial={false}>
            <motion.div
              key={`copy-${progressKey}`}
              initial={reducedMotion ? { opacity: 0 } : { opacity: 0, y: 12 }}
              animate={reducedMotion ? { opacity: 1 } : { opacity: 1, y: 0 }}
              exit={reducedMotion ? { opacity: 0 } : { opacity: 0, y: -8 }}
              transition={{ duration: 0.42, ease: CINEMA_EASE }}
              className="max-w-2xl"
            >
              {/* Eyebrow */}
              <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs md:text-[13px] xl:text-sm tracking-[0.18em] tabular-nums">
                <span className="font-normal uppercase text-[var(--award-accent-bright)]/90">
                  {formatCeremonyOrdinal(ceremonyNumber).toUpperCase()} {awardMeta.nameEn.toUpperCase()} · {year}
                </span>
                {activeFilm.isBestPictureWinner && (
                  <>
                    <span className="text-zinc-600">·</span>
                    <span className="inline-flex items-center gap-1 font-medium uppercase text-[var(--award-accent-bright)]">
                      <AwardBodyIcon body={awardBody} size={13} className="text-[var(--award-accent-primary)]" />
                      {awardBody === 'emmys'
                        ? (() => {
                            const tm = activeFilm.track
                              ? EMMY_TRACKS.find((t) => t.key === activeFilm.track)
                              : null;
                            return tm
                              ? lang === 'zh'
                                ? tm.key === 'limited'
                                  ? '最佳限定剧'
                                  : `${tm.shortZh}类最佳剧集`
                                : tm.topBadgeEn
                              : lang === 'zh'
                                ? '最佳剧集'
                                : 'TOP SERIES';
                          })()
                        : lang === 'zh'
                          ? '最佳影片'
                          : 'BEST PICTURE'}
                    </span>
                  </>
                )}
                {awardBody === 'emmys' && activeFilm.network ? (
                  <>
                    <span className="text-zinc-600">·</span>
                    <span className="tracking-[0.06em] text-zinc-200/90">{activeFilm.network}</span>
                  </>
                ) : (
                  activeFilm.directorName && (
                    <>
                      <span className="text-zinc-600">·</span>
                      <span className="tracking-[0.06em] text-zinc-300/90">
                        {lang === 'zh' ? `导演：${activeFilm.directorName}` : `Dir. ${activeFilm.directorName}`}
                      </span>
                    </>
                  )
                )}
              </div>

              {/* Monumental stacked Chinese + crisp thin uppercase English title */}
              <h3 className="mt-3 text-[clamp(2rem,3.6vw,3.85rem)] font-semibold leading-[1.08] tracking-[-0.02em] text-white">
                {displayTitle}
              </h3>
              {englishSubtitle && (
                <div className="mt-2 text-[clamp(1.15rem,2.1vw,2.35rem)] font-extralight uppercase leading-[1.12] tracking-[0.12em] text-zinc-100/90">
                  {englishSubtitle}
                </div>
              )}

              {/* Dot-separated won categories (clean, zero pill clutter) */}
              {categoriesSummary && (
                <p className="mt-4 text-[13px] md:text-sm xl:text-[15px] leading-relaxed tracking-[0.04em] text-zinc-300/90">
                  {categoriesSummary}
                </p>
              )}

              {/* Score Matrix (only when real critics or audience multi-source scores exist) */}
              {hasDualScores && (
                <div className="mt-5">
                  <TypographicScoreMatrix ratings={activeFilm.ratings} lang={lang} />
                </div>
              )}

              {/* Pure white pill CTA */}
              <div className="mt-7">
                <button
                  type="button"
                  onClick={() => onOpenDossier(activeFilm.tmdbId, year, activeFilm.titleOriginal || activeFilm.titleZh)}
                  className="inline-flex items-center gap-2.5 rounded-full bg-white px-6 py-3 text-sm font-semibold text-[#0B0C10] shadow-xl transition hover:bg-zinc-200"
                >
                  {lang === 'zh' ? `查看${awardMeta.nameZh}档案` : 'View Dossier'}
                  <ArrowRight className="h-4 w-4" />
                </button>
              </div>
            </motion.div>
          </AnimatePresence>

          {/* Single responsive Aperture Dial (avoids mounting 4 concurrent SVG animations) */}
          {!dialBp.isMobile && (
            <div className="shrink-0 rounded-full bg-[#0B0C10]/78 p-1.5 ring-1 ring-white/[0.06]">
              <ApertureDial
                wins={activeFilm.winsCount}
                nominations={activeFilm.nominationsCount}
                size={dialBp.size}
                lang={lang}
              />
            </div>
          )}
        </div>
      </div>

      {/* =====================================================================
          Bottom Horizontal 16:9 Filmstrip Dock (Zero sidebar, zero toolbar buttons, seamless #0D0F14 canvas)
          ===================================================================== */}
      <div className="bg-[#0D0F14] px-5 pt-2 pb-5 md:px-10 md:pt-3 md:pb-6 lg:px-14 2xl:px-16">
        {/* Emmys Dock Track Filter Pills (+ active network clear pill) */}
        {awardBody === 'emmys' && onTrackFilterChange && (
          <div className="mb-3.5 flex flex-wrap items-center justify-between gap-2">
            <div className="no-scrollbar flex items-center gap-1.5 overflow-x-auto">
              {(
                [
                  { key: 'all', zh: '全部', en: 'All' },
                  ...EMMY_TRACKS.map((t) => ({ key: t.key, zh: t.shortZh, en: t.shortEn })),
                ] as const
              ).map((pill) => {
                const isAct = activeTrackFilter === pill.key;
                return (
                  <button
                    key={pill.key}
                    type="button"
                    onClick={() => onTrackFilterChange(pill.key)}
                    className={`shrink-0 rounded-full px-3.5 py-1 text-xs font-medium transition ${
                      isAct
                        ? 'border border-[var(--award-accent-border)] bg-[var(--award-accent-glow)] text-[var(--award-accent-bright)]'
                        : 'border border-white/[0.08] bg-white/[0.03] text-zinc-400 hover:border-white/20 hover:text-white'
                    }`}
                  >
                    {lang === 'zh' ? pill.zh : pill.en}
                  </button>
                );
              })}
            </div>
            {activeNetworkFilter && onClearNetworkFilter && (
              <button
                type="button"
                onClick={onClearNetworkFilter}
                className="inline-flex items-center gap-1 rounded-full border border-[var(--award-accent-border)] bg-[var(--award-accent-glow)] px-3 py-1 text-xs text-[var(--award-accent-bright)] transition hover:bg-white/15"
              >
                <span>{activeNetworkFilter}</span>
                <X className="h-3 w-3" />
              </button>
            )}
          </div>
        )}

        {/* Horizontal snap track with mouse drag + wheel scroll */}
        <div
          ref={dockRef}
          onWheel={handleDockWheel}
          onPointerDown={handleDockPointerDown}
          onPointerMove={handleDockPointerMove}
          onPointerUp={handleDockPointerUp}
          onPointerCancel={handleDockPointerUp}
          className="no-scrollbar flex snap-x snap-mandatory gap-4 overflow-x-auto pb-1 cursor-grab active:cursor-grabbing md:gap-5"
        >
          {films.map((film, idx) => {
            const key = filmKeyOf(film.tmdbId, film.titleOriginal);
            const isActive = key === activeKey;
            const title = lang === 'zh' ? film.titleZh || film.titleOriginal : film.titleOriginal;
            return (
              <button
                key={key}
                data-film-idx={idx}
                type="button"
                onMouseEnter={() => onHoverFilm(film.tmdbId)}
                onMouseLeave={() => onHoverFilm(null)}
                onClick={() => {
                  if (dockDragRef.current.moved) return;
                  slideRemainingRef.current = AUTO_SLIDE_MS;
                  onSelectFilmKey(key);
                }}
                className="group flex w-[152px] shrink-0 snap-start flex-col text-left sm:w-[178px] md:w-[196px] lg:w-[216px] xl:w-[234px]"
              >
                {/* Clean Concept 2 top row: 01 + title */}
                <div className="mb-2 flex min-w-0 items-baseline gap-2">
                  <span
                    className={`shrink-0 text-xs xl:text-[13px] font-medium tabular-nums ${
                      isActive ? 'text-[var(--award-accent-bright)]' : 'text-zinc-500'
                    }`}
                  >
                    {String(idx + 1).padStart(2, '0')}
                  </span>
                  <span
                    className={`truncate text-[13px] xl:text-sm transition ${
                      isActive
                        ? 'font-medium text-white'
                        : 'font-normal text-zinc-400 group-hover:text-zinc-100'
                    }`}
                  >
                    {title}
                  </span>
                </div>

                {/* Crisp 16:9 thumbnail */}
                <div
                  className={`cinema-card-motion relative aspect-video w-full overflow-hidden rounded-xl bg-[#0B0C10] ${
                    isActive
                      ? 'shadow-[0_10px_28px_-4px_rgba(0,0,0,0.8),0_0_22px_1px_var(--award-accent-glow-strong)]'
                      : 'group-hover:shadow-[0_10px_24px_-4px_rgba(0,0,0,0.75),0_0_16px_0px_var(--award-accent-halo)]'
                  }`}
                >
                  {film.backdropUrl || film.posterUrl ? (
                    <CinemaImage
                      src={resolveMediaUrl(film.backdropUrl || film.posterUrl, 420)}
                      alt={title}
                      blurhash={film.blurhash}
                      dominantColor={film.dominantColor}
                      className="h-full w-full"
                      imgClassName="cinema-img-motion object-cover opacity-100 group-hover:scale-105"
                    />
                  ) : (
                    <div className="flex h-full w-full items-center justify-center bg-gradient-to-br from-[#191D28] via-[#12151E] to-[#0D0F14]">
                      <AwardBodyIcon body={awardBody} size={24} className="text-[var(--award-accent-muted)]/35" />
                    </div>
                  )}
                </div>

                {/* Compact Emmys subtitle (wins + track) */}
                {awardBody === 'emmys' && (
                  <div className="mt-1.5 flex items-center gap-1.5 truncate text-[11px] tabular-nums text-zinc-400">
                    <span className={isActive ? 'text-[var(--award-accent-bright)]' : 'text-zinc-300'}>
                      {lang === 'zh' ? `${film.winsCount} 项大奖` : `${film.winsCount}W`}
                    </span>
                    {film.track && (
                      <>
                        <span className="text-zinc-600">·</span>
                        <span>
                          {(() => {
                            const tm = EMMY_TRACKS.find((t) => t.key === film.track);
                            return tm ? (lang === 'zh' ? tm.shortZh : tm.shortEn) : film.track;
                          })()}
                        </span>
                      </>
                    )}
                  </div>
                )}

                {/* Synchronized bottom hairline progress indicator */}
                <div className="mt-2.5 h-[2px] w-full overflow-hidden rounded-full">
                  {isActive ? (
                    canAutoPlay ? (
                      <div className="h-full w-full bg-white/[0.08]">
                        <div
                          key={`prog-${progressKey}`}
                          className="hero-progress-bar h-full w-full bg-[var(--award-accent-bright)]"
                          style={{ animationPlayState: isPaused ? 'paused' : 'running' }}
                        />
                      </div>
                    ) : (
                      <div className="h-full w-full bg-[var(--award-accent-bright)]" />
                    )
                  ) : (
                    <div className="h-full w-6 rounded-full bg-white/15 transition-colors group-hover:bg-white/35" />
                  )}
                </div>
              </button>
            );
          })}
        </div>
      </div>

      {/* Top-layer inset border ring so transformed image layers never bleed across rounded corners */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 z-30 rounded-3xl ring-1 ring-inset ring-white/[0.08]"
      />
    </div>
  );
});
