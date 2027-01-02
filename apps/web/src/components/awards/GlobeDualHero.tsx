import { memo } from 'react';
import { AnimatePresence, LayoutGroup, motion } from 'motion/react';
import { ArrowRight, Play } from 'lucide-react';
import {
  GLOBE_TRACKS,
  formatCeremonyOrdinal,
  type AwardFilmQueueItem,
  type GlobeTrackKey,
  type MediaType,
} from '@cinebox/shared';
import { resolveMediaUrl } from '../../lib/api';
import { CINEMA_EASE, TAB_SPRING } from '../../lib/motion';
import { CinemaImage } from '../CinemaImage';
import { CinemaLoader } from '../CinemaLoader';
import { AwardBodyIcon } from './AwardBodyIcon';

interface GlobeDualHeroProps {
  ceremonyNumber: number;
  year: number;
  trackWinners: Partial<Record<GlobeTrackKey, AwardFilmQueueItem>>;
  activeMedium: MediaType;
  activeTrack: GlobeTrackKey;
  onSelectMedium: (medium: MediaType) => void;
  onSelectTrack: (track: GlobeTrackKey) => void;
  onOpenDossier: (tmdbId: number | null, year: number, title?: string | null, mediaType?: MediaType) => void;
  onOpenTrailer: (film: AwardFilmQueueItem) => void;
  isLoading: boolean;
  lang: 'zh' | 'en';
}

const TV_LEFT_FEATHER_MASK_STYLE: React.CSSProperties = {
  maskImage:
    'linear-gradient(to right, transparent 0px, rgba(0,0,0,0.18) 10px, rgba(0,0,0,0.56) 24px, rgba(0,0,0,0.90) 38px, #000 48px)',
  WebkitMaskImage:
    'linear-gradient(to right, transparent 0px, rgba(0,0,0,0.18) 10px, rgba(0,0,0,0.56) 24px, rgba(0,0,0,0.90) 38px, #000 48px)',
};

const SEAM_BLUR_STYLE: React.CSSProperties = {
  backdropFilter: 'blur(8px)',
  WebkitBackdropFilter: 'blur(8px)',
  opacity: 0.52,
  maskImage: 'linear-gradient(to right, transparent 0%, #000 50%, transparent 100%)',
  WebkitMaskImage: 'linear-gradient(to right, transparent 0%, #000 50%, transparent 100%)',
};

/**
 * Signature Golden Globes Screen 1: Vertical 2-Hemisphere Dual Stage (Film | Television).
 * Uses a color-aware feathered optical blur seam (matching Emmys triptych) — zero hard
 * divider lines, zero outer borders, zero diagonal clip-paths.
 * IMPORTANT: Never put isolate, contain: paint, mask-image, or opaque bg on the TV outer
 * flex container, or Chromium blocks backdrop-filter from sampling the Movie hemisphere.
 */
