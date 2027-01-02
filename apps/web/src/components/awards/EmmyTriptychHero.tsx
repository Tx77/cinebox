import { memo } from 'react';
import { AnimatePresence, LayoutGroup, motion } from 'motion/react';
import { ArrowRight, Play } from 'lucide-react';
import {
  EMMY_TRACKS,
  formatCeremonyOrdinal,
  type AwardFilmQueueItem,
  type EmmyTrackKey,
} from '@cinebox/shared';
import { resolveMediaUrl } from '../../lib/api';
import { CINEMA_EASE, TAB_SPRING } from '../../lib/motion';
import { CinemaImage } from '../CinemaImage';
import { CinemaLoader } from '../CinemaLoader';
import { AwardBodyIcon } from './AwardBodyIcon';

interface EmmyTriptychHeroProps {
  ceremonyNumber: number;
  year: number;
  trackWinners: Partial<Record<EmmyTrackKey, AwardFilmQueueItem>>;
  activeTrack: EmmyTrackKey;
  onSelectTrack: (track: EmmyTrackKey) => void;
  onOpenDossier: (tmdbId: number | null, year: number, title?: string | null) => void;
  onOpenTrailer: (film: AwardFilmQueueItem) => void;
  isLoading: boolean;
  lang: 'zh' | 'en';
}

const DIAGONAL_FEATHER_MASK_STYLE: React.CSSProperties = {
  maskImage:
    'linear-gradient(99deg, transparent 0%, transparent calc(50% - 18px), #000 calc(50% + 18px), #000 100%), linear-gradient(#000, #000)',
  WebkitMaskImage:
    'linear-gradient(99deg, transparent 0%, transparent calc(50% - 18px), #000 calc(50% + 18px), #000 100%), linear-gradient(#000, #000)',
  maskPosition: '0 0, 178px 0',
  WebkitMaskPosition: '0 0, 178px 0',
  maskSize: '180px 100%, calc(100% - 178px) 100%',
  WebkitMaskSize: '180px 100%, calc(100% - 178px) 100%',
  maskRepeat: 'no-repeat, no-repeat',
  WebkitMaskRepeat: 'no-repeat, no-repeat',
};

const DIAGONAL_SEAM_BLUR_STYLE: React.CSSProperties = {
  backdropFilter: 'blur(8px)',
  WebkitBackdropFilter: 'blur(8px)',
  opacity: 0.52,
  maskImage:
    'linear-gradient(99deg, transparent 0%, transparent calc(50% - 24px), #000 50%, transparent calc(50% + 24px), transparent 100%)',
  WebkitMaskImage:
    'linear-gradient(99deg, transparent 0%, transparent calc(50% - 24px), #000 50%, transparent calc(50% + 24px), transparent 100%)',
};

/**
 * Signature Emmys Screen 1: Full-bleed Diagonal-Slash 3-Panel Triptych Stage
 * with slim color-aware feathered optical blur seams (no hard divider lines).
 * IMPORTANT: Overlapping panels must NOT set isolate, contain: paint, mask-image,
 * or opaque bg on their outer flex container, or Chromium creates a backdrop root
 * that blocks backdrop-filter from sampling the previous panel's image.
 */
