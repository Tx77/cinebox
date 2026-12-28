import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { AnimatePresence, motion } from 'motion/react';
import { ArrowRight, Pause, Play } from 'lucide-react';
import { getPrimaryScore, type HomeTrailerItem } from '@cinebox/shared';
import { resolveMediaUrl } from '../../lib/api';
import { getDisplayTitles } from '../../lib/clipboard';
import { CINEMA_EASE, sectionRevealProps } from '../../lib/motion';
import { useApp } from '../../context/AppContext';
import { CinemaImage } from '../CinemaImage';
import { RatingsRow } from '../RatingsRow';
import { ParticleTransitionCanvas, loadImageForCanvas } from './ParticleTransitionCanvas';

const TRAILER_SLIDE_MS = 6500;

interface TrailerLoungeProps {
  items: HomeTrailerItem[];
}

function formatVideoTypeLabel(type: string | null, lang: 'zh' | 'en'): string {
  const t = (type ?? '').toLowerCase();
  if (lang === 'zh') {
    if (t === 'trailer') return '预告';
    if (t === 'teaser') return '先导';
    if (t === 'clip') return '片段';
    return type || '预告';
  }
  return type || 'Trailer';
}

interface ActiveParticleTransition {
  id: number;
  fromImg: HTMLImageElement;
  toImg: HTMLImageElement;
  accentColor: string | null;
}

