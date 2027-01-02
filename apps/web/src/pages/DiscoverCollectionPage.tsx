import { useEffect, useMemo, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { AnimatePresence, LayoutGroup, motion } from 'motion/react';
import '@fontsource/outfit/200.css';
import '@fontsource/outfit/300.css';
import '@fontsource/outfit/500.css';
import { ArrowLeft, ArrowRight, Film, LayoutGrid, ListOrdered, RefreshCw, Star, User } from 'lucide-react';
import { api, ApiError, resolveMediaUrl } from '../lib/api';
import { clampAmbientColor, getLocalDayString } from '../lib/color';
import { useApp } from '../context/AppContext';
import { CINEMA_EASE, TAB_SPRING } from '../lib/motion';
import { CinemaImage } from '../components/CinemaImage';
import { CinemaLoader } from '../components/CinemaLoader';
import { MediaCardPoster } from '../components/MediaCardPoster';
import { CollectionChronicleTimeline } from '../components/discover/CollectionChronicleTimeline';

export function DiscoverCollectionPage() {
  const { slug = '' } = useParams<{ slug: string }>();
  const { lang } = useApp();
  const localDay = useMemo(() => getLocalDayString(), []);

  const query = useQuery({
    queryKey: ['discover-collection', slug, localDay],
    queryFn: () => api.getDiscoverCollection(slug, { day: localDay }),
    enabled: Boolean(slug),
    retry: (count, err) => !(err instanceof ApiError && err.status === 404) && count < 1,
  });

  const [view, setView] = useState<'timeline' | 'wall'>('timeline');

  useEffect(() => {
    if (query.data?.defaultView) {
      setView(query.data.defaultView);
    }
  }, [slug, query.data?.defaultView]);

  if (query.isLoading) {
    return <CinemaLoader fullPage />;
  }

  if (query.isError || !query.data) {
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

  const detail = query.data;
  const title = lang === 'zh' ? detail.titleZh : detail.titleEn;
  const description = lang === 'zh' ? detail.descriptionZh : detail.descriptionEn;
  const isTruncated = detail.stats.totalCount > detail.items.length;

  return (
    <div className="min-h-screen pb-14">
      {/* Full-bleed Collection Editorial Hero (immersive mobile stature matching awards) */}
      <section className="relative isolate min-h-[calc(100dvh-116px)] w-full overflow-hidden bg-[#0B0C10] md:min-h-[440px]">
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

        <div className="relative z-20 mx-auto flex min-h-[calc(100dvh-116px)] max-w-[1600px] flex-col justify-between px-4 pb-8 pt-20 md:min-h-[440px] md:px-10 md:pb-12 md:pt-24">
          {/* Top bar: Back link + View Switcher */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <Link
              to="/discover"
              className="inline-flex h-9 items-center gap-1.5 rounded-full bg-[#0B0C10]/55 px-3.5 text-[13px] font-medium text-zinc-200 transition hover:bg-white/[0.16] hover:text-white"
            >
              <ArrowLeft className="h-4 w-4" />
              <span>{lang === 'zh' ? '返回专题' : 'Back to Curated'}</span>
            </Link>

            <LayoutGroup id="collection-view-toggle">
              <div className="flex items-center gap-1 rounded-full bg-[#0B0C10]/65 p-1 backdrop-blur-md">
                {(
                  [
                    { key: 'timeline', zh: '编年史时间轴', en: 'Chronicle', icon: ListOrdered },
                    { key: 'wall', zh: '海报墙', en: 'Poster Wall', icon: LayoutGrid },
                  ] as const
                ).map((opt) => {
                  const active = view === opt.key;
                  const Icon = opt.icon;
                  return (
                    <button
                      key={opt.key}
                      type="button"
                      onClick={() => setView(opt.key)}
                      className={`relative inline-flex h-8 shrink-0 items-center gap-1.5 rounded-full px-3.5 text-[13px] font-medium transition ${
                        active ? 'text-[#0B0C10]' : 'text-zinc-300 hover:text-white'
                      }`}
                    >
                      {active && (
                        <motion.span
                          layoutId="collection-view-pill"
                          transition={TAB_SPRING}
                          className="absolute inset-0 rounded-full bg-white shadow-[0_6px_18px_rgba(255,255,255,0.18)]"
                        />
                      )}
                      <Icon className="relative z-10 h-3.5 w-3.5" />
                      <span className="relative z-10 whitespace-nowrap">
                        {lang === 'zh' ? opt.zh : opt.en}
                      </span>
                    </button>
                  );
                })}
              </div>
            </LayoutGroup>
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
              {typeof detail.stats.watchedCount === 'number' && (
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

      {/* Main Content Area: Chronicle Timeline <-> Poster Wall */}
      <div className="mx-auto mt-6 max-w-[1600px] px-4 md:mt-8 md:px-10">
        <AnimatePresence mode="wait" initial={false}>
          {view === 'timeline' ? (
            <motion.div
              key="timeline"
              initial={{ opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -8 }}
              transition={{ duration: 0.28, ease: CINEMA_EASE }}
            >
              <CollectionChronicleTimeline items={detail.items} lang={lang} />
            </motion.div>
          ) : (
            <motion.div
              key="wall"
              initial={{ opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -8 }}
              transition={{ duration: 0.28, ease: CINEMA_EASE }}
              className="grid grid-cols-3 gap-3 sm:grid-cols-4 md:gap-4 lg:grid-cols-6"
            >
              {detail.items.map((item) => (
                <MediaCardPoster key={item.id} item={item} showStatusDot />
              ))}
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </div>
  );
}
