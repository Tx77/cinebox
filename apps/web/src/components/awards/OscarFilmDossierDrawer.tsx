import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { AnimatePresence, motion } from 'motion/react';
import { Drawer } from 'vaul';
import { ArrowUpRight, Play, X } from 'lucide-react';
import { formatCeremonyOrdinal, type AwardFilmDossier } from '@cinebox/shared';
import { api, resolveMediaUrl } from '../../lib/api';
import { useApp } from '../../context/AppContext';
import { DRAWER_SPRING } from '../../lib/motion';
import { CinemaImage } from '../CinemaImage';
import { CinemaLoader } from '../CinemaLoader';
import { ApertureDial } from './ApertureDial';
import { PrecisionFocusScale } from './FocusScaleAndMatrix';
import { OscarLaurelIcon } from './OscarLaurelIcon';
import { PersonAwardArcChart } from './PersonAwardArcChart';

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
  tmdbId: number | null;
  ceremonyYear?: number;
  onClose: () => void;
  onJumpToFilm: (year: number, tmdbId: number | null) => void;
}

function DossierBody({
  dossier,
  lang,
  onClose,
  onJumpToFilm,
}: {
  dossier: AwardFilmDossier;
  lang: 'zh' | 'en';
  onClose: () => void;
  onJumpToFilm: (year: number, tmdbId: number | null) => void;
}) {
  const { openTrailer } = useApp();
  const { film, nominations, personArcs, stills } = dossier;
  const displayTitle = lang === 'zh' ? film.titleZh || film.titleOriginal : film.titleOriginal;
  const subtitle =
    lang === 'zh' && film.titleZh && film.titleOriginal !== film.titleZh ? film.titleOriginal : null;
  const wins = nominations.filter((n) => n.isWinner);
  const snubs = nominations.filter((n) => !n.isWinner);

  return (
    <div className="flex flex-col pb-10">
      {/* Hero Banner */}
      <div className="relative h-56 w-full shrink-0 overflow-hidden sm:h-72 lg:h-[380px]">
        {stills.backdropUrl || film.posterUrl ? (
          <div className="absolute -inset-px">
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
              'linear-gradient(to top, #0E1015 0%, rgba(14,16,21,0.72) 28%, rgba(14,16,21,0.18) 65%, rgba(14,16,21,0.34) 100%)',
          }}
        />
        <div className="pointer-events-none absolute inset-0 bg-gradient-to-r from-[#0E1015]/84 via-[#0E1015]/28 to-transparent" />

        {/* Top actions */}
        <div className="absolute inset-x-4 top-4 z-10 flex items-center justify-between gap-2 sm:inset-x-8 sm:top-5 lg:inset-x-12 lg:top-6">
          <button
            type="button"
            onClick={() => onJumpToFilm(dossier.ceremonyYear, null)}
            className="inline-flex items-center gap-1.5 rounded-full border border-[var(--oscar-gold-border)] bg-black/48 px-3.5 py-1.5 text-xs xl:text-[13px] font-medium tabular-nums text-[var(--oscar-gold-bright)] backdrop-blur-md transition hover:bg-[var(--oscar-gold-glow)]"
          >
            <OscarLaurelIcon size={14} className="text-[var(--oscar-gold-primary)]" />
            {formatCeremonyOrdinal(dossier.ceremonyNumber)} · {dossier.ceremonyYear}
          </button>

          <div className="flex items-center gap-2">
            {/* Only show library exit when this title exists in Cinebox media_items */}
            {film.mediaId != null && (
              <Link
                to={`/media/${film.mediaId}`}
                onClick={onClose}
                className="inline-flex items-center gap-1.5 rounded-full border border-white/15 bg-black/48 px-3.5 py-1.5 text-xs xl:text-[13px] font-medium text-white backdrop-blur-md transition hover:border-[var(--oscar-gold-border)] hover:text-[var(--oscar-gold-bright)]"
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
              {film.directorName && <span>{lang === 'zh' ? `导演：${film.directorName}` : `Dir. ${film.directorName}`}</span>}
              {film.releaseYear && (
                <>
                  <span className="text-zinc-600">·</span>
                  <span>{film.releaseYear}</span>
                </>
              )}
              {film.runtimeMinutes && (
                <>
                  <span className="text-zinc-600">·</span>
                  <span>{film.runtimeMinutes} min</span>
                </>
              )}
              {film.studios.length > 0 && (
                <>
                  <span className="text-zinc-600">·</span>
                  <span className="text-zinc-400">{film.studios[0]}</span>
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

      {/* Main Content Grid (Editorial Festival Annual Layout) */}
      <div className="grid grid-cols-1 gap-8 px-5 pt-6 sm:px-8 md:grid-cols-12 lg:gap-12 lg:px-12 lg:pt-9">
        {/* Left Primary Column */}
        <div className="space-y-8 md:col-span-7">
          {/* Mobile dial row */}
          <div className="flex items-center justify-between border-y border-white/[0.08] py-4 sm:hidden">
            <div>
              <div className="text-xs uppercase tracking-[0.18em] text-[var(--oscar-gold-muted)]">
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

          {/* Editorial Citation (only shown when real citation exists in DB — zero placeholder copy) */}
          {film.citationZh && (
            <blockquote className="border-l-2 border-[var(--oscar-gold-primary)]/70 pl-5 py-1">
              <div className="mb-1.5 text-xs font-medium uppercase tracking-[0.2em] text-[var(--oscar-gold-primary)]">
                {lang === 'zh' ? '授奖词' : 'CITATION'}
              </div>
              <p className="text-base xl:text-[17px] leading-relaxed text-zinc-100">“{film.citationZh}”</p>
            </blockquote>
          )}

          {/* Won & Nominated — Borderless Editorial Festival Annual Typography */}
          <div>
            {wins.length > 0 && (
              <div>
                <div className="mb-4 flex items-baseline justify-between gap-3">
                  <div className="flex items-baseline gap-2.5">
                    <OscarLaurelIcon size={16} className="self-center text-[var(--oscar-gold-primary)]" />
                    <h3 className="text-base xl:text-lg font-medium tracking-[0.06em] text-white">
                      {lang === 'zh' ? '获奖' : 'Won'}
                    </h3>
                    <span className="text-3xl xl:text-[34px] font-extralight leading-none tabular-nums text-[var(--oscar-gold-bright)]">
                      {String(wins.length).padStart(2, '0')}
                    </span>
                  </div>
                  <span className="text-[11px] xl:text-xs uppercase tracking-[0.2em] text-[var(--oscar-gold-muted)]">
                    ACADEMY AWARD WINS
                  </span>
                </div>

                <div className="grid grid-cols-1 gap-x-8 sm:grid-cols-2">
                  {wins.map((nom) => (
                    <div
                      key={nom.id}
                      className="flex items-start gap-3 border-b border-[rgba(212,180,117,0.18)] py-3.5"
                    >
                      <span
                        aria-hidden="true"
                        className="mt-1 h-8 w-[1.5px] shrink-0 rounded-full bg-[var(--oscar-gold-bright)] shadow-[0_0_8px_rgba(232,207,156,0.45)]"
                      />
                      <div className="min-w-0">
                        <div className="text-base xl:text-[17px] font-medium tracking-tight text-white">
                          {lang === 'zh' ? nom.categoryNameZh : nom.categoryNameEn}
                        </div>
                        <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs xl:text-[13px] text-zinc-400">
                          {nom.recipientName && (
                            <span className="text-zinc-300">
                              {nom.personId ? (
                                <Link
                                  to={`/people/${nom.personId}`}
                                  onClick={onClose}
                                  className="transition hover:text-[var(--oscar-gold-bright)]"
                                >
                                  {nom.recipientName}
                                </Link>
                              ) : (
                                nom.recipientName
                              )}
                            </span>
                          )}
                          {lang === 'zh' && nom.categoryNameEn && (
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
              <div className={wins.length > 0 ? 'mt-8' : ''}>
                <div className="mb-3 flex items-baseline justify-between gap-3">
                  <div className="flex items-baseline gap-2.5">
                    <h3 className="text-base xl:text-lg font-medium tracking-[0.06em] text-zinc-300">
                      {lang === 'zh' ? '提名' : 'Nominated'}
                    </h3>
                    <span className="text-3xl xl:text-[34px] font-extralight leading-none tabular-nums text-zinc-400">
                      {String(snubs.length).padStart(2, '0')}
                    </span>
                  </div>
                  <span className="text-[11px] xl:text-xs uppercase tracking-[0.2em] text-zinc-500">
                    NOMINATIONS
                  </span>
                </div>

                <div className="grid grid-cols-1 gap-x-8 sm:grid-cols-2">
                  {snubs.map((nom) => (
                    <div
                      key={nom.id}
                      className="flex items-baseline justify-between gap-3 border-b border-white/[0.06] py-3"
                    >
                      <span className="min-w-0 truncate text-sm xl:text-[15px] text-zinc-200">
                        {lang === 'zh' ? nom.categoryNameZh : nom.categoryNameEn}
                      </span>
                      {nom.recipientName && (
                        <span className="shrink-0 text-right text-xs xl:text-[13px] text-zinc-400">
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

          {/* Critics vs Audience single-axis precision scale (editorial hairline variant) */}
          <PrecisionFocusScale ratings={film.ratings} lang={lang} variant="editorial" />
        </div>

        {/* Right Secondary Column: Career Arcs + Videos */}
        <div className="space-y-8 md:col-span-5">
          {/* Other ceremony years if multi-year nominations */}
          {dossier.otherYears.length > 0 && (
            <div className="flex flex-wrap gap-2">
              {dossier.otherYears.map((oy) => (
                <button
                  key={oy.ceremonyYear}
                  type="button"
                  onClick={() => onJumpToFilm(oy.ceremonyYear, film.tmdbId)}
                  className="rounded-full border border-white/10 bg-white/[0.03] px-3 py-1 text-[11px] tabular-nums text-zinc-300 transition hover:border-[var(--oscar-gold-border)] hover:text-[var(--oscar-gold-bright)]"
                >
                  {formatCeremonyOrdinal(oy.ceremonyNumber)} · {oy.ceremonyYear} ({oy.winsCount}W/{oy.nominationsCount}N)
                </button>
              ))}
            </div>
          )}

          {/* 30-Year Career Arcs (editorial divider variant) */}
          {personArcs.length > 0 && (
            <div>
              <div className="mb-3 text-xs xl:text-[13px] font-medium uppercase tracking-[0.16em] text-zinc-300">
                {lang === 'zh' ? '主创 30 年冲奥轨迹' : '30-Year Oscar Trajectory'}
              </div>
              <PersonAwardArcChart
                arcs={personArcs}
                activeYear={dossier.ceremonyYear}
                lang={lang}
                variant="editorial"
                onJumpToCeremonyFilm={onJumpToFilm}
              />
            </div>
          )}

          {/* Official Trailers / Clips (only real videos from DB — NEVER fake durations!) */}
          {stills.videos.length > 0 && film.mediaId != null && (
            <div className="border-t border-white/[0.08] pt-6">
              <div className="mb-3.5 flex items-center justify-between">
                <span className="text-xs xl:text-[13px] font-medium uppercase tracking-[0.16em] text-zinc-300">
                  {lang === 'zh' ? '预告与高光片段' : 'Trailers & Clips'}
                </span>
                <span className="text-xs tabular-nums text-zinc-500">
                  {stills.videos.length}
                </span>
              </div>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 md:grid-cols-1">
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
                    <CinemaImage
                      src={`/media/yt/${v.youtubeKey}.webp`}
                      alt={v.title}
                      className="absolute inset-0 h-full w-full"
                      imgClassName="cinema-img-motion object-cover opacity-100 group-hover:scale-105"
                    />
                    <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/88 via-black/15 to-transparent" />
                    <span className="absolute left-1/2 top-1/2 flex h-10 w-10 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full bg-white/95 text-black shadow-xl transition group-hover:scale-110">
                      <Play className="ml-0.5 h-4 w-4 fill-current" />
                    </span>
                    <div className="relative z-10 w-full p-3">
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
                ? '该片暂未收录进本地片库，此处展示奥斯卡典藏档案数据。'
                : 'This title is not yet in your local library; showing Oscars archive record.'}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

/**
 * Film-exclusive Oscars Dossier Drawer (ref 04):
 * - PC: Portal right slide-over 82vw (max 1120px) with DRAWER_SPRING
 * - Mobile (< md): vaul Drawer.Root bottom sheet (92dvh, z-[60] covering bottom 4-Tab bar)
 */
export function OscarFilmDossierDrawer({
  tmdbId,
  ceremonyYear,
  onClose,
  onJumpToFilm,
}: OscarFilmDossierDrawerProps) {
  const { lang } = useApp();
  const isMobile = useIsMobile();
  const open = tmdbId !== null && tmdbId > 0;

  const dossierQuery = useQuery({
    queryKey: ['awards', 'film', tmdbId, ceremonyYear ?? 'latest'],
    queryFn: () => api.getAwardFilmDossier(tmdbId!, ceremonyYear),
    enabled: open,
    staleTime: 60_000,
  });

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  const innerContent = dossierQuery.isLoading ? (
    <div className="flex min-h-[380px] items-center justify-center">
      <CinemaLoader />
    </div>
  ) : dossierQuery.isError || !dossierQuery.data ? (
    <div className="flex min-h-[320px] flex-col items-center justify-center gap-3 p-8 text-center text-sm text-zinc-400">
      <p>{lang === 'zh' ? '未能加载该影片的奥斯卡档案' : 'Unable to load Oscars dossier'}</p>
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
    />
  );

  // Mobile (< md): vaul bottom sheet covering 4-Tab nav (z-[60])
  if (isMobile) {
    return (
      <Drawer.Root open={open} onOpenChange={(next) => { if (!next) onClose(); }}>
        <Drawer.Portal>
          <Drawer.Overlay className="fixed inset-0 z-[59] bg-black/75 backdrop-blur-sm" />
          <Drawer.Content
            aria-label={lang === 'zh' ? '奥斯卡影片档案' : 'Oscar Film Dossier'}
            className="awards-typography fixed inset-x-0 bottom-0 z-[60] flex max-h-[92dvh] flex-col overflow-hidden rounded-t-3xl border-t border-white/12 bg-[#0E1015] outline-none"
          >
            <div className="flex shrink-0 justify-center pt-2.5 pb-1">
              <div className="h-1 w-10 rounded-full bg-white/25" />
            </div>
            <Drawer.Title className="sr-only">
              {lang === 'zh' ? '奥斯卡影片档案' : 'Oscar Film Dossier'}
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
            role="dialog"
            aria-modal="true"
            aria-label={lang === 'zh' ? '奥斯卡影片档案' : 'Oscar Film Dossier'}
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
}
