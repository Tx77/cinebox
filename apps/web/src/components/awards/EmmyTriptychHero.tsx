import { type ReactNode } from 'react';
import { AnimatePresence, motion } from 'motion/react';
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
  onOpenDossier: (tmdbId: number | null, year: number) => void;
  onOpenTrailer: (film: AwardFilmQueueItem) => void;
  subHeaderPills: ReactNode;
  isLoading: boolean;
  lang: 'zh' | 'en';
}

const SLASH_PX = 112;

function getClipPath(idx: number): string {
  if (idx === 0) {
    return `polygon(0 0, 100% 0, calc(100% - ${SLASH_PX}px) 100%, 0 100%)`;
  }
  if (idx === 1) {
    return `polygon(${SLASH_PX}px 0, 100% 0, calc(100% - ${SLASH_PX}px) 100%, 0 100%)`;
  }
  return `polygon(${SLASH_PX}px 0, 100% 0, 100% 100%, 0 100%)`;
}

/**
 * Signature Emmys Screen 1: Full-bleed Diagonal-Slash 3-Panel Triptych Stage.
 * Uses solid #0B0C10 inner bevel masks along every clipped diagonal edge so Chromium's
 * clip-path anti-aliasing only blends #0B0C10 against #0B0C10 — completely eliminating
 * shimmering 0.5–1px bright seams on initial load, transitions, and hover zooms.
 */
