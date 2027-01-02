import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { AnimatePresence, LayoutGroup, motion } from 'motion/react';
import { ArrowRight, Star } from 'lucide-react';
import type { DiscoverEraCard } from '@cinebox/shared';
import { resolveMediaUrl } from '../../lib/api';
import { CINEMA_EASE, TAB_SPRING } from '../../lib/motion';
import { CinemaImage } from '../CinemaImage';

interface DiscoverEraRailProps {
  eras: DiscoverEraCard[];
  lang: 'zh' | 'en';
  resolveEraUrl?: (era: DiscoverEraCard) => string;
}

export function DiscoverEraRail({
  eras,
  lang,
  resolveEraUrl = (era) => `/catalog?yearStop=${encodeURIComponent(era.key)}&sort=rating`,
}: DiscoverEraRailProps) {
  const defaultKey = eras.find((e) => e.key === '2000s')?.key ?? eras[0]?.key ?? '';
  const [activeKey, setActiveKey] = useState(defaultKey);

  useEffect(() => {
    if (eras.length > 0 && !eras.some((e) => e.key === activeKey)) {
      setActiveKey(eras.find((e) => e.key === '2000s')?.key ?? eras[0].key);
    }
  }, [eras, activeKey]);

  const activeEra = eras.find((e) => e.key === activeKey) ?? eras[0];
  if (!activeEra) return null;

  const activeLabel = lang === 'zh' ? activeEra.labelZh : activeEra.labelEn;

  return (
    <section className="mx-auto max-w-[1600px] px-4 md:px-10">
      <div className="mb-6 flex flex-wrap items-end justify-between gap-3">
        <div>
          <div className="flex items-center gap-2 text-xs font-medium uppercase tracking-[0.18em] text-zinc-400">
            <span aria-hidden="true" className="h-[1.5px] w-4 rounded-full bg-zinc-400" />
            <span>CINEMATIC TIMELINE RAIL</span>
          </div>
          <h2 className="mt-1.5 text-2xl font-bold tracking-tight text-white md:text-[28px] xl:text-[32px]">
            {lang === 'zh' ? '影史年代胶片光轨' : 'Cinema Through the Eras'}
          </h2>
        </div>

        <Link
          to={resolveEraUrl(activeEra)}
          className="inline-flex items-center gap-1.5 text-[13px] font-medium text-zinc-300 transition hover:text-white"
        >
          <span>
            {lang === 'zh' ? `进入 ${activeLabel} 编年史` : `Explore ${activeLabel} Chronicle`}
          </span>
          <ArrowRight className="h-3.5 w-3.5" />
        </Link>
      </div>

      {/* Horizontal Era Timeline Rail with Outfit thin numerals + TAB_SPRING bottom hairline */}
      <LayoutGroup id="discover-era-rail-group">
        <div
          className="no-scrollbar relative mb-7 flex items-end gap-6 overflow-x-auto pb-0 md:grid md:gap-0"
          style={{ gridTemplateColumns: `repeat(${eras.length}, minmax(0, 1fr))` }}
          role="tablist"
          aria-label={lang === 'zh' ? '影史年代' : 'Eras'}
        >
          <div aria-hidden="true" className="pointer-events-none absolute inset-x-0 bottom-0 h-px bg-white/[0.08]" />
          {eras.map((era) => {
            const active = era.key === activeEra.key;
            return (
              <button
                key={era.key}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setActiveKey(era.key)}
                className={`relative shrink-0 pb-4 text-center transition ${
                  active ? 'text-white' : 'text-zinc-500 hover:text-zinc-300'
                }`}
              >
                <div className="font-['Outfit',sans-serif] text-[22px] font-light tracking-[-0.01em] tabular-nums md:text-[26px]">
                  {lang === 'zh' ? era.labelZh : era.labelEn}
                </div>
                <div className="mt-1 text-xs tabular-nums text-zinc-500">
                  {era.count} {lang === 'zh' ? '部' : 'titles'}
                </div>
                {active && (
                  <motion.span
                    layoutId="discover-era-indicator"
                    transition={TAB_SPRING}
                    className="absolute inset-x-0 bottom-0 h-[2px] rounded-full bg-white"
                  />
                )}
              </button>
            );
          })}
        </div>
      </LayoutGroup>

      {/* 4 Featured 16:9 Stills for Selected Era (caption strictly below image) */}
      <AnimatePresence mode="wait" initial={false}>
        <motion.div
          key={activeEra.key}
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -8 }}
          transition={{ duration: 0.28, ease: CINEMA_EASE }}
          className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4"
        >
          {activeEra.featuredWorks.slice(0, 4).map((work) => {
            const workTitle = lang === 'zh' ? work.titleZh || work.titleOriginal : work.titleOriginal;
            return (
              <Link key={work.id} to={`/media/${work.id}`} className="group block">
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
                <div className="mt-2.5 flex items-baseline justify-between gap-2 px-0.5">
                  <h3 className="min-w-0 truncate text-[14px] font-medium text-zinc-100 transition group-hover:text-white">
                    {workTitle}
                  </h3>
                  <div className="flex shrink-0 items-center gap-2 text-[13px] text-zinc-400 tabular-nums">
                    {work.releaseYear && <span>{work.releaseYear}</span>}
                    {work.rating != null && work.rating > 0 && (
                      <span className="inline-flex items-center gap-1 text-zinc-200">
                        <Star className="h-3 w-3 fill-amber-200/90 text-amber-200/90" />
                        {work.rating.toFixed(1)}
                      </span>
                    )}
                  </div>
                </div>
              </Link>
            );
          })}
        </motion.div>
      </AnimatePresence>
    </section>
  );
}
