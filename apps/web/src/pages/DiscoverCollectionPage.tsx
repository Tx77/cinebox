import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Link, useParams } from 'react-router-dom';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { AnimatePresence, LayoutGroup, motion } from 'motion/react';
import '@fontsource/outfit/200.css';
import '@fontsource/outfit/300.css';
import '@fontsource/outfit/500.css';
import {
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  Award,
  Dices,
  EyeOff,
  Film,
  LayoutGrid,
  ListOrdered,
  Play,
  RefreshCw,
  Star,
  User,
  X,
} from 'lucide-react';
import { getPrimaryScore, type MediaCard } from '@cinebox/shared';
import { api, ApiError, resolveMediaUrl } from '../lib/api';
import { clampAmbientColor, getLocalDayString } from '../lib/color';
import { getDisplayTitles } from '../lib/clipboard';
import { useApp } from '../context/AppContext';
import { CINEMA_EASE, TAB_SPRING } from '../lib/motion';
import { CinemaImage } from '../components/CinemaImage';
import { CinemaLoader } from '../components/CinemaLoader';
import { MediaCardPoster } from '../components/MediaCardPoster';
import { AwardBodyIcon } from '../components/awards/AwardBodyIcon';
import {
  CollectionChronicleTimeline,
  type ChronicleSortOrder,
} from '../components/discover/CollectionChronicleTimeline';

type MediumFilter = 'all' | 'movie' | 'tv';

function defaultOrderForSlug(slug: string): ChronicleSortOrder {
  if (slug.startsWith('duo-') || slug.startsWith('era-')) return 'asc';
  return 'desc';
}

