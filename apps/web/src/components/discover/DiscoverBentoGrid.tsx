import { Link } from 'react-router-dom';
import useEmblaCarousel from 'embla-carousel-react';
import { motion } from 'motion/react';
import { ArrowRight, Star } from 'lucide-react';
import type { DiscoverCollectionCard } from '@cinebox/shared';
import { resolveMediaUrl } from '../../lib/api';
import { clampAmbientColor } from '../../lib/color';
import { sectionRevealProps } from '../../lib/motion';
import { CinemaImage } from '../CinemaImage';

const TRIPTYCH_BOTTOM_ONLY_MASK: React.CSSProperties = {
  maskImage: 'linear-gradient(to bottom, #000 0%, #000 50%, transparent 84%, transparent 100%)',
  WebkitMaskImage: 'linear-gradient(to bottom, #000 0%, #000 50%, transparent 84%, transparent 100%)',
};

const TRIPTYCH_LEFT_AND_BOTTOM_MASK: React.CSSProperties = {
  maskImage:
    'linear-gradient(to right, transparent 0px, rgba(0,0,0,0.22) 8px, rgba(0,0,0,0.62) 18px, #000 32px), linear-gradient(to bottom, #000 0%, #000 50%, transparent 84%, transparent 100%)',
  WebkitMaskImage:
    'linear-gradient(to right, transparent 0px, rgba(0,0,0,0.22) 8px, rgba(0,0,0,0.62) 18px, #000 32px), linear-gradient(to bottom, #000 0%, #000 50%, transparent 84%, transparent 100%)',
  maskComposite: 'intersect',
  WebkitMaskComposite: 'source-in',
};