export function TrailerLounge({ items }: TrailerLoungeProps) {
  const { lang, openTrailer, trailerItem } = useApp();
  const [activeIdx, setActiveIdx] = useState(0);
  const [hovered, setHovered] = useState(false);
  const [manualPaused, setManualPaused] = useState(false);
  const [inView, setInView] = useState(true);
  const [transition, setTransition] = useState<ActiveParticleTransition | null>(null);
  const [tabHidden, setTabHidden] = useState(() =>
    typeof document !== 'undefined' ? document.visibilityState === 'hidden' : false
  );
  const [reducedMotion, setReducedMotion] = useState(() =>
    typeof window !== 'undefined' && window.matchMedia
      ? window.matchMedia('(prefers-reduced-motion: reduce)').matches
      : false
  );

  const sectionRef = useRef<HTMLElement | null>(null);
  const remainingRef = useRef<number>(TRAILER_SLIDE_MS);
  const startedAtRef = useRef<number>(Date.now());
  const prevKeyRef = useRef<string>('');
  const loadedImagesRef = useRef<Map<string, HTMLImageElement>>(new Map());
  const prevActiveRef = useRef<{ idx: number; imgUrl: string | null }>({ idx: -1, imgUrl: null });
  const seqRef = useRef(0);

  const firstId = items[0]?.media.id ?? null;
  useEffect(() => {
    setActiveIdx(0);
    setTransition(null);
    remainingRef.current = TRAILER_SLIDE_MS;
    prevActiveRef.current = { idx: -1, imgUrl: null };
  }, [firstId]);

  // Preload all trailer backdrop images into memory for instant particle morph transitions
  useEffect(() => {
    let alive = true;
    for (const item of items) {
      const url = resolveMediaUrl(item.media.backdropUrl || item.media.posterUrl, 1280);
      if (!url || loadedImagesRef.current.has(url)) continue;
      void loadImageForCanvas(url).then((img) => {
        if (alive && img) loadedImagesRef.current.set(url, img);
      });
    }
    return () => {
      alive = false;
    };
  }, [items]);

  useEffect(() => {
    const el = sectionRef.current;
    if (!el || typeof IntersectionObserver === 'undefined') return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries[0]) setInView(entries[0].isIntersecting);
      },
      { threshold: 0.25 }
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [items.length]);

  useEffect(() => {
    const onVisibility = () => setTabHidden(document.visibilityState === 'hidden');
    document.addEventListener('visibilitychange', onVisibility);
    return () => document.removeEventListener('visibilitychange', onVisibility);
  }, []);

  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    const onChange = (e: MediaQueryListEvent) => setReducedMotion(e.matches);
    mq.addEventListener?.('change', onChange);
    return () => mq.removeEventListener?.('change', onChange);
  }, []);

  const safeIdx = items.length > 0 ? (activeIdx < items.length ? activeIdx : 0) : 0;
  const active = items[safeIdx];
  const canAutoPlay = items.length > 1 && !reducedMotion;
  const isPaused = !canAutoPlay || hovered || manualPaused || !inView || tabHidden || Boolean(trailerItem);
  const progressKey = active ? `${active.media.id}-${active.youtubeKey}-${safeIdx}` : 'none';

  useEffect(() => {
    if (!active) return;
    if (prevKeyRef.current !== progressKey) {
      prevKeyRef.current = progressKey;
      remainingRef.current = TRAILER_SLIDE_MS;
    }
    if (isPaused) return;

    const remaining = Math.max(80, remainingRef.current);
    startedAtRef.current = Date.now();

    const timer = window.setTimeout(() => {
      remainingRef.current = TRAILER_SLIDE_MS;
      setActiveIdx((i) => (i + 1) % items.length);
    }, remaining);

    return () => {
      window.clearTimeout(timer);
      const elapsed = Date.now() - startedAtRef.current;
      remainingRef.current = Math.max(80, remaining - elapsed);
    };
  }, [active, items.length, isPaused, progressKey]);

  const selectIndex = (idx: number) => {
    remainingRef.current = TRAILER_SLIDE_MS;
    setActiveIdx(idx);
  };

  const activeImg = active
    ? resolveMediaUrl(active.media.backdropUrl || active.media.posterUrl, 1280)
    : null;

  // Trigger image-to-image particle disperse-and-coalesce transition whenever active trailer changes
  useEffect(() => {
    if (!active || !activeImg) return;
    const prev = prevActiveRef.current;
    prevActiveRef.current = { idx: safeIdx, imgUrl: activeImg };

    if (prev.idx === -1 || prev.idx === safeIdx || !prev.imgUrl || prev.imgUrl === activeImg) {
      return;
    }
    if (reducedMotion) {
      setTransition(null);
      return;
    }

    const fromCached = loadedImagesRef.current.get(prev.imgUrl);
    const toCached = loadedImagesRef.current.get(activeImg);
    if (fromCached && toCached && fromCached.naturalWidth > 0 && toCached.naturalWidth > 0) {
      const nextId = ++seqRef.current;
      setTransition({
        id: nextId,
        fromImg: fromCached,
        toImg: toCached,
        accentColor: active.media.dominantColor,
      });
      return;
    }

    let cancelled = false;
    const targetSeq = ++seqRef.current;
    void Promise.all([
      fromCached ? Promise.resolve(fromCached) : loadImageForCanvas(prev.imgUrl),
      toCached ? Promise.resolve(toCached) : loadImageForCanvas(activeImg),
    ]).then(([fImg, tImg]) => {
      if (cancelled || seqRef.current !== targetSeq) return;
      if (fImg) loadedImagesRef.current.set(prev.imgUrl!, fImg);
      if (tImg) loadedImagesRef.current.set(activeImg, tImg);
      if (fImg && tImg && fImg.naturalWidth > 0 && tImg.naturalWidth > 0) {
        setTransition({
          id: targetSeq,
          fromImg: fImg,
          toImg: tImg,
          accentColor: active.media.dominantColor,
        });
      }
    });

    return () => {
      cancelled = true;
    };
  }, [safeIdx, activeImg, active, reducedMotion]);

  if (items.length === 0 || !active) return null;

  const activeTitles = getDisplayTitles(active.media, lang);
  const activeOverview =
    lang === 'en'
      ? active.media.overviewOriginal || active.media.overviewZh
      : active.media.overviewZhRefined || active.media.overviewZh || active.media.overviewOriginal;

  return (
    <motion.section
      ref={sectionRef}
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      {...sectionRevealProps}
      className="mx-auto max-w-[1600px] px-4 md:px-10"
    >
      <div className="mb-3.5 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-baseline gap-2.5">
          <h2 className="text-[18px] font-semibold tracking-tight text-white md:text-[20px]">
            {lang === 'zh' ? '预告放映室' : 'Trailer Lounge'}
          </h2>
          <span className="hidden text-xs text-zinc-500 sm:inline">
            {lang === 'zh'
              ? '自动轮换预览 · 点击主屏播放预告'
              : 'Auto-switching preview · Click screen to play'}
          </span>
        </div>

        {canAutoPlay && (
          <button
            type="button"
            onClick={() => setManualPaused((v) => !v)}
            aria-label={
              manualPaused
                ? lang === 'zh' ? '继续自动轮换' : 'Resume auto-switch'
                : lang === 'zh' ? '暂停自动轮换' : 'Pause auto-switch'
            }
            className="inline-flex items-center gap-1.5 rounded-full bg-white/[0.05] px-2.5 py-1 text-[11px] text-zinc-300 ring-1 ring-white/[0.09] transition hover:bg-white/[0.11] hover:text-white"
          >
            {manualPaused ? (
              <>
                <Play className="h-3 w-3 fill-current" />
                {lang === 'zh' ? '继续轮换' : 'Resume'}
              </>
            ) : (
              <>
                <Pause className="h-3 w-3" />
                {lang === 'zh' ? '暂停轮换' : 'Pause'}
              </>
            )}
          </button>
        )}
      </div>

      {/* Desktop 62/38 split, Mobile/Tablet stacked with horizontal filmstrip */}
      <div className="lg:grid lg:grid-cols-[minmax(0,62fr)_minmax(0,38fr)] lg:items-stretch lg:gap-4">
        {/* Main 16:9 Projection Screen */}
        <div
          role="button"
          tabIndex={0}
          onClick={() =>
            openTrailer(active.media, active.youtubeKey, active.videoTitle, active.videoType)
          }
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              openTrailer(active.media, active.youtubeKey, active.videoTitle, active.videoType);
            }
          }}
          className="group relative aspect-video w-full cursor-pointer overflow-hidden rounded-2xl bg-[#13151B] focus:outline-none"
        >
          {transition ? (
            <CinemaImage
              key={`base-${progressKey}`}
              src={activeImg}
              alt={activeTitles.primary}
              blurhash={active.media.blurhash}
              dominantColor={active.media.dominantColor}
              className="absolute inset-0 h-full w-full"
              imgClassName="object-cover group-hover:scale-[1.03]"
            />
          ) : (
            <AnimatePresence mode="sync" initial={false}>
              <motion.div
                key={progressKey}
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.55, ease: CINEMA_EASE }}
                className="absolute inset-0"
              >
                <CinemaImage
                  src={activeImg}
                  alt={activeTitles.primary}
                  blurhash={active.media.blurhash}
                  dominantColor={active.media.dominantColor}
                  className="absolute inset-0 h-full w-full"
                  imgClassName="object-cover group-hover:scale-[1.03]"
                />
              </motion.div>
            </AnimatePresence>
          )}

          {transition && (
            <ParticleTransitionCanvas
              key={transition.id}
              fromImg={transition.fromImg}
              toImg={transition.toImg}
              accentColor={transition.accentColor}
              durationMs={1050}
              onComplete={() =>
                setTransition((cur) => (cur?.id === transition.id ? null : cur))
              }
              onError={() => setTransition(null)}
            />
          )}

          <div className="pointer-events-none absolute inset-0 z-[2] bg-gradient-to-t from-[#0B0C10]/95 via-[#0B0C10]/25 to-[#0B0C10]/20" />

          {/* Top-left real metadata badges (solid dark surface, no backdrop-filter) */}
          <div className="absolute left-3.5 top-3.5 z-[3] flex items-center gap-1.5">
            <span className="rounded-full bg-[#0B0C10]/78 px-2.5 py-0.5 text-[11px] font-medium text-zinc-100 ring-1 ring-white/12">
              {formatVideoTypeLabel(active.videoType, lang)}
            </span>
            {active.language && (
              <span className="rounded-full bg-[#0B0C10]/78 px-2 py-0.5 text-[10px] font-medium uppercase tracking-wider text-zinc-300 ring-1 ring-white/12">
                {active.language}
              </span>
            )}
          </div>

          {/* Centered Play Button */}
          <span className="cinema-card-motion absolute left-1/2 top-1/2 z-[3] flex h-14 w-14 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full bg-white text-black shadow-2xl group-hover:scale-[1.08] group-hover:bg-zinc-100 md:h-16 md:w-16">
            <Play className="ml-0.5 h-6 w-6 fill-current md:h-7 md:w-7" />
          </span>

          {/* Bottom Info Bar */}
          <div className="absolute inset-x-0 bottom-0 z-[3] flex items-end justify-between gap-4 p-4 md:p-6">
            <AnimatePresence mode="wait" initial={false}>
              <motion.div
                key={`info-${progressKey}`}
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -8 }}
                transition={{ duration: 0.28, ease: CINEMA_EASE }}
                className="min-w-0 flex-1"
              >
                <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
                  <h3 className="truncate text-lg font-bold tracking-tight text-white md:text-2xl">
                    {activeTitles.primary}
                  </h3>
                  {active.media.releaseYear && (
                    <span className="text-xs text-zinc-300 tabular-nums md:text-sm">
                      {active.media.releaseYear}
                    </span>
                  )}
                </div>
                <RatingsRow
                  ratings={active.media.ratings}
                  compact
                  className="mt-1 text-xs md:text-[13px]"
                />
                {activeOverview && (
                  <p className="mt-1.5 hidden line-clamp-1 max-w-2xl text-xs text-zinc-300/90 sm:block md:text-[13px]">
                    {activeOverview}
                  </p>
                )}
              </motion.div>
            </AnimatePresence>

            <Link
              to={`/media/${active.media.id}`}
              onClick={(e) => e.stopPropagation()}
              className="inline-flex shrink-0 items-center gap-1 rounded-full bg-[#0B0C10]/78 px-3 py-1.5 text-xs font-medium text-zinc-100 ring-1 ring-white/15 transition hover:bg-white hover:text-black"
            >
              {lang === 'zh' ? '详情' : 'Details'}
              <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </div>
        </div>

        {/* Desktop Right 38% Playlist (5 compact rows, solid dark surface, no backdrop-filter) */}
        <div className="hidden lg:flex lg:flex-col lg:justify-between lg:gap-2 lg:py-0.5">
          {items.map((item, idx) => {
            const isActive = idx === safeIdx;
            const titles = getDisplayTitles(item.media, lang);
            const score = getPrimaryScore(item.media);
            const thumb = resolveMediaUrl(item.media.backdropUrl || item.media.posterUrl, 320);
            return (
              <button
                key={`${item.media.id}-${item.youtubeKey}`}
                type="button"
                onClick={() => selectIndex(idx)}
                className={`cinema-card-motion group relative flex min-w-0 flex-1 origin-center items-center gap-3 overflow-hidden rounded-xl p-2 text-left hover:z-10 hover:scale-[1.028] hover:shadow-[0_14px_34px_rgba(0,0,0,0.58)] focus:outline-none ${
                  isActive
                    ? 'scale-[1.012] bg-[#1D212D]'
                    : 'bg-[#13151B] hover:bg-[#191D28]'
                }`}
              >
                <div
                  className={`cinema-card-motion relative aspect-video w-[96px] shrink-0 overflow-hidden rounded-lg bg-zinc-900 xl:w-[108px] ${
                    isActive ? 'opacity-100' : 'opacity-75 group-hover:opacity-100'
                  }`}
                >
                  <CinemaImage
                    src={thumb}
                    alt={titles.primary}
                    blurhash={item.media.blurhash}
                    dominantColor={item.media.dominantColor}
                    className="absolute inset-0 h-full w-full"
                    imgClassName="object-cover group-hover:scale-[1.06]"
                  />
                  {isActive && (
                    canAutoPlay ? (
                      <span
                        key={progressKey}
                        className="trailer-progress-bar pointer-events-none absolute inset-x-0 bottom-0 h-[2px] bg-white"
                        style={{ animationPlayState: isPaused ? 'paused' : 'running' }}
                      />
                    ) : (
                      <span className="pointer-events-none absolute inset-x-0 bottom-0 h-[2px] bg-white" />
                    )
                  )}
                </div>

                <div className="min-w-0 flex-1">
                  <div className="truncate text-[13px] font-semibold text-white xl:text-sm">
                    {titles.primary}
                  </div>
                  <div className="mt-1 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[11px] text-zinc-400 tabular-nums">
                    <span>{formatVideoTypeLabel(item.videoType, lang)}</span>
                    {item.media.releaseYear && (
                      <>
                        <span className="text-zinc-600">·</span>
                        <span>{item.media.releaseYear}</span>
                      </>
                    )}
                    {score && (
                      <>
                        <span className="text-zinc-600">·</span>
                        <span className="text-zinc-200">{score.value}</span>
                      </>
                    )}
                  </div>
                  <div className="mt-0.5 truncate text-[11px] text-zinc-500">
                    {item.videoTitle}
                  </div>
                </div>
              </button>
            );
          })}
        </div>
      </div>

      {/* Mobile & Tablet Horizontal Filmstrip */}
      <div className="no-scrollbar mt-3 flex gap-2.5 overflow-x-auto pb-1 lg:hidden">
        {items.map((item, idx) => {
          const isActive = idx === safeIdx;
          const titles = getDisplayTitles(item.media, lang);
          const thumb = resolveMediaUrl(item.media.backdropUrl || item.media.posterUrl, 320);
          return (
            <button
              key={`${item.media.id}-${item.youtubeKey}`}
              type="button"
              onClick={() => selectIndex(idx)}
              className="w-[136px] shrink-0 text-left focus:outline-none sm:w-[156px]"
            >
              <div
                className={`cinema-card-motion relative aspect-video w-full overflow-hidden rounded-lg bg-zinc-900 ${
                  isActive ? 'opacity-100' : 'opacity-55 hover:opacity-85'
                }`}
              >
                <CinemaImage
                  src={thumb}
                  alt={titles.primary}
                  blurhash={item.media.blurhash}
                  dominantColor={item.media.dominantColor}
                  className="absolute inset-0 h-full w-full"
                  imgClassName="object-cover"
                />
                {isActive && (
                  canAutoPlay ? (
                    <span
                      key={`m-${progressKey}`}
                      className="trailer-progress-bar pointer-events-none absolute inset-x-0 bottom-0 h-[2px] bg-white"
                      style={{ animationPlayState: isPaused ? 'paused' : 'running' }}
                    />
                  ) : (
                    <span className="pointer-events-none absolute inset-x-0 bottom-0 h-[2px] bg-white" />
                  )
                )}
              </div>
              <div
                className={`mt-1.5 truncate text-xs ${
                  isActive ? 'font-semibold text-white' : 'text-zinc-400'
                }`}
              >
                {titles.primary}
              </div>
            </button>
          );
        })}
      </div>
    </motion.section>
  );
}
