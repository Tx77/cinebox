import { memo, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import useEmblaCarousel from 'embla-carousel-react';
import { AnimatePresence, LayoutGroup, motion } from 'motion/react';
import '@fontsource/outfit/200.css';
import '@fontsource/outfit/500.css';
import { ArrowRight } from 'lucide-react';
import { formatCeremonyOrdinal, type AwardBody, type AwardShowcaseEntry } from '@cinebox/shared';
import { resolveMediaUrl } from '../../lib/api';
import { CINEMA_EASE, TAB_SPRING, sectionRevealProps } from '../../lib/motion';
import { CinemaImage } from '../CinemaImage';
import { AwardBodyIcon } from '../awards/AwardBodyIcon';

interface BodyVisual {
  bright: string;
  primary: string;
  pillTextZh: string;
  pillTextEn: string;
  shortNameZh: string;
  shortNameEn: string;
  editionPrefixZh: string;
  ctaZh: string;
  ctaEn: string;
  anchorGlow: string;
  cardHoverShadow: string;
  radialTint: string;
}

const BODY_VISUALS: Record<AwardBody, BodyVisual> = {
  oscars: {
    bright: '#E8CF9C',
    primary: '#D4B475',
    pillTextZh: '奥斯卡 Oscars',
    pillTextEn: 'Oscars',
    shortNameZh: '奥斯卡',
    shortNameEn: 'Academy Awards',
    editionPrefixZh: '奥斯卡',
    ctaZh: '浏览奥斯卡年鉴',
    ctaEn: 'Explore Oscars',
    anchorGlow: 'shadow-[0_18px_46px_-12px_rgba(0,0,0,0.85),0_0_26px_-6px_rgba(212,180,117,0.22)]',
    cardHoverShadow:
      'hover:shadow-[0_18px_38px_-10px_rgba(0,0,0,0.84),0_0_18px_-2px_rgba(212,180,117,0.32)]',
    radialTint: 'radial-gradient(ellipse 85% 75% at 22% 18%, rgba(212,180,117,0.16), transparent 72%)',
  },
  golden_globes: {
    bright: '#E5B39B',
    primary: '#C4836B',
    pillTextZh: '金球奖 Golden Globes',
    pillTextEn: 'Golden Globes',
    shortNameZh: '金球奖',
    shortNameEn: 'Golden Globes',
    editionPrefixZh: '金球奖',
    ctaZh: '浏览金球年鉴',
    ctaEn: 'Explore Globes',
    anchorGlow: 'shadow-[0_18px_46px_-12px_rgba(0,0,0,0.85),0_0_26px_-6px_rgba(196,131,107,0.26)]',
    cardHoverShadow:
      'hover:shadow-[0_18px_38px_-10px_rgba(0,0,0,0.84),0_0_18px_-2px_rgba(196,131,107,0.36)]',
    radialTint: 'radial-gradient(ellipse 85% 75% at 22% 18%, rgba(196,131,107,0.18), transparent 72%)',
  },
  emmys: {
    bright: '#F4F0E8',
    primary: '#DBD6CB',
    pillTextZh: '艾美奖 Emmys',
    pillTextEn: 'Emmys',
    shortNameZh: '艾美奖',
    shortNameEn: 'Emmys',
    editionPrefixZh: '艾美奖',
    ctaZh: '浏览艾美年鉴',
    ctaEn: 'Explore Emmys',
    anchorGlow: 'shadow-[0_18px_46px_-12px_rgba(0,0,0,0.85),0_0_26px_-6px_rgba(244,240,232,0.18)]',
    cardHoverShadow:
      'hover:shadow-[0_18px_38px_-10px_rgba(0,0,0,0.84),0_0_18px_-2px_rgba(244,240,232,0.26)]',
    radialTint: 'radial-gradient(ellipse 85% 75% at 22% 18%, rgba(244,240,232,0.13), transparent 72%)',
  },
};

function getSeasonalDefaultBody(): AwardBody {
  const month = new Date().getMonth() + 1; // 1..12
  if (month <= 2) return 'golden_globes';
  if (month <= 8) return 'oscars';
  return 'emmys';
}

interface HomeAwardsShowcaseProps {
  entries: AwardShowcaseEntry[];
  lang: 'zh' | 'en';
}

/**
 * Plan C: Home page asymmetric awards season preview block.
 * - Zero network latency on switch (all 3 entries arrive inside /api/home).
 * - Zero card borders, zero backdrop-blur on cards/posters.
 * - Season-aware default body: Jan–Feb Golden Globes, Mar–Aug Oscars, Sep–Dec Emmys.
 */
export const HomeAwardsShowcase = memo(function HomeAwardsShowcase({
  entries,
  lang,
}: HomeAwardsShowcaseProps) {
  const [selectedBody, setSelectedBody] = useState<AwardBody>(getSeasonalDefaultBody);
  const [emblaRef, emblaApi] = useEmblaCarousel({ align: 'start', dragFree: true });

  const activeEntry =
    entries.find((e) => e.body === selectedBody) ?? entries[0] ?? null;

  useEffect(() => {
    emblaApi?.scrollTo(0, true);
  }, [activeEntry?.body, emblaApi]);

  if (!activeEntry) return null;

  const visual = BODY_VISUALS[activeEntry.body];
  const winners = activeEntry.featuredWinners.slice(0, 4);

  const renderWinnerCard = (winner: AwardShowcaseEntry['featuredWinners'][number], idx: number) => {
    const primaryTitle =
      lang === 'zh' ? winner.titleZh || winner.titleOriginal : winner.titleOriginal;
    const secondaryTitle =
      lang === 'zh' && winner.titleZh && winner.titleOriginal !== winner.titleZh
        ? winner.titleOriginal
        : null;
    const fallbackQs = winner.tmdbId
      ? `?tmdbId=${winner.tmdbId}&mediaType=${winner.mediaType}&awardBody=${activeEntry.body}&awardYear=${activeEntry.latestYear}`
      : '';
    const to = winner.mediaId
      ? `/media/${winner.mediaId}${fallbackQs}`
      : `/discover/awards?body=${activeEntry.body}&year=${activeEntry.latestYear}${
          winner.tmdbId ? `&film=${winner.tmdbId}&mediaType=${winner.mediaType}` : ''
        }`;

    return (
      <Link
        key={`${activeEntry.body}-${winner.categoryKey}-${winner.tmdbId ?? idx}`}
        to={to}
        className="group block min-w-0"
      >
        <div
          className={`cinema-card-motion relative aspect-[2/3] overflow-hidden rounded-xl bg-[#0B0C10] shadow-[0_12px_28px_-8px_rgba(0,0,0,0.75)] group-hover:-translate-y-1 ${visual.cardHoverShadow}`}
        >
          {winner.posterUrl ? (
            <div className="cinema-scrim-mask-tall pointer-events-none absolute inset-x-0 top-0 bottom-[2px] overflow-hidden rounded-[inherit]">
              <CinemaImage
                src={resolveMediaUrl(winner.posterUrl, 420)}
                alt={primaryTitle}
                blurhash={winner.blurhash}
                dominantColor={winner.dominantColor}
                className="h-full w-full"
                imgClassName="cinema-img-motion object-cover group-hover:scale-[1.04]"
              />
            </div>
          ) : (
            <div className="flex h-full w-full items-center justify-center bg-gradient-to-br from-[#1B1E28] via-[#12141B] to-[#0D0F14]">
              <AwardBodyIcon body={activeEntry.body} size={36} className="text-zinc-600" />
            </div>
          )}

          {/* Solid #0B0C10 bottom scrim + borderless category pill */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0"
            style={{
              background:
                'linear-gradient(to top, #0B0C10 0%, #0B0C10 4%, rgba(11,12,16,0.86) 28%, rgba(11,12,16,0.22) 56%, transparent 100%)',
            }}
          />
          <span
            className="absolute bottom-3 left-3 max-w-[calc(100%-24px)] truncate rounded-full bg-[#0B0C10]/88 px-2.5 py-1 text-xs font-medium"
            style={{ color: visual.bright }}
          >
            {lang === 'zh' ? winner.categoryLabelZh : winner.categoryLabelEn}
          </span>
        </div>

        <div className="mt-2.5 min-w-0 px-0.5">
          <div className="truncate text-sm font-semibold text-white xl:text-[15px]">
            {primaryTitle}
          </div>
          {secondaryTitle && (
            <div className="mt-0.5 truncate text-xs text-zinc-400">{secondaryTitle}</div>
          )}
        </div>
      </Link>
    );
  };

  return (
    <motion.section {...sectionRevealProps} className="mx-auto max-w-[1600px] px-4 md:px-10">
      {/* Header Row: Title + Inline 3-Body Switcher + All Link */}
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex min-w-0 flex-wrap items-center gap-3">
          <h2 className="text-[18px] font-semibold tracking-tight text-white md:text-[20px]">
            {lang === 'zh' ? '颁奖季典藏' : 'Awards Season'}
          </h2>

          <LayoutGroup id="home-awards-switcher">
            <div className="no-scrollbar flex max-w-full items-center gap-1 overflow-x-auto rounded-full bg-white/[0.04] p-1">
              {entries.map((entry) => {
                const isAct = entry.body === activeEntry.body;
                const v = BODY_VISUALS[entry.body];
                return (
                  <button
                    key={entry.body}
                    type="button"
                    onClick={() => setSelectedBody(entry.body)}
                    className={`relative inline-flex shrink-0 items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-medium transition-colors md:text-[13px] ${
                      isAct ? 'text-[#0B0C10]' : 'text-zinc-300 hover:text-white'
                    }`}
                  >
                    {isAct && (
                      <motion.span
                        layoutId="home-awards-pill"
                        transition={TAB_SPRING}
                        className="absolute inset-0 rounded-full"
                        style={{ backgroundColor: v.bright }}
                      />
                    )}
                    <AwardBodyIcon
                      body={entry.body}
                      size={14}
                      className="relative z-10 shrink-0"
                    />
                    <span className="relative z-10 sm:hidden">
                      {lang === 'zh' ? v.shortNameZh : v.shortNameEn}
                    </span>
                    <span className="relative z-10 hidden sm:inline">
                      {lang === 'zh' ? v.pillTextZh : v.pillTextEn}
                    </span>
                  </button>
                );
              })}
            </div>
          </LayoutGroup>
        </div>

        <Link
          to={`/discover/awards?body=${activeEntry.body}`}
          className="inline-flex items-center gap-1 text-xs text-zinc-400 transition hover:text-white md:text-[13px]"
        >
          <span>{lang === 'zh' ? '进入全部典藏馆' : 'All Archives'}</span>
          <ArrowRight className="h-3.5 w-3.5" />
        </Link>
      </div>

      {/* Main Content (Smooth cross-fade on body switch) */}
      <AnimatePresence mode="wait" initial={false}>
        <motion.div
          key={activeEntry.body}
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -6 }}
          transition={{ duration: 0.22, ease: CINEMA_EASE }}
        >
          {/* Desktop (lg+): Asymmetric 12-Col (4 Col Anchor + 8 Col 4-Poster Wall) */}
          <div className="hidden grid-cols-12 gap-5 lg:grid">
            {/* Left 4 Cols: Edition Anchor Card */}
            <div
              className={`relative col-span-4 flex flex-col justify-between overflow-hidden rounded-2xl bg-[#0D0F14] p-6 isolate [transform:translateZ(0)] xl:p-7 ${visual.anchorGlow}`}
            >
              {/* Atmospheric backdrop still tinted by award palette */}
              {activeEntry.heroBackdropUrl && (
                <div
                  className="pointer-events-none absolute inset-x-0 bottom-1 top-[22%] overflow-hidden"
                  style={{
                    maskImage:
                      'linear-gradient(to bottom, transparent 0%, rgba(0,0,0,0.45) 36%, rgba(0,0,0,0.68) 76%, rgba(0,0,0,0.22) 100%)',
                    WebkitMaskImage:
                      'linear-gradient(to bottom, transparent 0%, rgba(0,0,0,0.45) 36%, rgba(0,0,0,0.68) 76%, rgba(0,0,0,0.22) 100%)',
                  }}
                >
                  <CinemaImage
                    src={resolveMediaUrl(activeEntry.heroBackdropUrl, 680)}
                    alt=""
                    blurhash={activeEntry.heroBlurhash}
                    dominantColor={activeEntry.heroDominantColor}
                    className="h-full w-full"
                    imgClassName="object-cover object-center opacity-55"
                  />
                </div>
              )}

              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-0"
                style={{ background: visual.radialTint }}
              />
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-0 bg-gradient-to-b from-[#0D0F14]/92 via-[#0D0F14]/45 to-[#0D0F14]/92"
              />

              <div className="relative z-10">
                <div
                  className="font-['Outfit',sans-serif] text-[13px] font-medium uppercase tracking-[0.2em] tabular-nums"
                  style={{ color: visual.bright }}
                >
                  {formatCeremonyOrdinal(activeEntry.latestCeremonyNumber).toUpperCase()} ·{' '}
                  {activeEntry.latestYear}
                </div>
                <h3 className="mt-2.5 text-2xl font-bold tracking-tight text-white xl:text-[28px]">
                  {lang === 'zh'
                    ? `第 ${activeEntry.latestCeremonyNumber} 届${visual.editionPrefixZh}`
                    : `${formatCeremonyOrdinal(activeEntry.latestCeremonyNumber)} ${visual.shortNameEn}`}
                </h3>
                <p className="mt-2.5 line-clamp-2 text-[13px] leading-relaxed text-zinc-300/90 xl:text-sm">
                  {lang === 'zh' ? activeEntry.headlineZh : activeEntry.headlineEn}
                </p>
              </div>

              <div className="relative z-10 mt-8">
                <Link
                  to={`/discover/awards?body=${activeEntry.body}&year=${activeEntry.latestYear}`}
                  className="inline-flex items-center gap-2 rounded-full bg-white px-5 py-2.5 text-[13px] font-semibold text-[#0B0C10] shadow-lg transition hover:bg-zinc-200 xl:text-sm"
                >
                  <span>{lang === 'zh' ? visual.ctaZh : visual.ctaEn}</span>
                  <ArrowRight className="h-4 w-4" />
                </Link>
              </div>
            </div>

            {/* Right 8 Cols: 4x 2:3 Winner Poster Wall */}
            <div className="col-span-8 grid grid-cols-4 gap-4">
              {winners.map(renderWinnerCard)}
            </div>
          </div>

          {/* Mobile & Tablet (< lg): Compact Anchor Strip + Embla Poster Carousel */}
          <div className="space-y-4 lg:hidden">
            <div
              className={`relative flex items-center justify-between gap-3 overflow-hidden rounded-2xl bg-[#0D0F14] px-4 py-3.5 ${visual.anchorGlow}`}
            >
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-0"
                style={{ background: visual.radialTint }}
              />
              <div className="relative z-10 min-w-0">
                <div
                  className="font-['Outfit',sans-serif] text-xs font-medium uppercase tracking-[0.18em] tabular-nums"
                  style={{ color: visual.bright }}
                >
                  {formatCeremonyOrdinal(activeEntry.latestCeremonyNumber).toUpperCase()} ·{' '}
                  {activeEntry.latestYear}
                </div>
                <div className="mt-0.5 truncate text-base font-bold text-white">
                  {lang === 'zh'
                    ? `第 ${activeEntry.latestCeremonyNumber} 届${visual.editionPrefixZh}`
                    : `${formatCeremonyOrdinal(activeEntry.latestCeremonyNumber)} ${visual.shortNameEn}`}
                </div>
              </div>

              <Link
                to={`/discover/awards?body=${activeEntry.body}&year=${activeEntry.latestYear}`}
                className="relative z-10 inline-flex shrink-0 items-center gap-1.5 rounded-full bg-white px-4 py-2 text-xs font-semibold text-[#0B0C10]"
              >
                <span>{lang === 'zh' ? '浏览年鉴' : 'Explore'}</span>
                <ArrowRight className="h-3.5 w-3.5" />
              </Link>
            </div>

            <div ref={emblaRef} className="-my-3 overflow-hidden py-3">
              <div className="flex gap-3.5">
                {winners.map((winner, idx) => (
                  <div
                    key={`${activeEntry.body}-m-${winner.categoryKey}-${winner.tmdbId ?? idx}`}
                    className="min-w-0 flex-[0_0_44%] sm:flex-[0_0_29%]"
                  >
                    {renderWinnerCard(winner, idx)}
                  </div>
                ))}
              </div>
            </div>
          </div>
        </motion.div>
      </AnimatePresence>
    </motion.section>
  );
});