const TRIPTYCH_SEAM_BLUR_STYLE: React.CSSProperties = {
  backdropFilter: 'blur(7px)',
  WebkitBackdropFilter: 'blur(7px)',
  opacity: 0.52,
  maskImage: 'linear-gradient(to right, transparent 0%, #000 50%, transparent 100%)',
  WebkitMaskImage: 'linear-gradient(to right, transparent 0%, #000 50%, transparent 100%)',
};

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

  const renderFeaturedBackdrop = (col: DiscoverCollectionCard) => {
    const posters = col.previewPosters.slice(0, 3);
    if (posters.length >= 2) {
      return (
        <div className="pointer-events-none absolute inset-x-0 top-0 bottom-[1px] flex overflow-hidden rounded-[inherit]">
          {posters.map((pUrl, idx) => (
            <div
              key={`${pUrl}-${idx}`}
              className={`relative h-full min-w-0 flex-1 overflow-hidden ${
                idx === 0
                  ? 'z-[10] bg-[#0B0C10]'
                  : idx === 1
                    ? 'z-[20] -ml-[32px] bg-transparent'
                    : 'z-[30] -ml-[32px] bg-transparent'
              }`}
            >
              <div
                className="pointer-events-none absolute inset-0"
                style={idx === 0 ? TRIPTYCH_BOTTOM_ONLY_MASK : TRIPTYCH_LEFT_AND_BOTTOM_MASK}
              >
                <img
                  src={resolveMediaUrl(pUrl, 420) || undefined}
                  alt=""
                  loading="lazy"
                  decoding="async"
                  className="cinema-img-motion h-full w-full object-cover object-[center_20%] opacity-90 group-hover:opacity-100"
                />
              </div>
              {idx > 0 && (
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-y-0 left-0 z-[5] w-[36px]"
                  style={TRIPTYCH_SEAM_BLUR_STYLE}
                />
              )}
            </div>
          ))}
        </div>
      );
    }

    const fallbackSrc = col.backdropUrl || col.previewPosters[0] || null;
    if (!fallbackSrc) return null;
    return (
      <div className="cinema-scrim-mask pointer-events-none absolute inset-x-0 top-0 bottom-[1px] overflow-hidden rounded-[inherit]">
        <CinemaImage
          src={resolveMediaUrl(fallbackSrc, 680)}
          alt={lang === 'zh' ? col.titleZh : col.titleEn}
          blurhash={col.blurhash}
          dominantColor={col.dominantColor}
          className="h-full w-full"
          imgClassName="cinema-img-motion object-cover object-[center_20%] opacity-90 group-hover:opacity-100"
        />
      </div>
    );
  };

  const renderFeaturedCard = (compactMobile = false) => (
    <Link
      to={resolveTargetUrl(featured)}
      className={`cinema-card-motion group relative flex flex-col justify-between overflow-hidden bg-[#0B0C10] shadow-[0_18px_40px_-14px_rgba(0,0,0,0.82)] hover:z-10 hover:-translate-y-1 hover:shadow-[0_24px_52px_-10px_rgba(0,0,0,0.88),0_0_22px_-4px_rgba(255,255,255,0.16)] ${
        compactMobile
          ? 'min-h-[268px] rounded-2xl p-5'
          : 'min-h-[310px] rounded-3xl p-6 sm:col-span-2 lg:col-span-6 lg:min-h-[380px] lg:p-8'
      }`}
    >
      {/* Full-bleed 3-poster feathered-seam triptych */}
      {renderFeaturedBackdrop(featured)}

      {/* Subtle dominant-color ambient wash + solid #0B0C10 bottom scrim */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0"
        style={{
          background: `radial-gradient(ellipse 80% 70% at 62% 28%, ${clampAmbientColor(featured.dominantColor, 0.24)}, transparent 72%)`,
        }}
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0"
        style={{
          background:
            'linear-gradient(to top, #0B0C10 0%, #0B0C10 18%, rgba(11,12,16,0.94) 42%, rgba(11,12,16,0.38) 68%, rgba(11,12,16,0.22) 100%)',
        }}
      />

      <div className="relative z-10 flex items-center justify-between">
        <span className="rounded-full bg-[#0B0C10]/72 px-3 py-1 text-xs font-medium tracking-[0.06em] text-zinc-100">
          {lang === 'zh' ? featured.kickerZh : featured.kickerEn}
        </span>
        <span className="inline-flex h-9 w-9 items-center justify-center rounded-full bg-[#0B0C10]/68 text-zinc-100 transition-colors duration-300 group-hover:bg-white group-hover:text-[#0B0C10]">
          <ArrowRight className="h-4 w-4 transition-transform duration-300 group-hover:translate-x-0.5" />
        </span>
      </div>

      <div className="relative z-10 mt-16">
        <h3
          className={`font-bold tracking-tight text-white ${
            compactMobile ? 'text-[22px]' : 'text-2xl md:text-[28px] xl:text-[32px]'
          }`}
        >
          {lang === 'zh' ? featured.titleZh : featured.titleEn}
        </h3>
        {(featured.subtitleZh || featured.subtitleEn) && (
          <p className="mt-1.5 max-w-lg text-[13px] text-zinc-200/90 md:text-[14px]">
            {lang === 'zh' ? featured.subtitleZh : featured.subtitleEn}
          </p>
        )}
        {renderMetaLine(featured)}
      </div>
    </Link>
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

      {/* Desktop & Tablet: 1 Featured Full-Bleed Triptych + 2x2 Secondary Right */}
      <div className="hidden gap-4 sm:grid sm:grid-cols-2 lg:grid-cols-12 lg:items-stretch">
        {renderFeaturedCard(false)}

        {/* 2x2 Secondary Bento Grid */}
        <div className="grid grid-cols-2 gap-4 sm:col-span-2 lg:col-span-6">
          {secondary.map(renderSecondaryCard)}
        </div>
      </div>

      {/* Mobile H5: Featured Triptych on top + 4 Secondary Cards in Embla Swipe */}
      <div className="sm:hidden">
        {renderFeaturedCard(true)}
        {secondary.length > 0 && (
          <div ref={emblaRef} className="-my-3 mt-0.5 overflow-hidden py-3">
            <div className="flex gap-3">
              {secondary.map((col) => (
                <div key={col.slug} className="min-w-0 flex-[0_0_82%]">
                  {renderSecondaryCard(col)}
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </motion.section>
  );
}
