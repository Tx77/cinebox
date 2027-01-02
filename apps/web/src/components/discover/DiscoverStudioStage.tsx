import { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { Link } from 'react-router-dom';
import useEmblaCarousel from 'embla-carousel-react';
import { AnimatePresence, LayoutGroup, motion } from 'motion/react';
import { Drawer } from 'vaul';
import { ArrowRight, Search, Star, X } from 'lucide-react';
import type { DiscoverStudioCard, DiscoverStudioSummary } from '@cinebox/shared';
import { resolveMediaUrl } from '../../lib/api';
import { clampAmbientColor } from '../../lib/color';
import { CINEMA_EASE, DRAWER_SPRING, TAB_SPRING } from '../../lib/motion';
import { CinemaImage } from '../CinemaImage';

function useIsMobile() {
  const [isMobile, setIsMobile] = useState(
    typeof window !== 'undefined' ? window.innerWidth < 768 : false
  );
  useEffect(() => {
    const mq = window.matchMedia('(max-width: 767px)');
    const onChange = () => setIsMobile(mq.matches);
    onChange();
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);
  return isMobile;
}

interface DiscoverStudioStageProps {
  studios: DiscoverStudioCard[];
  allStudios: DiscoverStudioSummary[];
  totalStudios: number;
  lang: 'zh' | 'en';
}

function AllStudiosDrawerContent({
  allStudios,
  stageStudioNames,
  totalStudios,
  lang,
  onSelectStageStudio,
  onClose,
}: {
  allStudios: DiscoverStudioSummary[];
  stageStudioNames: Set<string>;
  totalStudios: number;
  lang: 'zh' | 'en';
  onSelectStageStudio: (name: string) => void;
  onClose: () => void;
}) {
  const [query, setQuery] = useState('');
  const [sortBy, setSortBy] = useState<'count' | 'rating'>('count');

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = q
      ? allStudios.filter(
          (s) =>
            s.name.toLowerCase().includes(q) ||
            (s.taglineZh ?? '').toLowerCase().includes(q) ||
            (s.taglineEn ?? '').toLowerCase().includes(q)
        )
      : allStudios;
    return [...list].sort((a, b) =>
      sortBy === 'rating'
        ? (b.avgRating ?? 0) - (a.avgRating ?? 0) || b.count - a.count
        : b.count - a.count || (b.avgRating ?? 0) - (a.avgRating ?? 0)
    );
  }, [allStudios, query, sortBy]);

  return (
    <div className="flex h-full flex-col">
      <div className="flex items-start justify-between gap-4 px-5 pb-4 pt-6 md:px-7">
        <div>
          <h3 className="text-xl font-bold tracking-tight text-white md:text-2xl">
            {lang === 'zh' ? '全部厂牌索引' : 'Studio Directory'}
          </h3>
          <p className="mt-1 text-[13px] text-zinc-400 tabular-nums">
            {lang === 'zh'
              ? `片库共收录 ${totalStudios.toLocaleString('en-US')} 家出品方 · 展示代表性 ${allStudios.length} 家`
              : `${allStudios.length} notable studios out of ${totalStudios.toLocaleString('en-US')}`}
          </p>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label={lang === 'zh' ? '关闭' : 'Close'}
          className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-white/[0.08] text-zinc-300 transition hover:bg-white/[0.16] hover:text-white"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      {/* Search + sort controls */}
      <div className="flex flex-wrap items-center gap-3 px-5 pb-4 md:px-7">
        <div className="relative min-w-[200px] flex-1">
          <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-400" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={lang === 'zh' ? '搜索厂牌或电视台名称...' : 'Search studios or networks...'}
            className="h-10 w-full rounded-full bg-white/[0.07] pl-10 pr-4 text-[13px] text-white placeholder:text-zinc-500 outline-none transition focus:bg-white/[0.11]"
          />
        </div>

        <LayoutGroup id="studio-drawer-sort-group">
          <div className="flex items-center gap-1 rounded-full bg-white/[0.06] p-1">
            {(
              [
                { key: 'count', zh: '按收录数', en: 'Count' },
                { key: 'rating', zh: '按均分', en: 'Rating' },
              ] as const
            ).map((opt) => {
              const active = sortBy === opt.key;
              return (
                <button
                  key={opt.key}
                  type="button"
                  onClick={() => setSortBy(opt.key)}
                  className={`relative h-8 rounded-full px-3.5 text-[13px] font-medium transition ${
                    active ? 'text-[#0B0C10]' : 'text-zinc-300 hover:text-white'
                  }`}
                >
                  {active && (
                    <motion.span
                      layoutId="studio-drawer-sort-pill"
                      transition={TAB_SPRING}
                      className="absolute inset-0 rounded-full bg-white"
                    />
                  )}
                  <span className="relative z-10">{lang === 'zh' ? opt.zh : opt.en}</span>
                </button>
              );
            })}
          </div>
        </LayoutGroup>
      </div>

      {/* Scrollable borderless rows */}
      <div className="min-h-0 flex-1 overflow-y-auto px-3 pb-8 md:px-5">
        {filtered.length === 0 ? (
          <div className="py-16 text-center text-[13px] text-zinc-400">
            {lang === 'zh' ? '未找到匹配的厂牌' : 'No matching studios'}
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-1 sm:grid-cols-2">
            {filtered.map((studio) => {
              const inStage = stageStudioNames.has(studio.name);
              return (
                <div
                  key={studio.name}
                  className="flex items-center justify-between gap-3 rounded-2xl px-3.5 py-3 transition hover:bg-white/[0.06]"
                >
                  <Link
                    to={`/catalog?studio=${encodeURIComponent(studio.name)}&sort=rating`}
                    onClick={onClose}
                    className="min-w-0 flex-1"
                  >
                    <div className="truncate text-[14px] font-medium text-white">{studio.name}</div>
                    <div className="mt-0.5 flex items-center gap-2 text-[13px] text-zinc-400 tabular-nums">
                      <span>
                        {studio.count} {lang === 'zh' ? '部' : 'titles'}
                      </span>
                      {studio.avgRating != null && (
                        <>
                          <span className="text-zinc-600">·</span>
                          <span className="inline-flex items-center gap-1 text-zinc-300">
                            <Star className="h-3 w-3 fill-amber-200/90 text-amber-200/90" />
                            {studio.avgRating.toFixed(1)}
                          </span>
                        </>
                      )}
                    </div>
                  </Link>

                  <div className="flex shrink-0 items-center gap-2">
                    {inStage && (
                      <button
                        type="button"
                        onClick={() => {
                          onSelectStageStudio(studio.name);
                          onClose();
                        }}
                        className="rounded-full bg-white/[0.09] px-3 py-1 text-xs font-medium text-zinc-200 transition hover:bg-white hover:text-[#0B0C10]"
                      >
                        {lang === 'zh' ? '预览' : 'Stage'}
                      </button>
                    )}
                    <Link
                      to={`/catalog?studio=${encodeURIComponent(studio.name)}&sort=rating`}
                      onClick={onClose}
                      aria-label={studio.name}
                      className="flex h-8 w-8 items-center justify-center rounded-full bg-white/[0.05] text-zinc-300 transition hover:bg-white/[0.15] hover:text-white"
                    >
                      <ArrowRight className="h-3.5 w-3.5" />
                    </Link>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}

export function DiscoverStudioStage({
  studios,
  allStudios,
  totalStudios,
  lang,
}: DiscoverStudioStageProps) {
  const isMobile = useIsMobile();
  const [selectedName, setSelectedName] = useState<string>(studios[0]?.name ?? '');
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [emblaRef, emblaApi] = useEmblaCarousel({ align: 'start', dragFree: true });

  const activeStudio = useMemo(
    () => studios.find((s) => s.name === selectedName) ?? studios[0],
    [studios, selectedName]
  );

  const stageStudioNames = useMemo(() => new Set(studios.map((s) => s.name)), [studios]);

  useEffect(() => {
    if (studios.length > 0 && !studios.some((s) => s.name === selectedName)) {
      setSelectedName(studios[0].name);
    }
  }, [studios, selectedName]);

  useEffect(() => {
    emblaApi?.scrollTo(0);
  }, [activeStudio?.name, emblaApi]);

  useEffect(() => {
    if (!drawerOpen || isMobile) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setDrawerOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [drawerOpen, isMobile]);

  if (!activeStudio) return null;

  const ambient = clampAmbientColor(activeStudio.dominantColor, 0.34);

  return (
    <section className="relative isolate w-full overflow-hidden py-8 md:py-12">
      {/* Full-bleed smoothly feathered stage aura (zero hard top/bottom horizontal seams) */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 transition-opacity duration-700"
        style={{
          background: `radial-gradient(ellipse 68% 82% at 22% 52%, ${ambient}, transparent 72%)`,
          maskImage:
            'linear-gradient(to bottom, transparent 0%, #000 18%, #000 82%, transparent 100%)',
          WebkitMaskImage:
            'linear-gradient(to bottom, transparent 0%, #000 18%, #000 82%, transparent 100%)',
        }}
      />

      <div className="relative z-10 mx-auto max-w-[1600px] px-4 md:px-10">
        {/* Header + borderless studio switcher strip */}
        <div className="mb-7 flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
          <div>
            <div className="flex items-center gap-2 text-xs font-medium uppercase tracking-[0.18em] text-zinc-400">
              <span aria-hidden="true" className="h-[1.5px] w-4 rounded-full bg-zinc-400" />
              <span>STUDIO SCREENING STAGE</span>
            </div>
            <h2 className="mt-1.5 text-2xl font-bold tracking-tight text-white md:text-[28px] xl:text-[32px]">
              {lang === 'zh' ? '厂牌放映厅' : 'Studio Screening Stage'}
            </h2>
          </div>

          <LayoutGroup id="discover-studio-tabs">
            <div className="no-scrollbar flex items-center gap-1.5 overflow-x-auto pb-1 lg:pb-0">
              {studios.map((st) => {
                const active = st.name === activeStudio.name;
                return (
                  <button
                    key={st.name}
                    type="button"
                    onClick={() => setSelectedName(st.name)}
                    className={`relative h-9 shrink-0 rounded-full px-4 text-[13px] font-medium transition ${
                      active
                        ? 'text-[#0B0C10]'
                        : 'bg-white/[0.06] text-zinc-300 hover:bg-white/[0.12] hover:text-white'
                    }`}
                  >
                    {active && (
                      <motion.span
                        layoutId="discover-studio-pill"
                        transition={TAB_SPRING}
                        className="absolute inset-0 rounded-full bg-white shadow-[0_6px_20px_rgba(255,255,255,0.16)]"
                      />
                    )}
                    <span className="relative z-10 whitespace-nowrap">{st.name}</span>
                  </button>
                );
              })}

              {allStudios.length > 0 && (
                <button
                  type="button"
                  onClick={() => setDrawerOpen(true)}
                  className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-full bg-white/[0.09] px-4 text-[13px] font-medium text-zinc-100 transition hover:bg-white/[0.18]"
                >
                  <span>{lang === 'zh' ? '全部厂牌' : 'All Studios'}</span>
                  <ArrowRight className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
          </LayoutGroup>
        </div>

        {/* Stage body: Left brand summary / Right 16:9 stills with caption BELOW image */}
        <AnimatePresence mode="wait" initial={false}>
          <motion.div
            key={activeStudio.name}
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -8 }}
            transition={{ duration: 0.3, ease: CINEMA_EASE }}
            className="grid grid-cols-1 gap-7 lg:grid-cols-12 lg:items-center lg:gap-8"
          >
            {/* Left Info */}
            <div className="lg:col-span-4">
              <h3 className="font-['Outfit',sans-serif] text-[clamp(2rem,3.4vw,3.25rem)] font-bold leading-[1.06] tracking-tight text-white">
                {activeStudio.name}
              </h3>
              {(activeStudio.taglineZh || activeStudio.taglineEn) && (
                <p className="mt-2.5 text-[15px] text-zinc-200/90">
                  {lang === 'zh' ? activeStudio.taglineZh : activeStudio.taglineEn}
                </p>
              )}
              {lang === 'zh' && activeStudio.taglineEn && (
                <p className="mt-1 font-['Outfit',sans-serif] text-[13px] tracking-[0.04em] text-zinc-400">
                  {activeStudio.taglineEn}
                </p>
              )}

              <div className="mt-5 flex flex-wrap items-center gap-x-3 gap-y-1 text-[13px] text-zinc-300 tabular-nums">
                <span>
                  {activeStudio.count} {lang === 'zh' ? '部收录' : 'titles'}
                </span>
                {activeStudio.avgRating != null && (
                  <>
                    <span className="text-zinc-600">·</span>
                    <span className="inline-flex items-center gap-1 text-zinc-100">
                      <Star className="h-3.5 w-3.5 fill-amber-200/90 text-amber-200/90" />
                      {activeStudio.avgRating.toFixed(1)}
                    </span>
                  </>
                )}
              </div>

              <div className="mt-6">
                <Link
                  to={`/catalog?studio=${encodeURIComponent(activeStudio.name)}&sort=rating`}
                  className="inline-flex items-center gap-2 text-[14px] font-medium text-white transition hover:text-zinc-300"
                >
                  <span>
                    {lang === 'zh'
                      ? `查看全部 ${activeStudio.count} 部作品`
                      : `Browse all ${activeStudio.count} titles`}
                  </span>
                  <ArrowRight className="h-4 w-4" />
                </Link>
              </div>
            </div>

            {/* Right 16:9 stills strip (caption strictly below image — zero Skia arc issue) */}
            <div className="lg:col-span-8">
              <div ref={emblaRef} className="-my-3 overflow-hidden py-3">
                <div className="flex gap-4">
                  {activeStudio.featuredWorks.slice(0, 5).map((work) => {
                    const workTitle =
                      lang === 'zh' ? work.titleZh || work.titleOriginal : work.titleOriginal;
                    return (
                      <Link
                        key={work.id}
                        to={`/media/${work.id}`}
                        className="group min-w-0 flex-[0_0_72%] sm:flex-[0_0_42%] lg:flex-[0_0_32%]"
                      >
                        <div className="cinema-card-motion relative aspect-video overflow-hidden rounded-2xl bg-[#13151B] shadow-[0_14px_30px_-10px_rgba(0,0,0,0.82)] group-hover:-translate-y-1 group-hover:shadow-[0_20px_42px_-10px_rgba(0,0,0,0.88),0_0_18px_-4px_rgba(255,255,255,0.14)]">
                          {(work.backdropUrl || work.posterUrl) && (
                            <CinemaImage
                              src={resolveMediaUrl(work.backdropUrl || work.posterUrl, 680)}
                              alt={workTitle}
                              blurhash={work.blurhash}
                              dominantColor={work.dominantColor}
                              className="h-full w-full"
                              imgClassName="cinema-img-motion object-cover object-center"
                            />
                          )}
                        </div>
                        <div className="mt-2.5 min-w-0 px-0.5">
                          <div className="truncate text-[14px] font-medium text-zinc-100 transition group-hover:text-white">
                            {workTitle}
                          </div>
                          <div className="mt-0.5 flex items-center gap-2 text-[13px] text-zinc-400 tabular-nums">
                            {work.releaseYear && <span>{work.releaseYear}</span>}
                            {work.rating != null && work.rating > 0 && (
                              <>
                                <span className="text-zinc-600">·</span>
                                <span className="inline-flex items-center gap-1 text-zinc-300">
                                  <Star className="h-3 w-3 fill-amber-200/90 text-amber-200/90" />
                                  {work.rating.toFixed(1)}
                                </span>
                              </>
                            )}
                          </div>
                        </div>
                      </Link>
                    );
                  })}
                </div>
              </div>
            </div>
          </motion.div>
        </AnimatePresence>
      </div>

      {/* All Studios Drawer (H5 vaul borderless sheet / PC Portal slide-over) */}
      {isMobile ? (
        <Drawer.Root open={drawerOpen} onOpenChange={setDrawerOpen}>
          <Drawer.Portal>
            <Drawer.Overlay className="fixed inset-0 z-[90] bg-black/78 backdrop-blur-sm" />
            <Drawer.Content
              aria-label={lang === 'zh' ? '全部厂牌索引' : 'Studio Directory'}
              className="fixed inset-x-0 bottom-0 z-[91] flex max-h-[88dvh] flex-col isolate overflow-hidden rounded-t-3xl bg-[#0E1015] shadow-[0_-18px_52px_rgba(0,0,0,0.86)] outline-none [transform:translateZ(0)]"
            >
              <div className="pointer-events-none absolute inset-x-0 top-2.5 z-30 flex justify-center">
                <div className="h-1 w-10 rounded-full bg-white/30" />
              </div>
              <Drawer.Title className="sr-only">
                {lang === 'zh' ? '全部厂牌索引' : 'Studio Directory'}
              </Drawer.Title>
              <div className="min-h-0 flex-1 overflow-hidden">
                <AllStudiosDrawerContent
                  allStudios={allStudios}
                  stageStudioNames={stageStudioNames}
                  totalStudios={totalStudios}
                  lang={lang}
                  onSelectStageStudio={setSelectedName}
                  onClose={() => setDrawerOpen(false)}
                />
              </div>
            </Drawer.Content>
          </Drawer.Portal>
        </Drawer.Root>
      ) : (
        typeof document !== 'undefined' &&
        createPortal(
          <AnimatePresence>
            {drawerOpen && (
              <motion.div
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.2 }}
                className="fixed inset-0 z-[110] flex justify-end bg-black/72 backdrop-blur-sm"
                onClick={() => setDrawerOpen(false)}
              >
                <motion.aside
                  role="dialog"
                  aria-modal="true"
                  aria-label={lang === 'zh' ? '全部厂牌索引' : 'Studio Directory'}
                  initial={{ x: '100%' }}
                  animate={{ x: 0 }}
                  exit={{ x: '100%' }}
                  transition={DRAWER_SPRING}
                  onClick={(e) => e.stopPropagation()}
                  className="h-full w-full max-w-[680px] overflow-hidden bg-[#0E1015]/96 shadow-[-24px_0_80px_rgba(0,0,0,0.85)] backdrop-blur-2xl"
                >
                  <AllStudiosDrawerContent
                    allStudios={allStudios}
                    stageStudioNames={stageStudioNames}
                    totalStudios={totalStudios}
                    lang={lang}
                    onSelectStageStudio={setSelectedName}
                    onClose={() => setDrawerOpen(false)}
                  />
                </motion.aside>
              </motion.div>
            )}
          </AnimatePresence>,
          document.body
        )
      )}
    </section>
  );
}
