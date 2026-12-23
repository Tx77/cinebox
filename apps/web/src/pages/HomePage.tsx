import { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import useEmblaCarousel from 'embla-carousel-react';
import { AnimatePresence, motion } from 'motion/react';
import { ArrowRight, Check, ChevronLeft, ChevronRight, Info, Play, Plus, RefreshCw, Settings2, Sparkles, WifiOff } from 'lucide-react';
import { getGenreLabel, type MediaCard } from '@cinebox/shared';
import { api, resolveMediaUrl } from '../lib/api';
import { formatRuntime, getDisplayTitles } from '../lib/clipboard';
import { useApp } from '../context/AppContext';
import { useUpdateMediaState } from '../hooks/useUpdateMediaState';
import { RatingsRow } from '../components/RatingsRow';
import { MediaCardLandscape } from '../components/MediaCardLandscape';
import { CinemaImage } from '../components/CinemaImage';
import { ProviderBadge } from '../components/ProviderBadge';
import { CINEMA_EASE, sectionRevealProps } from '../lib/motion';

function LandscapeRow({
  title,
  toAll,
  items,
  showEpisodeBadge = false,
}: {
  title: string;
  toAll?: string;
  items: MediaCard[];
  showEpisodeBadge?: boolean;
}) {
  const [emblaRef, emblaApi] = useEmblaCarousel({ align: 'start', dragFree: true });
  const { lang } = useApp();

  if (items.length === 0) return null;

  return (
    <motion.section {...sectionRevealProps} className="mx-auto max-w-[1600px] px-4 md:px-10">
      <div className="mb-3.5 flex items-center justify-between">
        <h2 className="text-[18px] font-semibold tracking-tight text-white md:text-[20px]">{title}</h2>
        <div className="flex items-center gap-2">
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

      <div ref={emblaRef} className="overflow-hidden py-2 -my-2">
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
  const { lang, openTrailer, setSettingsOpen, toast, readOnly } = useApp();
  const qc = useQueryClient();
  const updateState = useUpdateMediaState();
  const [heroIdx, setHeroIdx] = useState(0);
  const [heroDir, setHeroDir] = useState<1 | -1>(1);
  const [dragOffset, setDragOffset] = useState(0);
  const [paused, setPaused] = useState(false);
  const touchRef = useRef<{ x: number; y: number; time: number; lock: 'h' | 'v' | null } | null>(null);

  const [top10Ref] = useEmblaCarousel({ align: 'start', dragFree: true });
  const [recRef] = useEmblaCarousel({ align: 'start', dragFree: true });

  const homeQuery = useQuery({
    queryKey: ['home'],
    queryFn: api.getHome,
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

  const stepHero = useCallback(
    (delta: 1 | -1) => {
      if (heroList.length <= 1) return;
      setHeroDir(delta);
      setHeroIdx((i) => (i + delta + heroList.length) % heroList.length);
    },
    [heroList.length]
  );

  const jumpHero = useCallback(
    (targetIdx: number) => {
      if (heroList.length <= 1) return;
      const cur = heroIdx % heroList.length;
      if (targetIdx === cur) return;
      setHeroDir(targetIdx > cur ? 1 : -1);
      setHeroIdx(targetIdx);
    },
    [heroList.length, heroIdx]
  );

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

  useEffect(() => {
    if (heroList.length <= 1 || paused) return;
    const timer = window.setInterval(() => {
      setHeroDir(1);
      setHeroIdx((i) => (i + 1) % heroList.length);
    }, 7500);
    return () => window.clearInterval(timer);
  }, [heroList.length, paused, heroIdx]);

  // Preload next & previous hero backdrops for seamless crossfade / swipe transitions
  useEffect(() => {
    if (heroList.length <= 1) return;
    const targets = [
      heroList[(heroIdx + 1) % heroList.length],
      heroList[(heroIdx - 1 + heroList.length) % heroList.length],
    ];
    for (const item of targets) {
      const url = resolveMediaUrl(item?.backdropUrl ?? null);
      if (!url) continue;
      const preload = new Image();
      preload.src = url;
    }
  }, [heroList, heroIdx]);

  if (homeQuery.isLoading) {
    return (
      <div className="min-h-screen bg-[#0B0C10]">
        <div className="h-[68vh] w-full animate-pulse bg-zinc-900/60" />
      </div>
    );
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
                  ? lang === 'zh' ? '正在生成演示片库...' : 'Seeding...'
                  : lang === 'zh' ? '一键加载 18 部演示片库' : 'Load Demo Library'}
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

  const activeHero = heroList[heroIdx % heroList.length];
  const heroTitles = getDisplayTitles(activeHero, lang);
  const heroInList =
    activeHero.userState?.status === 'watchlist' || activeHero.userState?.status === 'watching';
  const heroMetaParts = [
    activeHero.releaseYear ? String(activeHero.releaseYear) : null,
    formatRuntime(activeHero.runtimeMinutes, lang),
    activeHero.genres.slice(0, 2).map((g) => getGenreLabel(g, lang)).join(' · ') || null,
    activeHero.episodeStatus || activeHero.certification || null,
  ].filter(Boolean);
  const heroOverview =
    lang === 'en'
      ? activeHero.overviewOriginal || activeHero.overviewZh
      : activeHero.overviewZhRefined || activeHero.overviewZh || activeHero.overviewOriginal;

  return (
    <div className="space-y-10 md:space-y-12">
      {/* Hero Widescreen Carousel matching 01-pc-home.jpg */}
      <section
        className="relative h-[68vh] min-h-[500px] max-h-[760px] w-full overflow-hidden touch-pan-y select-none"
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
          className="absolute inset-0"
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
                src={resolveMediaUrl(activeHero.backdropUrl)}
                alt={heroTitles.primary}
                blurhash={activeHero.blurhash}
                dominantColor={activeHero.dominantColor}
                priority
                className="h-full w-full"
                imgClassName="object-cover"
              />
            </motion.div>
          </AnimatePresence>
        </div>

        {/* Cinematic layered gradients */}
        <div className="absolute inset-0 bg-gradient-to-r from-[#0B0C10]/95 via-[#0B0C10]/55 to-transparent" />
        <div className="absolute inset-0 bg-gradient-to-t from-[#0B0C10] via-transparent to-[#0B0C10]/45" />

        <div className="absolute inset-x-0 bottom-0 mx-auto max-w-[1600px] px-4 pb-12 md:px-10 md:pb-16">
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

            <h1 className="text-4xl font-bold tracking-tight text-white md:text-6xl">
              {heroTitles.primary}
            </h1>
            {heroTitles.secondary && (
              <p className="mt-1.5 text-sm font-medium uppercase tracking-[0.22em] text-zinc-200/80 md:text-lg">
                {heroTitles.secondary}
              </p>
            )}

            <RatingsRow ratings={activeHero.ratings} className="mt-3 text-xs md:text-[13px]" />

            {heroOverview && (
              <p className="mt-3.5 line-clamp-3 text-sm leading-relaxed text-zinc-200/90 md:text-[15px]">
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
                className="inline-flex items-center gap-2 rounded-full border border-white/25 bg-white/10 px-5 py-2.5 text-sm font-medium text-white backdrop-blur-sm transition hover:bg-white/20"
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
                  className={`flex h-10 w-10 items-center justify-center rounded-full border backdrop-blur-sm transition ${
                    heroInList
                      ? 'border-white/50 bg-white/25 text-white'
                      : 'border-white/25 bg-white/10 text-white hover:bg-white/20'
                  }`}
                >
                  {heroInList ? <Check className="h-4 w-4" /> : <Plus className="h-4 w-4" />}
                </button>
              )}
            </div>
            </motion.div>
          </AnimatePresence>

          {/* Slide indicators with larger invisible touch hit areas */}
          {heroList.length > 1 && (
            <div className="mt-4 flex items-center gap-1 md:absolute md:bottom-14 md:right-10 md:mt-0">
              {heroList.map((h, i) => {
                const active = i === heroIdx % heroList.length;
                return (
                  <button
                    key={h.id}
                    type="button"
                    aria-label={`Hero slide ${i + 1}`}
                    onClick={() => jumpHero(i)}
                    className="group flex items-center py-2 px-0.5"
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

      {/* Conditional Row: Currently Watching TV shows */}
      {data.watching.length > 0 && (
        <LandscapeRow
          title={lang === 'zh' ? '正在追更' : 'Continue Tracking'}
          toAll="/lists?tab=watching"
          items={data.watching}
          showEpisodeBadge
        />
      )}

      {/* Trending 16:9 Row */}
      <LandscapeRow
        title={lang === 'zh' ? '正在热播 · 精选' : 'Trending & Featured'}
        toAll="/catalog?section=trending&sort=popularity"
        items={data.trending}
      />

      {/* Top 10 Outlined Numbers + 2:3 Vertical Posters matching 01-pc-home.jpg */}
      {data.top10.length > 0 && (
        <motion.section {...sectionRevealProps} className="mx-auto max-w-[1600px] px-4 md:px-10">
          <div className="mb-3.5 flex items-center justify-between">
            <h2 className="text-[18px] font-semibold tracking-tight text-white md:text-[20px]">
              {lang === 'zh' ? '口碑 Top 10' : 'Top 10 Rated'}
            </h2>
            <Link
              to="/catalog?section=top_rated&sort=rating"
              className="inline-flex items-center gap-1 text-xs text-zinc-400 transition hover:text-white"
            >
              {lang === 'zh' ? '全部' : 'All'}
              <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </div>
          <div ref={top10Ref} className="overflow-hidden py-3 -my-3">
            <div className="flex gap-5 md:gap-7">
              {data.top10.map((item, idx) => {
                const { primary } = getDisplayTitles(item, lang);
                return (
                  <Link
                    key={item.id}
                    to={`/media/${item.id}`}
                    className="group relative flex min-w-0 flex-[0_0_52%] items-end sm:flex-[0_0_32%] lg:flex-[0_0_20%]"
                  >
                    <span className="top10-stroke-num -mr-5 z-0 text-[96px] font-black leading-none transition-all group-hover:[-webkit-text-stroke:2px_rgba(255,255,255,0.75)] md:text-[118px]">
                      {idx + 1}
                    </span>
                    <div className="relative z-10 aspect-[2/3] w-[140px] shrink-0 overflow-hidden rounded-xl border border-white/10 bg-[#13151B] shadow-2xl transition-all duration-300 group-hover:-translate-y-1 group-hover:border-white/35 md:w-[165px]">
                      {item.posterUrl && (
                        <CinemaImage
                          src={resolveMediaUrl(item.posterUrl)}
                          alt={primary}
                          blurhash={item.blurhash}
                          dominantColor={item.dominantColor}
                          className="h-full w-full"
                          imgClassName="object-cover"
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

      {/* Recommended Row ("因为你喜欢...") */}
      {data.recommended && data.recommended.items.length > 0 && (
        <motion.section {...sectionRevealProps} className="mx-auto max-w-[1600px] px-4 md:px-10">
          <div className="mb-3.5 flex items-center justify-between">
            <h2 className="text-[18px] font-semibold tracking-tight text-white md:text-[20px]">
              {lang === 'zh'
                ? `因为你喜欢《${data.recommended.anchorTitleZh || data.recommended.anchorTitleOriginal}》`
                : `Because you liked ${data.recommended.anchorTitleOriginal || data.recommended.anchorTitleZh}`}
            </h2>
          </div>
          <div ref={recRef} className="overflow-hidden py-2 -my-2">
            <div className="flex gap-3.5 md:gap-4">
              {data.recommended.items.map((item) => {
                const { primary } = getDisplayTitles(item, lang);
                return (
                  <Link
                    key={item.id}
                    to={`/media/${item.id}`}
                    className="group min-w-0 flex-[0_0_32%] sm:flex-[0_0_22%] lg:flex-[0_0_15.5%]"
                  >
                    <div className="aspect-[2/3] overflow-hidden rounded-xl border border-white/[0.08] bg-[#13151B] transition-all duration-300 group-hover:-translate-y-1 group-hover:border-white/35">
                      {item.posterUrl && (
                        <CinemaImage
                          src={resolveMediaUrl(item.posterUrl)}
                          alt={primary}
                          blurhash={item.blurhash}
                          dominantColor={item.dominantColor}
                          className="h-full w-full"
                          imgClassName="object-cover"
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

      {/* Daily Archaeology Classics Row */}
      <LandscapeRow
        title={lang === 'zh' ? '今日考古 · 经典回顾' : 'Classic Archive'}
        toAll="/catalog?section=archaeology&sort=rating"
        items={data.archaeology}
      />
    </div>
  );
}