export const GlobeDualHero = memo(function GlobeDualHero({
  ceremonyNumber,
  year,
  trackWinners,
  activeMedium,
  activeTrack,
  onSelectMedium,
  onSelectTrack,
  onOpenDossier,
  onOpenTrailer,
  isLoading,
  lang,
}: GlobeDualHeroProps) {
  const movieTracks = GLOBE_TRACKS.filter((t) => t.mediaType === 'movie');
  const tvTracks = GLOBE_TRACKS.filter((t) => t.mediaType === 'tv');

  const focusedMovieTrack =
    movieTracks.find((t) => t.key === activeTrack) ?? movieTracks[0];
  const focusedTvTrack =
    tvTracks.find((t) => t.key === activeTrack) ?? tvTracks[0];

  const leftFilm = trackWinners[focusedMovieTrack.key] ?? trackWinners.film_drama ?? null;
  const rightFilm = trackWinners[focusedTvTrack.key] ?? trackWinners.tv_drama ?? null;
  const activeTrackMeta = activeMedium === 'movie' ? focusedMovieTrack : focusedTvTrack;
  const activeFilm = activeMedium === 'movie' ? leftFilm : rightFilm;

  const renderRatings = (film: AwardFilmQueueItem) => {
    const r = film.ratings;
    if (!r || (!r.imdb && !r.rt && !r.mc && !r.douban && !r.tmdb)) return null;
    return (
      <div className="mt-4 flex flex-wrap items-center gap-2 text-[13px] tabular-nums">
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

  const renderDesktopHemisphere = (side: MediaType) => {
    const isFocused = activeMedium === side;
    const tracks = side === 'movie' ? movieTracks : tvTracks;
    const selectedTrack = side === 'movie' ? focusedMovieTrack : focusedTvTrack;
    const film = side === 'movie' ? leftFilm : rightFilm;
    const title = film
      ? lang === 'zh'
        ? film.titleZh || film.titleOriginal
        : film.titleOriginal
      : '—';
    const subTitle =
      film && lang === 'zh' && film.titleZh && film.titleOriginal !== film.titleZh
        ? film.titleOriginal
        : null;
    const seqLabel =
      side === 'movie'
        ? lang === 'zh'
          ? '01 · 电影'
          : '01 · CINEMA'
        : lang === 'zh'
          ? '02 · 剧集'
          : '02 · TELEVISION';
    const creditLine = film
      ? side === 'movie'
        ? film.directorName
          ? lang === 'zh'
            ? `导演：${film.directorName}`
            : `Dir. ${film.directorName}`
          : film.network || film.studios[0] || null
        : film.network || film.studios[0] || null
      : null;

    const focusedPad =
      side === 'movie'
        ? 'pl-10 pr-20 lg:pl-14 lg:pr-24'
        : 'pl-20 pr-10 lg:pl-24 lg:pr-14';
    const companionPad =
      side === 'movie'
        ? 'pl-8 pr-16 lg:pl-10 lg:pr-20'
        : 'pl-16 pr-8 lg:pl-20 lg:pr-10';
    const layerClass =
      side === 'movie'
        ? 'z-[10] bg-[#0B0C10]'
        : 'z-[20] -ml-[48px] bg-transparent';

    return (
      <div
        key={side}
        onClick={() => {
          if (!isFocused) onSelectMedium(side);
        }}
        role={isFocused ? undefined : 'button'}
        tabIndex={isFocused ? undefined : 0}
        onKeyDown={(e) => {
          if (!isFocused && (e.key === 'Enter' || e.key === ' ')) {
            e.preventDefault();
            onSelectMedium(side);
          }
        }}
        className={`group relative h-full min-w-0 overflow-hidden transition-[flex-grow] duration-500 ease-[cubic-bezier(0.22,1,0.36,1)] ${layerClass} ${
          isFocused ? 'flex-[2.6] cursor-default' : 'flex-[1] cursor-pointer'
        }`}
      >
        {/* Masked inner backdrop + readability scrims (never on outer flex container) */}
        <div
          className="pointer-events-none absolute inset-0"
          style={side === 'tv' ? TV_LEFT_FEATHER_MASK_STYLE : undefined}
        >
          <AnimatePresence mode="sync" initial={false}>
            <motion.div
              key={`gg-hemi-bg-${side}-${year}-${selectedTrack.key}-${film?.tmdbId ?? film?.titleOriginal ?? 'none'}`}
              initial={{ opacity: 0, scale: 1.04 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.55, ease: CINEMA_EASE }}
              className="absolute inset-0"
            >
              {film?.backdropUrl || film?.posterUrl ? (
                <CinemaImage
                  src={resolveMediaUrl(film.backdropUrl || film.posterUrl, 1600)}
                  alt={title}
                  blurhash={film.blurhash}
                  dominantColor={film.dominantColor}
                  priority={isFocused}
                  kenBurns={false}
                  keepPreviousImage
                  className="h-full w-full"
                  imgClassName={`object-cover object-[center_22%] transition-opacity duration-500 ${
                    isFocused ? 'opacity-100' : 'opacity-58 group-hover:opacity-86'
                  }`}
                />
              ) : (
                <div className="flex h-full w-full items-center justify-center bg-gradient-to-br from-[#1C1615] via-[#121011] to-[#0B0C10]">
                  <AwardBodyIcon
                    body="golden_globes"
                    size={isFocused ? 86 : 46}
                    className="text-[var(--award-accent-muted)]/24"
                  />
                </div>
              )}
            </motion.div>
          </AnimatePresence>

          {/* Readability scrims */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0"
            style={{
              background: isFocused
                ? 'linear-gradient(to right, rgba(11,12,16,0.88) 0%, rgba(11,12,16,0.48) 48%, rgba(11,12,16,0.12) 100%)'
                : 'linear-gradient(to bottom, rgba(11,12,16,0.60) 0%, rgba(11,12,16,0.22) 40%, rgba(11,12,16,0.92) 86%, #0B0C10 100%)',
            }}
          />
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0"
            style={{
              background:
                'linear-gradient(to bottom, rgba(11,12,16,0.52) 0%, transparent 24%, transparent 52%, rgba(11,12,16,0.86) 84%, #0B0C10 100%)',
            }}
          />
        </div>

        {/* Sibling slim feathered optical blur veil across the center overlap seam */}
        {side === 'tv' && (
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-y-0 left-0 z-[5] w-[56px]"
            style={SEAM_BLUR_STYLE}
          />
        )}

        {/* Content */}
        {isFocused ? (
          <div className={`relative z-10 flex h-full flex-col justify-between pt-34 pb-6 lg:pt-36 lg:pb-7 ${focusedPad}`}>
            {/* Edition Masthead */}
            <div>
              <div className="flex items-center gap-2.5">
                <AwardBodyIcon
                  body="golden_globes"
                  size={18}
                  className="text-[var(--award-accent-primary)]"
                />
                <span className="text-[13px] font-medium uppercase tracking-[0.2em] text-[var(--award-accent-bright)]/90">
                  {lang === 'zh' ? '金球奖 · 年度典藏' : 'GOLDEN GLOBE AWARDS · ARCHIVE'}
                </span>
              </div>
              <div className="mt-3 text-[clamp(2.85rem,4.8vw,5.25rem)] font-extralight leading-none tracking-[-0.03em] tabular-nums text-[var(--award-accent-bright)]">
                {formatCeremonyOrdinal(ceremonyNumber)}{' '}
                <span className="text-white/25">·</span>{' '}
                <span className="text-white">{year}</span>
              </div>
            </div>

            {/* Active Title Copy + Compact Bottom Track Switcher */}
            <div>
              <AnimatePresence mode="wait" initial={false}>
                <motion.div
                  key={`gg-hemi-copy-${side}-${year}-${selectedTrack.key}`}
                  initial={{ opacity: 0, y: 12 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -8 }}
                  transition={{ duration: 0.3, ease: CINEMA_EASE }}
                  className="max-w-2xl"
                >
                  <div className="flex items-center gap-2 text-[13px] font-medium uppercase tracking-[0.16em] text-[var(--award-accent-primary)] tabular-nums">
                    <span className="text-[var(--award-accent-bright)]">
                      {side === 'movie' ? '01' : '02'}
                    </span>
                    <span className="text-zinc-500">·</span>
                    <span>
                      {lang === 'zh'
                        ? selectedTrack.labelZh
                        : selectedTrack.topBadgeEn}
                    </span>
                  </div>

                  <div className="mt-2.5 flex flex-wrap items-baseline gap-x-4 gap-y-1">
                    <h1 className="text-[clamp(2rem,3.6vw,3.75rem)] font-bold leading-[1.08] tracking-tight text-white">
                      {title}
                    </h1>
                    {subTitle && (
                      <span className="text-base font-light uppercase tracking-[0.14em] text-zinc-200/85 md:text-lg xl:text-xl">
                        {subTitle}
                      </span>
                    )}
                  </div>

                  {film && (
                    <div className="mt-3 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-sm md:text-[15px] text-zinc-100 tabular-nums">
                      {creditLine && <span className="font-medium">{creditLine}</span>}
                      {creditLine && <span className="text-zinc-500">·</span>}
                      <span className="text-[var(--award-accent-bright)]">
                        {lang === 'zh'
                          ? `${film.winsCount} 项获奖 / ${film.nominationsCount} 项提名`
                          : `${film.winsCount} wins / ${film.nominationsCount} noms`}
                      </span>
                    </div>
                  )}

                  {film && renderRatings(film)}

                  {film && (
                    <div className="mt-5 flex flex-wrap items-center gap-3">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onOpenDossier(
                            film.tmdbId,
                            year,
                            film.titleOriginal || film.titleZh,
                            film.mediaType
                          );
                        }}
                        className="inline-flex items-center gap-2 rounded-full bg-white px-6 py-2.5 text-sm font-semibold text-[#0B0C10] shadow-lg transition hover:bg-zinc-200"
                      >
                        {lang === 'zh' ? '查看金球档案' : 'View Dossier'}
                        <ArrowRight className="h-4 w-4" />
                      </button>
                      {film.primaryTrailerKey && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onOpenTrailer(film);
                          }}
                          className="inline-flex items-center gap-2 rounded-full border border-white/25 bg-black/52 px-5 py-2.5 text-sm font-medium text-white transition hover:bg-white/15"
                        >
                          <Play className="h-4 w-4 fill-current" />
                          {lang === 'zh' ? '预告片' : 'Trailer'}
                        </button>
                      )}
                    </div>
                  )}
                </motion.div>
              </AnimatePresence>

              {/* Inline Bottom Track Strip (Movie: 2 tracks / TV: 3 tracks) */}
              <div className="mt-6 flex flex-wrap items-center gap-x-6 gap-y-2 border-t border-white/[0.1] pt-3">
                {tracks.map((tr) => {
                  const tw = trackWinners[tr.key];
                  const isTrackAct = selectedTrack.key === tr.key;
                  const shortTitle = tw
                    ? lang === 'zh'
                      ? tw.titleZh || tw.titleOriginal
                      : tw.titleOriginal
                    : null;
                  return (
                    <button
                      key={tr.key}
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onSelectTrack(tr.key);
                      }}
                      className={`relative pb-2 text-left text-[13px] transition ${
                        isTrackAct
                          ? 'font-medium text-white'
                          : 'text-zinc-300/75 hover:text-white'
                      }`}
                    >
                      <span className="relative z-10 inline-flex items-center gap-1.5">
                        <span className={isTrackAct ? 'text-[var(--award-accent-bright)]' : 'text-zinc-400'}>
                          {lang === 'zh' ? tr.shortZh : tr.shortEn}
                        </span>
                        {shortTitle && (
                          <>
                            <span className="text-zinc-500">·</span>
                            <span className="max-w-[160px] truncate">{shortTitle}</span>
                          </>
                        )}
                      </span>
                      {isTrackAct && (
                        <motion.span
                          layoutId="globe-hero-track-line"
                          transition={TAB_SPRING}
                          className="absolute inset-x-0 bottom-0 h-[1.5px] bg-[var(--award-accent-bright)] shadow-[0_0_6px_rgba(196,131,107,0.45)]"
                        />
                      )}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        ) : (
          /* Companion Hemisphere */
          <div className={`relative z-10 flex h-full flex-col justify-between pt-44 pb-12 lg:pt-46 ${companionPad}`}>
            <div className="text-[13px] font-medium uppercase tracking-[0.18em] tabular-nums text-zinc-200/88 transition group-hover:text-[var(--award-accent-bright)]">
              {seqLabel}
            </div>

            <div className="min-w-0">
              <div className="text-[13px] font-medium tracking-[0.06em] text-[var(--award-accent-primary)] transition group-hover:text-[var(--award-accent-bright)]">
                {lang === 'zh'
                  ? side === 'movie'
                    ? '剧情片最佳影片'
                    : '剧情类最佳剧集'
                  : selectedTrack.topBadgeEn}
              </div>
              <div className="mt-2 line-clamp-2 text-2xl font-semibold leading-snug tracking-tight text-white lg:text-[28px]">
                {title}
              </div>
              {subTitle && (
                <div className="mt-1 truncate text-[13px] font-light uppercase tracking-[0.12em] text-zinc-300/80">
                  {subTitle}
                </div>
              )}
              {film && (
                <div className="mt-2.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[13px] tabular-nums text-zinc-200/90">
                  {creditLine && <span>{creditLine}</span>}
                  {creditLine && <span className="text-zinc-500">·</span>}
                  <span>
                    {lang === 'zh' ? `${film.winsCount} 项获奖` : `${film.winsCount}W`}
                  </span>
                </div>
              )}
              <div className="mt-4 h-[1.5px] w-10 bg-white/40 transition-all duration-300 group-hover:w-16 group-hover:bg-[var(--award-accent-bright)]" />
            </div>
          </div>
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
          {/* Desktop & Tablet (md+): Vertical 2-Hemisphere Dual Stage with Feathered Blur Seam */}
          <div className="relative hidden h-[72vh] min-h-[560px] max-h-[800px] w-full overflow-hidden md:flex">
            {renderDesktopHemisphere('movie')}
            {renderDesktopHemisphere('tv')}

            {/* Wide-screen left & right outer edge fade transitions */}
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-y-0 left-0 z-[25] w-16 bg-gradient-to-r from-[#0B0C10] via-[#0B0C10]/45 to-transparent lg:w-28"
            />
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-y-0 right-0 z-[25] w-16 bg-gradient-to-l from-[#0B0C10] via-[#0B0C10]/45 to-transparent lg:w-28"
            />
          </div>

          {/* Mobile (< md): Full-Bleed Vertical Poster Hero + Medium Segmented Switch + Track Strip */}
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
                    key={`m-gg-bg-${year}-${activeMedium}-${activeTrackMeta.key}`}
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
                      <div className="flex h-full w-full items-center justify-center bg-gradient-to-br from-[#1C1615] via-[#121011] to-[#0B0C10]">
                        <AwardBodyIcon
                          body="golden_globes"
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
                    'linear-gradient(to bottom, rgba(11,12,16,0.58) 0%, rgba(11,12,16,0.12) 20%, rgba(11,12,16,0.10) 44%, rgba(11,12,16,0.74) 66%, rgba(11,12,16,0.95) 84%, #0B0C10 100%)',
                }}
              />
            </div>

            <div className="relative z-10 px-4 pt-[236px] pb-3">
              <div className="flex items-center gap-2">
                <AwardBodyIcon body="golden_globes" size={16} className="text-[var(--award-accent-primary)]" />
                <span className="text-xs font-medium uppercase tracking-[0.18em] text-[var(--award-accent-bright)]/90">
                  {lang === 'zh' ? '金球奖 · 年度典藏' : 'GOLDEN GLOBES'}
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
                    key={`m-gg-copy-${year}-${activeMedium}-${activeTrackMeta.key}`}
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
                      {(activeFilm.network || activeFilm.studios[0]) && (
                        <>
                          <span>{activeFilm.network || activeFilm.studios[0]}</span>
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
                        onClick={() =>
                          onOpenDossier(
                            activeFilm.tmdbId,
                            year,
                            activeFilm.titleOriginal || activeFilm.titleZh,
                            activeFilm.mediaType
                          )
                        }
                        className="inline-flex items-center gap-1.5 rounded-full bg-white px-5 py-2.5 text-[13px] font-semibold text-[#0B0C10]"
                      >
                        {lang === 'zh' ? '查看金球档案' : 'View Dossier'}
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

              {/* Unified Mobile Bottom Bar: Medium Toggle | Hairline Underline Track Tabs */}
              <LayoutGroup id="globe-mobile-hero-controls">
                <div className="mt-5 flex items-stretch gap-3 border-b border-white/[0.12]">
                  <div className="mb-2 inline-flex shrink-0 self-center rounded-full bg-white/[0.08] p-0.5">
                    {(['movie', 'tv'] as const).map((med) => {
                      const active = activeMedium === med;
                      return (
                        <button
                          key={med}
                          type="button"
                          onClick={() => onSelectMedium(med)}
                          className={`relative rounded-full px-3 py-1 text-[13px] font-medium transition ${
                            active ? 'text-[#0B0C10]' : 'text-zinc-300'
                          }`}
                        >
                          {active && (
                            <motion.span
                              layoutId="globe-mobile-medium"
                              transition={TAB_SPRING}
                              className="absolute inset-0 rounded-full bg-[var(--award-accent-bright)]"
                            />
                          )}
                          <span className="relative z-10">
                            {med === 'movie'
                              ? lang === 'zh'
                                ? '电影'
                                : 'Film'
                              : lang === 'zh'
                                ? '剧集'
                                : 'TV'}
                          </span>
                        </button>
                      );
                    })}
                  </div>

                  <span aria-hidden="true" className="mb-2 h-5 w-px shrink-0 self-center bg-white/15" />

                  <div
                    className={`grid min-w-0 flex-1 items-stretch ${
                      activeMedium === 'movie' ? 'grid-cols-2' : 'grid-cols-3'
                    }`}
                  >
                    {(activeMedium === 'movie' ? movieTracks : tvTracks).map((tr) => {
                      const isSelected = activeTrackMeta.key === tr.key;
                      return (
                        <button
                          key={tr.key}
                          type="button"
                          onClick={() => onSelectTrack(tr.key)}
                          className={`relative flex items-center justify-center whitespace-nowrap pt-1 pb-2.5 text-[13px] transition-colors ${
                            isSelected ? 'font-semibold text-white' : 'text-zinc-400'
                          }`}
                        >
                          <span className="relative z-10 truncate">
                            {lang === 'zh' ? tr.shortZh : tr.shortEn}
                          </span>
                          {isSelected && (
                            <motion.span
                              layoutId="globe-mobile-track-line"
                              transition={TAB_SPRING}
                              aria-hidden="true"
                              className="pointer-events-none absolute inset-x-0 -bottom-px h-[2px] bg-[var(--award-accent-bright)]"
                            />
                          )}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </LayoutGroup>
            </div>
          </div>
        </>
      )}
    </section>
  );
});
