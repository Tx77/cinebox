import { Link } from 'react-router-dom';
import useEmblaCarousel from 'embla-carousel-react';
import { motion } from 'motion/react';
import { ArrowRight, Star } from 'lucide-react';
import type { DiscoverCollectionCard } from '@cinebox/shared';
import { resolveMediaUrl } from '../../lib/api';
import { clampAmbientColor } from '../../lib/color';
import { sectionRevealProps } from '../../lib/motion';
import { CinemaImage } from '../CinemaImage';

interface DiscoverBentoGridProps {
  collections: DiscoverCollectionCard[];
  curatedDay: string;
  lang: 'zh' | 'en';
  resolveTargetUrl?: (col: DiscoverCollectionCard) => string;
}

export function DiscoverBentoGrid({
  collections,
  curatedDay,
  lang,
  resolveTargetUrl = (c) => c.catalogFallbackUrl || c.targetUrl,
}: DiscoverBentoGridProps) {
  const [emblaRef] = useEmblaCarousel({ align: 'start', dragFree: true });

  if (collections.length === 0) return null;

  const featured = collections[0];
  const secondary = collections.slice(1, 5);

  const renderMetaLine = (col: DiscoverCollectionCard) => (
    <div className="mt-1.5 flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-[13px] text-zinc-300 tabular-nums">
      <span>
        {col.count} {lang === 'zh' ? '部' : 'titles'}
      </span>
      {col.avgRating != null && (
        <>
          <span className="text-zinc-500">·</span>
          <span className="inline-flex items-center gap-1 text-zinc-100">
            <Star className="h-3.5 w-3.5 fill-amber-200/90 text-amber-200/90" />
            {col.avgRating.toFixed(1)}
          </span>
        </>
      )}
      {typeof col.watchedCount === 'number' && col.watchedCount > 0 && (
        <>
          <span className="text-zinc-500">·</span>
          <span className="text-zinc-300/90">
            {lang === 'zh' ? `已看 ${col.watchedCount}` : `${col.watchedCount} watched`}
          </span>
        </>
      )}
    </div>
  );

  const renderSecondaryCard = (col: DiscoverCollectionCard) => (
    <Link
      key={col.slug}
      to={resolveTargetUrl(col)}
      className="cinema-card-motion group relative block aspect-video overflow-hidden rounded-2xl bg-[#0B0C10] shadow-[0_14px_34px_-12px_rgba(0,0,0,0.8)] hover:z-10 hover:-translate-y-1 hover:shadow-[0_20px_44px_-10px_rgba(0,0,0,0.86),0_0_18px_-4px_rgba(255,255,255,0.14)]"
    >
      {col.backdropUrl && (
        <div className="cinema-scrim-mask pointer-events-none absolute inset-x-0 top-0 bottom-[1px] overflow-hidden rounded-[inherit]">
          <CinemaImage
            src={resolveMediaUrl(col.backdropUrl, 680)}
            alt={lang === 'zh' ? col.titleZh : col.titleEn}
            blurhash={col.blurhash}
            dominantColor={col.dominantColor}
            className="h-full w-full"
            imgClassName="cinema-img-motion object-cover object-center opacity-88 group-hover:opacity-100"
          />
        </div>
      )}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0"
        style={{
          background:
            'linear-gradient(to top, #0B0C10 0%, rgba(11,12,16,0.88) 32%, rgba(11,12,16,0.28) 68%, rgba(11,12,16,0.12) 100%)',
        }}
      />

      <div className="absolute left-4 top-3.5 z-10 rounded-full bg-[#0B0C10]/78 px-3 py-1 text-xs font-medium tracking-[0.06em] text-zinc-200">
        {lang === 'zh' ? col.kickerZh : col.kickerEn}
      </div>

      <div className="absolute inset-x-4 bottom-4 z-10">
        <h3 className="truncate text-[17px] font-semibold tracking-tight text-white xl:text-[19px]">
          {lang === 'zh' ? col.titleZh : col.titleEn}
        </h3>
        {(col.subtitleZh || col.subtitleEn) && (
          <p className="mt-0.5 truncate text-[13px] text-zinc-300/85">
            {lang === 'zh' ? col.subtitleZh : col.subtitleEn}
          </p>
        )}
        {renderMetaLine(col)}
      </div>
    </Link>
  );

  return (
    <motion.section {...sectionRevealProps} className="mx-auto max-w-[1600px] px-4 md:px-10">
      <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
        <div>
          <div className="flex items-center gap-2 text-xs font-medium uppercase tracking-[0.18em] text-zinc-400 tabular-nums">
            <span aria-hidden="true" className="h-[1.5px] w-4 rounded-full bg-zinc-400" />
            <span>
              {lang === 'zh' ? `每日策展 · ${curatedDay}` : `DAILY SELECTION · ${curatedDay}`}
            </span>
          </div>
          <h2 className="mt-1.5 text-2xl font-bold tracking-tight text-white md:text-[28px] xl:text-[32px]">
            {lang === 'zh' ? '今日策展片单' : "Today's Curated Lists"}
          </h2>
        </div>
        <span className="text-[13px] text-zinc-400">
          {lang === 'zh' ? '按日轮换主题、冷门高分与奖项交叉切片' : 'Rotating themes, hidden gems & cross-award slices'}
        </span>
      </div>

      {/* Desktop & Tablet: 1 Featured Left + 2x2 Secondary Right */}
      <div className="hidden gap-4 sm:grid sm:grid-cols-2 lg:grid-cols-12 lg:items-stretch">
        {/* Featured Main Bento Card */}
        <Link
          to={resolveTargetUrl(featured)}
          className="cinema-card-motion group relative flex min-h-[310px] flex-col justify-between overflow-hidden rounded-3xl bg-[#13151B] p-6 shadow-[0_18px_40px_-14px_rgba(0,0,0,0.82)] hover:z-10 hover:-translate-y-1 hover:shadow-[0_24px_52px_-10px_rgba(0,0,0,0.88),0_0_22px_-4px_rgba(255,255,255,0.16)] sm:col-span-2 lg:col-span-6 lg:min-h-[380px] lg:p-8"
        >
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0"
            style={{
              background: `radial-gradient(ellipse 80% 70% at 62% 28%, ${clampAmbientColor(featured.dominantColor, 0.32)}, transparent 72%)`,
            }}
          />

          <div className="relative z-10 flex items-center justify-between">
            <span className="rounded-full bg-white/[0.08] px-3 py-1 text-xs font-medium tracking-[0.06em] text-zinc-200">
              {lang === 'zh' ? featured.kickerZh : featured.kickerEn}
            </span>
            <span className="inline-flex h-9 w-9 items-center justify-center rounded-full bg-white/[0.08] text-zinc-200 transition-colors duration-300 group-hover:bg-white group-hover:text-[#0B0C10]">
              <ArrowRight className="h-4 w-4 transition-transform duration-300 group-hover:translate-x-0.5" />
            </span>
          </div>

          {/* 3 Fanned Lightweight Posters */}
          {featured.previewPosters.length > 0 && (
            <div className="relative z-10 my-5 flex items-center justify-center lg:my-6">
              {featured.previewPosters.slice(0, 3).map((pUrl, idx) => (
                <div
                  key={pUrl}
                  className={`cinema-card-motion aspect-[2/3] w-[108px] overflow-hidden rounded-xl bg-[#0B0C10] shadow-[0_18px_40px_rgba(0,0,0,0.78)] [outline:1px_solid_transparent] sm:w-[126px] xl:w-[144px] ${
                    idx === 0
                      ? '-mr-6 -rotate-6 opacity-88 group-hover:-translate-x-2 group-hover:-rotate-9'
                      : idx === 1
                        ? 'z-10 -translate-y-2'
                        : '-ml-6 rotate-6 opacity-88 group-hover:translate-x-2 group-hover:rotate-9'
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
          )}

          <div className="relative z-10">
            <h3 className="text-2xl font-bold tracking-tight text-white md:text-[28px] xl:text-[32px]">
              {lang === 'zh' ? featured.titleZh : featured.titleEn}
            </h3>
            {(featured.subtitleZh || featured.subtitleEn) && (
              <p className="mt-1.5 max-w-lg text-[14px] text-zinc-300/90">
                {lang === 'zh' ? featured.subtitleZh : featured.subtitleEn}
              </p>
            )}
            {renderMetaLine(featured)}
          </div>
        </Link>

        {/* 2x2 Secondary Bento Grid */}
        <div className="grid grid-cols-2 gap-4 sm:col-span-2 lg:col-span-6">
          {secondary.map(renderSecondaryCard)}
        </div>
      </div>

      {/* Mobile H5: Embla Horizontal Swipe */}
      <div ref={emblaRef} className="-my-3 overflow-hidden py-3 sm:hidden">
        <div className="flex gap-3.5">
          {collections.slice(0, 5).map((col) => (
            <div key={col.slug} className="min-w-0 flex-[0_0_84%]">
              {renderSecondaryCard(col)}
            </div>
          ))}
        </div>
      </div>
    </motion.section>
  );
}
