import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import useEmblaCarousel from 'embla-carousel-react';
import { AnimatePresence, motion } from 'motion/react';
import { ArrowRight, ChevronLeft, ChevronRight, RefreshCw, Star, User, WifiOff } from 'lucide-react';
import { api, resolveMediaUrl } from '../lib/api';
import { useApp } from '../context/AppContext';
import { CinemaImage } from '../components/CinemaImage';
import { CinemaLoader } from '../components/CinemaLoader';
import { AwardBodyIcon } from '../components/awards/AwardBodyIcon';
import { CINEMA_EASE, sectionRevealProps, TAB_SPRING } from '../lib/motion';

type SectionKey = 'all' | 'themes' | 'studios' | 'masters' | 'eras' | 'cast';

const SECTION_PILLS: { key: SectionKey; zh: string; en: string }[] = [
  { key: 'all', zh: '全部策展', en: 'All' },
  { key: 'themes', zh: '主题精选', en: 'Themes' },
  { key: 'studios', zh: '王牌厂牌', en: 'Studios' },
  { key: 'masters', zh: '大师导演', en: 'Directors' },
  { key: 'eras', zh: '影史年代', en: 'Eras' },
  { key: 'cast', zh: '银幕面孔', en: 'Cast' },
];

export function DiscoverPage() {
  const { lang } = useApp();
  const [searchParams] = useSearchParams();
  const initialFocus = (searchParams.get('focus') as SectionKey | null) || 'all';
  const [activeSection, setActiveSection] = useState<SectionKey>(
    SECTION_PILLS.some((p) => p.key === initialFocus) ? initialFocus : 'all'
  );
  const [heroIdx, setHeroIdx] = useState(0);
  const [paused, setPaused] = useState(false);

  const [castRef, castApi] = useEmblaCarousel({ align: 'start', dragFree: true });

  const discoverQuery = useQuery({
    queryKey: ['discover'],
    queryFn: api.getDiscover,
  });

  const spotlights = discoverQuery.data?.spotlights ?? [];

  useEffect(() => {
    if (spotlights.length <= 1 || paused) return;
    const timer = window.setInterval(() => {
      setHeroIdx((i) => (i + 1) % spotlights.length);
    }, 7000);
    return () => window.clearInterval(timer);
  }, [spotlights.length, paused]);

  useEffect(() => {
    if (initialFocus === 'masters') {
      const timer = window.setTimeout(() => {
        document.getElementById('discover-masters')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }, 180);
      return () => window.clearTimeout(timer);
    }
  }, [initialFocus]);

  if (discoverQuery.isLoading) {
    return <CinemaLoader fullPage />;
  }

  if (discoverQuery.isError) {
    return (
      <div className="flex min-h-[76vh] items-center justify-center px-6 pt-24">
        <div className="max-w-md rounded-3xl border border-white/10 bg-[#13151B] p-8 text-center shadow-2xl">
          <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-2xl bg-red-500/15 text-red-300">
            <WifiOff className="h-5 w-5" />
          </div>
          <h1 className="text-xl font-bold text-white">
            {lang === 'zh' ? '专题接口加载失败' : 'Failed to Load Curated Hub'}
          </h1>
          <p className="mt-2 text-xs leading-relaxed text-zinc-400">
            {lang === 'zh'
              ? '请确认后端服务已重启为最新版本，然后点击重试。'
              : 'Ensure the backend server is up to date, then retry.'}
          </p>
          <p className="mt-1.5 text-[11px] text-zinc-500">
            {discoverQuery.error instanceof Error ? discoverQuery.error.message : ''}
          </p>
          <button
            type="button"
            onClick={() => void discoverQuery.refetch()}
            className="mt-5 inline-flex items-center gap-2 rounded-full bg-white px-5 py-2 text-xs font-semibold text-black hover:bg-zinc-200"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${discoverQuery.isFetching ? 'animate-spin' : ''}`} />
            {lang === 'zh' ? '重试' : 'Retry'}
          </button>
        </div>
      </div>
    );
  }

  const data = discoverQuery.data;
  if (!data || data.stats.totalItems === 0) {
    return (
      <div className="flex min-h-[70vh] flex-col items-center justify-center px-6 pt-24 text-center text-zinc-400">
        <p className="text-sm">{lang === 'zh' ? '片库暂无可用于策展的数据' : 'No curated titles yet'}</p>
        <Link to="/" className="mt-4 rounded-full bg-white px-5 py-2 text-xs font-semibold text-black">
          {lang === 'zh' ? '返回首页' : 'Back Home'}
        </Link>
      </div>
    );
  }

  const activeSpot = spotlights[heroIdx % Math.max(1, spotlights.length)];
  const show = (key: SectionKey) => activeSection === 'all' || activeSection === key;

  return (
    <div className="min-h-screen space-y-12 pb-8 md:space-y-14">
      {/* 1. Full-Bleed Editorial Spotlight Carousel */}
      {activeSpot && (
        <section
          className="relative isolate h-[56vh] min-h-[420px] max-h-[600px] w-full overflow-hidden bg-[#0B0C10]"
          onMouseEnter={() => setPaused(true)}
          onMouseLeave={() => setPaused(false)}
        >
          <div
            className="pointer-events-none absolute inset-x-0 top-0 bottom-2 overflow-hidden"
            style={{
              maskImage: 'linear-gradient(to bottom, #000 0%, #000 58%, transparent 93%, transparent 100%)',
              WebkitMaskImage: 'linear-gradient(to bottom, #000 0%, #000 58%, transparent 93%, transparent 100%)',
            }}
          >
            <AnimatePresence mode="sync" initial={false}>
              <motion.div
                key={activeSpot.id}
                initial={{ opacity: 0, scale: 1.05 }}
                animate={{ opacity: 1, scale: 1.01 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.72, ease: CINEMA_EASE }}
                className="absolute inset-0"
              >
                {activeSpot.backdropUrl && (
                  <CinemaImage
                    src={resolveMediaUrl(activeSpot.backdropUrl, 1600)}
                    alt={activeSpot.titleZh}
                    blurhash={activeSpot.blurhash}
                    dominantColor={activeSpot.dominantColor}
                    priority
                    className="h-full w-full"
                    imgClassName="object-cover"
                  />
                )}
              </motion.div>
            </AnimatePresence>

            {/* Confined ambient radial glow strictly inside the alpha-masked layer */}
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 opacity-35"
              style={{
                background: `radial-gradient(ellipse 55% 68% at 18% 42%, ${activeSpot.dominantColor || '#1e293b'}, transparent 65%)`,
              }}
            />
          </div>

          {/* Readability scrims using exact #0B0C10 matching page canvas */}
          <div className="pointer-events-none absolute inset-0 z-10 bg-gradient-to-r from-[#0B0C10]/96 via-[#0B0C10]/68 to-[#0B0C10]/18" />
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 z-10"
            style={{
              background:
                'linear-gradient(to bottom, rgba(11,12,16,0.55) 0%, rgba(11,12,16,0.08) 24%, rgba(11,12,16,0.28) 58%, rgba(11,12,16,0.88) 82%, #0B0C10 96%, #0B0C10 100%)',
            }}
          />

          <div className="absolute inset-0 z-20 mx-auto flex max-w-[1600px] items-end justify-between gap-8 px-4 pb-10 md:px-10 md:pb-14">
            <AnimatePresence mode="wait" initial={false}>
              <motion.div
                key={activeSpot.id}
                initial={{ opacity: 0, y: 18 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -12 }}
                transition={{ duration: 0.34, ease: CINEMA_EASE }}
                className="max-w-xl"
              >
                <div className="mb-3 flex flex-wrap items-center gap-2.5 text-xs tabular-nums">
                  <span className="rounded-full bg-white/12 px-3 py-1 text-[11px] font-medium tracking-wider text-white ring-1 ring-white/20">
                    {lang === 'zh' ? activeSpot.kickerZh : activeSpot.kickerEn}
                  </span>
                  <span className="text-zinc-300">
                    {activeSpot.count} {lang === 'zh' ? '部收录' : 'titles'}
                  </span>
                  {activeSpot.avgRating != null && (
                    <span className="inline-flex items-center gap-1 text-zinc-200">
                      <Star className="h-3 w-3 fill-amber-300 text-amber-300" />
                      {activeSpot.avgRating.toFixed(1)}
                    </span>
                  )}
                </div>

                <h1 className="text-4xl font-bold tracking-tight text-white md:text-6xl">
                  {lang === 'zh' ? activeSpot.titleZh : activeSpot.titleEn}
                </h1>
                {activeSpot.titleEn && activeSpot.titleEn !== activeSpot.titleZh && (
                  <p className="mt-1.5 text-xs font-medium uppercase tracking-[0.2em] text-zinc-300/80 md:text-sm">
                    {activeSpot.titleEn}
                  </p>
                )}
                <p className="mt-3.5 line-clamp-2 text-sm leading-relaxed text-zinc-200/90 md:text-[15px]">
                  {activeSpot.subtitle}
                </p>

                <div className="mt-6 flex items-center gap-3">
                  <Link
                    to={activeSpot.targetUrl}
                    className="inline-flex items-center gap-2 rounded-full bg-white px-6 py-2.5 text-sm font-semibold text-black shadow-lg transition hover:bg-zinc-200"
                  >
                    {lang === 'zh' ? '探索专题' : 'Explore'}
                    <ArrowRight className="h-4 w-4" />
                  </Link>
                </div>
              </motion.div>
            </AnimatePresence>

            {/* Right fanned mini posters (desktop editorial signature) */}
            {activeSpot.previewPosters.length > 0 && (
              <div className="hidden items-end pb-1 lg:flex">
                {activeSpot.previewPosters.slice(0, 3).map((posterUrl, idx) => (
                  <div
                    key={posterUrl}
                    className={`aspect-[2/3] w-28 overflow-hidden rounded-xl border border-white/20 bg-[#13151B] shadow-[0_20px_45px_rgba(0,0,0,0.72)] transition-transform duration-500 ${
                      idx === 0
                        ? '-mr-6 -rotate-6 opacity-80'
                        : idx === 1
                          ? 'z-10 w-32 scale-105'
                          : '-ml-6 rotate-6 opacity-80'
                    }`}
                  >
                    <CinemaImage
                      src={resolveMediaUrl(posterUrl, 320)}
                      alt=""
                      className="h-full w-full"
                      imgClassName="object-cover"
                    />
                  </div>
                ))}
              </div>
            )}
          </div>

          {spotlights.length > 1 && (
            <div className="absolute bottom-4 right-4 z-20 flex items-center gap-1 md:bottom-12 md:right-10">
              {spotlights.map((s, i) => {
                const active = i === heroIdx % spotlights.length;
                return (
                  <button
                    key={s.id}
                    type="button"
                    aria-label={`Spotlight ${i + 1}`}
                    onClick={() => setHeroIdx(i)}
                    className="py-2 px-0.5"
                  >
                    <span
                      className={`block h-1 rounded-full transition-all ${
                        active ? 'w-8 bg-white' : 'w-2.5 bg-white/30 hover:bg-white/60'
                      }`}
                    />
                  </button>
                );
              })}
            </div>
          )}
        </section>
      )}

      {/* 2. Section Switcher Capsule Bar */}
      <div className="mx-auto max-w-[1600px] space-y-5 px-4 md:px-10">
        {/* Multi-Award Archive Signature Banner (Oscars + Emmys + Golden Globes placeholder) */}
        <div
          className="relative overflow-hidden rounded-3xl border border-white/[0.1] bg-[#101218] p-5 sm:px-7 sm:py-6"
          style={{
            backgroundImage:
              'radial-gradient(ellipse 45% 95% at 15% 50%, rgba(212,180,117,0.12), transparent 70%), radial-gradient(ellipse 45% 95% at 85% 50%, rgba(200,195,184,0.12), transparent 70%)',
          }}
        >
          <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2 text-[11px] font-medium uppercase tracking-[0.2em] text-zinc-300">
              <span>{lang === 'zh' ? '三大奖项典藏馆' : 'AWARDS ARCHIVE'}</span>
              <span className="text-zinc-600">·</span>
              <span className="tabular-nums text-zinc-400">1996 – 2026</span>
            </div>
            <span className="inline-flex items-center gap-1.5 rounded-full border border-white/[0.08] bg-white/[0.03] px-3 py-1 text-[11px] text-zinc-400">
              <AwardBodyIcon body="golden_globes" size={12} className="text-[#C4836B]/80" />
              {lang === 'zh' ? '金球奖 · 筹备中' : 'Golden Globes · Soon'}
            </span>
          </div>

          <div className="grid grid-cols-1 gap-3.5 md:grid-cols-2">
            {/* Oscars */}
            <Link
              to="/discover/awards?body=oscars"
              className="cinema-card-motion group flex items-center justify-between gap-4 rounded-2xl border border-[rgba(212,180,117,0.28)] bg-[#0D0F14]/80 p-4 hover:-translate-y-0.5 hover:border-[rgba(212,180,117,0.58)] hover:shadow-[0_14px_34px_rgba(0,0,0,0.55)]"
            >
              <div className="flex min-w-0 items-center gap-3.5">
                <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-[rgba(212,180,117,0.34)] bg-[rgba(212,180,117,0.1)] text-[#E8CF9C]">
                  <AwardBodyIcon body="oscars" size={22} />
                </div>
                <div className="min-w-0">
                  <div className="text-[11px] font-medium uppercase tracking-[0.16em] text-[#D4B475] tabular-nums">
                    {lang === 'zh' ? '第 68–98 届 · 电影' : '68th–98th · Film'}
                  </div>
                  <h2 className="mt-0.5 truncate text-base font-semibold tracking-tight text-white md:text-lg">
                    {lang === 'zh' ? '奥斯卡金像奖典藏' : 'Academy Awards'}
                  </h2>
                  <p className="mt-0.5 truncate text-xs text-zinc-400">
                    {lang === 'zh' ? '历届最佳影片 · 媒体与观众口碑 · 30 年典藏' : 'Best Picture · Critics & audience · 30-year archive'}
                  </p>
                </div>
              </div>
              <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-[rgba(212,180,117,0.38)] bg-[rgba(212,180,117,0.1)] text-[#E8CF9C] transition group-hover:bg-[#E8CF9C] group-hover:text-[#0B0C10]">
                <ArrowRight className="h-3.5 w-3.5 transition-transform group-hover:translate-x-0.5" />
              </span>
            </Link>

            {/* Emmys */}
            <Link
              to="/discover/awards?body=emmys"
              className="cinema-card-motion group flex items-center justify-between gap-4 rounded-2xl border border-[rgba(200,195,184,0.28)] bg-[#0D0F14]/80 p-4 hover:-translate-y-0.5 hover:border-[rgba(240,236,227,0.52)] hover:shadow-[0_14px_34px_rgba(0,0,0,0.55)]"
            >
              <div className="flex min-w-0 items-center gap-3.5">
                <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-[rgba(200,195,184,0.34)] bg-[rgba(240,236,227,0.08)] text-[#F0ECE3]">
                  <AwardBodyIcon body="emmys" size={22} />
                </div>
                <div className="min-w-0">
                  <div className="text-[11px] font-medium uppercase tracking-[0.16em] text-[#C8C3B8] tabular-nums">
                    {lang === 'zh' ? '第 48–78 届 · 剧集' : '48th–78th · Television'}
                  </div>
                  <h2 className="mt-0.5 truncate text-base font-semibold tracking-tight text-white md:text-lg">
                    {lang === 'zh' ? '黄金时段艾美奖典藏' : 'Primetime Emmy Awards'}
                  </h2>
                  <p className="mt-0.5 truncate text-xs text-zinc-400">
                    {lang === 'zh' ? '剧情 / 喜剧 / 限定剧 · 电视网分布 · 历届回顾' : 'Drama, Comedy & Limited · Networks · Multi-season archive'}
                  </p>
                </div>
              </div>
              <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-[rgba(200,195,184,0.36)] bg-[rgba(240,236,227,0.08)] text-[#F0ECE3] transition group-hover:bg-[#F0ECE3] group-hover:text-[#0B0C10]">
                <ArrowRight className="h-3.5 w-3.5 transition-transform group-hover:translate-x-0.5" />
              </span>
            </Link>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="no-scrollbar flex items-center gap-1.5 overflow-x-auto pb-1">
            {SECTION_PILLS.map((pill) => {
              const active = activeSection === pill.key;
              return (
                <button
                  key={pill.key}
                  type="button"
                  onClick={() => setActiveSection(pill.key)}
                  className={`relative flex h-9 shrink-0 items-center rounded-full px-4 text-[13px] font-medium transition ${
                    active
                      ? 'text-[#0B0C10]'
                      : 'bg-white/[0.04] text-zinc-300 hover:bg-white/[0.09] hover:text-white'
                  }`}
                >
                  {active && (
                    <motion.span
                      layoutId="discover-section-pill"
                      transition={TAB_SPRING}
                      className="absolute inset-0 rounded-full bg-white shadow-[0_6px_22px_rgba(255,255,255,0.18)]"
                    />
                  )}
                  <span className="relative z-10">{lang === 'zh' ? pill.zh : pill.en}</span>
                </button>
              );
            })}
          </div>

          <div className="hidden items-center gap-3 text-xs text-zinc-500 tabular-nums sm:flex">
            <span>{data.stats.totalItems} {lang === 'zh' ? '部影视' : 'titles'}</span>
            <span>·</span>
            <span>{data.stats.totalStudios} {lang === 'zh' ? '家厂牌' : 'studios'}</span>
            <span>·</span>
            <span>{data.stats.totalDirectors} {lang === 'zh' ? '位导演' : 'directors'}</span>
          </div>
        </div>
      </div>

      {/* 3. Curated Theme Shelves (16:9 Editorial Grid) */}
      {show('themes') && data.collections.length > 0 && (
        <motion.section {...sectionRevealProps} className="mx-auto max-w-[1600px] px-4 md:px-10">
          <div className="mb-4 flex items-baseline justify-between">
            <h2 className="text-[19px] font-semibold tracking-tight text-white md:text-[22px]">
              {lang === 'zh' ? '主题策展' : 'Curated Themes'}
            </h2>
            <span className="text-xs text-zinc-500">
              {lang === 'zh' ? '按氛围、口碑与地区精选片单' : 'Handpicked by mood, acclaim & region'}
            </span>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {data.collections.map((col) => (
              <Link
                key={col.id}
                to={col.targetUrl}
                className="cinema-card-motion group relative aspect-video overflow-hidden rounded-2xl bg-[#13151B] hover:z-10 hover:-translate-y-1 hover:scale-[1.02] hover:shadow-[0_22px_50px_rgba(0,0,0,0.72)]"
              >
                {col.backdropUrl && (
                  <CinemaImage
                    src={resolveMediaUrl(col.backdropUrl, 680)}
                    alt={col.titleZh}
                    blurhash={col.blurhash}
                    dominantColor={col.dominantColor}
                    className="h-full w-full"
                    imgClassName="object-cover transition-transform duration-700 group-hover:scale-105"
                  />
                )}
                <div className="absolute inset-0 bg-gradient-to-t from-[#0B0C10]/95 via-[#0B0C10]/45 to-[#0B0C10]/15" />

                <div className="absolute left-4 top-3.5 rounded-full bg-black/55 px-2.5 py-0.5 text-[10px] font-medium tracking-wider text-zinc-200 ring-1 ring-white/15">
                  {lang === 'zh' ? col.kickerZh : col.kickerEn}
                </div>

                <div className="absolute inset-x-4 bottom-3.5 flex items-end justify-between gap-2">
                  <div className="min-w-0">
                    <h3 className="truncate text-[16px] font-semibold tracking-tight text-white">
                      {lang === 'zh' ? col.titleZh : col.titleEn}
                    </h3>
                    <div className="mt-1 flex items-center gap-2 text-[11px] text-zinc-300 tabular-nums">
                      <span>{col.count} {lang === 'zh' ? '部' : 'titles'}</span>
                      {col.avgRating != null && (
                        <>
                          <span className="text-zinc-500">·</span>
                          <span className="inline-flex items-center gap-0.5">
                            <Star className="h-2.5 w-2.5 fill-amber-300 text-amber-300" />
                            {col.avgRating.toFixed(1)}
                          </span>
                        </>
                      )}
                    </div>
                  </div>

                  <div className="flex shrink-0 items-end">
                    {col.previewPosters.slice(0, 2).map((pUrl, idx) => (
                      <div
                        key={pUrl}
                        className={`aspect-[2/3] w-9 overflow-hidden rounded-md border border-white/20 bg-zinc-900 shadow-lg ${
                          idx === 0 ? '-mr-3 opacity-80' : 'z-10'
                        }`}
                      >
                        <img
                          src={resolveMediaUrl(pUrl, 320) || undefined}
                          alt=""
                          loading="lazy"
                          decoding="async"
                          className="h-full w-full object-cover"
                        />
                      </div>
                    ))}
                  </div>
                </div>
              </Link>
            ))}
          </div>
        </motion.section>
      )}

      {/* 4. Flagship Studios & Networks Showcase */}
      {show('studios') && data.studios.length > 0 && (
        <motion.section {...sectionRevealProps} className="discover-section-cv mx-auto -my-4 max-w-[1600px] px-4 py-4 md:px-10">
          <div className="mb-4 flex items-baseline justify-between">
            <h2 className="text-[19px] font-semibold tracking-tight text-white md:text-[22px]">
              {lang === 'zh' ? '王牌厂牌与出品方' : 'Studios & Networks'}
            </h2>
            <span className="text-xs text-zinc-500">
              {lang === 'zh' ? '点击厂牌直达其全部收录作品' : 'Browse by iconic studio or network'}
            </span>
          </div>

          <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 lg:grid-cols-4">
            {data.studios.map((st) => (
              <Link
                key={st.name}
                to={`/catalog?studio=${encodeURIComponent(st.name)}&sort=rating`}
                className="cinema-card-motion group relative flex min-h-[148px] flex-col justify-between overflow-hidden rounded-2xl bg-[#13151B] p-4 hover:z-10 hover:-translate-y-1 hover:scale-[1.018] hover:shadow-[0_20px_44px_rgba(0,0,0,0.65)]"
              >
                {st.backdropUrl && (
                  <div className="absolute inset-0">
                    <CinemaImage
                      src={resolveMediaUrl(st.backdropUrl, 680)}
                      alt={st.name}
                      blurhash={st.blurhash}
                      dominantColor={st.dominantColor}
                      className="h-full w-full"
                      imgClassName="object-cover opacity-30 transition-all duration-700 group-hover:scale-105 group-hover:opacity-45"
                    />
                  </div>
                )}
                <div className="absolute inset-0 bg-gradient-to-r from-[#0E1015]/95 via-[#0E1015]/78 to-[#0E1015]/55" />

                <div className="relative z-10 flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <h3 className="truncate text-[17px] font-bold tracking-tight text-white">{st.name}</h3>
                    {(st.taglineZh || st.taglineEn) && (
                      <p className="mt-0.5 truncate text-[11px] text-zinc-400">
                        {lang === 'zh' ? st.taglineZh : st.taglineEn}
                      </p>
                    )}
                  </div>
                  <ArrowRight className="mt-1 h-4 w-4 shrink-0 text-zinc-500 transition group-hover:translate-x-0.5 group-hover:text-white" />
                </div>

                <div className="relative z-10 mt-4 flex items-end justify-between gap-3">
                  <div className="flex items-center gap-2 text-[11px] text-zinc-300 tabular-nums">
                    <span className="rounded-full bg-white/[0.08] px-2.5 py-0.5 font-medium text-white">
                      {st.count} {lang === 'zh' ? '部' : 'titles'}
                    </span>
                    {st.avgRating != null && (
                      <span className="inline-flex items-center gap-0.5 text-zinc-300">
                        <Star className="h-3 w-3 fill-amber-300 text-amber-300" />
                        {st.avgRating.toFixed(1)}
                      </span>
                    )}
                  </div>

                  <div className="flex shrink-0 items-center gap-1">
                    {st.previewPosters.slice(0, 3).map((pUrl) => (
                      <div key={pUrl} className="aspect-[2/3] w-8 overflow-hidden rounded-md border border-white/15 bg-zinc-900">
                        <img
                          src={resolveMediaUrl(pUrl, 320) || undefined}
                          alt=""
                          loading="lazy"
                          decoding="async"
                          className="h-full w-full object-cover"
                        />
                      </div>
                    ))}
                  </div>
                </div>
              </Link>
            ))}
          </div>
        </motion.section>
      )}

      {/* 5. Director Auteur Editorial Cards */}
      {show('masters') && data.directors.length > 0 && (
        <motion.section id="discover-masters" {...sectionRevealProps} className="discover-section-cv mx-auto -my-4 max-w-[1600px] scroll-mt-24 px-4 py-4 md:px-10">
          <div className="mb-4 flex items-baseline justify-between">
            <h2 className="text-[19px] font-semibold tracking-tight text-white md:text-[22px]">
              {lang === 'zh' ? '大师导演志' : 'Auteur Directors'}
            </h2>
            <span className="text-xs text-zinc-500">
              {lang === 'zh' ? '以代表作剧照为幕，走近银幕造梦者' : 'Explore directors through their signature works'}
            </span>
          </div>

          <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
            {data.directors.map((dir) => (
              <Link
                key={dir.id}
                to={`/people/${dir.id}`}
                className="cinema-card-motion group relative flex min-h-[168px] overflow-hidden rounded-2xl bg-[#13151B] hover:z-10 hover:-translate-y-1 hover:scale-[1.016] hover:shadow-[0_22px_48px_rgba(0,0,0,0.68)]"
              >
                {dir.backdropUrl && (
                  <div className="absolute inset-0">
                    <CinemaImage
                      src={resolveMediaUrl(dir.backdropUrl, 680)}
                      alt={dir.nameZh || dir.nameOriginal}
                      blurhash={dir.blurhash}
                      dominantColor={dir.dominantColor}
                      className="h-full w-full"
                      imgClassName="object-cover opacity-32 transition-all duration-700 group-hover:scale-105 group-hover:opacity-48"
                    />
                  </div>
                )}
                <div className="absolute inset-0 bg-gradient-to-r from-[#101218]/98 via-[#101218]/86 to-[#101218]/45" />

                <div className="relative z-10 flex flex-1 items-center gap-4 p-4">
                  <div className="aspect-[3/4] w-[86px] shrink-0 overflow-hidden rounded-xl border border-white/15 bg-zinc-900 shadow-xl">
                    {dir.profileUrl ? (
                      <CinemaImage
                        src={resolveMediaUrl(dir.profileUrl)}
                        alt={dir.nameZh || dir.nameOriginal}
                        className="h-full w-full"
                        imgClassName="object-cover object-top transition duration-500 group-hover:scale-105"
                      />
                    ) : (
                      <div className="flex h-full w-full items-center justify-center text-zinc-600">
                        <User className="h-8 w-8" />
                      </div>
                    )}
                  </div>

                  <div className="flex min-w-0 flex-1 flex-col justify-between self-stretch py-0.5">
                    <div>
                      <h3 className="truncate text-[17px] font-bold text-white">
                        {dir.nameZh || dir.nameOriginal}
                      </h3>
                      <div className="mt-1 flex items-center gap-2 text-[11px] text-zinc-300 tabular-nums">
                        <span>{dir.worksCount} {lang === 'zh' ? '部收录' : 'works'}</span>
                        {dir.avgRating != null && (
                          <>
                            <span className="text-zinc-500">·</span>
                            <span className="inline-flex items-center gap-0.5">
                              <Star className="h-3 w-3 fill-amber-300 text-amber-300" />
                              {dir.avgRating.toFixed(1)}
                            </span>
                          </>
                        )}
                      </div>
                      <p className="mt-2 line-clamp-2 text-xs leading-relaxed text-zinc-400">
                        {dir.biography
                          ? dir.biography
                          : dir.topTitles.length > 0
                            ? `${lang === 'zh' ? '代表作：' : 'Known for: '}${dir.topTitles.map((t) => `《${t}》`).join(' ')}`
                            : ''}
                      </p>
                    </div>

                    {dir.previewPosters.length > 0 && (
                      <div className="mt-2.5 flex items-center gap-1.5">
                        {dir.previewPosters.slice(0, 3).map((pUrl) => (
                          <div key={pUrl} className="aspect-[2/3] w-7 overflow-hidden rounded border border-white/15 bg-zinc-900">
                            <img
                              src={resolveMediaUrl(pUrl, 320) || undefined}
                              alt=""
                              loading="lazy"
                              decoding="async"
                              className="h-full w-full object-cover"
                            />
                          </div>
                        ))}
                        <span className="ml-auto text-[11px] text-zinc-500 transition group-hover:text-zinc-200">
                          {lang === 'zh' ? '查看档案 →' : 'Profile →'}
                        </span>
                      </div>
                    )}
                  </div>
                </div>
              </Link>
            ))}
          </div>
        </motion.section>
      )}

      {/* 6. Cinema Era Filmstrip */}
      {show('eras') && data.eras.length > 0 && (
        <motion.section {...sectionRevealProps} className="discover-section-cv mx-auto -my-4 max-w-[1600px] px-4 py-4 md:px-10">
          <div className="mb-4 flex items-baseline justify-between">
            <h2 className="text-[19px] font-semibold tracking-tight text-white md:text-[22px]">
              {lang === 'zh' ? '影史年代巡礼' : 'Through the Eras'}
            </h2>
          </div>

          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
            {data.eras.map((era) => (
              <Link
                key={era.key}
                to={`/catalog?yearStop=${encodeURIComponent(era.key)}&sort=rating`}
                className="cinema-card-motion group relative aspect-[16/10] overflow-hidden rounded-2xl bg-[#13151B] hover:z-10 hover:-translate-y-1 hover:scale-[1.022] hover:shadow-[0_18px_40px_rgba(0,0,0,0.65)]"
              >
                {era.backdropUrl && (
                  <CinemaImage
                    src={resolveMediaUrl(era.backdropUrl, 680)}
                    alt={era.labelZh}
                    blurhash={era.blurhash}
                    dominantColor={era.dominantColor}
                    className="h-full w-full"
                    imgClassName="object-cover opacity-55 transition duration-700 group-hover:scale-105 group-hover:opacity-75"
                  />
                )}
                <div className="absolute inset-0 bg-gradient-to-t from-[#0B0C10]/95 via-[#0B0C10]/45 to-transparent" />
                <div className="absolute inset-x-3.5 bottom-3">
                  <div className="text-lg font-bold tracking-tight text-white tabular-nums">
                    {lang === 'zh' ? era.labelZh : era.labelEn}
                  </div>
                  <div className="mt-0.5 flex items-center justify-between text-[11px] text-zinc-400 tabular-nums">
                    <span className="truncate">{lang === 'zh' ? era.subtitleZh : era.subtitleEn}</span>
                    <span className="shrink-0 text-zinc-300">{era.count}</span>
                  </div>
                </div>
              </Link>
            ))}
          </div>
        </motion.section>
      )}

      {/* 7. Featured Cast Horizontal Filmstrip */}
      {show('cast') && data.actors.length > 0 && (
        <motion.section {...sectionRevealProps} className="discover-section-cv mx-auto -my-4 max-w-[1600px] px-4 py-4 md:px-10">
          <div className="mb-4 flex items-center justify-between">
            <div>
              <h2 className="text-[19px] font-semibold tracking-tight text-white md:text-[22px]">
                {lang === 'zh' ? '高产银幕面孔' : 'Frequent Faces'}
              </h2>
            </div>
            <div className="hidden items-center gap-1 md:flex">
              <button
                type="button"
                aria-label="Previous"
                onClick={() => castApi?.scrollPrev()}
                className="flex h-7 w-7 items-center justify-center rounded-full border border-white/10 bg-white/5 text-zinc-300 transition hover:bg-white/15 hover:text-white"
              >
                <ChevronLeft className="h-4 w-4" />
              </button>
              <button
                type="button"
                aria-label="Next"
                onClick={() => castApi?.scrollNext()}
                className="flex h-7 w-7 items-center justify-center rounded-full border border-white/10 bg-white/5 text-zinc-300 transition hover:bg-white/15 hover:text-white"
              >
                <ChevronRight className="h-4 w-4" />
              </button>
            </div>
          </div>

          <div ref={castRef} className="overflow-hidden py-2 -my-2">
            <div className="flex gap-3.5">
              {data.actors.map((actor) => (
                <Link
                  key={actor.id}
                  to={`/people/${actor.id}`}
                  className="group min-w-0 flex-[0_0_38%] sm:flex-[0_0_22%] lg:flex-[0_0_13.2%]"
                >
                  <div className="cinema-card-motion relative aspect-[3/4] overflow-hidden rounded-2xl bg-[#13151B] group-hover:-translate-y-1 group-hover:scale-[1.025] group-hover:shadow-[0_18px_40px_rgba(0,0,0,0.65)]">
                    {actor.profileUrl ? (
                      <CinemaImage
                        src={resolveMediaUrl(actor.profileUrl)}
                        alt={actor.nameZh || actor.nameOriginal}
                        className="h-full w-full"
                        imgClassName="object-cover object-top transition duration-500 group-hover:scale-105"
                      />
                    ) : (
                      <div className="flex h-full w-full items-center justify-center text-zinc-600">
                        <User className="h-8 w-8" />
                      </div>
                    )}
                    <div className="absolute inset-0 bg-gradient-to-t from-[#0B0C10]/95 via-[#0B0C10]/15 to-transparent" />
                    <div className="absolute inset-x-3 bottom-2.5">
                      <div className="truncate text-[13px] font-semibold text-white">
                        {actor.nameZh || actor.nameOriginal}
                      </div>
                      <div className="mt-0.5 truncate text-[10px] text-zinc-400 tabular-nums">
                        {actor.worksCount} {lang === 'zh' ? '部' : 'works'}
                        {actor.topTitles[0] ? ` · ${actor.topTitles[0]}` : ''}
                      </div>
                    </div>
                  </div>
                </Link>
              ))}
            </div>
          </div>
        </motion.section>
      )}
    </div>
  );
}
