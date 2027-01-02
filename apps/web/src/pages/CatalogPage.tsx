import { useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { keepPreviousData, useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { LayoutGroup, motion } from 'motion/react';
import { Drawer } from 'vaul';
import { Check, Copy, EyeOff, Loader2, Play, SlidersHorizontal, X } from 'lucide-react';
import {
  GENRE_DEFS,
  PROVIDER_DEFS,
  REGION_DEFS,
  formatCopyText,
  type CatalogSection,
  type MediaCard,
  type MediaType,
} from '@cinebox/shared';
import { api } from '../lib/api';
import { copyTextSafe, getDisplayTitles } from '../lib/clipboard';
import { useApp } from '../context/AppContext';
import { useUpdateMediaState } from '../hooks/useUpdateMediaState';
import { YearRuler } from '../components/YearRuler';
import { MediaCardPoster } from '../components/MediaCardPoster';
import { CinemaSelect } from '../components/CinemaSelect';
import { CinemaLoader } from '../components/CinemaLoader';
import { CINEMA_EASE, TAB_SPRING } from '../lib/motion';

interface CatalogPageProps {
  presetType?: 'all' | MediaType;
}

const FEATURED_GENRES = GENRE_DEFS.slice(0, 10);

export function CatalogPage({ presetType }: CatalogPageProps) {
  const { lang, openTrailer, toast, user, userScope, requireAuth } = useApp();
  const updateState = useUpdateMediaState();
  const [searchParams, setSearchParams] = useSearchParams();

  const [section, setSection] = useState<CatalogSection | ''>(
    (searchParams.get('section') as CatalogSection) || ''
  );
  const [topScope, setTopScope] = useState<'all' | 'recent'>(
    searchParams.get('topScope') === 'recent' ? 'recent' : 'all'
  );
  const [type, setType] = useState<'all' | MediaType>(
    presetType ?? ((searchParams.get('type') as 'all' | MediaType) || 'all')
  );
  const [genre, setGenre] = useState(searchParams.get('genre') || 'all');
  const [region, setRegion] = useState(searchParams.get('region') || 'all');
  const [yearStop, setYearStop] = useState(searchParams.get('yearStop') || 'all');
  const [provider, setProvider] = useState(searchParams.get('provider') || 'all');
  const [studio, setStudio] = useState(searchParams.get('studio') || '');
  const [vibe, setVibe] = useState(searchParams.get('vibe') || '');
  const [sort, setSort] = useState<'rating' | 'year' | 'popularity' | 'recent'>(
    (searchParams.get('sort') as any) || 'rating'
  );
  const [minRating, setMinRating] = useState(Number(searchParams.get('minRating') || 0));
  const [hideWatched, setHideWatched] = useState(searchParams.get('hideWatched') === 'true');
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [longPressItem, setLongPressItem] = useState<MediaCard | null>(null);

  useEffect(() => {
    if (presetType) setType(presetType);
  }, [presetType]);

  // Sync URL query params softly
  useEffect(() => {
    const next = new URLSearchParams();
    if (section) next.set('section', section);
    if (section === 'top_rated' && topScope === 'recent') next.set('topScope', 'recent');
    if (!presetType && type !== 'all') next.set('type', type);
    if (genre !== 'all') next.set('genre', genre);
    if (region !== 'all') next.set('region', region);
    if (yearStop !== 'all') next.set('yearStop', yearStop);
    if (provider !== 'all') next.set('provider', provider);
    if (studio) next.set('studio', studio);
    if (vibe) next.set('vibe', vibe);
    if (sort !== 'rating') next.set('sort', sort);
    if (minRating > 0) next.set('minRating', String(minRating));
    if (hideWatched) next.set('hideWatched', 'true');
    const currentQuery = window.location.search.replace(/^\?/, '');
    if (next.toString() !== currentQuery) {
      setSearchParams(next, { replace: true });
    }
  }, [section, topScope, type, genre, region, yearStop, provider, studio, vibe, sort, minRating, hideWatched, presetType, setSearchParams]);

  const catalogQuery = useInfiniteQuery({
    queryKey: ['catalog', userScope, section, topScope, type, genre, region, yearStop, provider, studio, vibe, sort, minRating, hideWatched],
    initialPageParam: 1,
    queryFn: ({ pageParam }) =>
      api.getCatalog({
        section: section || undefined,
        topScope: section === 'top_rated' && topScope === 'recent' ? 'recent' : undefined,
        type,
        genre: genre === 'all' ? undefined : genre,
        region: region === 'all' ? undefined : region,
        yearStop: yearStop === 'all' ? undefined : yearStop,
        provider: provider === 'all' ? undefined : provider,
        studio: studio || undefined,
        vibe: vibe || undefined,
        minRating: minRating > 0 ? minRating : undefined,
        hideWatched,
        sort,
        page: pageParam,
        limit: 36,
      }),
    getNextPageParam: (lastPage) =>
      lastPage.page < lastPage.totalPages ? lastPage.page + 1 : undefined,
    placeholderData: keepPreviousData,
  });

  const countQuery = useQuery({
    queryKey: ['catalog-count', userScope, section, topScope, type, genre, region, yearStop, provider, studio, vibe, minRating, hideWatched],
    queryFn: () =>
      api.getCatalogCount({
        section: section || undefined,
        topScope: section === 'top_rated' && topScope === 'recent' ? 'recent' : undefined,
        type,
        genre: genre === 'all' ? undefined : genre,
        region: region === 'all' ? undefined : region,
        yearStop: yearStop === 'all' ? undefined : yearStop,
        provider: provider === 'all' ? undefined : provider,
        studio: studio || undefined,
        vibe: vibe || undefined,
        minRating: minRating > 0 ? minRating : undefined,
        hideWatched,
      }),
    enabled: drawerOpen,
  });

  const items = catalogQuery.data?.pages.flatMap((p) => p.items) ?? [];
  const total = catalogQuery.data?.pages[0]?.total ?? 0;
  const loadMoreRef = useRef<HTMLDivElement | null>(null);
  const { hasNextPage, isFetchingNextPage, fetchNextPage } = catalogQuery;

  useEffect(() => {
    const el = loadMoreRef.current;
    if (!el || !hasNextPage || isFetchingNextPage) return;

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          void fetchNextPage();
        }
      },
      { rootMargin: '420px 0px' }
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [hasNextPage, isFetchingNextPage, fetchNextPage, items.length]);

  const sectionMeta: Record<CatalogSection, { zh: string; en: string }> = {
    trending: { zh: '正在热播 · 精选', en: 'Trending & Featured' },
    top_rated: {
      zh: topScope === 'recent' ? '近期口碑榜' : '口碑百强榜',
      en: topScope === 'recent' ? 'Recent Top Rated' : 'Top 100 Rated',
    },
    archaeology: { zh: '经典考古 · ≤2023', en: 'Classic Archive' },
  };

  const heading = section
    ? lang === 'zh' ? sectionMeta[section].zh : sectionMeta[section].en
    : type === 'movie'
      ? lang === 'zh' ? '电影' : 'Movies'
      : type === 'tv'
        ? lang === 'zh' ? '剧集' : 'TV Shows'
        : lang === 'zh' ? '探索片库' : 'Catalog';

  const activeFilterCount =
    (section ? 1 : 0) +
    (type !== 'all' ? 1 : 0) +
    (genre !== 'all' ? 1 : 0) +
    (region !== 'all' ? 1 : 0) +
    (yearStop !== 'all' ? 1 : 0) +
    (provider !== 'all' ? 1 : 0) +
    (studio ? 1 : 0) +
    (minRating > 0 ? 1 : 0) +
    (hideWatched ? 1 : 0) +
    (vibe ? 1 : 0);

  return (
    <div className="mx-auto max-w-[1600px] px-4 pt-20 md:px-10 md:pt-24">
      {/* Header Row matching 02-pc-catalog-genre-year.jpg */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex flex-wrap items-baseline gap-3">
          <h1 className="text-2xl font-bold tracking-tight text-white md:text-3xl">{heading}</h1>
          <span className="text-xs text-zinc-400 tabular-nums md:text-sm">
            {section === 'top_rated'
              ? lang === 'zh'
                ? `Top ${total}`
                : `Top ${total}`
              : `${total} ${lang === 'zh' ? '部精选' : 'titles'}`}
          </span>
          {section === 'top_rated' && (
            <LayoutGroup id="catalog-top-scope-group">
            <div className="flex rounded-full bg-white/[0.05] p-0.5 text-[11px] ring-1 ring-white/10">
              {([
                { key: 'all', zh: '影史百强', en: 'All-Time' },
                { key: 'recent', zh: '近期高分', en: 'Recent' },
              ] as const).map((sc) => (
                <button
                  key={sc.key}
                  type="button"
                  onClick={() => setTopScope(sc.key)}
                  className={`relative rounded-full px-2.5 py-1 font-medium transition ${
                    topScope === sc.key ? 'text-black' : 'text-zinc-300 hover:text-white'
                  }`}
                >
                  {topScope === sc.key && (
                    <motion.span
                      layoutId="catalog-top-scope-pill"
                      transition={TAB_SPRING}
                      className="absolute inset-0 rounded-full bg-white"
                    />
                  )}
                  <span className="relative z-10">{lang === 'zh' ? sc.zh : sc.en}</span>
                </button>
              ))}
            </div>
            </LayoutGroup>
          )}
          {section && (
            <button
              type="button"
              onClick={() => {
                setSection('');
                setTopScope('all');
              }}
              className="inline-flex items-center gap-1 rounded-full bg-white/[0.08] px-2.5 py-0.5 text-xs text-zinc-200 transition hover:bg-white/[0.16] hover:text-white"
            >
              {lang === 'zh' ? sectionMeta[section].zh : sectionMeta[section].en}
              <X className="h-3 w-3" />
            </button>
          )}
          {studio && (
            <button
              type="button"
              onClick={() => setStudio('')}
              className="inline-flex items-center gap-1 rounded-full bg-white/[0.08] px-2.5 py-0.5 text-xs text-white transition hover:bg-white/[0.16]"
            >
              {lang === 'zh' ? `厂牌：${studio}` : studio}
              <X className="h-3 w-3" />
            </button>
          )}
          {vibe && (
            <button
              type="button"
              onClick={() => setVibe('')}
              className="inline-flex items-center gap-1 rounded-full bg-white/[0.08] px-2.5 py-0.5 text-xs text-white transition hover:bg-white/[0.16]"
            >
              #{vibe}
              <X className="h-3 w-3" />
            </button>
          )}
        </div>

        {/* Desktop controls */}
        <div className="hidden flex-wrap items-center gap-2.5 md:flex">
          <LayoutGroup id="catalog-type-group">
          <div className="flex rounded-full border border-white/12 bg-white/[0.04] p-0.5 text-xs">
            {([
              { key: 'all', zh: '全部', en: 'All' },
              { key: 'movie', zh: '电影', en: 'Movies' },
              { key: 'tv', zh: '剧集', en: 'TV' },
            ] as const).map((t) => (
              <button
                key={t.key}
                type="button"
                onClick={() => setType(t.key)}
                className={`relative rounded-full px-3.5 py-1.5 font-medium transition ${
                  type === t.key ? 'text-black' : 'text-zinc-300 hover:text-white'
                }`}
              >
                {type === t.key && (
                  <motion.span
                    layoutId="catalog-type-pill"
                    transition={TAB_SPRING}
                    className="absolute inset-0 rounded-full bg-white"
                  />
                )}
                <span className="relative z-10">{lang === 'zh' ? t.zh : t.en}</span>
              </button>
            ))}
          </div>
          </LayoutGroup>

          <CinemaSelect
            value={region}
            onValueChange={setRegion}
            ariaLabel={lang === 'zh' ? '国家或地区' : 'Region'}
            options={REGION_DEFS.map((r) => ({
              value: r.key,
              label: lang === 'zh' ? r.labelZh : r.labelEn,
            }))}
          />

          <CinemaSelect
            value={provider}
            onValueChange={setProvider}
            ariaLabel={lang === 'zh' ? '流媒体平台' : 'Platform'}
            options={[
              { value: 'all', label: lang === 'zh' ? '全部平台' : 'All Platforms' },
              ...PROVIDER_DEFS.map((p) => ({ value: p.key, label: p.label })),
            ]}
          />

          <CinemaSelect
            value={sort}
            onValueChange={(v) => setSort(v as any)}
            ariaLabel={lang === 'zh' ? '排序方式' : 'Sort'}
            options={[
              { value: 'rating', label: lang === 'zh' ? '评分最高' : 'Top Rated' },
              { value: 'year', label: lang === 'zh' ? '最新发行' : 'Newest' },
              { value: 'popularity', label: lang === 'zh' ? '热度优先' : 'Popular' },
              { value: 'recent', label: lang === 'zh' ? '最近入库' : 'Recently Added' },
            ]}
          />

          {Boolean(user) && (
            <button
              type="button"
              onClick={() => setHideWatched((v) => !v)}
              className={`inline-flex h-8 items-center gap-1.5 rounded-full px-3.5 text-xs font-medium ring-1 transition ${
                hideWatched
                  ? 'bg-white text-black ring-white'
                  : 'bg-white/[0.06] text-zinc-200 ring-white/[0.08] hover:bg-white/[0.11] hover:ring-white/20'
              }`}
            >
              <EyeOff className="h-3.5 w-3.5" />
              {lang === 'zh' ? '隐藏已看' : 'Hide Watched'}
            </button>
          )}
        </div>

        {/* Mobile filter drawer trigger */}
        <button
          type="button"
          onClick={() => setDrawerOpen(true)}
          className="inline-flex items-center gap-1.5 rounded-full bg-white/[0.07] px-3.5 py-1.5 text-xs font-medium text-white ring-1 ring-white/12 md:hidden"
        >
          <SlidersHorizontal className="h-3.5 w-3.5" />
          {lang === 'zh' ? '筛选' : 'Filter'}
          {activeFilterCount > 0 && (
            <span className="ml-0.5 rounded-full bg-white px-1.5 py-0.5 text-[10px] font-bold text-black">
              {activeFilterCount}
            </span>
          )}
        </button>
      </div>

      {/* Borderless Linear / Apple TV+ Genre Capsule Strip with Spring Sliding Indicator */}
      <LayoutGroup id="catalog-genre-group">
      <div className="no-scrollbar mt-5 flex items-center gap-1.5 overflow-x-auto pb-1">
        {[{ key: 'all', labelZh: '全部类型', labelEn: 'All' }, ...FEATURED_GENRES].map((g) => {
          const isActive = genre === g.key;
          return (
            <button
              key={g.key}
              type="button"
              onClick={() => setGenre(isActive && g.key !== 'all' ? 'all' : g.key)}
              className={`relative flex h-9 shrink-0 items-center justify-center rounded-full px-4 text-[13px] font-medium transition-colors duration-200 ${
                isActive
                  ? 'text-[#0B0C10]'
                  : 'bg-white/[0.04] text-zinc-300 hover:bg-white/[0.09] hover:text-white'
              }`}
            >
              {isActive && (
                <motion.span
                  layoutId="catalog-genre-pill"
                  transition={TAB_SPRING}
                  className="absolute inset-0 rounded-full bg-white shadow-[0_6px_22px_rgba(255,255,255,0.18)]"
                />
              )}
              <span className="relative z-10">{lang === 'zh' ? g.labelZh : g.labelEn}</span>
            </button>
          );
        })}
      </div>
      </LayoutGroup>

      {/* Desktop Magnetic Year Timeline Ruler */}
      <div className="mt-5 hidden md:block">
        <YearRuler value={yearStop} onChange={setYearStop} lang={lang} />
      </div>

      {/* Poster Wall: PC 6 columns, Mobile 3 columns (strictly 2:3 vertical posters) */}
      {catalogQuery.isLoading ? (
        <CinemaLoader delayed className="py-24" />
      ) : items.length === 0 ? (
        <div className="mt-16 rounded-2xl border border-white/[0.08] bg-[#13151B] py-16 text-center">
          <p className="text-sm text-zinc-400">
            {lang === 'zh' ? '当前筛选条件下暂无影片' : 'No titles match current filters'}
          </p>
          <button
            type="button"
            onClick={() => {
              setSection('');
              setTopScope('all');
              setType('all');
              setGenre('all');
              setRegion('all');
              setYearStop('all');
              setProvider('all');
              setStudio('');
              setVibe('');
              setMinRating(0);
              setHideWatched(false);
            }}
            className="mt-4 rounded-full bg-white px-5 py-2 text-xs font-semibold text-black"
          >
            {lang === 'zh' ? '重置全部筛选' : 'Reset Filters'}
          </button>
        </div>
      ) : (
        <>
          <div
            key={`${section}-${topScope}-${type}-${genre}-${region}-${yearStop}-${provider}-${sort}-${minRating}-${hideWatched}-${vibe}`}
            className="mt-6 grid grid-cols-3 gap-3 md:grid-cols-6 md:gap-4"
          >
            {items.map((item, idx) => {
              const card = (
                <MediaCardPoster
                  item={item}
                  showStatusDot
                  preferredProvider={provider !== 'all' ? provider : undefined}
                  rank={section === 'top_rated' && sort === 'rating' ? idx + 1 : undefined}
                  onLongPress={(m) => setLongPressItem(m)}
                />
              );
              if (idx % 36 < 18) {
                return (
                  <motion.div
                    key={item.id}
                    initial={{ opacity: 0, y: 16 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{
                      duration: 0.36,
                      delay: Math.min(idx % 36, 11) * 0.025,
                      ease: CINEMA_EASE,
                    }}
                  >
                    {card}
                  </motion.div>
                );
              }
              return <div key={item.id}>{card}</div>;
            })}
          </div>

          <div ref={loadMoreRef} className="mt-8 flex min-h-10 items-center justify-center py-4">
            {isFetchingNextPage ? (
              <div className="inline-flex items-center gap-2 text-xs text-zinc-400 tabular-nums">
                <Loader2 className="h-3.5 w-3.5 animate-spin text-zinc-300" />
                <span>
                  {lang === 'zh'
                    ? `正在加载更多...（已显示 ${items.length} / ${total}）`
                    : `Loading more... (${items.length} / ${total})`}
                </span>
              </div>
            ) : hasNextPage ? (
              <button
                type="button"
                onClick={() => void fetchNextPage()}
                className="text-xs text-zinc-500 tabular-nums transition hover:text-zinc-200"
              >
                {lang === 'zh'
                  ? `向下滚动自动加载 · ${items.length} / ${total}`
                  : `Scroll for more · ${items.length} / ${total}`}
              </button>
            ) : items.length > 0 && total > 36 ? (
              <span className="text-xs text-zinc-500 tabular-nums">
                {lang === 'zh' ? `已加载全部 ${total} 部` : `All ${total} titles loaded`}
              </span>
            ) : null}
          </div>
        </>
      )}

      {/* Mobile Vaul Frosted Filter Drawer matching 04-mobile-catalog-and-year-filter.jpg */}
      <Drawer.Root open={drawerOpen} onOpenChange={setDrawerOpen}>
        <Drawer.Portal>
          <Drawer.Overlay className="fixed inset-0 z-[90] bg-black/72 backdrop-blur-xs" />
          <Drawer.Content className="fixed inset-x-0 bottom-0 z-[91] flex max-h-[82vh] flex-col isolate overflow-hidden rounded-t-[28px] bg-[#0E1016]/96 px-5 pb-5 pt-3 shadow-[0_-18px_52px_rgba(0,0,0,0.86)] backdrop-blur-xl outline-none [transform:translateZ(0)]">
            <div className="mx-auto mb-3.5 h-1.5 w-11 shrink-0 rounded-full bg-white/25" />

            <div className="min-h-0 flex-1 space-y-4 overflow-y-auto pb-3">
              {/* Media Type */}
              <div>
                <div className="mb-2.5 text-xs font-medium text-zinc-400">
                  {lang === 'zh' ? '媒体类型' : 'Media Type'}
                </div>
                <LayoutGroup id="catalog-mobile-type-group">
                <div className="grid grid-cols-3 rounded-full border border-white/12 bg-white/[0.04] p-1 text-xs">
                  {([
                    { key: 'all', zh: '全部', en: 'All' },
                    { key: 'movie', zh: '电影', en: 'Movies' },
                    { key: 'tv', zh: '剧集', en: 'TV' },
                  ] as const).map((t) => (
                    <button
                      key={t.key}
                      type="button"
                      onClick={() => setType(t.key)}
                      className={`relative rounded-full py-2 font-medium transition ${
                        type === t.key ? 'text-white' : 'text-zinc-400'
                      }`}
                    >
                      {type === t.key && (
                        <motion.span
                          layoutId="catalog-mobile-type-pill"
                          transition={TAB_SPRING}
                          className="absolute inset-0 rounded-full bg-white/20"
                        />
                      )}
                      <span className="relative z-10">{lang === 'zh' ? t.zh : t.en}</span>
                    </button>
                  ))}
                </div>
                </LayoutGroup>
              </div>

              {/* Magnetic Year Ruler */}
              <div>
                <div className="mb-2 text-xs font-medium text-zinc-400">
                  {lang === 'zh' ? '发行年份' : 'Release Year'}
                </div>
                <YearRuler value={yearStop} onChange={setYearStop} lang={lang} compact />
              </div>

              {/* Region pills */}
              <div>
                <div className="mb-2 text-xs font-medium text-zinc-400">
                  {lang === 'zh' ? '国家 / 地区' : 'Region'}
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {REGION_DEFS.map((r) => (
                    <button
                      key={r.key}
                      type="button"
                      onClick={() => setRegion(region === r.key && r.key !== 'all' ? 'all' : r.key)}
                      className={`rounded-full px-3 py-1.5 text-xs font-medium transition ${
                        region === r.key
                          ? 'bg-white text-black'
                          : 'bg-white/[0.06] text-zinc-300'
                      }`}
                    >
                      {lang === 'zh' ? r.labelZh : r.labelEn}
                    </button>
                  ))}
                </div>
              </div>

              {/* Genre pills */}
              <div>
                <div className="mb-2 text-xs font-medium text-zinc-400">
                  {lang === 'zh' ? '类型' : 'Genre'}
                </div>
                <div className="flex flex-wrap gap-1.5">
                  <button
                    type="button"
                    onClick={() => setGenre('all')}
                    className={`rounded-full px-3 py-1.5 text-xs font-medium transition ${
                      genre === 'all'
                        ? 'bg-white text-black'
                        : 'bg-white/[0.06] text-zinc-300'
                    }`}
                  >
                    {lang === 'zh' ? '全部' : 'All'}
                  </button>
                  {FEATURED_GENRES.map((g) => (
                    <button
                      key={g.key}
                      type="button"
                      onClick={() => setGenre(genre === g.key ? 'all' : g.key)}
                      className={`rounded-full px-3 py-1.5 text-xs font-medium transition ${
                        genre === g.key
                          ? 'bg-white text-black'
                          : 'bg-white/[0.06] text-zinc-300'
                      }`}
                    >
                      {lang === 'zh' ? g.labelZh : g.labelEn}
                    </button>
                  ))}
                </div>
              </div>

              {/* Min Rating thin slider */}
              <div>
                <div className="mb-2 flex items-center justify-between text-xs">
                  <span className="text-zinc-400">{lang === 'zh' ? '最低评分' : 'Min Rating'}</span>
                  <span className="font-semibold text-white tabular-nums">
                    {minRating > 0 ? minRating.toFixed(1) : lang === 'zh' ? '不限' : 'Any'}
                  </span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={9}
                  step={0.5}
                  value={minRating}
                  onChange={(e) => setMinRating(Number(e.target.value))}
                  className="h-1 w-full appearance-none rounded-full bg-white/20 accent-white"
                />
              </div>

              {Boolean(user) && (
                <label className="flex items-center justify-between text-xs text-zinc-300">
                  <span>{lang === 'zh' ? '隐藏已看作品' : 'Hide Watched'}</span>
                  <input
                    type="checkbox"
                    checked={hideWatched}
                    onChange={(e) => setHideWatched(e.target.checked)}
                    className="dark-toggle"
                  />
                </label>
              )}
            </div>

            <button
              type="button"
              onClick={() => setDrawerOpen(false)}
              className="mt-2 shrink-0 w-full rounded-full border border-white/20 bg-white/12 py-3 text-sm font-semibold text-white transition hover:bg-white/20 tabular-nums"
            >
              {lang === 'zh'
                ? `查看 ${countQuery.data?.count ?? total} 部`
                : `Show ${countQuery.data?.count ?? total} Titles`}
            </button>
          </Drawer.Content>
        </Drawer.Portal>
      </Drawer.Root>

      {/* Mobile Long-Press Quick Action Sheet */}
      {longPressItem && (
        <div
          className="fixed inset-0 z-[96] flex items-end bg-black/70 backdrop-blur-xs md:hidden"
          onClick={() => setLongPressItem(null)}
        >
          <div
            className="glass-panel w-full isolate rounded-t-3xl p-5 pb-9 shadow-[0_-18px_52px_rgba(0,0,0,0.86)] [transform:translateZ(0)]"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mb-4 text-center">
              <div className="text-sm font-semibold text-white">
                {getDisplayTitles(longPressItem, lang).primary}
              </div>
              <div className="text-xs text-zinc-400">{longPressItem.titleOriginal}</div>
            </div>
            <div className="grid grid-cols-2 gap-2.5 text-sm">
              <button
                type="button"
                onClick={() => {
                  openTrailer(longPressItem);
                  setLongPressItem(null);
                }}
                className="flex items-center justify-center gap-2 rounded-xl bg-white py-2.5 font-semibold text-black"
              >
                <Play className="h-4 w-4 fill-current" /> 播放预告
              </button>
              <button
                type="button"
                onClick={() => {
                  const target = longPressItem;
                  setLongPressItem(null);
                  requireAuth(() => updateState.mutate({ mediaId: target.id, status: 'watchlist' }));
                }}
                className="rounded-xl border border-white/15 bg-white/10 py-2.5 text-white"
              >
                加入想看
              </button>
              <button
                type="button"
                onClick={() => {
                  const target = longPressItem;
                  setLongPressItem(null);
                  requireAuth(() => updateState.mutate({ mediaId: target.id, status: 'watched' }));
                }}
                className="flex items-center justify-center gap-1.5 rounded-xl border border-white/15 bg-white/5 py-2.5 text-zinc-100"
              >
                <Check className="h-4 w-4" /> 标记已看
              </button>
              <button
                type="button"
                onClick={async () => {
                  const ok = await copyTextSafe(formatCopyText(longPressItem, 'original_year'));
                  toast(ok ? '已复制片名 + 年份' : '复制失败');
                  setLongPressItem(null);
                }}
                className="flex items-center justify-center gap-1.5 rounded-xl border border-white/15 bg-white/5 py-2.5 text-zinc-100"
              >
                <Copy className="h-4 w-4" /> 复制片名
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
