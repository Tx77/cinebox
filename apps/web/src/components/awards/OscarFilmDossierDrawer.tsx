import { memo, useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { AnimatePresence, LayoutGroup, motion } from 'motion/react';
import { Drawer } from 'vaul';
import { ArrowUpRight, Play, X } from 'lucide-react';
import {
  EMMY_TRACKS,
  GLOBE_TRACKS,
  formatCeremonyOrdinal,
  getAwardBodyMeta,
  type AwardBody,
  type AwardFilmDossier,
  type MediaType,
} from '@cinebox/shared';
import { api, resolveMediaUrl } from '../../lib/api';
import { useApp } from '../../context/AppContext';
import { DRAWER_SPRING, TAB_SPRING } from '../../lib/motion';
import { CinemaImage } from '../CinemaImage';
import { CinemaLoader } from '../CinemaLoader';
import { ApertureDial } from './ApertureDial';
import { PrecisionFocusScale } from './FocusScaleAndMatrix';
import { AwardBodyIcon } from './AwardBodyIcon';
import { PersonAwardArcChart } from './PersonAwardArcChart';
import { SeriesDynastyArcChart } from './SeriesDynastyArcChart';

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

interface OscarFilmDossierDrawerProps {
  awardBody?: AwardBody;
  mediaType?: MediaType;
  tmdbId: number | null;
  filmTitle?: string | null;
  ceremonyYear?: number;
  onClose: () => void;
  onJumpToFilm: (year: number, tmdbId: number | null, filmTitle?: string | null, mediaType?: MediaType) => void;
  onJumpToCrossAward?: (
    targetBody: AwardBody,
    year: number,
    tmdbId: number | null,
    filmTitle: string | null,
    mediaType: MediaType
  ) => void;
}

function DossierBody({
  dossier,
  lang,
  onClose,
  onJumpToFilm,
  onJumpToCrossAward,
}: {
  dossier: AwardFilmDossier;
  lang: 'zh' | 'en';
  onClose: () => void;
  onJumpToFilm: (year: number, tmdbId: number | null, filmTitle?: string | null, mediaType?: MediaType) => void;
  onJumpToCrossAward?: (
    targetBody: AwardBody,
    year: number,
    tmdbId: number | null,
    filmTitle: string | null,
    mediaType: MediaType
  ) => void;
}) {
  const { openTrailer } = useApp();
  const [failedYtKeys, setFailedYtKeys] = useState<Set<string>>(() => new Set());
  const { film, nominations, personArcs, stills } = dossier;
  const awardBody = dossier.awardBody;
  const awardMeta = getAwardBodyMeta(awardBody);
  const displayTitle = lang === 'zh' ? film.titleZh || film.titleOriginal : film.titleOriginal;
  const subtitle =
    lang === 'zh' && film.titleZh && film.titleOriginal !== film.titleZh ? film.titleOriginal : null;
  const wins = nominations.filter((n) => n.isWinner);
  const snubs = nominations.filter((n) => !n.isWinner);
  const isEmmy = awardBody === 'emmys';
  const isTvMedia = film.mediaType === 'tv';
  const hasMultiEdition = dossier.otherYears.length > 0;
  const trackMeta = film.track
    ? (EMMY_TRACKS.find((t) => t.key === film.track) ?? GLOBE_TRACKS.find((t) => t.key === film.track) ?? null)
    : null;
  const studioLabel = isTvMedia || awardBody === 'golden_globes' ? film.network || film.studios[0] || null : film.studios[0] || null;
  const showSeriesArc = isTvMedia && Array.isArray(dossier.seriesArc) && dossier.seriesArc.length > 1;
  const allEditionsSorted = [
    {
      ceremonyYear: dossier.ceremonyYear,
      ceremonyNumber: dossier.ceremonyNumber,
      winsCount: film.winsCount,
      nominationsCount: film.nominationsCount,
      isCurrent: true,
    },
    ...dossier.otherYears.map((oy) => ({ ...oy, isCurrent: false })),
  ].sort((a, b) => b.ceremonyYear - a.ceremonyYear);

  return (
    <div className="flex flex-col pb-10">
      {/* Hero Banner */}
      <div className="relative h-56 w-full shrink-0 overflow-hidden bg-[#0E1015] sm:h-72 lg:h-[380px]">
        {stills.backdropUrl || film.posterUrl ? (
          <div
            className="pointer-events-none absolute inset-x-0 top-0 bottom-1 overflow-hidden"
            style={{
              maskImage: 'linear-gradient(to bottom, #000 0%, #000 58%, transparent 94%, transparent 100%)',
              WebkitMaskImage: 'linear-gradient(to bottom, #000 0%, #000 58%, transparent 94%, transparent 100%)',
            }}
          >
            <CinemaImage
              src={resolveMediaUrl(stills.backdropUrl || film.posterUrl, 1600)}
              alt={displayTitle}
              blurhash={stills.blurhash}
              dominantColor={stills.dominantColor}
              priority
              className="h-full w-full"
              imgClassName="object-cover"
            />
          </div>
        ) : (
          <div className="h-full w-full bg-gradient-to-br from-[#1B1D26] via-[#12141C] to-[#0B0C10]" />
        )}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0"
          style={{
            background:
              'linear-gradient(to top, #0E1015 0%, #0E1015 8%, rgba(14,16,21,0.76) 32%, rgba(14,16,21,0.16) 66%, rgba(14,16,21,0.62) 100%)',
          }}
        />
        <div className="pointer-events-none absolute inset-0 bg-gradient-to-r from-[#0E1015]/84 via-[#0E1015]/28 to-transparent" />

        {/* Top actions */}
        <div className="absolute inset-x-4 top-6 z-10 flex items-center justify-between gap-2 sm:inset-x-8 sm:top-5 lg:inset-x-12 lg:top-6">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => onJumpToFilm(dossier.ceremonyYear, null, null, film.mediaType)}
              className="inline-flex items-center gap-1.5 rounded-full border border-[var(--award-accent-border)] bg-black/48 px-3.5 py-1.5 text-xs xl:text-[13px] font-medium tabular-nums text-[var(--award-accent-bright)] backdrop-blur-md transition hover:bg-[var(--award-accent-glow)]"
            >
              <AwardBodyIcon body={awardBody} size={14} className="text-[var(--award-accent-primary)]" />
              {formatCeremonyOrdinal(dossier.ceremonyNumber)} · {dossier.ceremonyYear}
            </button>

            {dossier.crossAwards?.map((ca) => {
              const caMeta = getAwardBodyMeta(ca.awardBody);
              const isOscarCa = ca.awardBody === 'oscars';
              const caStyle = isOscarCa
                ? 'border-[rgba(212,180,117,0.45)] bg-[rgba(212,180,117,0.16)] text-[#E8CF9C] hover:bg-[rgba(212,180,117,0.26)]'
                : ca.awardBody === 'emmys'
                  ? 'border-[rgba(219,214,203,0.42)] bg-[rgba(244,240,232,0.12)] text-[#F4F0E8] hover:bg-[rgba(244,240,232,0.22)]'
                  : 'border-[rgba(196,131,107,0.42)] bg-[rgba(196,131,107,0.16)] text-[#E5B39B] hover:bg-[rgba(196,131,107,0.26)]';
              const sameYrLabel =
                ca.ceremonyYear === dossier.ceremonyYear
                  ? lang === 'zh'
                    ? `同年${caMeta.nameZh}`
                    : `${caMeta.nameEn}`
                  : lang === 'zh'
                    ? `${ca.ceremonyYear} ${caMeta.nameZh}`
                    : `${ca.ceremonyYear} ${caMeta.nameEn}`;
              return (
                <button
                  key={`${ca.awardBody}-${ca.ceremonyYear}`}
                  type="button"
                  onClick={() =>
                    onJumpToCrossAward?.(
                      ca.awardBody,
                      ca.ceremonyYear,
                      film.tmdbId,
                      film.titleOriginal || film.titleZh,
                      film.mediaType
                    )
                  }
                  className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-medium tabular-nums backdrop-blur-md transition ${caStyle}`}
                >
                  <AwardBodyIcon body={ca.awardBody} size={13} />
                  <span>
                    {ca.winsCount > 0
                      ? lang === 'zh'
                        ? `${sameYrLabel} ${ca.winsCount} 奖`
                        : `${sameYrLabel} ${ca.winsCount}W`
                      : lang === 'zh'
                        ? `${sameYrLabel} ${ca.nominationsCount} 提`
                        : `${sameYrLabel} ${ca.nominationsCount}N`}
                  </span>
                  <ArrowUpRight className="h-3 w-3 opacity-85" />
                </button>
              );
            })}
          </div>

          <div className="flex items-center gap-2">
            {/* Only show library exit when this title exists in Cinebox media_items */}
            {film.mediaId != null && (
              <Link
                to={`/media/${film.mediaId}`}
                onClick={onClose}
                className="inline-flex items-center gap-1.5 rounded-full border border-white/15 bg-black/48 px-3.5 py-1.5 text-xs xl:text-[13px] font-medium text-white backdrop-blur-md transition hover:border-[var(--award-accent-border)] hover:text-[var(--award-accent-bright)]"
              >
                <span className="hidden sm:inline">
                  {lang === 'zh' ? '进入片库完整详情' : 'Full Library Detail'}
                </span>
                <span className="sm:hidden">{lang === 'zh' ? '详情' : 'Detail'}</span>
                <ArrowUpRight className="h-3.5 w-3.5" />
              </Link>
            )}
            <button
              type="button"
              aria-label={lang === 'zh' ? '关闭档案' : 'Close dossier'}
              onClick={onClose}
              className="flex h-9 w-9 items-center justify-center rounded-full border border-white/15 bg-black/48 text-zinc-200 backdrop-blur-md transition hover:bg-white/15 hover:text-white"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Bottom title & dial overlay */}
        <div className="absolute inset-x-4 bottom-5 flex items-end justify-between gap-6 sm:inset-x-8 sm:bottom-6 lg:inset-x-12 lg:bottom-8">
          <div className="min-w-0 flex-1">
            <h2 className="truncate text-[clamp(1.75rem,3vw,3.25rem)] font-bold leading-tight tracking-tight text-white">
              {displayTitle}
            </h2>
            {subtitle && (
              <p className="mt-1 truncate text-sm md:text-base xl:text-lg font-light uppercase tracking-[0.14em] text-zinc-200/85">
                {subtitle}
              </p>
            )}
            <div className="mt-2.5 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[13px] xl:text-sm text-zinc-300 tabular-nums">
              {studioLabel && <span className="font-medium text-zinc-200">{studioLabel}</span>}
              {trackMeta && (
                <>
                  {studioLabel && <span className="text-zinc-600">·</span>}
                  <span className="text-[var(--award-accent-bright)]">
                    {lang === 'zh' ? trackMeta.shortZh : trackMeta.shortEn}
                  </span>
                </>
              )}
              {!isTvMedia && film.directorName && (
                <>
                  {(studioLabel || trackMeta) && <span className="text-zinc-600">·</span>}
                  <span>{lang === 'zh' ? `导演：${film.directorName}` : `Dir. ${film.directorName}`}</span>
                </>
              )}
              {isEmmy ? (
                (film.seasonNumber != null || film.seasonAirYear != null || film.releaseYear != null) && (
                  <>
                    {(studioLabel || trackMeta) && <span className="text-zinc-600">·</span>}
                    <span>
                      {film.seasonNumber != null && film.seasonAirYear != null
                        ? lang === 'zh'
                          ? `第 ${film.seasonNumber} 季 · ${film.seasonAirYear}`
                          : `S${film.seasonNumber} · ${film.seasonAirYear}`
                        : film.seasonNumber != null
                          ? lang === 'zh'
                            ? `第 ${film.seasonNumber} 季`
                            : `S${film.seasonNumber}`
                          : film.seasonAirYear != null
                            ? `${film.seasonAirYear}`
                            : lang === 'zh'
                              ? `${film.releaseYear} 首播`
                              : `Premiered ${film.releaseYear}`}
                    </span>
                  </>
                )
              ) : (
                film.releaseYear && (
                  <>
                    {(studioLabel || trackMeta || film.directorName) && <span className="text-zinc-600">·</span>}
                    <span>{film.releaseYear}</span>
                  </>
                )
              )}
              {!isEmmy && film.runtimeMinutes && (
                <>
                  <span className="text-zinc-600">·</span>
                  <span>{film.runtimeMinutes} min</span>
                </>
              )}
            </div>
          </div>

          <div className="hidden rounded-full bg-[#0B0C10]/55 p-1 backdrop-blur-md sm:block lg:hidden">
            <ApertureDial
              wins={film.winsCount}
              nominations={film.nominationsCount}
              size={120}
              lang={lang}
              compact
            />
          </div>
          <div className="hidden rounded-full bg-[#0B0C10]/62 p-1.5 backdrop-blur-md lg:block">
            <ApertureDial
              wins={film.winsCount}
              nominations={film.nominationsCount}
              size={148}
              lang={lang}
            />
          </div>
        </div>
      </div>

      {/* =================================================================
          Chapter 1B · Full-Width Cross-Edition Strip (when multi-edition)
          ================================================================= */}
      {allEditionsSorted.length > 1 && (
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/[0.08] bg-white/[0.015] px-5 py-3.5 sm:px-8 lg:px-12">
          <LayoutGroup id="dossier-editions-group">
          <div className="no-scrollbar flex items-center gap-2 overflow-x-auto">
            <span className="mr-1 shrink-0 text-[11px] uppercase tracking-[0.18em] text-zinc-400">
              {lang === 'zh' ? '历届记录' : 'EDITIONS'}
            </span>
            {allEditionsSorted.map((oy) => (
              <button
                key={oy.ceremonyYear}
                type="button"
                onClick={() => onJumpToFilm(oy.ceremonyYear, film.tmdbId, film.titleOriginal || film.titleZh, film.mediaType)}
                className={`relative shrink-0 rounded-full border px-3.5 py-1 text-xs tabular-nums transition ${
                  oy.isCurrent
                    ? 'border-transparent font-semibold text-[#0B0C10]'
                    : 'border-white/12 bg-white/[0.03] text-zinc-300 hover:border-[var(--award-accent-border)] hover:text-[var(--award-accent-bright)]'
                }`}
              >
                {oy.isCurrent && (
                  <motion.span
                    layoutId="dossier-edition-pill"
                    transition={TAB_SPRING}
                    className="absolute inset-0 rounded-full bg-white"
                  />
                )}
                <span className="relative z-10">
                  {formatCeremonyOrdinal(oy.ceremonyNumber)} · {oy.ceremonyYear}
                </span>
              </button>
            ))}
          </div>
          </LayoutGroup>

          {dossier.cumulativeTotals && (
            <div className="shrink-0 text-xs tabular-nums text-[var(--award-accent-bright)]">
              {lang === 'zh'
                ? `累计 ${dossier.cumulativeTotals.winsCount} 奖 / ${dossier.cumulativeTotals.nominationsCount} 提 · 共 ${dossier.cumulativeTotals.editionsCount} 届`
                : `Total ${dossier.cumulativeTotals.winsCount}W / ${dossier.cumulativeTotals.nominationsCount}N · ${dossier.cumulativeTotals.editionsCount} editions`}
            </div>
          )}
        </div>
      )}

      {/* =================================================================
          Balanced 4-Chapter Editorial Yearbook Body
          (Reusable across Oscars, Emmys, and future Golden Globes!)
          ================================================================= */}
      <div className="space-y-9 px-5 pt-6 sm:px-8 lg:space-y-11 lg:px-12 lg:pt-9">
        {/* Mobile dial row */}
        <div className="flex items-center justify-between border-y border-white/[0.08] py-4 sm:hidden">
          <div>
            <div className="text-xs uppercase tracking-[0.18em] text-[var(--award-accent-muted)]">
              {lang === 'zh' ? '荣誉统计' : 'HONORS'}
            </div>
            <div className="mt-1 text-sm text-zinc-200 tabular-nums">
              {lang === 'zh'
                ? `${film.winsCount} 项获奖 · ${film.nominationsCount} 项提名`
                : `${film.winsCount} wins · ${film.nominationsCount} nominations`}
            </div>
          </div>
          <ApertureDial
            wins={film.winsCount}
            nominations={film.nominationsCount}
            size={84}
            lang={lang}
            compact
          />
        </div>

        {/* Chapter 2 · Full-Width Current Edition Honors (Balanced 2–3 Col Grid) */}
        <div className="space-y-8">
          {/* Editorial Citation (only shown when real citation exists in DB) */}
          {film.citationZh && (
            <blockquote className="max-w-4xl border-l-2 border-[var(--award-accent-primary)]/70 py-1 pl-5">
              <div className="mb-1.5 text-xs font-medium uppercase tracking-[0.2em] text-[var(--award-accent-primary)]">
                {lang === 'zh' ? '授奖词' : 'CITATION'}
              </div>
              <p className="text-base leading-relaxed text-zinc-100 xl:text-[17px]">“{film.citationZh}”</p>
            </blockquote>
          )}

          {wins.length > 0 && (
            <div>
              <div className="mb-4 flex items-baseline justify-between gap-3">
                <div className="flex items-baseline gap-2.5">
                  <AwardBodyIcon body={awardBody} size={16} className="self-center text-[var(--award-accent-primary)]" />
                  <h3 className="text-base font-medium tracking-[0.06em] text-white xl:text-lg">
                    {hasMultiEdition
                      ? lang === 'zh'
                        ? '当届获奖'
                        : 'Edition Wins'
                      : lang === 'zh'
                        ? '获奖'
                        : 'Won'}
                  </h3>
                  <span className="text-3xl font-extralight leading-none tabular-nums text-[var(--award-accent-bright)] xl:text-[34px]">
                    {String(wins.length).padStart(2, '0')}
                  </span>
                </div>
                <span className="text-[11px] uppercase tracking-[0.2em] text-[var(--award-accent-muted)] tabular-nums xl:text-xs">
                  {formatCeremonyOrdinal(dossier.ceremonyNumber).toUpperCase()} · {dossier.ceremonyYear}
                </span>
              </div>

              <div
                className={`grid grid-cols-1 gap-x-8 ${
                  wins.length <= 2 ? 'sm:grid-cols-2' : 'sm:grid-cols-2 lg:grid-cols-3'
                }`}
              >
                {wins.map((nom) => (
                  <div
                    key={nom.id}
                    className="flex items-start gap-3 border-b border-[var(--award-accent-hairline)] py-3.5"
                  >
                    <span
                      aria-hidden="true"
                      className="mt-1 h-8 w-[1.5px] shrink-0 rounded-full bg-[var(--award-accent-bright)] shadow-[0_0_8px_var(--award-accent-shadow)]"
                    />
                    <div className="min-w-0">
                      <div className="text-base font-medium tracking-tight text-white xl:text-[17px]">
                        {lang === 'zh' ? nom.categoryNameZh : nom.categoryNameEn}
                      </div>
                      <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-zinc-400 xl:text-[13px]">
                        {nom.recipientName && (
                          <span className="text-zinc-200">
                            {nom.personId ? (
                              <Link
                                to={`/people/${nom.personId}`}
                                onClick={onClose}
                                className="transition hover:text-[var(--award-accent-bright)]"
                              >
                                {nom.recipientName}
                              </Link>
                            ) : (
                              nom.recipientName
                            )}
                          </span>
                        )}
                        {nom.seasonNumber != null && (
                          <span className="rounded bg-white/[0.06] px-1.5 py-0.5 text-[10px] tabular-nums text-zinc-300">
                            S{nom.seasonNumber}
                          </span>
                        )}
                        {nom.characterOrNote && (
                          <span className="truncate text-zinc-400">“{nom.characterOrNote}”</span>
                        )}
                        {lang === 'zh' && nom.categoryNameEn && !nom.characterOrNote && (
                          <span className="text-zinc-500">{nom.categoryNameEn}</span>
                        )}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {snubs.length > 0 && (
            <div>
              <div className="mb-3 flex items-baseline justify-between gap-3">
                <div className="flex items-baseline gap-2.5">
                  <h3 className="text-base font-medium tracking-[0.06em] text-zinc-300 xl:text-lg">
                    {hasMultiEdition
                      ? lang === 'zh'
                        ? '当届提名'
                        : 'Edition Noms'
                      : lang === 'zh'
                        ? '提名'
                        : 'Nominated'}
                  </h3>
                  <span className="text-3xl font-extralight leading-none tabular-nums text-zinc-400 xl:text-[34px]">
                    {String(snubs.length).padStart(2, '0')}
                  </span>
                </div>
                <span className="text-[11px] uppercase tracking-[0.2em] text-zinc-500 xl:text-xs">
                  NOMINATIONS
                </span>
              </div>

              <div
                className={`grid grid-cols-1 gap-x-8 ${
                  snubs.length <= 2 ? 'sm:grid-cols-2' : 'sm:grid-cols-2 lg:grid-cols-3'
                }`}
              >
                {snubs.map((nom) => (
                  <div
                    key={nom.id}
                    className="flex items-baseline justify-between gap-3 border-b border-white/[0.06] py-3"
                  >
                    <span className="min-w-0 truncate text-sm text-zinc-200 xl:text-[15px]">
                      {lang === 'zh' ? nom.categoryNameZh : nom.categoryNameEn}
                    </span>
                    {nom.recipientName && (
                      <span className="shrink-0 text-right text-xs text-zinc-400 xl:text-[13px]">
                        {nom.personId ? (
                          <Link
                            to={`/people/${nom.personId}`}
                            onClick={onClose}
                            className="transition hover:text-zinc-200"
                          >
                            {nom.recipientName}
                          </Link>
                        ) : (
                          nom.recipientName
                        )}
                      </span>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Chapter 3 · Balanced Data Insights & Trajectory (No tall stacked trailers!) */}
        {(() => {
          const hasTrajectory = showSeriesArc || personArcs.length > 0;
          if (hasTrajectory) {
            return (
              <div className="grid grid-cols-1 gap-8 border-t border-white/[0.08] pt-8 lg:grid-cols-12 lg:items-start lg:gap-10">
                <div className="lg:col-span-5">
                  <PrecisionFocusScale ratings={film.ratings} lang={lang} variant="card" />
                </div>
                <div className="lg:col-span-7">
                  {showSeriesArc ? (
                    <SeriesDynastyArcChart
                      seriesArc={dossier.seriesArc!}
                      cumulativeTotals={dossier.cumulativeTotals}
                      activeYear={dossier.ceremonyYear}
                      lang={lang}
                      onJumpToYear={(yr) => onJumpToFilm(yr, film.tmdbId, film.titleOriginal || film.titleZh, film.mediaType)}
                    />
                  ) : (
                    <div>
                      <div className="mb-3 text-xs font-medium uppercase tracking-[0.16em] text-zinc-300 xl:text-[13px]">
                        {lang === 'zh' ? `主创历届${awardMeta.nameZh}记录` : `Creator ${awardMeta.nameEn} History`}
                      </div>
                      <PersonAwardArcChart
                        arcs={personArcs}
                        activeYear={dossier.ceremonyYear}
                        lang={lang}
                        variant="editorial"
                        maxItems={2}
                        onJumpToCeremonyFilm={onJumpToFilm}
                      />
                    </div>
                  )}
                </div>
              </div>
            );
          }
          return (
            <div className="border-t border-white/[0.08] pt-7">
              <PrecisionFocusScale ratings={film.ratings} lang={lang} variant="editorial" />
            </div>
          );
        })()}

        {/* Chapter 4 · Full-Width Horizontal Trailers & Clips Screening Row */}
        {stills.videos.length > 0 && film.mediaId != null && (
          <div className="border-t border-white/[0.08] pt-8">
            <div className="mb-4 flex items-center justify-between">
              <span className="text-xs font-medium uppercase tracking-[0.16em] text-zinc-300 xl:text-[13px]">
                {lang === 'zh' ? '预告与片段' : 'Trailers & Clips'}
              </span>
              <span className="text-xs tabular-nums text-zinc-500">
                {stills.videos.slice(0, 3).length}
              </span>
            </div>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {stills.videos.slice(0, 3).map((v) => (
                <button
                  key={v.id}
                  type="button"
                  onClick={() =>
                    openTrailer(
                      {
                        id: film.mediaId!,
                        tmdbId: film.tmdbId!,
                        mediaType: film.mediaType,
                        imdbId: film.imdbId,
                        titleZh: film.titleZh,
                        titleOriginal: film.titleOriginal,
                        releaseYear: film.releaseYear,
                        releaseDate: null,
                        runtimeMinutes: film.runtimeMinutes,
                        certification: null,
                        originCountry: film.originCountry,
                        episodeStatus: null,
                        genres: [],
                        providers: [],
                        taglineZh: null,
                        taglineOriginal: null,
                        overviewZh: null,
                        overviewOriginal: null,
                        overviewZhRefined: null,
                        vibeTags: [],
                        ratings: film.ratings ?? { tmdb: null, imdb: null, rt: null, mc: null, douban: null },
                        voteCount: 0,
                        popularity: 0,
                        backdropUrl: film.backdropUrl,
                        posterUrl: film.posterUrl,
                        blurhash: film.blurhash,
                        dominantColor: film.dominantColor,
                        primaryTrailerKey: v.youtubeKey,
                        sourceTag: null,
                        userState: film.userState,
                      },
                      v.youtubeKey,
                      v.title,
                      v.videoType ?? undefined
                    )
                  }
                  className="group relative flex aspect-video w-full items-end overflow-hidden rounded-xl border border-white/10 bg-zinc-900 text-left"
                >
                  {failedYtKeys.has(v.youtubeKey) ? (
                    film.backdropUrl ? (
                      <CinemaImage
                        src={resolveMediaUrl(film.backdropUrl, 680)}
                        alt={v.title}
                        blurhash={film.blurhash}
                        dominantColor={film.dominantColor}
                        className="absolute inset-0 h-full w-full"
                        imgClassName="cinema-img-motion object-cover opacity-85 group-hover:scale-105"
                      />
                    ) : null
                  ) : (
                    <img
                      src={`/media/yt/${v.youtubeKey}.webp`}
                      alt={v.title}
                      loading="lazy"
                      onError={() =>
                        setFailedYtKeys((prev) => {
                          if (prev.has(v.youtubeKey)) return prev;
                          const next = new Set(prev);
                          next.add(v.youtubeKey);
                          return next;
                        })
                      }
                      className="cinema-img-motion absolute inset-0 h-full w-full object-cover opacity-100 group-hover:scale-105"
                    />
                  )}
                  <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/88 via-black/15 to-transparent" />
                  <span className="absolute left-1/2 top-1/2 flex h-11 w-11 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full bg-white/95 text-black shadow-xl transition group-hover:scale-110">
                    <Play className="ml-0.5 h-4 w-4 fill-current" />
                  </span>
                  <div className="relative z-10 w-full p-3.5">
                    <div className="truncate text-[13px] font-medium text-white">{v.title}</div>
                    {v.videoType && (
                      <div className="text-[11px] uppercase tracking-[0.1em] text-zinc-300/85">
                        {v.videoType}
                      </div>
                    )}
                  </div>
                </button>
              ))}
            </div>
          </div>
        )}

        {/* Subtle not-in-library notice when mediaId is null */}
        {film.mediaId == null && (
          <div className="border-t border-white/[0.08] pt-5 text-xs leading-relaxed text-zinc-400">
            {lang === 'zh'
              ? `该作品暂未收录进本地片库，此处展示${awardMeta.nameZh}典藏档案数据。`
              : `This title is not yet in your local library; showing ${awardMeta.nameEn} archive record.`}
          </div>
        )}
      </div>
    </div>
  );
}

/**
 * Film-exclusive Oscars Dossier Drawer (ref 04):
 * - PC: Portal right slide-over 82vw (max 1120px) with DRAWER_SPRING
 * - Mobile (< md): vaul Drawer.Root bottom sheet (92dvh, z-[60] covering bottom 4-Tab bar)
 */
export const OscarFilmDossierDrawer = memo(function OscarFilmDossierDrawer({
  awardBody = 'oscars',
  mediaType,
  tmdbId,
  filmTitle,
  ceremonyYear,
  onClose,
  onJumpToFilm,
  onJumpToCrossAward,
}: OscarFilmDossierDrawerProps) {
  const { lang, trailerItem } = useApp();
  const isMobile = useIsMobile();
  const awardMeta = getAwardBodyMeta(awardBody);
  const hasTmdb = tmdbId !== null && tmdbId > 0;
  const cleanTitle = (filmTitle ?? '').trim();
  const open = hasTmdb || cleanTitle.length > 0;

  const { user, userScope } = useApp();
  const dossierQuery = useQuery({
    queryKey: [
      'awards',
      'film',
      userScope,
      awardBody,
      mediaType ?? 'default',
      hasTmdb ? tmdbId : `title:${cleanTitle.toLowerCase()}`,
      ceremonyYear ?? 'latest',
    ],
    queryFn: () =>
      hasTmdb
        ? api.getAwardFilmDossier(tmdbId!, ceremonyYear, awardBody, mediaType)
        : api.getAwardFilmDossierByTitle(cleanTitle, ceremonyYear, awardBody, mediaType),
    enabled: open,
    staleTime: 60_000,
    placeholderData: (prev) => (open && prev && prev.awardBody === awardBody ? prev : undefined),
  });

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (trailerItem) return;
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose, trailerItem]);

  const innerContent = dossierQuery.isLoading ? (
    <div className="flex min-h-[380px] items-center justify-center">
      <CinemaLoader />
    </div>
  ) : dossierQuery.isError || !dossierQuery.data ? (
    <div className="flex min-h-[320px] flex-col items-center justify-center gap-3 p-8 text-center text-sm text-zinc-400">
      <p>{lang === 'zh' ? `未能加载该作品的${awardMeta.nameZh}档案` : `Unable to load ${awardMeta.nameEn} dossier`}</p>
      <button
        type="button"
        onClick={onClose}
        className="rounded-full bg-white px-4 py-1.5 text-xs font-semibold text-black"
      >
        {lang === 'zh' ? '关闭' : 'Close'}
      </button>
    </div>
  ) : (
    <DossierBody
      dossier={dossierQuery.data}
      lang={lang}
      onClose={onClose}
      onJumpToFilm={onJumpToFilm}
      onJumpToCrossAward={onJumpToCrossAward}
    />
  );

  // Mobile (< md): vaul bottom sheet covering 4-Tab nav (z-[90]/z-[91], borderless rounded-t-3xl)
  // Never toggle `modal` while open (causes Radix Dialog hook-count crash #300); guard outside/Escape events instead.
  if (isMobile) {
    return (
      <Drawer.Root
        open={open}
        dismissible={!trailerItem}
        onOpenChange={(next) => {
          if (!next && !trailerItem) onClose();
        }}
      >
        <Drawer.Portal>
          <Drawer.Overlay className="fixed inset-0 z-[90] bg-black/78 backdrop-blur-sm" />
          <Drawer.Content
            data-award-theme={awardBody}
            aria-label={lang === 'zh' ? `${awardMeta.nameZh}档案` : `${awardMeta.nameEn} Dossier`}
            onPointerDownOutside={(e) => {
              if (trailerItem) e.preventDefault();
            }}
            onInteractOutside={(e) => {
              if (trailerItem) e.preventDefault();
            }}
            onFocusOutside={(e) => {
              if (trailerItem) e.preventDefault();
            }}
            onEscapeKeyDown={(e) => {
              if (trailerItem) e.preventDefault();
            }}
            className="awards-typography fixed inset-x-0 bottom-0 z-[91] flex max-h-[92dvh] flex-col isolate overflow-hidden rounded-t-3xl bg-[#0E1015] shadow-[0_-18px_52px_rgba(0,0,0,0.86)] outline-none [transform:translateZ(0)]"
          >
            <div className="pointer-events-none absolute inset-x-0 top-2.5 z-30 flex justify-center">
              <div className="h-1 w-10 rounded-full bg-white/35 shadow-sm" />
            </div>
            <Drawer.Title className="sr-only">
              {lang === 'zh' ? `${awardMeta.nameZh}档案` : `${awardMeta.nameEn} Dossier`}
            </Drawer.Title>
            <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
              {innerContent}
            </div>
          </Drawer.Content>
        </Drawer.Portal>
      </Drawer.Root>
    );
  }

  // PC (>= md): Portal right slide-over 90vw (max 1440px)
  if (typeof document === 'undefined') return null;

  return createPortal(
    <AnimatePresence>
      {open && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.2 }}
          className="fixed inset-0 z-[110] flex justify-end bg-black/72 backdrop-blur-sm"
          onClick={onClose}
        >
          <motion.aside
            data-award-theme={awardBody}
            role="dialog"
            aria-modal="true"
            aria-label={lang === 'zh' ? `${awardMeta.nameZh}档案` : `${awardMeta.nameEn} Dossier`}
            initial={{ x: '100%' }}
            animate={{ x: 0 }}
            exit={{ x: '100%' }}
            transition={DRAWER_SPRING}
            onClick={(e) => e.stopPropagation()}
            className="awards-typography relative h-full w-[90vw] max-w-[1440px] overflow-y-auto border-l border-white/10 bg-[var(--bg-drawer)] shadow-[-24px_0_80px_rgba(0,0,0,0.85)] backdrop-blur-2xl"
          >
            {innerContent}
          </motion.aside>
        </motion.div>
      )}
    </AnimatePresence>,
    document.body
  );
});

export { OscarFilmDossierDrawer as AwardDossierDrawer };