export function DiscoverCollectionPage() {
  const { slug = '' } = useParams<{ slug: string }>();
  const { lang, user, userScope, openTrailer } = useApp();
  const hasUser = Boolean(user);
  const localDay = useMemo(() => getLocalDayString(), []);

  const query = useQuery({
    queryKey: ['discover-collection', userScope, slug, localDay],
    queryFn: () => api.getDiscoverCollection(slug, { day: localDay }),
    enabled: Boolean(slug),
    placeholderData: keepPreviousData,
    retry: (count, err) => !(err instanceof ApiError && err.status === 404) && count < 1,
  });

  const [view, setView] = useState<'timeline' | 'wall'>('timeline');
  const [mediumFilter, setMediumFilter] = useState<MediumFilter>('all');
  const [onlyAwarded, setOnlyAwarded] = useState(false);
  const [onlyUnwatched, setOnlyUnwatched] = useState(false);
  const [sortOrder, setSortOrder] = useState<ChronicleSortOrder>(() => defaultOrderForSlug(slug));
  const [pickedItem, setPickedItem] = useState<MediaCard | null>(null);
  const seenPickedIdsRef = useRef<Set<number>>(new Set());

  useEffect(() => {
    setMediumFilter('all');
    setOnlyAwarded(false);
    setOnlyUnwatched(false);
    setSortOrder(defaultOrderForSlug(slug));
    setPickedItem(null);
    seenPickedIdsRef.current.clear();
  }, [slug]);

  useEffect(() => {
    if (query.data?.defaultView) {
      setView(query.data.defaultView);
    }
  }, [slug, query.data?.defaultView]);

  useEffect(() => {
    if (!pickedItem) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setPickedItem(null);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [pickedItem]);

  const detail = query.data;
  const awardsMap = detail?.awardsByMediaId;
  const hasAwardsData = Boolean(awardsMap && Object.keys(awardsMap).length > 0);
  const hasBothMediaTypes = useMemo(() => {
    if (!detail) return false;
    let hasMovie = false;
    let hasTv = false;
    for (const item of detail.items) {
      if (item.mediaType === 'movie') hasMovie = true;
      else if (item.mediaType === 'tv') hasTv = true;
      if (hasMovie && hasTv) return true;
    }
    return false;
  }, [detail]);

  const filteredItems = useMemo(() => {
    if (!detail) return [];
    return detail.items.filter((item) => {
      if (hasBothMediaTypes && mediumFilter !== 'all' && item.mediaType !== mediumFilter) {
        return false;
      }
      if (onlyAwarded && hasAwardsData) {
        const list = awardsMap?.[item.id];
        if (!list || list.length === 0) return false;
      }
      if (hasUser && onlyUnwatched && item.userState?.status === 'watched') {
        return false;
      }
      return true;
    });
  }, [detail, hasBothMediaTypes, mediumFilter, onlyAwarded, hasAwardsData, awardsMap, hasUser, onlyUnwatched]);

  const drawRandomPick = useCallback(() => {
    if (filteredItems.length === 0) return;
    const unwatchedPool = !hasUser
      ? filteredItems
      : filteredItems.filter((m) => m.userState?.status !== 'watched');
    const basePool = unwatchedPool.length > 0 ? unwatchedPool : filteredItems;

    let candidates = basePool.filter((m) => !seenPickedIdsRef.current.has(m.id));
    if (candidates.length === 0) {
      seenPickedIdsRef.current.clear();
      candidates = basePool;
    }
    const chosen = candidates[Math.floor(Math.random() * candidates.length)];
    if (chosen) {
      seenPickedIdsRef.current.add(chosen.id);
      setPickedItem(chosen);
    }
  }, [filteredItems, hasUser]);

  if (query.isLoading && !detail) {
    return <CinemaLoader fullPage />;
  }

  if ((query.isError && !detail) || !detail) {
    const isNotFound = query.error instanceof ApiError && query.error.status === 404;
    return (
      <div className="flex min-h-[76vh] items-center justify-center px-6 pt-24">
        <div className="max-w-md rounded-3xl bg-[#13151B] p-8 text-center shadow-[0_24px_60px_rgba(0,0,0,0.82)]">
          <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-2xl bg-white/[0.07] text-zinc-300">
            <Film className="h-5 w-5" />
          </div>
          <h1 className="text-xl font-bold text-white">
            {isNotFound
              ? lang === 'zh'
                ? '未找到该策展专刊'
                : 'Collection Not Found'
              : lang === 'zh'
                ? '专刊加载失败'
                : 'Failed to Load Collection'}
          </h1>
          <p className="mt-2 text-[13px] leading-relaxed text-zinc-400">
            {isNotFound
              ? lang === 'zh'
                ? '该专题链接可能已失效，或当前片库暂无满足条件的馆藏作品。'
                : 'This collection link may be invalid or no titles currently match.'
              : query.error instanceof Error
                ? query.error.message
                : ''}
          </p>
          <div className="mt-6 flex items-center justify-center gap-3">
            <Link
              to="/discover"
              className="inline-flex h-10 items-center gap-2 rounded-full bg-white px-5 text-[13px] font-semibold text-[#0B0C10] hover:bg-zinc-200"
            >
              <ArrowLeft className="h-4 w-4" />
              {lang === 'zh' ? '返回专题' : 'Back to Curated'}
            </Link>
            {!isNotFound && (
              <button
                type="button"
                onClick={() => void query.refetch()}
                className="inline-flex h-10 items-center gap-1.5 rounded-full bg-white/[0.08] px-4 text-[13px] font-medium text-zinc-200 hover:bg-white/[0.16]"
              >
                <RefreshCw className="h-3.5 w-3.5" />
                {lang === 'zh' ? '重试' : 'Retry'}
              </button>
            )}
          </div>
        </div>
      </div>
    );
  }

  const title = lang === 'zh' ? detail.titleZh : detail.titleEn;
  const description = lang === 'zh' ? detail.descriptionZh : detail.descriptionEn;
  const isTruncated = detail.stats.totalCount > detail.items.length;

  const pickModal =
    typeof document !== 'undefined'
      ? createPortal(
          <AnimatePresence>
            {pickedItem && (() => {
              const { primary, secondary } = getDisplayTitles(pickedItem, lang);
              const score = getPrimaryScore(pickedItem);
              const pickAwards = awardsMap?.[pickedItem.id] ?? [];
              const imgUrl = resolveMediaUrl(pickedItem.backdropUrl || pickedItem.posterUrl, 1280);
              const synopsis = (
                pickedItem.overviewZhRefined ||
                pickedItem.overviewZh ||
                pickedItem.overviewOriginal ||
                ''
              ).trim();

              return (
                <motion.div
                  key="collection-pick-backdrop"
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  exit={{ opacity: 0 }}
                  transition={{ duration: 0.18 }}
                  onClick={() => setPickedItem(null)}
                  className="fixed inset-0 z-[120] flex items-center justify-center bg-black/78 px-4 py-6 backdrop-blur-md"
                >
                  <motion.div
                    role="dialog"
                    aria-modal="true"
                    aria-label={lang === 'zh' ? '本专刊今晚推荐' : "Tonight's pick"}
                    initial={{ opacity: 0, y: 16, scale: 0.97 }}
                    animate={{ opacity: 1, y: 0, scale: 1 }}
                    exit={{ opacity: 0, y: 8, scale: 0.98 }}
                    transition={{ duration: 0.24, ease: CINEMA_EASE }}
                    onClick={(e) => e.stopPropagation()}
                    className="relative w-full max-w-xl overflow-hidden rounded-3xl bg-[#101218] shadow-[0_32px_90px_rgba(0,0,0,0.88)]"
                  >
                    <div className="relative aspect-video w-full overflow-hidden bg-[#0B0C10]">
                      {imgUrl && (
                        <div className="cinema-scrim-mask pointer-events-none absolute inset-x-0 top-0 bottom-[1px] overflow-hidden">
                          <CinemaImage
                            src={imgUrl}
                            alt={primary}
                            blurhash={pickedItem.blurhash}
                            dominantColor={pickedItem.dominantColor}
                            priority
                            keepPreviousImage
                            className="h-full w-full"
                            imgClassName="object-cover"
                          />
                        </div>
                      )}
                      <div
                        aria-hidden="true"
                        className="pointer-events-none absolute inset-0"
                        style={{
                          background:
                            'linear-gradient(to top, #101218 0%, rgba(16,18,24,0.68) 38%, rgba(16,18,24,0.16) 100%)',
                        }}
                      />
                      <span className="absolute left-4 top-4 rounded-full bg-[#0B0C10]/82 px-3 py-1 text-[12px] font-medium text-zinc-200">
                        {lang === 'zh' ? '本专刊今晚抽中' : "Tonight's Pick"}
                      </span>
                      <button
                        type="button"
                        aria-label={lang === 'zh' ? '关闭' : 'Close'}
                        onClick={() => setPickedItem(null)}
                        className="absolute right-4 top-4 flex h-8 w-8 items-center justify-center rounded-full bg-[#0B0C10]/82 text-zinc-200 transition hover:bg-white/20 hover:text-white"
                      >
                        <X className="h-4 w-4" />
                      </button>
                    </div>

                    <div className="space-y-3 px-6 pb-6 pt-2">
                      <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-1">
                        <h3 className="text-[22px] font-semibold tracking-tight text-white">
                          {primary}
                        </h3>
                        {pickedItem.releaseYear && (
                          <span className="font-['Outfit',sans-serif] text-[15px] text-zinc-400 tabular-nums">
                            {pickedItem.releaseYear}
                          </span>
                        )}
                        {score && (
                          <span className="inline-flex items-center gap-1 rounded-full bg-white/[0.08] px-2.5 py-0.5 text-[12px] font-medium text-zinc-100 tabular-nums">
                            <Star className="h-3 w-3 fill-amber-200/90 text-amber-200/90" />
                            {score.value}
                          </span>
                        )}
                      </div>
                      {secondary && (
                        <p className="font-['Outfit',sans-serif] text-[13px] tracking-[0.06em] text-zinc-400">
                          {secondary}
                        </p>
                      )}
                      {pickAwards.length > 0 && (
                        <div className="flex flex-wrap gap-1.5">
                          {pickAwards.slice(0, 2).map((aw) => (
                            <span
                              key={`${aw.body}-${aw.categoryKey}`}
                              className="inline-flex items-center gap-1 rounded-full bg-white/[0.08] px-2.5 py-0.5 text-[12px] text-zinc-100"
                            >
                              <AwardBodyIcon body={aw.body} size={11} />
                              {lang === 'zh' ? aw.labelZh : aw.labelEn}
                            </span>
                          ))}
                        </div>
                      )}
                      {synopsis && (
                        <p className="line-clamp-3 text-[13px] leading-relaxed text-zinc-300/90">
                          {synopsis}
                        </p>
                      )}
                      <div className="flex flex-wrap items-center gap-2.5 pt-2">
                        {pickedItem.primaryTrailerKey && (
                          <button
                            type="button"
                            onClick={() => openTrailer(pickedItem, pickedItem.primaryTrailerKey!)}
                            className="inline-flex h-10 items-center gap-1.5 rounded-full bg-white px-5 text-[13px] font-semibold text-[#0B0C10] transition hover:bg-zinc-200"
                          >
                            <Play className="h-3.5 w-3.5 fill-current" />
                            <span>{lang === 'zh' ? '播预告' : 'Trailer'}</span>
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={drawRandomPick}
                          className="inline-flex h-10 items-center gap-1.5 rounded-full bg-white/[0.10] px-4 text-[13px] font-medium text-zinc-100 transition hover:bg-white/[0.18]"
                        >
                          <Dices className="h-4 w-4" />
                          <span>{lang === 'zh' ? '换一部' : 'Draw Again'}</span>
                        </button>
                        <Link
                          to={`/media/${pickedItem.id}`}
                          onClick={() => setPickedItem(null)}
                          className="inline-flex h-10 items-center gap-1.5 rounded-full bg-white/[0.08] px-4 text-[13px] font-medium text-zinc-100 transition hover:bg-white/[0.16]"
                        >
                          <span>{lang === 'zh' ? '进详情' : 'Open Detail'}</span>
                          <ArrowRight className="h-3.5 w-3.5" />
                        </Link>
                      </div>
                    </div>
                  </motion.div>
                </motion.div>
              );
            })()}
          </AnimatePresence>,
          document.body
        )
      : null;

  return (
    <div className="min-h-screen pb-14">
      {/* Full-bleed Collection Editorial Hero (immersive mobile stature matching awards) */}
      <section className="relative isolate min-h-[calc(100dvh-116px)] w-full overflow-hidden bg-[#0B0C10] md:min-h-[420px]">
        <div
          className="pointer-events-none absolute inset-x-0 top-0 bottom-2 overflow-hidden"
          style={{
            maskImage:
              'linear-gradient(to bottom, #000 0%, #000 64%, transparent 95%, transparent 100%)',
            WebkitMaskImage:
              'linear-gradient(to bottom, #000 0%, #000 64%, transparent 95%, transparent 100%)',
          }}
        >
          {detail.backdropUrl && (
            <CinemaImage
              src={resolveMediaUrl(detail.backdropUrl, 1600)}
              alt={title}
              blurhash={detail.blurhash}
              dominantColor={detail.dominantColor}
              priority
              keepPreviousImage
              className="h-full w-full"
              imgClassName="object-cover object-[center_22%] opacity-86 md:object-center md:opacity-82"
            />
          )}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0"
            style={{
              background: `radial-gradient(ellipse 64% 72% at 22% 40%, ${clampAmbientColor(detail.dominantColor, 0.36)}, transparent 72%)`,
            }}
          />
        </div>

        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 z-10 hidden bg-gradient-to-r from-[#0B0C10]/94 via-[#0B0C10]/62 to-[#0B0C10]/20 md:block"
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 z-10 hidden md:block"
          style={{
            background:
              'linear-gradient(to bottom, rgba(11,12,16,0.62) 0%, rgba(11,12,16,0.14) 28%, rgba(11,12,16,0.42) 60%, rgba(11,12,16,0.92) 86%, #0B0C10 100%)',
          }}
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 z-10 md:hidden"
          style={{
            background:
              'linear-gradient(to bottom, rgba(11,12,16,0.56) 0%, rgba(11,12,16,0.10) 18%, rgba(11,12,16,0.08) 46%, rgba(11,12,16,0.74) 68%, rgba(11,12,16,0.95) 84%, #0B0C10 100%)',
          }}
        />

        <div className="relative z-20 mx-auto flex min-h-[calc(100dvh-116px)] max-w-[1600px] flex-col justify-between px-4 pb-8 pt-20 md:min-h-[420px] md:px-10 md:pb-10 md:pt-24">
          {/* Top bar: Back link */}
          <div className="flex items-center justify-between gap-3">
            <Link
              to="/discover"
              className="inline-flex h-9 items-center gap-1.5 rounded-full bg-[#0B0C10]/55 px-3.5 text-[13px] font-medium text-zinc-200 transition hover:bg-white/[0.16] hover:text-white"
            >
              <ArrowLeft className="h-4 w-4" />
              <span>{lang === 'zh' ? '返回专题' : 'Back to Curated'}</span>
            </Link>
          </div>

          {/* Editorial Title & Stats Block */}
          <div className="mt-auto max-w-3xl pt-36 md:mt-10 md:pt-0">
            <div className="flex flex-wrap items-center gap-2 text-xs font-medium uppercase tracking-[0.18em] text-zinc-300">
              <span aria-hidden="true" className="h-[1.5px] w-4 rounded-full bg-white/75" />
              <span>{lang === 'zh' ? detail.kickerZh : detail.kickerEn}</span>
            </div>

            {detail.duo && (
              <div className="mt-4 flex items-center gap-3">
                {[detail.duo.director, detail.duo.actor].map((person) => (
                  <Link
                    key={person.id}
                    to={`/people/${person.id}`}
                    className="group flex items-center gap-2 rounded-full bg-white/[0.08] py-1 pl-1 pr-3 text-[13px] text-zinc-100 transition hover:bg-white/[0.16]"
                  >
                    <span className="h-8 w-8 shrink-0 overflow-hidden rounded-full bg-zinc-900">
                      {person.profileUrl ? (
                        <img
                          src={resolveMediaUrl(person.profileUrl) || undefined}
                          alt={person.nameZh || person.nameOriginal}
                          className="h-full w-full object-cover object-top"
                        />
                      ) : (
                        <span className="flex h-full w-full items-center justify-center text-zinc-500">
                          <User className="h-4 w-4" />
                        </span>
                      )}
                    </span>
                    <span className="font-medium">
                      {lang === 'zh' ? person.nameZh || person.nameOriginal : person.nameOriginal}
                    </span>
                  </Link>
                ))}
              </div>
            )}

            <h1 className="mt-3 text-[clamp(2rem,4vw,3.5rem)] font-bold leading-[1.08] tracking-tight text-white">
              {title}
            </h1>

            <div className="mt-3 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[13px] text-zinc-300 tabular-nums md:text-[14px]">
              {detail.stats.yearRange && (
                <>
                  <span>
                    {detail.stats.yearRange[0] === detail.stats.yearRange[1]
                      ? detail.stats.yearRange[0]
                      : `${detail.stats.yearRange[0]} – ${detail.stats.yearRange[1]}`}
                  </span>
                  <span className="text-zinc-500">·</span>
                </>
              )}
              <span>
                {detail.stats.totalCount} {lang === 'zh' ? '部收录' : 'titles'}
              </span>
              {detail.stats.avgRating != null && (
                <>
                  <span className="text-zinc-500">·</span>
                  <span className="inline-flex items-center gap-1 text-zinc-100">
                    <Star className="h-3.5 w-3.5 fill-amber-200/90 text-amber-200/90" />
                    {detail.stats.avgRating.toFixed(1)}
                  </span>
                </>
              )}
              {hasUser && typeof detail.stats.watchedCount === 'number' && (
                <>
                  <span className="text-zinc-500">·</span>
                  <span className="text-zinc-200">
                    {lang === 'zh'
                      ? `已看 ${detail.stats.watchedCount}`
                      : `Watched ${detail.stats.watchedCount}`}
                  </span>
                </>
              )}
            </div>

            <p className="mt-3 max-w-2xl text-[14px] leading-relaxed text-zinc-300/90 md:text-[15px]">
              {description}
            </p>

            {isTruncated && (
              <div className="mt-3 flex flex-wrap items-center gap-3 text-[13px] text-zinc-400">
                <span>
                  {lang === 'zh'
                    ? `当前展示均衡精选的 ${detail.items.length} 部代表作`
                    : `Showing a balanced selection of ${detail.items.length} titles`}
                </span>
                {detail.catalogFallbackUrl && (
                  <Link
                    to={detail.catalogFallbackUrl}
                    className="inline-flex items-center gap-1 text-zinc-200 transition hover:text-white"
                  >
                    <span>
                      {lang === 'zh'
                        ? `在片库查看全部 ${detail.stats.totalCount} 部`
                        : `Browse all ${detail.stats.totalCount} in Catalog`}
                    </span>
                    <ArrowRight className="h-3.5 w-3.5" />
                  </Link>
                )}
              </div>
            )}
          </div>
        </div>
      </section>

      {/* Single Slim Sticky Interactive Toolbar (filters + order + draw + view toggle) */}
      <div className="sticky top-16 z-30 border-b border-white/[0.06] bg-[#0B0C10]/88 backdrop-blur-xl">
        <div className="no-scrollbar mx-auto flex max-w-[1600px] items-center justify-between gap-2.5 overflow-x-auto px-4 py-2.5 md:px-10 md:pr-14 lg:pr-16">
          {/* Left: Lightweight Filter Capsules */}
          <div className="flex shrink-0 items-center gap-2">
            {hasBothMediaTypes && (
              <LayoutGroup id="collection-medium-filter">
                <div className="flex items-center rounded-full bg-white/[0.05] p-0.5">
                  {(
                    [
                      { key: 'all', zh: '全部', en: 'All' },
                      { key: 'movie', zh: '电影', en: 'Film' },
                      { key: 'tv', zh: '剧集', en: 'TV' },
                    ] as const
                  ).map((opt) => {
                    const active = mediumFilter === opt.key;
                    return (
                      <button
                        key={opt.key}
                        type="button"
                        onClick={() => setMediumFilter(opt.key)}
                        className={`relative h-7 shrink-0 rounded-full px-3 text-[12px] font-medium transition ${
                          active ? 'text-[#0B0C10]' : 'text-zinc-300 hover:text-white'
                        }`}
                      >
                        {active && (
                          <motion.span
                            layoutId="collection-medium-pill"
                            transition={TAB_SPRING}
                            className="absolute inset-0 rounded-full bg-white"
                          />
                        )}
                        <span className="relative z-10 whitespace-nowrap">
                          {lang === 'zh' ? opt.zh : opt.en}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </LayoutGroup>
            )}

            {hasAwardsData && (
              <button
                type="button"
                onClick={() => setOnlyAwarded((v) => !v)}
                className={`inline-flex h-8 shrink-0 items-center gap-1.5 rounded-full px-3 text-[12px] font-medium transition ${
                  onlyAwarded
                    ? 'bg-[#E8CF9C] text-[#0B0C10]'
                    : 'bg-white/[0.06] text-zinc-200 hover:bg-white/[0.12]'
                }`}
              >
                <Award className="h-3.5 w-3.5" />
                <span className="whitespace-nowrap">
                  {lang === 'zh' ? '仅看获奖作' : 'Award Winners'}
                </span>
              </button>
            )}

            {hasUser && (
              <button
                type="button"
                onClick={() => setOnlyUnwatched((v) => !v)}
                className={`inline-flex h-8 shrink-0 items-center gap-1.5 rounded-full px-3 text-[12px] font-medium transition ${
                  onlyUnwatched
                    ? 'bg-white text-[#0B0C10]'
                    : 'bg-white/[0.06] text-zinc-200 hover:bg-white/[0.12]'
                }`}
              >
                <EyeOff className="h-3.5 w-3.5" />
                <span className="whitespace-nowrap">
                  {lang === 'zh' ? '仅看未看' : 'Unwatched'}
                </span>
              </button>
            )}

            {(hasBothMediaTypes || hasAwardsData || hasUser) && (
              <span className="hidden text-[12px] text-zinc-500 tabular-nums lg:inline">
                {filteredItems.length} {lang === 'zh' ? '部' : ''}
              </span>
            )}
          </div>

          {/* Right: Order Toggle + Tonight Draw + View Switcher */}
          <div className="flex shrink-0 items-center gap-2">
            {view === 'timeline' && (
              <LayoutGroup id="collection-order-toggle">
                <div className="flex items-center rounded-full bg-white/[0.05] p-0.5">
                  {(
                    [
                      { key: 'asc', zh: '正序', en: 'Oldest', icon: ArrowUp },
                      { key: 'desc', zh: '倒序', en: 'Newest', icon: ArrowDown },
                    ] as const
                  ).map((opt) => {
                    const active = sortOrder === opt.key;
                    const Icon = opt.icon;
                    return (
                      <button
                        key={opt.key}
                        type="button"
                        onClick={() => setSortOrder(opt.key)}
                        className={`relative inline-flex h-7 shrink-0 items-center gap-1 rounded-full px-2.5 text-[12px] font-medium transition ${
                          active ? 'text-[#0B0C10]' : 'text-zinc-300 hover:text-white'
                        }`}
                      >
                        {active && (
                          <motion.span
                            layoutId="collection-order-pill"
                            transition={TAB_SPRING}
                            className="absolute inset-0 rounded-full bg-white"
                          />
                        )}
                        <Icon className="relative z-10 h-3 w-3" />
                        <span className="relative z-10 whitespace-nowrap">
                          {lang === 'zh' ? opt.zh : opt.en}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </LayoutGroup>
            )}

            <button
              type="button"
              disabled={filteredItems.length === 0}
              onClick={drawRandomPick}
              className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-full bg-white/[0.08] px-3 text-[12px] font-medium text-zinc-100 transition hover:bg-white/[0.16] disabled:opacity-45"
            >
              <Dices className="h-3.5 w-3.5" />
              <span className="whitespace-nowrap">
                {lang === 'zh' ? '今晚抽一部' : 'Pick Tonight'}
              </span>
            </button>

            <LayoutGroup id="collection-view-toggle">
              <div className="flex items-center rounded-full bg-white/[0.05] p-0.5">
                {(
                  [
                    { key: 'timeline', zh: '时间轴', en: 'Timeline', icon: ListOrdered },
                    { key: 'wall', zh: '海报墙', en: 'Wall', icon: LayoutGrid },
                  ] as const
                ).map((opt) => {
                  const active = view === opt.key;
                  const Icon = opt.icon;
                  return (
                    <button
                      key={opt.key}
                      type="button"
                      onClick={() => setView(opt.key)}
                      className={`relative inline-flex h-7 shrink-0 items-center gap-1 rounded-full px-3 text-[12px] font-medium transition ${
                        active ? 'text-[#0B0C10]' : 'text-zinc-300 hover:text-white'
                      }`}
                    >
                      {active && (
                        <motion.span
                          layoutId="collection-view-pill"
                          transition={TAB_SPRING}
                          className="absolute inset-0 rounded-full bg-white"
                        />
                      )}
                      <Icon className="relative z-10 h-3 w-3" />
                      <span className="relative z-10 whitespace-nowrap">
                        {lang === 'zh' ? opt.zh : opt.en}
                      </span>
                    </button>
                  );
                })}
              </div>
            </LayoutGroup>
          </div>
        </div>
      </div>

      {/* Main Content Area (extra right padding on md+ gives ChronicleScrubber clean dark margin) */}
      <div className="mx-auto mt-6 max-w-[1600px] px-4 md:mt-8 md:px-10 md:pr-14 lg:pr-16">
        <AnimatePresence mode="wait" initial={false}>
          {view === 'timeline' ? (
            <motion.div
              key="timeline"
              initial={{ opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -8 }}
              transition={{ duration: 0.28, ease: CINEMA_EASE }}
            >
              <CollectionChronicleTimeline
                slug={slug}
                items={filteredItems}
                sortOrder={sortOrder}
                awardsByMediaId={awardsMap}
                readOnly={!hasUser}
                lang={lang}
              />
            </motion.div>
          ) : (
            <motion.div
              key="wall"
              initial={{ opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -8 }}
              transition={{ duration: 0.28, ease: CINEMA_EASE }}
            >
              {filteredItems.length === 0 ? (
                <div className="rounded-3xl bg-[#12141B] py-16 text-center text-[14px] text-zinc-400">
                  {lang === 'zh' ? '当前筛选条件下暂无作品' : 'No titles match current filters'}
                </div>
              ) : (
                <div className="grid grid-cols-3 gap-3 sm:grid-cols-4 md:gap-4 lg:grid-cols-6">
                  {filteredItems.map((item) => (
                    <MediaCardPoster key={item.id} item={item} showStatusDot />
                  ))}
                </div>
              )}
            </motion.div>
          )}
        </AnimatePresence>
      </div>

      {pickModal}
    </div>
  );
}
