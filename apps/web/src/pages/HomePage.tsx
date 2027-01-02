import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import useEmblaCarousel from 'embla-carousel-react';
import { AnimatePresence, LayoutGroup, motion } from 'motion/react';
import {
  ArrowRight,
  Check,
  ChevronLeft,
  ChevronRight,
  Info,
  Play,
  Plus,
  RefreshCw,
  RotateCcw,
  Settings2,
  Shuffle,
  Sparkles,
  WifiOff,
} from 'lucide-react';
import { getGenreLabel, type MediaCard, type Top10TabKey } from '@cinebox/shared';
import { api, resolveMediaUrl } from '../lib/api';
import { formatRuntime, getDisplayTitles } from '../lib/clipboard';
import { clampAmbientColor, getLocalDayString } from '../lib/color';
import { useApp } from '../context/AppContext';
import { useUpdateMediaState } from '../hooks/useUpdateMediaState';
import { RatingsRow } from '../components/RatingsRow';
import { MediaCardLandscape } from '../components/MediaCardLandscape';
import { CinemaImage } from '../components/CinemaImage';
import { CinemaLoader } from '../components/CinemaLoader';
import { ProviderBadge } from '../components/ProviderBadge';
import { TonightStage } from '../components/home/TonightStage';
import { HomeAwardsShowcase } from '../components/home/HomeAwardsShowcase';
import { TrailerLounge } from '../components/home/TrailerLounge';
import { CINEMA_EASE, TAB_SPRING, sectionRevealProps } from '../lib/motion';

const HERO_SLIDE_MS = 7500;