export const EmmyTriptychHero = memo(function EmmyTriptychHero({
  ceremonyNumber,
  year,
  trackWinners,
  activeTrack,
  onSelectTrack,
  onOpenDossier,
  onOpenTrailer,
  isLoading,
  lang,
}: EmmyTriptychHeroProps) {
  const activeMeta = EMMY_TRACKS.find((t) => t.key === activeTrack) ?? EMMY_TRACKS[0];
  const activeFilm = trackWinners[activeTrack] ?? Object.values(trackWinners)[0] ?? null;

  const renderRatings = (film: AwardFilmQueueItem) => {
    const r = film.ratings;
    if (!r || (!r.imdb && !r.rt && !r.mc && !r.douban && !r.tmdb)) return null;
    return (
      <div className="mt-4 flex flex-wrap items-center gap-2 text-xs xl:text-[13px] tabular-nums">
        {r.imdb != null && r.imdb > 0 && (
          <span className="rounded-full border border-white/15 bg-black/62 px-3 py-1 text-zinc-100">
            IMDb <strong className="font-semibold text-white">{r.imdb.toFixed(1)}</strong>
          </span>
        )}
        {r.rt != null && r.rt > 0 && (
          <span className="rounded-full border border-white/15 bg-black/62 px-3 py-1 text-zinc-100">
            RT <strong className="font-semibold text-white">{r.rt}%</strong>
          </span>
        )}
        {r.mc != null && r.mc > 0 && (
          <span className="rounded-full border border-white/15 bg-black/62 px-3 py-1 text-zinc-100">
            MC <strong className="font-semibold text-[var(--award-accent-bright)]">{r.mc}</strong>
          </span>
        )}
        {r.douban != null && r.douban > 0 && (
          <span className="rounded-full border border-white/15 bg-black/62 px-3 py-1 text-zinc-100">
            {lang === 'zh' ? '豆瓣' : 'Douban'}{' '}
            <strong className="font-semibold text-white">{r.douban.toFixed(1)}</strong>
          </span>
        )}
        {!r.imdb && !r.douban && r.tmdb != null && r.tmdb > 0 && (
          <span className="rounded-full border border-white/15 bg-black/62 px-3 py-1 text-zinc-100">
            TMDB <strong className="font-semibold text-white">{r.tmdb.toFixed(1)}</strong>
          </span>
        )}
      </div>
    );
  };

  return (
    <section className="relative isolate w-full overflow-hidden bg-[#0B0C10]">
      {isLoading ? (
        <div className="flex h-[560px] items-center justify-center md:h-[72vh]">
          <CinemaLoader />
        </div>
      ) : (
        <>
          {/* =================================================================
              Desktop & Tablet (md+): Diagonal-Slash 3-Panel Triptych
              ================================================================= */}
          <div className="relative hidden h-[72vh] min-h-[560px] max-h-[800px] w-full overflow-hidden md:flex">
            {EMMY_TRACKS.map((tr, idx) => {
              const show = trackWinners[tr.key] ?? null;
              const isSelected = tr.key === activeTrack;
              const showTitle = show
                ? lang === 'zh'
                  ? show.titleZh || show.titleOriginal
                  : show.titleOriginal
                : '—';
              const showSub =
                show && lang === 'zh' && show.titleZh && show.titleOriginal !== show.titleZh
                  ? show.titleOriginal
                  : null;
              const seqLabel = String(idx + 1).padStart(2, '0');

              // Safe horizontal padding clear of the ~9deg diagonal feathered blur seam zones
              const activeTopPad =
                idx === 0
                  ? 'pl-10 pr-24 lg:pl-14 lg:pr-28'
                  : idx === 1
                    ? 'pl-44 pr-24 lg:pl-48 lg:pr-28'
                    : 'pl-44 pr-10 lg:pl-48 lg:pr-14';
              const activeBottomPad =
                idx === 0
                  ? 'pl-10 pr-40 lg:pl-14 lg:pr-44'
                  : idx === 1
                    ? 'pl-16 pr-40 lg:pl-20 lg:pr-44'
                    : 'pl-16 pr-10 lg:pl-20 lg:pr-14';
              const collapsedTopPad =
                idx === 0
                  ? 'pl-6 pr-16 lg:pl-8 lg:pr-20'
                  : idx === 1
                    ? 'pl-40 pr-14 lg:pl-44 lg:pr-16'
                    : 'pl-40 pr-6 lg:pl-44 lg:pr-8';
              const collapsedBottomPad =
                idx === 0
                  ? 'pl-6 pr-36 lg:pl-8 lg:pr-40'
                  : idx === 1
                    ? 'pl-14 pr-36 lg:pl-16 lg:pr-40'
                    : 'pl-14 pr-6 lg:pl-16 lg:pr-8';

              const zLayer =
                idx === 0
                  ? 'z-[10] bg-[#0B0C10]'
                  : idx === 1
                    ? 'z-[20] -ml-[172px] bg-transparent'
                    : 'z-[30] -ml-[172px] bg-transparent';

              return (
                <div
                  key={tr.key}
                  onClick={() => {
                    if (!isSelected) onSelectTrack(tr.key);
                  }}
                  role={isSelected ? undefined : 'button'}
                  tabIndex={isSelected ? undefined : 0}
                  onKeyDown={(e) => {
                    if (!isSelected && (e.key === 'Enter' || e.key === ' ')) {
                      e.preventDefault();
                      onSelectTrack(tr.key);
                    }
                  }}
                  className={`group relative h-full min-w-0 overflow-hidden transition-[flex-grow] duration-400 ease-[cubic-bezier(0.22,1,0.36,1)] ${zLayer} ${
                    isSelected ? 'flex-[2.9] cursor-default' : 'flex-[1] cursor-pointer'
                  }`}
                >
                  {/* Masked inner backdrop + readability scrims (never on outer flex container) */}
                  <div
                    className="pointer-events-none absolute inset-0"
                    style={idx > 0 ? DIAGONAL_FEATHER_MASK_STYLE : undefined}
                  >
                    {show?.backdropUrl || show?.posterUrl ? (
                      <CinemaImage
                        src={resolveMediaUrl(show.backdropUrl || show.posterUrl, 1280)}
                        alt={showTitle}
                        blurhash={show.blurhash}
                        dominantColor={show.dominantColor}
                        priority={isSelected}
                        kenBurns={false}
                        keepPreviousImage
                        className="h-full w-full"
                        imgClassName={`object-cover object-[center_22%] transition-opacity duration-300 ${
                          isSelected
                            ? 'opacity-100'
                            : 'opacity-60 group-hover:opacity-88'
                        }`}
                      />
                    ) : (
                      <div className="flex h-full w-full items-center justify-center bg-gradient-to-br from-[#19191B] via-[#121214] to-[#0B0C10]">
                        <AwardBodyIcon
                          body="emmys"
                          size={isSelected ? 88 : 48}
                          className="text-[var(--award-accent-muted)]/24"
                        />
                      </div>
                    )}

                    {/* Readability Scrims */}
                    <div
                      aria-hidden="true"
                      className="pointer-events-none absolute inset-0"
                      style={{
                        background: isSelected
                          ? 'linear-gradient(to right, rgba(11,12,16,0.86) 0%, rgba(11,12,16,0.44) 46%, rgba(11,12,16,0.10) 100%)'
                          : 'linear-gradient(to bottom, rgba(11,12,16,0.58) 0%, rgba(11,12,16,0.22) 42%, rgba(11,12,16,0.92) 88%, #0B0C10 100%)',
                      }}
                    />
                    <div
                      aria-hidden="true"
                      className="pointer-events-none absolute inset-0"
                      style={{
                        background:
                          'linear-gradient(to bottom, rgba(11,12,16,0.54) 0%, transparent 26%, transparent 54%, rgba(11,12,16,0.86) 84%, #0B0C10 100%)',
                      }}
                    />
                  </div>

                  {/* Sibling slim diagonal optical blur veil across overlap seam */}
                  {idx > 0 && (
                    <div
                      aria-hidden="true"
                      className="pointer-events-none absolute inset-y-0 left-0 z-[5] w-[180px]"
                      style={DIAGONAL_SEAM_BLUR_STYLE}
                    />
                  )}

                  {/* Active bottom titanium-silver hairline (clear of diagonal feathered seams) */}
                  {isSelected && (
                    <div
                      aria-hidden="true"
                      className={`pointer-events-none absolute bottom-0 z-20 h-[1.5px] bg-gradient-to-r from-[var(--award-accent-bright)] via-[var(--award-accent-primary)]/50 to-transparent ${
                        idx === 0
                          ? 'left-0 right-[148px]'
                          : idx === 1
                            ? 'left-[32px] right-[148px]'
                            : 'left-[32px] right-0'
                      }`}
                    />
                  )}

                  {/* Expanded Active Slice Content */}
                  {isSelected ? (
                    <div className="absolute inset-0 z-10 flex flex-col justify-between pt-34 pb-12 lg:pt-36 lg:pb-14">
                      <div className={activeTopPad}>
                        <div className="flex items-center gap-2.5">
                          <AwardBodyIcon
                            body="emmys"
                            size={18}
                            className="text-[var(--award-accent-primary)]"
                          />
                          <span className="text-xs xl:text-[13px] font-medium uppercase tracking-[0.22em] text-[var(--award-accent-bright)]/90">
                            {lang === 'zh' ? '黄金时段艾美奖 · 年度典藏' : 'PRIMETIME EMMYS · ARCHIVE'}
                          </span>
                        </div>
                        <div className="mt-2.5 text-[clamp(2.65rem,4.5vw,4.75rem)] font-extralight leading-none tracking-[-0.03em] tabular-nums text-[var(--award-accent-bright)]">
                          {formatCeremonyOrdinal(ceremonyNumber)}{' '}
                          <span className="text-white/25">·</span>{' '}
                          <span className="text-white">{year}</span>
                        </div>
                      </div>

                      <AnimatePresence mode="wait" initial={false}>
                        <motion.div
                          key={`trip-copy-${year}-${tr.key}`}
                          initial={{ opacity: 0, y: 12 }}
                          animate={{ opacity: 1, y: 0 }}
                          exit={{ opacity: 0, y: -8 }}
                          transition={{ duration: 0.32, ease: CINEMA_EASE }}
                          className={`max-w-2xl ${activeBottomPad}`}
                        >
                          <div className="flex items-center gap-2 text-xs xl:text-[13px] font-medium uppercase tracking-[0.2em] text-[var(--award-accent-primary)] tabular-nums">
                            <span className="text-[var(--award-accent-bright)]">{seqLabel}</span>
                            <span className="text-zinc-500">·</span>
                            <span>
                              {lang === 'zh'
                                ? tr.key === 'limited'
                                  ? `最佳限定剧 · ${tr.topBadgeEn}`
                                  : `${tr.shortZh}类最佳剧集 · ${tr.topBadgeEn}`
                                : tr.topBadgeEn}
                            </span>
                          </div>

                          <div className="mt-2 flex flex-wrap items-baseline gap-x-3.5 gap-y-1">
                            <h1 className="text-[clamp(2rem,3.3vw,3.5rem)] font-bold leading-[1.08] tracking-tight text-white">
                              {showTitle}
                            </h1>
                            {showSub && (
                              <span className="text-base font-light uppercase tracking-[0.14em] text-zinc-200/90 lg:text-lg">
                                {showSub}
                              </span>
                            )}
                          </div>

                          {show && (
                            <div className="mt-3 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-sm md:text-[15px] text-zinc-100 tabular-nums">
                              {show.network && <span className="font-medium">{show.network}</span>}
                              {show.network && <span className="text-zinc-500">·</span>}
                              <span className="text-[var(--award-accent-bright)]">
                                {lang === 'zh'
                                  ? `${show.winsCount} 项获奖 / ${show.nominationsCount} 项提名`
                                  : `${show.winsCount} wins / ${show.nominationsCount} noms`}
                              </span>
                            </div>
                          )}

                          {show && renderRatings(show)}

                          {show && (
                            <div className="mt-6 flex flex-wrap items-center gap-3">
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  onOpenDossier(show.tmdbId, year, show.titleOriginal || show.titleZh);
                                }}
                                className="inline-flex items-center gap-2 rounded-full bg-white px-6 py-3 text-sm font-semibold text-[#0B0C10] shadow-lg transition hover:bg-zinc-200"
                              >
                                {lang === 'zh' ? '查看获奖档案' : 'View Dossier'}
                                <ArrowRight className="h-4 w-4" />
                              </button>
                              {show.primaryTrailerKey && (
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    onOpenTrailer(show);
                                  }}
                                  className="inline-flex items-center gap-2 rounded-full border border-white/25 bg-black/55 px-5 py-3 text-sm font-medium text-white transition hover:bg-white/15"
                                >
                                  <Play className="h-4 w-4 fill-current" />
                                  {lang === 'zh' ? '预告片' : 'Trailer'}
                                </button>
                              )}
                            </div>
                          )}
                        </motion.div>
                      </AnimatePresence>
                    </div>
                  ) : (
                    /* Collapsed Diagonal Architectural Slice */
                    <div className="absolute inset-0 z-10 flex flex-col justify-between pt-40 pb-12 lg:pb-14">
                      <div
                        className={`text-xs font-medium tracking-[0.22em] tabular-nums text-zinc-200/90 transition group-hover:text-[var(--award-accent-bright)] ${collapsedTopPad}`}
                      >
                        {seqLabel}
                      </div>

                      <div className={`min-w-0 ${collapsedBottomPad}`}>
                        <div className="text-xs font-medium uppercase tracking-[0.16em] text-[var(--award-accent-primary)] transition group-hover:text-[var(--award-accent-bright)]">
                          {lang === 'zh' ? `${tr.shortZh} · ${tr.shortEn.toUpperCase()}` : tr.topBadgeEn}
                        </div>
                        <div className="mt-2 line-clamp-2 text-lg font-semibold leading-snug tracking-tight text-white lg:text-[22px]">
                          {showTitle}
                        </div>
                        {show && (
                          <div className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs xl:text-[13px] tabular-nums text-zinc-200/90">
                            {show.network && <span>{show.network}</span>}
                            {show.network && <span className="text-zinc-500">·</span>}
                            <span>
                              {lang === 'zh' ? `${show.winsCount} 项大奖` : `${show.winsCount}W`}
                            </span>
                          </div>
                        )}
                        <div className="mt-3.5 h-[1.5px] w-8 bg-white/35 transition-all duration-300 group-hover:w-14 group-hover:bg-[var(--award-accent-bright)]" />
                      </div>
                    </div>
                  )}
                </div>
              );
            })}

            {/* Wide-screen left & right outer edge fade transitions into #0B0C10 */}
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-y-0 left-0 z-[35] w-20 bg-gradient-to-r from-[#0B0C10] via-[#0B0C10]/50 to-transparent lg:w-32"
            />
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-y-0 right-0 z-[35] w-20 bg-gradient-to-l from-[#0B0C10] via-[#0B0C10]/50 to-transparent lg:w-32"
            />
          </div>

          {/* =================================================================
              Mobile (< md): Full-Bleed Vertical Poster Hero + Bottom Track Strip
              ================================================================= */}
          <div className="relative flex min-h-[calc(100dvh-104px)] flex-col justify-end overflow-hidden bg-[#0B0C10] md:hidden">
            <div className="pointer-events-none absolute inset-0 isolate overflow-hidden bg-[#0B0C10]">
              <div
                className="pointer-events-none absolute inset-x-0 top-0 bottom-2 overflow-hidden"
                style={{
                  maskImage: 'linear-gradient(to bottom, #000 0%, #000 68%, transparent 96%, transparent 100%)',
                  WebkitMaskImage: 'linear-gradient(to bottom, #000 0%, #000 68%, transparent 96%, transparent 100%)',
                }}
              >
                <AnimatePresence mode="sync" initial={false}>
                  <motion.div
                    key={`m-emmy-bg-${year}-${activeTrack}`}
                    initial={{ opacity: 0, scale: 1.04 }}
                    animate={{ opacity: 1, scale: 1 }}
                    exit={{ opacity: 0 }}
                    transition={{ duration: 0.45, ease: CINEMA_EASE }}
                    className="absolute inset-0"
                  >
                    {activeFilm?.backdropUrl || activeFilm?.posterUrl ? (
                      <CinemaImage
                        src={resolveMediaUrl(activeFilm.backdropUrl || activeFilm.posterUrl, 1280)}
                        alt={activeFilm.titleZh || activeFilm.titleOriginal}
                        blurhash={activeFilm.blurhash}
                        dominantColor={activeFilm.dominantColor}
                        priority
                        keepPreviousImage
                        className="h-full w-full"
                        imgClassName="object-cover object-[center_22%]"
                      />
                    ) : (
                      <div className="flex h-full w-full items-center justify-center bg-gradient-to-br from-[#19191B] via-[#121214] to-[#0B0C10]">
                        <AwardBodyIcon
                          body="emmys"
                          size={52}
                          className="text-[var(--award-accent-muted)]/22"
                        />
                      </div>
                    )}
                  </motion.div>
                </AnimatePresence>
              </div>
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-0"
                style={{
                  background:
                    'linear-gradient(to bottom, rgba(11,12,16,0.58) 0%, rgba(11,12,16,0.12) 20%, rgba(11,12,16,0.10) 44%, rgba(11,12,16,0.72) 66%, rgba(11,12,16,0.94) 84%, #0B0C10 100%)',
                }}
              />
            </div>

            <div className="relative z-10 px-4 pt-[250px] pb-3">
              <div className="flex items-center gap-2">
                <AwardBodyIcon body="emmys" size={16} className="text-[var(--award-accent-primary)]" />
                <span className="text-xs font-medium uppercase tracking-[0.2em] text-[var(--award-accent-bright)]/90">
                  {lang === 'zh' ? '艾美奖 · 年度典藏' : 'PRIMETIME EMMYS'}
                </span>
              </div>
              <div className="mt-1.5 text-[2.6rem] font-extralight leading-none tracking-[-0.03em] tabular-nums text-[var(--award-accent-bright)]">
                {formatCeremonyOrdinal(ceremonyNumber)}{' '}
                <span className="text-white/25">·</span>{' '}
                <span className="text-white">{year}</span>
              </div>

              {activeFilm && (
                <AnimatePresence mode="wait" initial={false}>
                  <motion.div
                    key={`m-emmy-copy-${year}-${activeTrack}`}
                    initial={{ opacity: 0, y: 10 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -6 }}
                    transition={{ duration: 0.26, ease: CINEMA_EASE }}
                    className="mt-3"
                  >
                    <h1 className="text-[1.9rem] font-bold leading-tight text-white">
                      {lang === 'zh'
                        ? activeFilm.titleZh || activeFilm.titleOriginal
                        : activeFilm.titleOriginal}
                    </h1>
                    {lang === 'zh' &&
                      activeFilm.titleZh &&
                      activeFilm.titleOriginal !== activeFilm.titleZh && (
                        <div className="mt-0.5 truncate text-[13px] font-light uppercase tracking-[0.12em] text-zinc-300/85">
                          {activeFilm.titleOriginal}
                        </div>
                      )}
                    <div className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1 text-[13px] tabular-nums text-zinc-200">
                      {activeFilm.network && (
                        <>
                          <span>{activeFilm.network}</span>
                          <span className="text-zinc-500">·</span>
                        </>
                      )}
                      <span className="text-[var(--award-accent-bright)]">
                        {lang === 'zh'
                          ? `${activeFilm.winsCount} 项获奖 / ${activeFilm.nominationsCount} 项提名`
                          : `${activeFilm.winsCount}W / ${activeFilm.nominationsCount}N`}
                      </span>
                      {activeFilm.ratings?.imdb != null && activeFilm.ratings.imdb > 0 ? (
                        <span className="rounded bg-white/[0.12] px-1.5 py-0.5 text-xs text-zinc-100">
                          IMDb <strong className="font-semibold text-white">{activeFilm.ratings.imdb.toFixed(1)}</strong>
                        </span>
                      ) : activeFilm.ratings?.douban != null && activeFilm.ratings.douban > 0 ? (
                        <span className="rounded bg-white/[0.12] px-1.5 py-0.5 text-xs text-zinc-100">
                          {lang === 'zh' ? '豆瓣' : 'Douban'}{' '}
                          <strong className="font-semibold text-white">{activeFilm.ratings.douban.toFixed(1)}</strong>
                        </span>
                      ) : activeFilm.ratings?.tmdb != null && activeFilm.ratings.tmdb > 0 ? (
                        <span className="rounded bg-white/[0.12] px-1.5 py-0.5 text-xs text-zinc-100">
                          TMDB <strong className="font-semibold text-white">{activeFilm.ratings.tmdb.toFixed(1)}</strong>
                        </span>
                      ) : null}
                    </div>
                    <div className="mt-4 flex items-center gap-2.5">
                      <button
                        type="button"
                        onClick={() => onOpenDossier(activeFilm.tmdbId, year, activeFilm.titleOriginal || activeFilm.titleZh)}
                        className="inline-flex items-center gap-1.5 rounded-full bg-white px-5 py-2.5 text-[13px] font-semibold text-[#0B0C10]"
                      >
                        {lang === 'zh' ? '查看获奖档案' : 'View Dossier'}
                        <ArrowRight className="h-3.5 w-3.5" />
                      </button>
                      {activeFilm.primaryTrailerKey && (
                        <button
                          type="button"
                          onClick={() => onOpenTrailer(activeFilm)}
                          className="inline-flex items-center gap-1.5 rounded-full border border-white/25 bg-black/45 px-4 py-2.5 text-[13px] font-medium text-white"
                        >
                          <Play className="h-3.5 w-3.5 fill-current" />
                          {lang === 'zh' ? '预告片' : 'Trailer'}
                        </button>
                      )}
                    </div>
                  </motion.div>
                </AnimatePresence>
              )}

              {/* Clean Borderless Architectural Underline Track Switcher */}
              <LayoutGroup id="emmy-mobile-hero-tracks">
              <div className="mt-5 grid grid-cols-3 border-b border-white/[0.12]">
                {EMMY_TRACKS.map((tr) => {
                  const isSelected = tr.key === activeTrack;
                  return (
                    <button
                      key={tr.key}
                      type="button"
                      onClick={() => onSelectTrack(tr.key)}
                      className={`relative py-2.5 text-center text-sm transition-colors ${
                        isSelected ? 'font-semibold text-white' : 'text-zinc-400'
                      }`}
                    >
                      <span className="relative z-10">
                        {lang === 'zh' ? tr.shortZh : tr.shortEn}
                      </span>
                      {isSelected && (
                        <motion.span
                          layoutId="emmy-mobile-track-line"
                          transition={TAB_SPRING}
                          aria-hidden="true"
                          className="pointer-events-none absolute inset-x-0 -bottom-px h-[2px] bg-[var(--award-accent-bright)]"
                        />
                      )}
                    </button>
                  );
                })}
              </div>
              </LayoutGroup>
            </div>
          </div>
        </>
      )}
    </section>
  );
});