export function EmmyTriptychHero({
  ceremonyNumber,
  year,
  trackWinners,
  activeTrack,
  onSelectTrack,
  onOpenDossier,
  onOpenTrailer,
  subHeaderPills,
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
          <span className="rounded-full border border-white/15 bg-black/48 px-3 py-1 text-zinc-100 backdrop-blur-sm">
            IMDb <strong className="font-semibold text-white">{r.imdb.toFixed(1)}</strong>
          </span>
        )}
        {r.rt != null && r.rt > 0 && (
          <span className="rounded-full border border-white/15 bg-black/48 px-3 py-1 text-zinc-100 backdrop-blur-sm">
            RT <strong className="font-semibold text-white">{r.rt}%</strong>
          </span>
        )}
        {r.mc != null && r.mc > 0 && (
          <span className="rounded-full border border-white/15 bg-black/48 px-3 py-1 text-zinc-100 backdrop-blur-sm">
            MC <strong className="font-semibold text-[var(--award-accent-bright)]">{r.mc}</strong>
          </span>
        )}
        {r.douban != null && r.douban > 0 && (
          <span className="rounded-full border border-white/15 bg-black/48 px-3 py-1 text-zinc-100 backdrop-blur-sm">
            {lang === 'zh' ? '豆瓣' : 'Douban'}{' '}
            <strong className="font-semibold text-white">{r.douban.toFixed(1)}</strong>
          </span>
        )}
        {!r.imdb && !r.douban && r.tmdb != null && r.tmdb > 0 && (
          <span className="rounded-full border border-white/15 bg-black/48 px-3 py-1 text-zinc-100 backdrop-blur-sm">
            TMDB <strong className="font-semibold text-white">{r.tmdb.toFixed(1)}</strong>
          </span>
        )}
      </div>
    );
  };

  return (
    <section className="relative isolate w-full overflow-hidden bg-[#0B0C10]">
      {/* Floating Sub-Header Capsules aligned identically with Oscars Hero */}
      <div className="pointer-events-none absolute inset-x-0 top-0 z-30">
        <div className="pointer-events-auto mx-auto flex max-w-[1600px] items-center justify-between gap-2 px-4 pt-20 sm:gap-3 md:px-10 md:pt-22">
          {subHeaderPills}
        </div>
      </div>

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

              // Safe horizontal padding tuned for the bold 112px diagonal seam
              const activeTopPad =
                idx === 0
                  ? 'pl-10 pr-28 lg:pl-14 lg:pr-32'
                  : idx === 1
                    ? 'pl-32 pr-28 lg:pl-36 lg:pr-32'
                    : 'pl-32 pr-10 lg:pl-36 lg:pr-14';
              const activeBottomPad =
                idx === 0
                  ? 'pl-10 pr-28 lg:pl-14 lg:pr-32'
                  : idx === 1
                    ? 'pl-16 pr-28 lg:pl-20 lg:pr-32'
                    : 'pl-16 pr-10 lg:pl-20 lg:pr-14';
              const collapsedTopPad =
                idx === 0
                  ? 'pl-6 pr-28 lg:pl-8 lg:pr-32'
                  : idx === 1
                    ? 'pl-26 pr-20 lg:pl-28 lg:pr-24'
                    : 'pl-26 pr-6 lg:pl-28 lg:pr-8';
              const collapsedBottomPad =
                idx === 0
                  ? 'pl-6 pr-24 lg:pl-8 lg:pr-28'
                  : idx === 1
                    ? 'pl-8 pr-20 lg:pl-10 lg:pr-24'
                    : 'pl-8 pr-6 lg:pl-10 lg:pr-8';

              return (
                <div
                  key={tr.key}
                  style={{
                    clipPath: getClipPath(idx),
                    WebkitClipPath: getClipPath(idx),
                  }}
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
                  className={`group relative h-full min-w-0 overflow-hidden bg-[#0B0C10] transition-[flex-grow] duration-500 ease-[cubic-bezier(0.22,1,0.36,1)] ${
                    idx > 0 ? '-ml-[112px]' : ''
                  } ${isSelected ? 'z-20 flex-[2.9] cursor-default' : 'z-10 flex-[1] cursor-pointer'}`}
                >
                  {/* Full-bleed Series Still */}
                  {show?.backdropUrl || show?.posterUrl ? (
                    <CinemaImage
                      src={resolveMediaUrl(show.backdropUrl || show.posterUrl, 1600)}
                      alt={showTitle}
                      blurhash={show.blurhash}
                      dominantColor={show.dominantColor}
                      priority
                      kenBurns={isSelected}
                      className="h-full w-full"
                      imgClassName={`object-cover object-[center_22%] transition-[opacity,filter,scale] duration-700 [backface-visibility:hidden] ${
                        isSelected
                          ? 'opacity-100 scale-[1.01]'
                          : 'opacity-65 saturate-[0.78] scale-[1.03] group-hover:opacity-90 group-hover:saturate-100 group-hover:scale-[1.05]'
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

                  {/* Solid #0B0C10 inner bevel masks along clipped diagonal edges (eliminates AA light leaks!) */}
                  {idx > 0 && (
                    <svg
                      aria-hidden="true"
                      viewBox="0 0 112 100"
                      preserveAspectRatio="none"
                      className="pointer-events-none absolute left-0 top-0 z-20 h-full w-[112px]"
                    >
                      <line
                        x1="112"
                        y1="0"
                        x2="0"
                        y2="100"
                        stroke="#0B0C10"
                        strokeWidth="6"
                        vectorEffect="non-scaling-stroke"
                      />
                    </svg>
                  )}
                  {idx < 2 && (
                    <svg
                      aria-hidden="true"
                      viewBox="0 0 112 100"
                      preserveAspectRatio="none"
                      className="pointer-events-none absolute right-0 top-0 z-20 h-full w-[112px]"
                    >
                      <line
                        x1="112"
                        y1="0"
                        x2="0"
                        y2="100"
                        stroke="#0B0C10"
                        strokeWidth="6"
                        vectorEffect="non-scaling-stroke"
                      />
                    </svg>
                  )}

                  {/* Active bottom titanium-silver hairline (safely clear of diagonal cuts) */}
                  {isSelected && (
                    <div
                      aria-hidden="true"
                      className={`pointer-events-none absolute bottom-0 z-20 h-[1.5px] bg-gradient-to-r from-[var(--award-accent-bright)] via-[var(--award-accent-primary)]/50 to-transparent ${
                        idx === 0
                          ? 'left-0 right-[116px]'
                          : idx === 1
                            ? 'left-2 right-[116px]'
                            : 'left-2 right-0'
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
                                  onOpenDossier(show.tmdbId, year);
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
                                  className="inline-flex items-center gap-2 rounded-full border border-white/25 bg-black/45 px-5 py-3 text-sm font-medium text-white backdrop-blur-md transition hover:bg-white/15"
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
              className="pointer-events-none absolute inset-y-0 left-0 z-20 w-20 bg-gradient-to-r from-[#0B0C10] via-[#0B0C10]/50 to-transparent lg:w-32"
            />
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-y-0 right-0 z-20 w-20 bg-gradient-to-l from-[#0B0C10] via-[#0B0C10]/50 to-transparent lg:w-32"
            />
          </div>

          {/* =================================================================
              Mobile (< md): Smooth Animated Hero + Sliding 3-Column Bottom Strip
              ================================================================= */}
          <div className="relative md:hidden">
            <div className="pointer-events-none absolute inset-x-0 top-0 h-[320px] overflow-hidden bg-[#0B0C10]">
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
                      className="h-full w-full"
                      imgClassName="object-cover object-[center_20%]"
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
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-0"
                style={{
                  background:
                    'linear-gradient(to bottom, rgba(11,12,16,0.58) 0%, rgba(11,12,16,0.12) 32%, rgba(11,12,16,0.88) 82%, #0B0C10 100%)',
                }}
              />
            </div>

            <div className="relative z-10 px-4 pt-[176px] pb-4">
              <div className="flex items-center gap-2">
                <AwardBodyIcon body="emmys" size={16} className="text-[var(--award-accent-primary)]" />
                <span className="text-[11px] font-medium uppercase tracking-[0.2em] text-[var(--award-accent-bright)]/90">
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
                    className="mt-5"
                  >
                    <div className="text-[11px] font-medium uppercase tracking-[0.18em] text-[var(--award-accent-primary)]">
                      {lang === 'zh'
                        ? activeMeta.key === 'limited'
                          ? '最佳限定剧'
                          : `${activeMeta.shortZh}类最佳剧集`
                        : activeMeta.topBadgeEn}
                    </div>
                    <h1 className="mt-1.5 text-3xl font-bold leading-tight text-white">
                      {lang === 'zh'
                        ? activeFilm.titleZh || activeFilm.titleOriginal
                        : activeFilm.titleOriginal}
                    </h1>
                    <div className="mt-2 flex flex-wrap items-center gap-x-2 text-[13px] tabular-nums text-zinc-200">
                      {activeFilm.network && <span>{activeFilm.network}</span>}
                      {activeFilm.network && <span className="text-zinc-500">·</span>}
                      <span className="text-[var(--award-accent-bright)]">
                        {lang === 'zh'
                          ? `${activeFilm.winsCount} 项获奖 / ${activeFilm.nominationsCount} 项提名`
                          : `${activeFilm.winsCount}W / ${activeFilm.nominationsCount}N`}
                      </span>
                    </div>
                    {renderRatings(activeFilm)}
                    <div className="mt-5 flex items-center gap-2.5">
                      <button
                        type="button"
                        onClick={() => onOpenDossier(activeFilm.tmdbId, year)}
                        className="inline-flex items-center gap-1.5 rounded-full bg-white px-5 py-2.5 text-xs font-semibold text-[#0B0C10]"
                      >
                        {lang === 'zh' ? '查看获奖档案' : 'View Dossier'}
                        <ArrowRight className="h-3.5 w-3.5" />
                      </button>
                      {activeFilm.primaryTrailerKey && (
                        <button
                          type="button"
                          onClick={() => onOpenTrailer(activeFilm)}
                          className="inline-flex items-center gap-1.5 rounded-full border border-white/25 bg-black/45 px-4 py-2.5 text-xs font-medium text-white"
                        >
                          <Play className="h-3.5 w-3.5 fill-current" />
                          {lang === 'zh' ? '预告片' : 'Trailer'}
                        </button>
                      )}
                    </div>
                  </motion.div>
                </AnimatePresence>
              )}
            </div>

            <div className="relative z-10 mt-3 grid grid-cols-3 border-t border-white/[0.08]">
              {EMMY_TRACKS.map((tr) => {
                const show = trackWinners[tr.key];
                const isSelected = tr.key === activeTrack;
                return (
                  <button
                    key={tr.key}
                    type="button"
                    onClick={() => onSelectTrack(tr.key)}
                    className="relative px-3 py-3 text-left"
                  >
                    {isSelected && (
                      <>
                        <motion.span
                          layoutId="emmy-mobile-track-bg"
                          transition={TAB_SPRING}
                          aria-hidden="true"
                          className="pointer-events-none absolute inset-0 bg-white/[0.06]"
                        />
                        <motion.span
                          layoutId="emmy-mobile-track-line"
                          transition={TAB_SPRING}
                          aria-hidden="true"
                          className="pointer-events-none absolute inset-x-0 top-0 h-[1.5px] bg-[var(--award-accent-bright)]"
                        />
                      </>
                    )}
                    <div
                      className={`relative z-10 text-[11px] font-medium uppercase tracking-[0.14em] transition-colors ${
                        isSelected ? 'text-[var(--award-accent-bright)]' : 'text-zinc-400'
                      }`}
                    >
                      {lang === 'zh' ? tr.shortZh : tr.shortEn}
                    </div>
                    <div
                      className={`relative z-10 mt-1 truncate text-xs transition-colors ${
                        isSelected ? 'font-semibold text-white' : 'text-zinc-300'
                      }`}
                    >
                      {show
                        ? lang === 'zh'
                          ? show.titleZh || show.titleOriginal
                          : show.titleOriginal
                        : '—'}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        </>
      )}
    </section>
  );
}