function LandscapeRow({
  title,
  subtitle,
  toAll,
  headerRight,
  items,
  showEpisodeBadge = false,
}: {
  title: string;
  subtitle?: string;
  toAll?: string;
  headerRight?: React.ReactNode;
  items: MediaCard[];
  showEpisodeBadge?: boolean;
}) {
  const [emblaRef, emblaApi] = useEmblaCarousel({ align: 'start', dragFree: true });
  const { lang } = useApp();

  if (items.length === 0) return null;

  return (
    <motion.section {...sectionRevealProps} className="mx-auto max-w-[1600px] px-4 md:px-10">
      <div className="mb-3.5 flex flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 flex-wrap items-baseline gap-x-2.5 gap-y-0.5">
          <h2 className="text-[18px] font-semibold tracking-tight text-white md:text-[20px]">
            {title}
          </h2>
          {subtitle && (
            <span className="text-xs text-zinc-400 tabular-nums">{subtitle}</span>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {headerRight}
          <div className="hidden items-center gap-1 md:flex">
            <button
              type="button"
              aria-label="Previous"
              onClick={() => emblaApi?.scrollPrev()}
              className="flex h-7 w-7 items-center justify-center rounded-full border border-white/10 bg-white/5 text-zinc-300 transition hover:bg-white/15 hover:text-white"
            >
              <ChevronLeft className="h-4 w-4" />
            </button>
            <button
              type="button"
              aria-label="Next"
              onClick={() => emblaApi?.scrollNext()}
              className="flex h-7 w-7 items-center justify-center rounded-full border border-white/10 bg-white/5 text-zinc-300 transition hover:bg-white/15 hover:text-white"
            >
              <ChevronRight className="h-4 w-4" />
            </button>
          </div>
          {toAll && (
            <Link
              to={toAll}
              className="inline-flex items-center gap-1 text-xs text-zinc-400 transition hover:text-white"
            >
              {lang === 'zh' ? '全部' : 'All'}
              <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          )}
        </div>
      </div>

      <div ref={emblaRef} className="-my-4 overflow-hidden py-4">
        <div className="flex gap-3.5 md:gap-4">
          {items.map((item) => (
            <div
              key={item.id}
              className="min-w-0 flex-[0_0_76%] sm:flex-[0_0_46%] lg:flex-[0_0_24.2%]"
            >
              <MediaCardLandscape item={item} showEpisodeBadge={showEpisodeBadge} />
            </div>
          ))}
        </div>
      </div>
    </motion.section>
  );
}

export function HomePage() {
  const { lang, openTrailer, setSettingsOpen, toast, readOnly, searchOpen, settingsOpen, trailerItem } =
    useApp();
  const qc = useQueryClient();
  const updateState = useUpdateMediaState();
  const localDay = useMemo(() => getLocalDayString(), []);
  const [customSeed, setCustomSeed] = useState<string | undefined>(undefined);
  const [heroIdx, setHeroIdx] = useState(0);
  const [heroDir, setHeroDir] = useState<1 | -1>(1);
  const [dragOffset, setDragOffset] = useState(0);
  const [paused, setPaused] = useState(false);
  const [shuffleSpin, setShuffleSpin] = useState(false);

  const heroSectionRef = useRef<HTMLElement | null>(null);
  const touchRef = useRef<{ x: number; y: number; time: number; lock: 'h' | 'v' | null } | null>(null);
  const slideRemainingRef = useRef<number>(HERO_SLIDE_MS);
  const slideStartedAtRef = useRef<number>(Date.now());
  const prevHeroKeyRef = useRef<string>('');

  const [top10Ref, top10EmblaApi] = useEmblaCarousel({ align: 'start', dragFree: true });
  const [recRef] = useEmblaCarousel({ align: 'start', dragFree: true });
  const [top10Tab, setTop10Tab] = useState<Top10TabKey | null>(null);

  const homeQuery = useQuery({
    queryKey: ['home', localDay, customSeed ?? ''],
    queryFn: () => api.getHome({ day: localDay, seed: customSeed }),
    placeholderData: keepPreviousData,
  });

  const seedMutation = useMutation({
    mutationFn: api.seedDemo,
    onSuccess: (res) => {
      void qc.invalidateQueries({ queryKey: ['home'] });
      void qc.invalidateQueries({ queryKey: ['catalog'] });
      void qc.invalidateQueries({ queryKey: ['lists'] });
      void qc.invalidateQueries({ queryKey: ['people'] });
      toast(lang === 'zh' ? `已载入 ${res.count} 部演示片库` : `Loaded ${res.count} demo titles`);
    },
    onError: (err) => {
      toast(
        lang === 'zh'
          ? `加载失败：${err instanceof Error ? err.message : '无法连接后端服务'}`
          : `Failed to seed demo library: ${err instanceof Error ? err.message : 'Server unreachable'}`
      );
    },
  });

  const heroList = homeQuery.data?.hero ?? [];
  const safeHeroIdx = heroList.length > 0 ? heroIdx % heroList.length : 0;

  const top10Boards = homeQuery.data?.top10Boards;
  const availableTop10Tabs = useMemo(
    () =>
      (
        [
          { key: 'recent', zh: '近期高分', en: 'Recent', to: '/catalog?section=top_rated&topScope=recent&sort=rating' },
          { key: 'movie', zh: '电影榜', en: 'Movies', to: '/catalog?section=top_rated&type=movie&sort=rating' },
          { key: 'tv', zh: '剧集榜', en: 'TV', to: '/catalog?section=top_rated&type=tv&sort=rating' },
          { key: 'all_time', zh: '全站殿堂', en: 'All-Time', to: '/catalog?section=top_rated&sort=rating' },
        ] as const
      ).filter((t) => (top10Boards?.[t.key]?.length ?? 0) > 0),
    [top10Boards]
  );

  const defaultTop10Tab: Top10TabKey =
    (top10Boards?.recent?.length ?? 0) >= 6 ? 'recent' : 'all_time';
  const activeTop10Tab: Top10TabKey =
    top10Tab && (top10Boards?.[top10Tab]?.length ?? 0) > 0
      ? top10Tab
      : availableTop10Tabs.some((t) => t.key === defaultTop10Tab)
        ? defaultTop10Tab
        : availableTop10Tabs[0]?.key ?? 'all_time';
  const activeTop10Items =
    top10Boards?.[activeTop10Tab] ?? homeQuery.data?.top10 ?? [];
  const activeTop10AllUrl =
    availableTop10Tabs.find((t) => t.key === activeTop10Tab)?.to ??
    '/catalog?section=top_rated&sort=rating';

  useEffect(() => {
    top10EmblaApi?.scrollTo(0, true);
  }, [activeTop10Tab, top10EmblaApi]);

  const stepHero = useCallback(
    (delta: 1 | -1) => {
      if (heroList.length <= 1) return;
      setHeroDir(delta);
      slideRemainingRef.current = HERO_SLIDE_MS;
      setHeroIdx((i) => (i + delta + heroList.length) % heroList.length);
    },
    [heroList.length]
  );

  const jumpHero = useCallback(
    (targetIdx: number) => {
      if (heroList.length <= 1) return;
      if (targetIdx === safeHeroIdx) return;
      setHeroDir(targetIdx > safeHeroIdx ? 1 : -1);
      slideRemainingRef.current = HERO_SLIDE_MS;
      setHeroIdx(targetIdx);
    },
    [heroList.length, safeHeroIdx]
  );

  const handleShuffleBatch = () => {
    setShuffleSpin(true);
    setHeroIdx(0);
    slideRemainingRef.current = HERO_SLIDE_MS;
    setCustomSeed(`s${Date.now().toString(36)}`);
    window.setTimeout(() => setShuffleSpin(false), 450);
  };

  const handleResetBatch = () => {
    setHeroIdx(0);
    slideRemainingRef.current = HERO_SLIDE_MS;
    setCustomSeed(undefined);
  };

  const handleHeroTouchStart = (e: React.TouchEvent<HTMLElement>) => {
    if (heroList.length <= 1 || e.touches.length !== 1) return;
    const t = e.touches[0];
    touchRef.current = { x: t.clientX, y: t.clientY, time: Date.now(), lock: null };
    setPaused(true);
  };

  const handleHeroTouchMove = (e: React.TouchEvent<HTMLElement>) => {
    const start = touchRef.current;
    if (!start || e.touches.length !== 1) return;
    const t = e.touches[0];
    const dx = t.clientX - start.x;
    const dy = t.clientY - start.y;

    if (start.lock === null && (Math.abs(dx) > 8 || Math.abs(dy) > 8)) {
      start.lock = Math.abs(dx) > Math.abs(dy) * 1.15 ? 'h' : 'v';
    }
    if (start.lock === 'h') {
      const clamped = Math.max(-72, Math.min(72, dx * 0.32));
      setDragOffset(clamped);
    }
  };

  const handleHeroTouchEnd = (e: React.TouchEvent<HTMLElement>) => {
    const start = touchRef.current;
    touchRef.current = null;
    setDragOffset(0);
    setPaused(false);
    if (!start || start.lock !== 'h' || heroList.length <= 1) return;
    const t = e.changedTouches[0];
    if (!t) return;
    const dx = t.clientX - start.x;
    const elapsed = Math.max(1, Date.now() - start.time);
    const velocity = Math.abs(dx) / elapsed;
    if (Math.abs(dx) >= 42 || (Math.abs(dx) >= 22 && velocity > 0.35)) {
      stepHero(dx < 0 ? 1 : -1);
    }
  };

  // Synchronized pause/resume timer matching the 2px scaleX progress bar
  const heroProgressKey = `${heroList[safeHeroIdx]?.id ?? 'none'}-${safeHeroIdx}-${homeQuery.data?.seed ?? ''}`;
  useEffect(() => {
    if (prevHeroKeyRef.current !== heroProgressKey) {
      prevHeroKeyRef.current = heroProgressKey;
      slideRemainingRef.current = HERO_SLIDE_MS;
    }
    if (heroList.length <= 1 || paused) return;

    const remaining = Math.max(80, slideRemainingRef.current);
    slideStartedAtRef.current = Date.now();

    const timer = window.setTimeout(() => {
      slideRemainingRef.current = HERO_SLIDE_MS;
      setHeroDir(1);
      setHeroIdx((i) => (i + 1) % heroList.length);
    }, remaining);

    return () => {
      window.clearTimeout(timer);
      const elapsed = Date.now() - slideStartedAtRef.current;
      slideRemainingRef.current = Math.max(80, remaining - elapsed);
    };
  }, [heroList.length, paused, heroProgressKey]);

  // Keyboard ArrowLeft / ArrowRight switching when focused on Hero or near top of page
  useEffect(() => {
    if (heroList.length <= 1) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
      if (searchOpen || settingsOpen || trailerItem) return;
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

      const heroEl = heroSectionRef.current;
      const focusInsideHero = Boolean(heroEl && target && heroEl.contains(target));
      const nearTop = window.scrollY < 480;
      if (!focusInsideHero && !nearTop) return;

      e.preventDefault();
      stepHero(e.key === 'ArrowRight' ? 1 : -1);
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [heroList.length, searchOpen, settingsOpen, trailerItem, stepHero]);

  // Delay preloading the NEXT hero backdrop so active hero gets full initial bandwidth
  useEffect(() => {
    if (heroList.length <= 1) return;
    const nextItem = heroList[(safeHeroIdx + 1) % heroList.length];
    const url = resolveMediaUrl(nextItem?.backdropUrl ?? null, 1600);
    if (!url) return;
    const timer = window.setTimeout(() => {
      const preload = new Image();
      preload.src = url;
    }, 600);
    return () => window.clearTimeout(timer);
  }, [heroList, safeHeroIdx]);

  if (homeQuery.isLoading) {
    return <CinemaLoader fullPage />;
  }

  if (homeQuery.isError) {
    return (
      <div className="flex min-h-[82vh] items-center justify-center px-6 pt-20">
        <div className="max-w-lg rounded-3xl border border-white/10 bg-[#13151B] p-8 text-center shadow-2xl">
          <div className="mx-auto mb-5 flex h-14 w-14 items-center justify-center rounded-2xl bg-red-500/15 text-red-300">
            <WifiOff className="h-6 w-6" />
          </div>
          <h1 className="text-2xl font-bold tracking-tight text-white">
            {lang === 'zh' ? '无法连接 Cinebox 后端服务' : 'Cannot Connect to Cinebox Server'}
          </h1>
          <p className="mt-3 text-sm leading-relaxed text-zinc-400">
            {lang === 'zh'
              ? '当前无法访问本地后端 API，请确认已运行 pnpm start 或 pnpm dev，然后重试。'
              : 'Unable to reach the local backend API. Please ensure pnpm start or pnpm dev is running, then retry.'}
          </p>
          <p className="mt-2 text-xs text-zinc-500">
            {homeQuery.error instanceof Error ? homeQuery.error.message : ''}
          </p>
          <div className="mt-7 flex justify-center">
            <button
              type="button"
              onClick={() => void homeQuery.refetch()}
              className="inline-flex items-center justify-center gap-2 rounded-full bg-white px-6 py-2.5 text-sm font-semibold text-black transition hover:bg-zinc-200"
            >
              <RefreshCw className={`h-4 w-4 ${homeQuery.isFetching ? 'animate-spin' : ''}`} />
              {lang === 'zh' ? '重新连接' : 'Reconnect'}
            </button>
          </div>
        </div>
      </div>
    );
  }

  const data = homeQuery.data;
  if (!data || data.stats.totalItems === 0) {
    return (
      <div className="flex min-h-[82vh] items-center justify-center px-6 pt-20">
        <div className="max-w-lg rounded-3xl border border-white/10 bg-[#13151B] p-8 text-center shadow-2xl">
          <div className="mx-auto mb-5 flex h-14 w-14 items-center justify-center rounded-2xl bg-white/10 text-white">
            <Sparkles className="h-6 w-6" />
          </div>
          <h1 className="text-2xl font-bold tracking-tight text-white">
            {lang === 'zh' ? '欢迎来到 Cinebox 私人片库' : 'Welcome to Cinebox'}
          </h1>
          <p className="mt-3 text-sm leading-relaxed text-zinc-400">
            {readOnly
              ? lang === 'zh'
                ? '当前为只读展示模式，片库暂未收录影片。'
                : 'This library is in read-only showcase mode and currently has no titles.'
              : lang === 'zh'
                ? '当前本地片库为空。你可以立即载入 18 部高质感演示片库体验完整交互，或打开控制台填写 TMDB API Key 与代理一键初始化真实片库。'
                : 'Your library is currently empty. Load 18 curated demo titles to explore instantly, or open Console to configure your TMDB API Key.'}
          </p>
          {!readOnly && (
            <div className="mt-7 flex flex-col gap-3 sm:flex-row sm:justify-center">
              <button
                type="button"
                disabled={seedMutation.isPending}
                onClick={() => seedMutation.mutate()}
                className="rounded-full bg-white px-6 py-2.5 text-sm font-semibold text-black transition hover:bg-zinc-200 disabled:opacity-60"
              >
                {seedMutation.isPending
                  ? lang === 'zh'
                    ? '正在生成演示片库...'
                    : 'Seeding...'
                  : lang === 'zh'
                    ? '一键加载 18 部演示片库'
                    : 'Load Demo Library'}
              </button>
              <button
                type="button"
                onClick={() => setSettingsOpen(true)}
                className="inline-flex items-center justify-center gap-2 rounded-full border border-white/20 bg-white/5 px-6 py-2.5 text-sm font-medium text-white transition hover:bg-white/15"
              >
                <Settings2 className="h-4 w-4" />
                {lang === 'zh' ? '配置 TMDB Key' : 'Configure TMDB'}
              </button>
            </div>
          )}
        </div>
      </div>
    );
  }

  const activeHero = heroList[safeHeroIdx];
  const heroTitles = activeHero ? getDisplayTitles(activeHero, lang) : { primary: '', secondary: null };
  const heroInList =
    activeHero?.userState?.status === 'watchlist' || activeHero?.userState?.status === 'watching';
  const heroMetaParts = activeHero
    ? [
        activeHero.releaseYear ? String(activeHero.releaseYear) : null,
        formatRuntime(activeHero.runtimeMinutes, lang),
        activeHero.genres.slice(0, 2).map((g) => getGenreLabel(g, lang)).join(' · ') || null,
        activeHero.episodeStatus || activeHero.certification || null,
      ].filter(Boolean)
    : [];
  const heroOverview = activeHero
    ? lang === 'en'
      ? activeHero.overviewOriginal || activeHero.overviewZh
      : activeHero.overviewZhRefined || activeHero.overviewZh || activeHero.overviewOriginal
    : null;
  const heroKicker = activeHero ? (lang === 'zh' ? activeHero.kickerZh : activeHero.kickerEn) : '';
  const heroReason = activeHero ? (lang === 'zh' ? activeHero.reasonZh : activeHero.reasonEn) : '';
  const heroAmbientGlow = clampAmbientColor(activeHero?.dominantColor, 0.38);

  const formattedDay = data.curatedDay.replaceAll('-', '.');
  const recAnchorLabel = data.recommended
    ? lang === 'zh'
      ? data.recommended.anchorTitleZh || data.recommended.anchorTitleOriginal
      : data.recommended.anchorTitleOriginal || data.recommended.anchorTitleZh
    : '';
  const recHeading = readOnly
    ? lang === 'zh'
      ? `延伸片单 · 类似《${recAnchorLabel}》`
      : `Related Picks · Like ${recAnchorLabel}`
    : lang === 'zh'
      ? `因为你喜欢《${recAnchorLabel}》`
      : `Because you liked ${recAnchorLabel}`;

  return (
    <div className="bg-[#0B0C10]">
      {/* 1. Hero Screening Room */}
      {activeHero && (
        <section
          ref={heroSectionRef}
          tabIndex={-1}
          className="relative h-[68vh] min-h-[500px] max-h-[760px] w-full overflow-hidden bg-[#0B0C10] touch-pan-y select-none focus:outline-none"
          onMouseEnter={() => setPaused(true)}
          onMouseLeave={() => setPaused(false)}
          onTouchStart={handleHeroTouchStart}
          onTouchMove={handleHeroTouchMove}
          onTouchEnd={handleHeroTouchEnd}
          onTouchCancel={() => {
            touchRef.current = null;
            setDragOffset(0);
            setPaused(false);
          }}
        >
          <div
            className="absolute -inset-px"
            style={{
              transform: dragOffset ? `translateX(${dragOffset}px)` : undefined,
              transition: dragOffset ? 'none' : 'transform 260ms cubic-bezier(0.22, 1, 0.36, 1)',
            }}
          >
            <AnimatePresence mode="sync" initial={false}>
              <motion.div
                key={activeHero.id}
                initial={{ opacity: 0, scale: 1.05 }}
                animate={{ opacity: 1, scale: 1 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.78, ease: CINEMA_EASE }}
                className="absolute inset-0"
              >
                <CinemaImage
                  src={resolveMediaUrl(activeHero.backdropUrl, 1600)}
                  alt={heroTitles.primary}
                  blurhash={activeHero.blurhash}
                  dominantColor={activeHero.dominantColor}
                  priority
                  className="absolute inset-0 h-full w-full"
                  imgClassName="object-cover"
                />
              </motion.div>
            </AnimatePresence>
          </div>

          {/* Clamped ambient radial glow layer strictly BELOW dark gradient scrims */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0"
            style={{
              background: `radial-gradient(60% 75% at 18% 72%, ${heroAmbientGlow} 0%, rgba(11, 12, 16, 0) 70%)`,
            }}
          />

          {/* Cinematic layered dark scrims */}
          <div className="pointer-events-none absolute inset-0 bg-gradient-to-r from-[#0B0C10]/95 via-[#0B0C10]/58 to-transparent" />
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0"
            style={{
              background:
                'linear-gradient(to top, #0B0C10 0%, #0B0C10 10%, rgba(11, 12, 16, 0.88) 24%, rgba(11, 12, 16, 0.34) 50%, rgba(11, 12, 16, 0.08) 76%, rgba(11, 12, 16, 0.5) 100%)',
            }}
          />

          <div className="absolute inset-x-0 bottom-0 mx-auto max-w-[1600px] px-4 pb-12 pt-20 md:px-10 md:pb-16">
            <AnimatePresence mode="wait" initial={false}>
              <motion.div
                key={activeHero.id}
                initial={{ opacity: 0, x: heroDir * 24 }}
                animate={{ opacity: 1, x: 0 }}
                exit={{ opacity: 0, x: heroDir * -18 }}
                transition={{ duration: 0.34, ease: CINEMA_EASE }}
                className="max-w-xl"
                style={{
                  transform: dragOffset ? `translateX(${dragOffset * 0.45}px)` : undefined,
                }}
              >
                {/* Curated Slot Eyebrow */}
                {(heroKicker || heroReason) && (
                  <div className="mb-2.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] font-medium tracking-[0.16em] text-zinc-300 uppercase tabular-nums">
                    <span className="rounded-full bg-[#0B0C10]/70 px-2.5 py-0.5 text-white ring-1 ring-white/15">
                      {heroKicker}
                    </span>
                    {heroReason && (
                      <span className="tracking-normal normal-case text-zinc-300/90">
                        {heroReason}
                      </span>
                    )}
                  </div>
                )}

                <div className="mb-2.5 flex flex-wrap items-center gap-x-2 gap-y-1.5 text-xs text-zinc-300 tabular-nums md:text-[13px]">
                  {heroMetaParts.map((part, i) => (
                    <span key={`${part}-${i}`} className="inline-flex items-center gap-2">
                      {i > 0 && <span className="text-zinc-500">·</span>}
                      <span>{part}</span>
                    </span>
                  ))}
                  {activeHero.providers[0] && (
                    <ProviderBadge
                      providerKey={activeHero.providers[0]}
                      variant="prominent"
                      clickable
                      className="ml-1"
                    />
                  )}
                </div>

                <h1 className="line-clamp-2 text-4xl font-bold tracking-tight text-white md:text-6xl">
                  {heroTitles.primary}
                </h1>
                {heroTitles.secondary && (
                  <p className="mt-1.5 truncate text-sm font-medium uppercase tracking-[0.22em] text-zinc-200/80 md:text-lg">
                    {heroTitles.secondary}
                  </p>
                )}

                <RatingsRow ratings={activeHero.ratings} className="mt-3 text-xs md:text-[13px]" />

                {heroOverview && (
                  <p className="mt-3 line-clamp-2 text-sm leading-relaxed text-zinc-200/90 md:text-[15px]">
                    {heroOverview}
                  </p>
                )}

                <div className="mt-6 flex flex-wrap items-center gap-3">
                  <button
                    type="button"
                    onClick={() => openTrailer(activeHero)}
                    className="inline-flex items-center gap-2 rounded-full bg-white px-6 py-2.5 text-sm font-semibold text-black shadow-lg transition hover:bg-zinc-200"
                  >
                    <Play className="h-4 w-4 fill-current" />
                    {lang === 'zh' ? '播放预告' : 'Play Trailer'}
                  </button>

                  <Link
                    to={`/media/${activeHero.id}`}
                    className="inline-flex items-center gap-2 rounded-full border border-white/25 bg-[#0B0C10]/65 px-5 py-2.5 text-sm font-medium text-white transition hover:bg-white/20"
                  >
                    <Info className="h-4 w-4" />
                    {lang === 'zh' ? '详情' : 'Details'}
                  </Link>

                  {!readOnly && (
                    <button
                      type="button"
                      aria-label={heroInList ? '移出片单' : '加入想看'}
                      onClick={() =>
                        updateState.mutate({
                          mediaId: activeHero.id,
                          status: heroInList ? null : 'watchlist',
                        })
                      }
                      className={`flex h-10 w-10 items-center justify-center rounded-full border transition ${
                        heroInList
                          ? 'border-white/50 bg-white/25 text-white'
                          : 'border-white/25 bg-[#0B0C10]/65 text-white hover:bg-white/20'
                      }`}
                    >
                      {heroInList ? <Check className="h-4 w-4" /> : <Plus className="h-4 w-4" />}
                    </button>
                  )}
                </div>
              </motion.div>
            </AnimatePresence>

            {/* xl+: 5-thumbnail 16:9 filmstrip dock with synchronized 2px scaleX progress bar (no backdrop-filter) */}
            {heroList.length > 1 && (
              <div
                aria-label={lang === 'zh' ? '放映席位切换' : 'Hero slides'}
                className="hidden xl:absolute xl:bottom-14 xl:right-10 xl:flex xl:items-center xl:gap-2.5"
              >
                {heroList.map((h, i) => {
                  const active = i === safeHeroIdx;
                  const hTitle = getDisplayTitles(h, lang).primary;
                  return (
                    <button
                      key={h.id}
                      type="button"
                      aria-label={`${lang === 'zh' ? h.kickerZh : h.kickerEn}: ${hTitle}`}
                      aria-current={active ? 'true' : undefined}
                      onClick={() => jumpHero(i)}
                      className={`cinema-card-motion group relative aspect-video w-[92px] overflow-hidden rounded-lg bg-[#13151B] focus:outline-none ${
                        active
                          ? 'scale-[1.06] opacity-100 shadow-xl'
                          : 'opacity-55 hover:scale-[1.05] hover:opacity-95'
                      }`}
                    >
                      <CinemaImage
                        src={resolveMediaUrl(h.backdropUrl || h.posterUrl, 320)}
                        alt={hTitle}
                        blurhash={h.blurhash}
                        dominantColor={h.dominantColor}
                        className="absolute inset-0 h-full w-full"
                        imgClassName="object-cover"
                      />
                      <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/75 via-transparent to-transparent" />
                      {active && (
                        <span
                          key={heroProgressKey}
                          className="hero-progress-bar pointer-events-none absolute inset-x-0 bottom-0 h-[2px] bg-white"
                          style={{ animationPlayState: paused ? 'paused' : 'running' }}
                        />
                      )}
                    </button>
                  );
                })}
              </div>
            )}

            {/* < xl: Slim progress dot indicators (prevents collision at 768–1279px) */}
            {heroList.length > 1 && (
              <div className="mt-4 flex items-center gap-1 md:absolute md:bottom-14 md:right-10 md:mt-0 xl:hidden">
                {heroList.map((h, i) => {
                  const active = i === safeHeroIdx;
                  return (
                    <button
                      key={h.id}
                      type="button"
                      aria-label={`Hero slide ${i + 1}`}
                      onClick={() => jumpHero(i)}
                      className="group flex items-center px-0.5 py-2"
                    >
                      <span
                        className={`block h-1 rounded-full transition-all ${
                          active ? 'w-8 bg-white' : 'w-2.5 bg-white/30 group-hover:bg-white/60'
                        }`}
                      />
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        </section>
      )}

      <div className="relative z-10 -mt-1 space-y-10 bg-[#0B0C10] pt-10 md:space-y-12 md:pt-12">
      {/* 2. Conditional Row: Currently Watching TV shows */}
      {data.watching.length > 0 && (
        <LandscapeRow
          title={lang === 'zh' ? '正在追更' : 'Continue Tracking'}
          toAll="/lists?tab=watching"
          items={data.watching}
          showEpisodeBadge
        />
      )}

      {/* 3. Trending 16:9 Row with daily screening stamp & batch shuffle */}
      <LandscapeRow
        title={lang === 'zh' ? '正在热播 · 精选' : 'Trending & Featured'}
        toAll="/catalog?section=trending&sort=popularity"
        items={data.trending}
        headerRight={
          <div className="flex items-center gap-2 text-xs">
            <span className="hidden text-zinc-400 tabular-nums sm:inline">
              {formattedDay} · {lang === 'zh' ? '今日放映单' : "Today's Slate"}
            </span>
            <button
              type="button"
              disabled={homeQuery.isFetching}
              onClick={handleShuffleBatch}
              className="inline-flex items-center gap-1.5 rounded-full bg-[#13151B] px-3 py-1 text-xs font-medium text-zinc-200 ring-1 ring-white/12 transition hover:bg-white/12 hover:text-white disabled:opacity-60"
            >
              <Shuffle className={`h-3 w-3 transition-transform ${shuffleSpin || homeQuery.isFetching ? 'rotate-180' : ''}`} />
              {lang === 'zh' ? '换一批' : 'Shuffle'}
            </button>
            {data.isCustomSeed && (
              <button
                type="button"
                onClick={handleResetBatch}
                className="inline-flex items-center gap-1 rounded-full bg-white/[0.06] px-2.5 py-1 text-xs text-zinc-300 ring-1 ring-white/10 transition hover:bg-white/14 hover:text-white"
              >
                <RotateCcw className="h-3 w-3" />
                {lang === 'zh' ? '还原今日' : 'Reset'}
              </button>
            )}
          </div>
        }
      />

      {/* 4. Tonight's Screening Desk (fused Daily Pick + Mood Picker) */}
      <TonightStage
        initial={data.tonightInitial}
        curatedDay={data.curatedDay}
        watchlistCount={data.watchlistCount}
      />

      {/* 5. Top 10 Outlined Numbers + 2:3 Vertical Posters */}
      {activeTop10Items.length > 0 && (
        <motion.section {...sectionRevealProps} className="mx-auto max-w-[1600px] px-4 md:px-10">
          <div className="mb-3.5 flex flex-wrap items-center justify-between gap-2.5">
            <div className="flex flex-wrap items-center gap-3">
              <h2 className="text-[18px] font-semibold tracking-tight text-white md:text-[20px]">
                {lang === 'zh' ? '口碑 Top 10' : 'Top 10 Rated'}
              </h2>
              {availableTop10Tabs.length > 1 && (
                <LayoutGroup id="home-top10-tabs">
                <div className="no-scrollbar flex items-center gap-1 overflow-x-auto rounded-full bg-white/[0.04] p-0.5 text-[11px] ring-1 ring-white/[0.08]">
                  {availableTop10Tabs.map((t) => {
                    const isActive = activeTop10Tab === t.key;
                    return (
                      <button
                        key={t.key}
                        type="button"
                        onClick={() => setTop10Tab(t.key)}
                        className={`relative shrink-0 rounded-full px-2.5 py-1 font-medium transition-colors ${
                          isActive ? 'text-[#0B0C10]' : 'text-zinc-300 hover:text-white'
                        }`}
                      >
                        {isActive && (
                          <motion.span
                            layoutId="home-top10-pill"
                            transition={TAB_SPRING}
                            className="absolute inset-0 rounded-full bg-white"
                          />
                        )}
                        <span className="relative z-10">{lang === 'zh' ? t.zh : t.en}</span>
                      </button>
                    );
                  })}
                </div>
                </LayoutGroup>
              )}
            </div>
            <Link
              to={activeTop10AllUrl}
              className="inline-flex items-center gap-1 text-xs text-zinc-400 transition hover:text-white"
            >
              {lang === 'zh' ? '查看百强' : 'Top 100'}
              <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </div>
          <div ref={top10Ref} className="-my-5 overflow-hidden py-5">
            <div className="flex gap-5 md:gap-7">
              {activeTop10Items.map((item, idx) => {
                const { primary } = getDisplayTitles(item, lang);
                return (
                  <Link
                    key={`${activeTop10Tab}-${item.id}`}
                    to={`/media/${item.id}`}
                    className="group relative flex min-w-0 flex-[0_0_52%] items-end sm:flex-[0_0_32%] lg:flex-[0_0_20%]"
                  >
                    <span className="top10-stroke-num z-0 -mr-5 text-[96px] font-black leading-none transition-all group-hover:[-webkit-text-stroke:2px_rgba(255,255,255,0.75)] md:text-[118px]">
                      {idx + 1}
                    </span>
                    <div className="cinema-card-motion relative z-10 aspect-[2/3] w-[140px] shrink-0 overflow-hidden rounded-xl bg-[#0B0C10] shadow-2xl group-hover:-translate-y-1.5 group-hover:shadow-[0_24px_52px_rgba(0,0,0,0.8)] md:w-[165px]">
                      {item.posterUrl && (
                        <CinemaImage
                          src={resolveMediaUrl(item.posterUrl, 420)}
                          alt={primary}
                          blurhash={item.blurhash}
                          dominantColor={item.dominantColor}
                          className="h-full w-full"
                          imgClassName="object-cover group-hover:scale-[1.04]"
                        />
                      )}
                      {item.providers[0] && (
                        <ProviderBadge
                          providerKey={item.providers[0]}
                          variant="subtle"
                          className="pointer-events-none absolute left-2 top-2"
                        />
                      )}
                    </div>
                  </Link>
                );
              })}
            </div>
          </div>
        </motion.section>
      )}

      {/* 6. Awards Season Preview Block (Plan C) */}
      {data.awardsShowcase && data.awardsShowcase.length > 0 && (
        <HomeAwardsShowcase entries={data.awardsShowcase} lang={lang} />
      )}

      {/* 7. Conditional Row: Recommended / Related Picks */}
      {data.recommended && data.recommended.items.length > 0 && (
        <motion.section {...sectionRevealProps} className="mx-auto max-w-[1600px] px-4 md:px-10">
          <div className="mb-3.5 flex items-center justify-between">
            <h2 className="text-[18px] font-semibold tracking-tight text-white md:text-[20px]">
              {recHeading}
            </h2>
          </div>
          <div ref={recRef} className="-my-4 overflow-hidden py-4">
            <div className="flex gap-3.5 md:gap-4">
              {data.recommended.items.map((item) => {
                const { primary } = getDisplayTitles(item, lang);
                return (
                  <Link
                    key={item.id}
                    to={`/media/${item.id}`}
                    className="group min-w-0 flex-[0_0_32%] sm:flex-[0_0_22%] lg:flex-[0_0_15.5%]"
                  >
                    <div className="cinema-card-motion aspect-[2/3] overflow-hidden rounded-xl bg-[#0B0C10] group-hover:-translate-y-1.5 group-hover:shadow-[0_22px_46px_rgba(0,0,0,0.75)]">
                      {item.posterUrl && (
                        <CinemaImage
                          src={resolveMediaUrl(item.posterUrl, 420)}
                          alt={primary}
                          blurhash={item.blurhash}
                          dominantColor={item.dominantColor}
                          className="h-full w-full"
                          imgClassName="object-cover group-hover:scale-[1.04]"
                        />
                      )}
                    </div>
                  </Link>
                );
              })}
            </div>
          </div>
        </motion.section>
      )}

      {/* 7. Trailer Lounge (PC 62/38 split, Mobile filmstrip, zero /media/yt/*) */}
      <TrailerLounge items={data.trailerLounge} />

      {/* 8. Dynamic Daily Archaeology Row */}
      <LandscapeRow
        title={
          lang === 'zh'
            ? `今日考古 · ${data.archaeology.titleZh}`
            : `Archive · ${data.archaeology.titleEn}`
        }
        subtitle={lang === 'zh' ? data.archaeology.subtitleZh : data.archaeology.subtitleEn}
        toAll={data.archaeology.catalogUrl ?? undefined}
        items={data.archaeology.items}
      />
      </div>
    </div>
  );
}
