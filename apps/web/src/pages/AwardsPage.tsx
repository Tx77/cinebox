import { useCallback, useEffect, useMemo, useState, useTransition } from 'react';
import { useSearchParams } from 'react-router-dom';
import '@fontsource/outfit/200.css';
import '@fontsource/outfit/300.css';
import '@fontsource/outfit/400.css';
import '@fontsource/outfit/500.css';
import '@fontsource/outfit/600.css';
import '@fontsource/noto-sans-sc/400.css';
import '@fontsource/noto-sans-sc/500.css';
import '@fontsource/noto-sans-sc/700.css';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { AnimatePresence, motion } from 'motion/react';
import { ArrowRight, Check, Play, Sparkles, WifiOff, RefreshCw } from 'lucide-react';
import {
  AWARD_CURATED_TAGS,
  formatCeremonyOrdinal,
  getAwardBodyMeta,
  getAwardChronicleCategories,
  parseAwardBody,
  type AwardBody,
  type AwardCuratedTagKey,
  type AwardFilmQueueItem,
  type AwardHonorCard,
  type EmmyTrackKey,
  type GlobeTrackKey,
  type MediaType,
} from '@cinebox/shared';
import { api, resolveMediaUrl } from '../lib/api';
import { useApp } from '../context/AppContext';
import { useDelayedSpotlight } from '../hooks/useDelayedSpotlight';
import { CINEMA_EASE, TAB_SPRING } from '../lib/motion';
import { CinemaImage } from '../components/CinemaImage';
import { CinemaLoader } from '../components/CinemaLoader';
import { AwardBodyIcon } from '../components/awards/AwardBodyIcon';
import { OpticalYearRail } from '../components/awards/OpticalYearRail';
import { OscarFilmDossierDrawer } from '../components/awards/OscarFilmDossierDrawer';
import { WinningFilmsShowcase } from '../components/awards/WinningFilmsShowcase';
import { EmmyTriptychHero } from '../components/awards/EmmyTriptychHero';
import { EmmyTrackWorkbench } from '../components/awards/EmmyTrackWorkbench';
import { GlobeDualHero } from '../components/awards/GlobeDualHero';
import { GlobeGalaWorkbench } from '../components/awards/GlobeGalaWorkbench';

const DECADE_OPTIONS: { key: string | null; labelZh: string; labelEn: string }[] = [
  { key: null, labelZh: '全部年代', labelEn: 'All Eras' },
  { key: '2020s', labelZh: '2020s', labelEn: '2020s' },
  { key: '2010s', labelZh: '2010s', labelEn: '2010s' },
  { key: '2000s', labelZh: '2000s', labelEn: '2000s' },
  { key: '1990s', labelZh: '1990s', labelEn: '1990s' },
];

function getInitials(name: string | null | undefined): string {
  const s = (name || '').trim();
  if (!s) return '?';
  if (/[\u4e00-\u9fa5]/.test(s)) return s.slice(0, 1);
  return s
    .split(/\s+/)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() || '')
    .join('');
}

function filmKeyOf(tmdbId: number | null, titleOriginal: string): string {
  return tmdbId ? `t:${tmdbId}` : `n:${titleOriginal.toLowerCase()}`;
}

export function AwardsPage() {
  const { lang, openTrailer, searchOpen, settingsOpen, trailerItem } = useApp();
  const qc = useQueryClient();
  const [searchParams, setSearchParams] = useSearchParams();
  const [, startTransition] = useTransition();

  const rawBody = searchParams.get('body');
  const awardBody = parseAwardBody(rawBody);
  const isEmmy = awardBody === 'emmys';
  const isGlobe = awardBody === 'golden_globes';
  const awardMeta = getAwardBodyMeta(awardBody);
  const chronicleCategories = getAwardChronicleCategories(awardBody);

  const viewMode: 'stage' | 'chronicle' =
    searchParams.get('view') === 'chronicle' ? 'chronicle' : 'stage';
  const urlYear = searchParams.get('year') ? Number(searchParams.get('year')) : null;
  const rawFilmParam = searchParams.get('film') || searchParams.get('title');
  const urlFilm = rawFilmParam ? Number(rawFilmParam) : null;
  const urlFilmTitle = searchParams.get('filmTitle') || null;
  const rawMediaTypeParam = searchParams.get('mediaType');
  const urlMediaType: MediaType | undefined =
    rawMediaTypeParam === 'movie' || rawMediaTypeParam === 'tv'
      ? rawMediaTypeParam
      : isEmmy
        ? 'tv'
        : isGlobe
          ? undefined
          : 'movie';
  const rawMediumParam = searchParams.get('medium');
  const activeGlobeMedium: MediaType = rawMediumParam === 'tv' ? 'tv' : 'movie';
  const urlCategory = searchParams.get('category') || 'all';
  const urlDecade = searchParams.get('decade') || null;
  const rawTrackParam = searchParams.get('track');
  const activeHeroTrack: EmmyTrackKey =
    rawTrackParam === 'comedy' || rawTrackParam === 'limited' ? rawTrackParam : 'drama';
  const activeGlobeTrack: GlobeTrackKey =
    rawTrackParam === 'film_drama' ||
    rawTrackParam === 'film_comedy' ||
    rawTrackParam === 'tv_drama' ||
    rawTrackParam === 'tv_comedy' ||
    rawTrackParam === 'tv_limited'
      ? rawTrackParam
      : activeGlobeMedium === 'tv'
        ? 'tv_drama'
        : 'film_drama';
  const rawTag = searchParams.get('tag');
  const urlTag: AwardCuratedTagKey | null =
    rawTag === 'sweep' || rawTag === 'biggest_snub' || rawTag === 'indie_miracle' || rawTag === 'non_english'
      ? rawTag
      : null;

  const [selectedFilmKey, setSelectedFilmKey] = useState<string | null>(null);
  const {
    spotlight: spotlightTmdbId,
    onHover: handleHoverFilm,
    clearSpotlight,
  } = useDelayedSpotlight<number>(500, 80);

  const ceremoniesQuery = useQuery({
    queryKey: ['awards', 'ceremonies', awardBody],
    queryFn: () => api.getAwardCeremonies(awardBody),
    staleTime: 5 * 60_000,
  });

  const ceremonies = ceremoniesQuery.data?.ceremonies ?? [];
  const defaultYear = ceremonies[0]?.ceremonyYear ?? 2026;
  const activeYear =
    urlYear && ceremonies.some((c) => c.ceremonyYear === urlYear) ? urlYear : defaultYear;

  const ceremonyQuery = useQuery({
    queryKey: ['awards', 'ceremony', awardBody, activeYear],
    queryFn: () => api.getAwardCeremony(activeYear, awardBody),
    enabled: ceremonies.length > 0 && viewMode === 'stage',
    staleTime: 5 * 60_000,
    placeholderData: (prev) => (prev?.ceremony.awardBody === awardBody ? prev : undefined),
  });

  const chronicleQuery = useQuery({
    queryKey: ['awards', 'chronicle', awardBody, urlCategory, urlDecade ?? 'all', urlTag ?? 'all'],
    queryFn: () =>
      api.getAwardChronicle({
        body: awardBody,
        category: urlCategory,
        decade: urlDecade,
        tag: urlTag,
      }),
    enabled: viewMode === 'chronicle',
    staleTime: 2 * 60_000,
  });

  const detail = ceremonyQuery.data;
  const winningFilms = detail?.winningFilms ?? [];

  // Default selected film when ceremony changes (Oscars showcase only)
  useEffect(() => {
    if (isEmmy || isGlobe || winningFilms.length === 0) return;
    const exists =
      selectedFilmKey &&
      winningFilms.some((f) => filmKeyOf(f.tmdbId, f.titleOriginal) === selectedFilmKey);
    if (!exists) {
      const bp = winningFilms.find((f) => f.isBestPictureWinner) ?? winningFilms[0];
      setSelectedFilmKey(filmKeyOf(bp.tmdbId, bp.titleOriginal));
    }
  }, [isEmmy, isGlobe, activeYear, winningFilms, selectedFilmKey]);

  const activeFilm: AwardFilmQueueItem | null = useMemo(() => {
    if (winningFilms.length === 0) return null;
    if (selectedFilmKey) {
      const hit = winningFilms.find((f) => filmKeyOf(f.tmdbId, f.titleOriginal) === selectedFilmKey);
      if (hit) return hit;
    }
    return winningFilms.find((f) => f.isBestPictureWinner) ?? winningFilms[0];
  }, [winningFilms, selectedFilmKey]);

  const emmyTrackWinners = useMemo<Partial<Record<EmmyTrackKey, AwardFilmQueueItem>>>(() => {
    if (!isEmmy || !detail) return {};
    const out: Partial<Record<EmmyTrackKey, AwardFilmQueueItem>> = {};
    for (const tr of ['drama', 'comedy', 'limited'] as const) {
      out[tr] = detail.trackWinners?.[tr] ?? detail.winningFilms.find((f) => f.track === tr);
    }
    return out;
  }, [isEmmy, detail]);

  const globeTrackWinners = useMemo<Partial<Record<GlobeTrackKey, AwardFilmQueueItem>>>(() => {
    if (!isGlobe || !detail) return {};
    const out: Partial<Record<GlobeTrackKey, AwardFilmQueueItem>> = {};
    for (const tr of ['film_drama', 'film_comedy', 'tv_drama', 'tv_comedy', 'tv_limited'] as const) {
      out[tr] = detail.globeTrackWinners?.[tr] ?? detail.winningFilms.find((f) => f.track === tr);
    }
    return out;
  }, [isGlobe, detail]);

  const updateParams = useCallback(
    (patch: Record<string, string | number | null | undefined>, replace = false) => {
      setSearchParams(
        (prev) => {
          const next = new URLSearchParams(prev);
          for (const [k, v] of Object.entries(patch)) {
            if (v === null || v === undefined || v === '') next.delete(k);
            else next.set(k, String(v));
          }
          return next;
        },
        { replace }
      );
    },
    [setSearchParams]
  );

  const handleSelectYear = useCallback(
    (year: number) => {
      setSelectedFilmKey(null);
      clearSpotlight();
      startTransition(() => {
        updateParams({ view: 'stage', year, film: null, filmTitle: null });
      });
      window.scrollTo({ top: 0, behavior: 'smooth' });
    },
    [clearSpotlight, updateParams]
  );

  const handleHoverYear = useCallback(
    (year: number) => {
      void qc.prefetchQuery({
        queryKey: ['awards', 'ceremony', awardBody, year],
        queryFn: () => api.getAwardCeremony(year, awardBody),
        staleTime: 5 * 60_000,
      });
    },
    [qc, awardBody]
  );

  const handlePrefetchBody = useCallback(
    (targetBody: AwardBody) => {
      if (targetBody === awardBody) return;
      void qc
        .fetchQuery({
          queryKey: ['awards', 'ceremonies', targetBody],
          queryFn: () => api.getAwardCeremonies(targetBody),
          staleTime: 5 * 60_000,
        })
        .then((res) => {
          const latestYear = res.ceremonies[0]?.ceremonyYear;
          if (!latestYear) return;
          void qc.prefetchQuery({
            queryKey: ['awards', 'ceremony', targetBody, latestYear],
            queryFn: () => api.getAwardCeremony(latestYear, targetBody),
            staleTime: 5 * 60_000,
          });
        })
        .catch(() => {
          // Ignore silent prefetch failures
        });
    },
    [qc, awardBody]
  );

  const handlePrefetchView = useCallback(
    (targetView: 'stage' | 'chronicle') => {
      if (targetView === viewMode) return;
      if (targetView === 'chronicle') {
        void qc.prefetchQuery({
          queryKey: ['awards', 'chronicle', awardBody, urlCategory, urlDecade ?? 'all', urlTag ?? 'all'],
          queryFn: () =>
            api.getAwardChronicle({
              body: awardBody,
              category: urlCategory,
              decade: urlDecade,
              tag: urlTag,
            }),
          staleTime: 2 * 60_000,
        });
      }
    },
    [qc, viewMode, awardBody, urlCategory, urlDecade, urlTag]
  );

  const openDossier = useCallback(
    (tmdbId: number | null, year?: number, title?: string | null, mediaType?: MediaType) => {
      const explicitMt = mediaType ?? (isEmmy ? 'tv' : isGlobe ? undefined : 'movie');
      if (tmdbId && tmdbId > 0) {
        updateParams({
          film: tmdbId,
          filmTitle: null,
          year: year ?? activeYear,
          mediaType: explicitMt ?? null,
        });
        return;
      }
      const cleanTitle = (title ?? '').trim();
      if (!cleanTitle) return;
      updateParams({
        film: null,
        filmTitle: cleanTitle,
        year: year ?? activeYear,
        mediaType: explicitMt ?? null,
      });
    },
    [updateParams, activeYear, isEmmy, isGlobe]
  );

  const closeDossier = useCallback(() => {
    updateParams({ film: null, filmTitle: null, mediaType: null });
  }, [updateParams]);

  const handleJumpFromDossier = useCallback(
    (year: number, tmdbId: number | null, title?: string | null, mediaType?: MediaType) => {
      setSelectedFilmKey(null);
      if (tmdbId && tmdbId > 0) {
        updateParams({
          view: 'stage',
          year,
          film: tmdbId,
          filmTitle: null,
          mediaType: mediaType ?? null,
        });
        return;
      }
      const cleanTitle = (title ?? '').trim();
      updateParams({
        view: 'stage',
        year,
        film: null,
        filmTitle: cleanTitle || null,
        mediaType: mediaType ?? null,
      });
    },
    [updateParams]
  );

  const handleJumpToCrossAward = useCallback(
    (
      targetBody: AwardBody,
      year: number,
      tmdbId: number | null,
      title: string | null,
      mediaType: MediaType
    ) => {
      setSelectedFilmKey(null);
      clearSpotlight();
      startTransition(() => {
        updateParams({
          body: targetBody,
          view: 'stage',
          year,
          film: tmdbId && tmdbId > 0 ? tmdbId : null,
          filmTitle: tmdbId && tmdbId > 0 ? null : title || null,
          mediaType,
          category: null,
          track: null,
          medium: null,
          tag: null,
          decade: null,
        });
      });
    },
    [updateParams]
  );

  const heroBp = useMemo(() => {
    if (!detail) return null;
    if (isEmmy) {
      return (
        emmyTrackWinners[activeHeroTrack] ??
        detail.winningFilms.find((f) => f.isBestPictureWinner) ??
        detail.winningFilms[0] ??
        null
      );
    }
    return detail.winningFilms.find((f) => f.isBestPictureWinner) ?? detail.winningFilms[0] ?? null;
  }, [detail, isEmmy, emmyTrackWinners, activeHeroTrack]);

  // Dynamic ambient glow tinted softly by active film's dominant_color (strictly 10–16% opacity)
  const ambientColor = (isEmmy ? heroBp?.dominantColor : activeFilm?.dominantColor) || null;

  const isHonorLit = (card: AwardHonorCard) =>
    spotlightTmdbId !== null && card.tmdbId !== null && card.tmdbId === spotlightTmdbId;

  const openFilmTrailer = useCallback(
    (film: AwardFilmQueueItem) => {
      if (!film.primaryTrailerKey || !film.mediaId || !film.tmdbId) return;
      openTrailer(
        {
          id: film.mediaId,
          tmdbId: film.tmdbId,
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
          primaryTrailerKey: film.primaryTrailerKey,
          sourceTag: null,
          userState: film.userState,
        },
        film.primaryTrailerKey
      );
    },
    [openTrailer]
  );

  const handleSelectTrack = useCallback(
    (tr: EmmyTrackKey) => {
      startTransition(() => {
        updateParams({ track: tr }, true);
      });
    },
    [updateParams]
  );

  const handleSelectGlobeMedium = useCallback(
    (med: MediaType) => {
      startTransition(() => {
        updateParams(
          { medium: med, track: med === 'tv' ? 'tv_drama' : 'film_drama' },
          true
        );
      });
    },
    [updateParams]
  );

  const handleSelectGlobeTrack = useCallback(
    (tr: GlobeTrackKey) => {
      const med: MediaType = tr.startsWith('tv_') ? 'tv' : 'movie';
      startTransition(() => {
        updateParams({ medium: med, track: tr }, true);
      });
    },
    [updateParams]
  );

  const handleViewModeChange = useCallback(
    (m: 'stage' | 'chronicle') => {
      startTransition(() => {
        updateParams({ view: m });
      });
    },
    [updateParams]
  );

  const heroEdition = detail?.ceremony.ceremonyNumber ?? awardMeta.estimateCeremonyNumber(activeYear);
  const heroTitle = heroBp ? (lang === 'zh' ? heroBp.titleZh || heroBp.titleOriginal : heroBp.titleOriginal) : '';
  const heroSubtitle =
    heroBp && lang === 'zh' && heroBp.titleZh && heroBp.titleOriginal !== heroBp.titleZh
      ? heroBp.titleOriginal
      : null;

  const subHeaderPills = (
    <>
      {/* Left: Three-body awards capsule (Oscars / Emmys / Golden Globes — all live) */}
      <div
        className={`inline-flex shrink-0 items-center rounded-full border p-0.5 sm:p-1 ${
          viewMode === 'stage'
            ? 'border-white/15 bg-black/28 backdrop-blur-md'
            : 'border-white/[0.09] bg-[#111319]/80'
        }`}
      >
        {(['oscars', 'emmys', 'golden_globes'] as const).map((slotKey) => {
          const slotMeta = getAwardBodyMeta(slotKey);
          const isActive = awardBody === slotKey;
          return (
            <button
              key={slotKey}
              type="button"
              onMouseEnter={() => handlePrefetchBody(slotKey)}
              onFocus={() => handlePrefetchBody(slotKey)}
              onClick={() => {
                if (slotKey === awardBody) return;
                setSelectedFilmKey(null);
                clearSpotlight();
                startTransition(() => {
                  updateParams({
                    body: slotKey,
                    year: null,
                    category: null,
                    film: null,
                    filmTitle: null,
                    title: null,
                    track: null,
                    medium: null,
                    mediaType: null,
                    tag: null,
                    decade: null,
                  });
                });
              }}
              className={`relative inline-flex items-center gap-1 whitespace-nowrap rounded-full px-2.5 py-1 text-[11px] font-semibold transition sm:gap-1.5 sm:px-4 sm:text-xs md:text-[13px] ${
                isActive
                  ? 'text-[#0B0C10]'
                  : 'text-zinc-200/85 hover:text-white'
              }`}
            >
              {isActive && (
                <motion.span
                  layoutId="awards-body-pill"
                  transition={TAB_SPRING}
                  className="absolute inset-0 rounded-full bg-white shadow-sm"
                />
              )}
              <AwardBodyIcon
                body={slotKey}
                size={12}
                className={isActive ? 'relative z-10 shrink-0 text-[var(--award-accent-muted)]' : 'relative z-10 shrink-0 opacity-80'}
              />
              <span className="relative z-10 sm:hidden">{lang === 'zh' ? slotMeta.nameZh : slotMeta.nameEn}</span>
              <span className="relative z-10 hidden sm:inline">
                {lang === 'zh' ? `${slotMeta.nameZh} ${slotMeta.nameEn}` : slotMeta.nameEn}
              </span>
            </button>
          );
        })}
      </div>

      {/* Right: Dual peer view switch */}
      <div
        className={`inline-flex shrink-0 items-center rounded-full border p-0.5 sm:p-1 ${
          viewMode === 'stage'
            ? 'border-white/15 bg-black/28 backdrop-blur-md'
            : 'border-white/[0.09] bg-[#111319]/80'
        }`}
      >
        {(
          [
            { key: 'stage', zh: '按届浏览', shortZh: '按届', en: 'By Year', shortEn: 'Years' },
            { key: 'chronicle', zh: '按奖项浏览', shortZh: '按奖项', en: 'By Award', shortEn: 'Awards' },
          ] as const
        ).map((tab) => {
          const active = viewMode === tab.key;
          return (
            <button
              key={tab.key}
              type="button"
              onMouseEnter={() => handlePrefetchView(tab.key)}
              onFocus={() => handlePrefetchView(tab.key)}
              onClick={() => handleViewModeChange(tab.key)}
              className={`relative whitespace-nowrap rounded-full px-2.5 py-1 text-[11px] font-medium transition sm:px-4 sm:text-xs md:text-[13px] ${
                active ? 'text-[#0B0C10]' : 'text-zinc-200/85 hover:text-white'
              }`}
            >
              {active && (
                <motion.span
                  layoutId="awards-view-pill"
                  transition={TAB_SPRING}
                  className="absolute inset-0 rounded-full bg-[var(--award-accent-bright)] shadow-[0_4px_18px_var(--award-accent-shadow)]"
                />
              )}
              <span className="relative z-10 sm:hidden">{lang === 'zh' ? tab.shortZh : tab.shortEn}</span>
              <span className="relative z-10 hidden sm:inline">{lang === 'zh' ? tab.zh : tab.en}</span>
            </button>
          );
        })}
      </div>
    </>
  );

  return (
    <div
      data-award-theme={awardBody}
      className="awards-typography relative min-h-screen bg-[#0B0C10] pb-12"
    >
      {/* Bounded top ambient glow layer (avoids full-document radial-gradient repaints) */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 top-0 z-0 h-[760px]"
        style={{
          backgroundImage: ambientColor
            ? `radial-gradient(ellipse 75% 60% at 50% 0%, ${ambientColor}24, transparent 72%), radial-gradient(ellipse 65% 48% at 75% 24%, var(--award-accent-ambient-soft), transparent 72%)`
            : `radial-gradient(ellipse 70% 56% at 50% 0%, var(--award-accent-ambient), transparent 72%)`,
        }}
      />

      {/* Single persistent floating sub-header (never unmounts on body/view switch!) */}
      <div className="pointer-events-none absolute inset-x-0 top-0 z-30">
        <div className="pointer-events-auto mx-auto flex max-w-[1600px] items-center justify-between gap-2 px-4 pt-20 sm:gap-3 md:px-10 md:pt-22">
          {subHeaderPills}
        </div>
      </div>

      {ceremoniesQuery.isLoading ? (
        <div className="relative z-10 flex min-h-[70vh] items-center justify-center pt-28">
          <CinemaLoader />
        </div>
      ) : ceremoniesQuery.isError ? (
        <div className="relative z-10 flex min-h-[75vh] items-center justify-center px-6 pt-28">
          <div className="max-w-md rounded-3xl border border-white/10 bg-[#13151B] p-8 text-center">
            <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-2xl bg-red-500/15 text-red-300">
              <WifiOff className="h-5 w-5" />
            </div>
            <h1 className="text-lg font-bold text-white">
              {lang === 'zh' ? `${awardMeta.nameZh}典藏馆加载失败` : `Failed to Load ${awardMeta.nameEn} Archive`}
            </h1>
            <button
              type="button"
              onClick={() => void ceremoniesQuery.refetch()}
              className="mt-5 inline-flex items-center gap-2 rounded-full bg-white px-5 py-2 text-xs font-semibold text-black"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              {lang === 'zh' ? '重试' : 'Retry'}
            </button>
          </div>
        </div>
      ) : viewMode === 'stage' ? (
        isGlobe ? (
          <>
            {/* =================================================================
                GOLDEN GLOBES SCREEN 1 · Vertical Dual-Hemisphere Stage (Film | TV)
                ================================================================= */}
            <GlobeDualHero
              ceremonyNumber={heroEdition}
              year={activeYear}
              trackWinners={globeTrackWinners}
              activeMedium={activeGlobeMedium}
              activeTrack={activeGlobeTrack}
              onSelectMedium={handleSelectGlobeMedium}
              onSelectTrack={handleSelectGlobeTrack}
              onOpenDossier={openDossier}
              onOpenTrailer={openFilmTrailer}
              isLoading={ceremonyQuery.isLoading}
              lang={lang}
            />

            {/* Single Unified Sticky Optical Year Rail (dual headline preview inside index modal) */}
            <div className="sticky top-16 z-40 border-y border-white/[0.07] bg-[#0B0C10]/88 backdrop-blur-xl">
              <div className="mx-auto max-w-[1600px]">
                <OpticalYearRail
                  awardBody={awardBody}
                  ceremonies={ceremonies}
                  selectedYear={activeYear}
                  onSelectYear={handleSelectYear}
                  onHoverYear={handleHoverYear}
                  viewMode={viewMode}
                  onViewModeChange={handleViewModeChange}
                  mode="sticky"
                  lang={lang}
                />
              </div>
            </div>

            {/* GOLDEN GLOBES SCREEN 2 & 3 · Bellwether Workbench + Dual Honors Hall */}
            {detail && (
              <GlobeGalaWorkbench
                year={activeYear}
                ceremonyNumber={detail.ceremony.ceremonyNumber}
                detail={detail}
                activeMedium={activeGlobeMedium}
                onSelectMedium={handleSelectGlobeMedium}
                onOpenDossier={openDossier}
                pauseExternally={Boolean(urlFilm || urlFilmTitle) || searchOpen || settingsOpen || Boolean(trailerItem)}
                lang={lang}
              />
            )}
          </>
        ) : isEmmy ? (
          <>
            {/* =================================================================
                EMMYS SCREEN 1 · Unequal 3-Panel Triptych Split Stage
                ================================================================= */}
            <EmmyTriptychHero
              ceremonyNumber={heroEdition}
              year={activeYear}
              trackWinners={emmyTrackWinners}
              activeTrack={activeHeroTrack}
              onSelectTrack={handleSelectTrack}
              onOpenDossier={openDossier}
              onOpenTrailer={openFilmTrailer}
              isLoading={ceremonyQuery.isLoading}
              lang={lang}
            />

            {/* Single Unified Sticky Optical Year Rail (shared borderless 6-col index modal) */}
            <div className="sticky top-16 z-40 border-y border-white/[0.07] bg-[#0B0C10]/88 backdrop-blur-xl">
              <div className="mx-auto max-w-[1600px]">
                <OpticalYearRail
                  awardBody={awardBody}
                  ceremonies={ceremonies}
                  selectedYear={activeYear}
                  onSelectYear={handleSelectYear}
                  onHoverYear={handleHoverYear}
                  viewMode={viewMode}
                  onViewModeChange={handleViewModeChange}
                  mode="sticky"
                  lang={lang}
                />
              </div>
            </div>

            {/* EMMYS SCREEN 2 & 3 · Network Dominance Scale + 3-Track Channel Workbench */}
            {detail && (
              <EmmyTrackWorkbench
                year={activeYear}
                ceremonyNumber={detail.ceremony.ceremonyNumber}
                detail={detail}
                activeTrack={activeHeroTrack}
                onSelectTrack={handleSelectTrack}
                onOpenDossier={openDossier}
                pauseExternally={Boolean(urlFilm || urlFilmTitle) || searchOpen || settingsOpen || Boolean(trailerItem)}
                lang={lang}
              />
            )}
          </>
        ) : (
        <>
          {/* =================================================================
              OSCARS SCREEN 1 · Full-bleed edge-to-edge Best Picture Hero
              (Zero boxed border — matches HomePage & DetailPage immersion)
              ================================================================= */}
          <section className="relative isolate flex min-h-[calc(100dvh-104px)] w-full flex-col justify-end overflow-hidden bg-[#0B0C10] md:block md:h-[70vh] md:min-h-[540px] md:max-h-[780px]">
            {/* Full-bleed vertical poster artwork on mobile (< md); widescreen backdrop on md+ */}
            <div className="pointer-events-none absolute inset-0 h-full isolate overflow-hidden">
              <div
                className="pointer-events-none absolute inset-x-0 top-0 bottom-2 overflow-hidden"
                style={{
                  maskImage: 'linear-gradient(to bottom, #000 0%, #000 68%, transparent 96%, transparent 100%)',
                  WebkitMaskImage: 'linear-gradient(to bottom, #000 0%, #000 68%, transparent 96%, transparent 100%)',
                }}
              >
                <AnimatePresence mode="sync" initial={false}>
                  {(heroBp?.backdropUrl || heroBp?.posterUrl) && (
                    <motion.div
                      key={`hero-bg-${activeYear}-${heroBp.tmdbId}`}
                      initial={{ opacity: 0, scale: 1.04 }}
                      animate={{ opacity: 1, scale: 1.01 }}
                      exit={{ opacity: 0 }}
                      transition={{ duration: 0.65, ease: CINEMA_EASE }}
                      className="absolute inset-0"
                    >
                      <CinemaImage
                        src={resolveMediaUrl(heroBp.backdropUrl || heroBp.posterUrl, 1600)}
                        alt={heroTitle}
                        blurhash={heroBp.blurhash}
                        dominantColor={heroBp.dominantColor}
                        priority
                        kenBurns
                        className="h-full w-full"
                        imgClassName="object-cover object-[center_22%] md:object-[center_25%]"
                      />
                    </motion.div>
                  )}
                </AnimatePresence>
              </div>

              {/* Left-only readability gradient on md+ */}
              <div className="pointer-events-none absolute inset-0 hidden bg-gradient-to-r from-[#0B0C10]/86 via-[#0B0C10]/36 via-42% to-transparent md:block" />
              {/* Mobile full-height poster readability fade into solid #0B0C10 */}
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-0 md:hidden"
                style={{
                  background:
                    'linear-gradient(to bottom, rgba(11,12,16,0.58) 0%, rgba(11,12,16,0.12) 20%, rgba(11,12,16,0.10) 44%, rgba(11,12,16,0.70) 66%, rgba(11,12,16,0.94) 84%, #0B0C10 100%)',
                }}
              />
              {/* Desktop vertical fade into solid #0B0C10 */}
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-0 hidden md:block"
                style={{
                  background:
                    'linear-gradient(to bottom, rgba(11,12,16,0.52) 0%, rgba(11,12,16,0.10) 22%, rgba(11,12,16,0.24) 48%, rgba(11,12,16,0.84) 78%, #0B0C10 95%, #0B0C10 100%)',
                }}
              />
            </div>

            {/* Spacer matching the persistent floating sub-header height on md+ */}
            <div aria-hidden="true" className="hidden md:block md:h-[124px]" />

            {ceremonyQuery.isLoading ? (
              <div className="relative z-10 flex min-h-[260px] items-center justify-center md:h-[calc(100%-96px)]">
                <CinemaLoader />
              </div>
            ) : (
              <div className="relative z-10 mx-auto flex w-full max-w-[1600px] flex-col justify-end gap-5 px-4 pt-[250px] pb-6 sm:pt-[300px] md:h-[calc(100%-96px)] md:justify-between md:gap-0 md:px-10 md:pt-10 md:pb-14">
                {/* Hero edition numeral */}
                <div className="max-w-xl">
                  <div className="flex items-center gap-2.5">
                    <AwardBodyIcon body={awardBody} size={20} className="text-[var(--award-accent-primary)]" />
                    <span className="text-xs xl:text-[13px] font-medium uppercase tracking-[0.22em] text-[var(--award-accent-bright)]/85">
                      {lang === 'zh' ? awardMeta.archiveTitleZh : awardMeta.archiveTitleEn}
                    </span>
                  </div>

                  <div className="mt-3 text-[clamp(2.85rem,4.8vw,5.25rem)] font-extralight leading-none tracking-[-0.03em] tabular-nums text-[var(--award-accent-bright)]">
                    {formatCeremonyOrdinal(heroEdition)}{' '}
                    <span className="text-white/25">·</span>{' '}
                    <span className="text-white/95">{activeYear}</span>
                  </div>
                </div>

                {/* Hero Best Picture details */}
                {heroBp && (
                  <div className="max-w-2xl">
                    <AnimatePresence mode="wait" initial={false}>
                      <motion.div
                        key={`hero-copy-${awardBody}-${activeYear}`}
                        initial={{ opacity: 0, y: 16 }}
                        animate={{ opacity: 1, y: 0 }}
                        exit={{ opacity: 0, y: -10 }}
                        transition={{ duration: 0.34, ease: CINEMA_EASE }}
                      >
                        <div className="text-xs xl:text-[13px] font-medium uppercase tracking-[0.2em] text-[var(--award-accent-primary)]">
                          {lang === 'zh' ? '最佳影片 · BEST PICTURE' : 'BEST PICTURE WINNER'}
                        </div>

                        <div className="mt-2.5 flex flex-wrap items-baseline gap-x-4 gap-y-1">
                          <h1 className="text-[clamp(2rem,3.6vw,3.75rem)] font-bold leading-[1.08] tracking-tight text-white">
                            {heroTitle}
                          </h1>
                          {heroSubtitle && (
                            <span className="text-base md:text-lg xl:text-xl font-light uppercase tracking-[0.14em] text-zinc-200/85">
                              {heroSubtitle}
                            </span>
                          )}
                        </div>

                        <div className="mt-3 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[13px] md:text-sm xl:text-[15px] text-zinc-200/90 tabular-nums">
                          {heroBp.directorName && (
                            <span>
                              {lang === 'zh' ? `导演：${heroBp.directorName}` : `Dir. ${heroBp.directorName}`}
                            </span>
                          )}
                          {heroBp.directorName && <span className="text-zinc-500">·</span>}
                          <span className="text-[var(--award-accent-bright)]">
                            {lang === 'zh'
                              ? `${heroBp.winsCount} 项获奖 / ${heroBp.nominationsCount} 项提名`
                              : `${heroBp.winsCount} wins / ${heroBp.nominationsCount} noms`}
                          </span>
                          {/* Mobile single inline rating badge (matches Emmys & Golden Globes H5) */}
                          <span className="md:hidden">
                            {heroBp.ratings?.imdb != null && heroBp.ratings.imdb > 0 ? (
                              <span className="rounded bg-white/[0.12] px-1.5 py-0.5 text-xs text-zinc-100">
                                IMDb <strong className="font-semibold text-white">{heroBp.ratings.imdb.toFixed(1)}</strong>
                              </span>
                            ) : heroBp.ratings?.douban != null && heroBp.ratings.douban > 0 ? (
                              <span className="rounded bg-white/[0.12] px-1.5 py-0.5 text-xs text-zinc-100">
                                {lang === 'zh' ? '豆瓣' : 'Douban'}{' '}
                                <strong className="font-semibold text-white">{heroBp.ratings.douban.toFixed(1)}</strong>
                              </span>
                            ) : heroBp.ratings?.tmdb != null && heroBp.ratings.tmdb > 0 ? (
                              <span className="rounded bg-white/[0.12] px-1.5 py-0.5 text-xs text-zinc-100">
                                TMDB <strong className="font-semibold text-white">{heroBp.ratings.tmdb.toFixed(1)}</strong>
                              </span>
                            ) : null}
                          </span>
                        </div>

                        {(heroBp.ratings?.imdb ||
                          heroBp.ratings?.rt ||
                          heroBp.ratings?.mc ||
                          heroBp.ratings?.douban ||
                          heroBp.ratings?.tmdb) && (
                          <div className="mt-4 hidden flex-wrap items-center gap-2 text-xs xl:text-[13px] tabular-nums md:flex">
                            {heroBp.ratings.imdb != null && heroBp.ratings.imdb > 0 && (
                              <span className="rounded-full border border-white/15 bg-black/58 px-3 py-1 text-zinc-100">
                                IMDb <strong className="font-semibold text-white">{heroBp.ratings.imdb.toFixed(1)}</strong>
                              </span>
                            )}
                            {heroBp.ratings.rt != null && heroBp.ratings.rt > 0 && (
                              <span className="rounded-full border border-white/15 bg-black/58 px-3 py-1 text-zinc-100">
                                RT <strong className="font-semibold text-white">{heroBp.ratings.rt}%</strong>
                              </span>
                            )}
                            {heroBp.ratings.mc != null && heroBp.ratings.mc > 0 && (
                              <span className="rounded-full border border-white/15 bg-black/58 px-3 py-1 text-zinc-100">
                                MC <strong className="font-semibold text-[var(--award-accent-bright)]">{heroBp.ratings.mc}</strong>
                              </span>
                            )}
                            {heroBp.ratings.douban != null && heroBp.ratings.douban > 0 && (
                              <span className="rounded-full border border-white/15 bg-black/58 px-3 py-1 text-zinc-100">
                                {lang === 'zh' ? '豆瓣' : 'Douban'}{' '}
                                <strong className="font-semibold text-white">{heroBp.ratings.douban.toFixed(1)}</strong>
                              </span>
                            )}
                            {!heroBp.ratings.imdb &&
                              !heroBp.ratings.douban &&
                              heroBp.ratings.tmdb != null &&
                              heroBp.ratings.tmdb > 0 && (
                                <span className="rounded-full border border-white/15 bg-black/58 px-3 py-1 text-zinc-100">
                                  TMDB <strong className="font-semibold text-white">{heroBp.ratings.tmdb.toFixed(1)}</strong>
                                </span>
                              )}
                          </div>
                        )}

                        <div className="mt-6 flex flex-wrap items-center gap-3">
                          <button
                            type="button"
                            onClick={() => openDossier(heroBp.tmdbId, activeYear, heroBp.titleOriginal || heroBp.titleZh)}
                            className="inline-flex items-center gap-2 rounded-full bg-white px-6 py-3 text-sm font-semibold text-black shadow-lg transition hover:bg-zinc-200"
                          >
                            {lang === 'zh' ? `查看${awardMeta.nameZh}档案` : 'View Dossier'}
                            <ArrowRight className="h-4 w-4" />
                          </button>

                          {heroBp.primaryTrailerKey && (
                            <button
                              type="button"
                              onClick={() => openFilmTrailer(heroBp)}
                              className="inline-flex items-center gap-2 rounded-full border border-white/20 bg-black/38 px-5 py-3 text-sm font-medium text-white backdrop-blur-md transition hover:bg-white/15"
                            >
                              <Play className="h-4 w-4 fill-current" />
                              {lang === 'zh' ? '预告片' : 'Trailer'}
                            </button>
                          )}
                        </div>
                      </motion.div>
                    </AnimatePresence>
                  </div>
                )}
              </div>
            )}
          </section>

          {/* Single Unified Sticky Optical Year Rail (works because index.css uses overflow-x: clip) */}
          <div className="sticky top-16 z-40 -mt-1 border-y border-white/[0.07] bg-[#0B0C10]/88 backdrop-blur-xl">
            <div className="mx-auto max-w-[1600px]">
              <OpticalYearRail
                awardBody={awardBody}
                ceremonies={ceremonies}
                selectedYear={activeYear}
                onSelectYear={handleSelectYear}
                onHoverYear={handleHoverYear}
                viewMode={viewMode}
                onViewModeChange={handleViewModeChange}
                mode="sticky"
                lang={lang}
              />
            </div>
          </div>

          {/* =================================================================
              SCREEN 2 · Full-Width Winning Films Showcase + Horizontal Filmstrip Dock
              ================================================================= */}
          {detail && winningFilms.length > 0 && (
            <section className="mx-auto max-w-[1600px] px-4 pt-10 md:px-10 md:pt-12">
              {/* Editorial Tagline & Highlights Bar */}
              <div className="mb-6 flex flex-col justify-between gap-4 lg:flex-row lg:items-end">
                <div className="min-w-0">
                  <div className="text-xs font-medium uppercase tracking-[0.2em] text-[var(--award-accent-muted)]">
                    {formatCeremonyOrdinal(detail.ceremony.ceremonyNumber)} {awardMeta.fullNameEn.toUpperCase()} · {activeYear}
                  </div>
                  <h2 className="mt-1.5 text-2xl md:text-[28px] xl:text-[32px] font-semibold leading-snug tracking-tight text-white">
                    {detail.ceremony.editorialTagline ||
                      (detail.ceremony.highlights?.biggestWinner
                        ? lang === 'zh'
                          ? `第 ${detail.ceremony.ceremonyNumber} 届${awardMeta.nameZh} · 《${detail.ceremony.highlights.biggestWinner.titleZh || detail.ceremony.highlights.biggestWinner.titleEn}》揽获 ${detail.ceremony.highlights.biggestWinner.wins} 项大奖`
                          : `${formatCeremonyOrdinal(detail.ceremony.ceremonyNumber)} ${awardMeta.nameEn} · ${detail.ceremony.highlights.biggestWinner.titleEn} (${detail.ceremony.highlights.biggestWinner.wins} Wins)`
                        : lang === 'zh'
                          ? `第 ${detail.ceremony.ceremonyNumber} 届${awardMeta.fullNameZh}`
                          : `${formatCeremonyOrdinal(detail.ceremony.ceremonyNumber)} ${awardMeta.fullNameEn}`)}
                  </h2>
                </div>

                {/* Highlight pills */}
                <div className="flex flex-wrap items-center gap-2 text-xs xl:text-[13px] tabular-nums">
                  {detail.ceremony.highlights?.biggestWinner && (
                    <span className="rounded-full border border-[var(--award-accent-border)] bg-[var(--award-accent-glow)] px-3.5 py-1.5 text-[var(--award-accent-bright)]">
                      {lang === 'zh' ? '最大赢家' : 'Top Winner'} ·{' '}
                      {detail.ceremony.highlights.biggestWinner.titleZh ||
                        detail.ceremony.highlights.biggestWinner.titleEn}{' '}
                      {detail.ceremony.highlights.biggestWinner.wins}
                      {lang === 'zh' ? '奖' : 'W'}
                    </span>
                  )}
                  {detail.ceremony.highlights?.biggestSnub && (
                    <span className="rounded-full border border-white/10 bg-white/[0.04] px-3.5 py-1.5 text-zinc-300">
                      {lang === 'zh' ? '最大陪跑' : 'Biggest Snub'} ·{' '}
                      {detail.ceremony.highlights.biggestSnub.titleZh ||
                        detail.ceremony.highlights.biggestSnub.titleEn}{' '}
                      {detail.ceremony.highlights.biggestSnub.nominations}
                      {lang === 'zh' ? '提' : 'N'}
                      {detail.ceremony.highlights.biggestSnub.wins}
                      {lang === 'zh' ? '中' : 'W'}
                    </span>
                  )}
                  {detail.ceremony.highlights?.topStudios &&
                    detail.ceremony.highlights.topStudios.length > 0 && (
                      <span className="hidden rounded-full border border-white/10 bg-white/[0.04] px-3.5 py-1.5 text-zinc-400 sm:inline">
                        {lang === 'zh' ? '出品' : 'Studios'} ·{' '}
                        {detail.ceremony.highlights.topStudios.slice(0, 2).join(' / ')}
                      </span>
                    )}
                </div>
              </div>

              {activeFilm && (
                <WinningFilmsShowcase
                  awardBody={awardBody}
                  year={activeYear}
                  ceremonyNumber={detail.ceremony.ceremonyNumber}
                  films={winningFilms}
                  activeFilm={activeFilm}
                  onSelectFilmKey={setSelectedFilmKey}
                  onHoverFilm={handleHoverFilm}
                  onOpenDossier={openDossier}
                  pauseExternally={Boolean(urlFilm || urlFilmTitle) || searchOpen || settingsOpen || Boolean(trailerItem)}
                  lang={lang}
                />
              )}
            </section>
          )}

          {/* =================================================================
              SCREEN 3 · Directing & Acting Portraits (5× 3:4) + Craft Wide Cards
              (Bidirectional Spotlight linked to hovered/selected film!)
              ================================================================= */}
          {detail && (
            <section className="mx-auto max-w-[1600px] space-y-12 px-4 pt-14 md:px-10 md:pt-16">
              {/* Directing & Acting Hall */}
              {detail.actingDirectingWinners.length > 0 && (
                <div>
                  <div className="mb-5 flex items-baseline justify-between">
                    <div>
                      <h2 className="text-[22px] md:text-[26px] xl:text-[28px] font-semibold tracking-tight text-white">
                        {lang === 'zh' ? '导演与表演荣誉' : 'Directing & Acting Honors'}
                      </h2>
                      <p className="mt-1 text-xs uppercase tracking-[0.2em] text-zinc-400/80">
                        DIRECTOR &amp; ACTOR HONORS
                      </p>
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-3.5 sm:grid-cols-3 lg:grid-cols-5">
                    {detail.actingDirectingWinners.map((card) => {
                      const lit = isHonorLit(card);
                      const dimmed = spotlightTmdbId !== null && !lit;
                      return (
                        <button
                          key={card.categoryKey}
                          type="button"
                          onMouseEnter={() => handleHoverFilm(card.tmdbId)}
                          onMouseLeave={() => handleHoverFilm(null)}
                          onClick={() => {
                            const title = card.filmTitleEn || card.filmTitleZh;
                            if (card.tmdbId) {
                              const filmHit = winningFilms.find((f) => f.tmdbId === card.tmdbId);
                              if (filmHit) setSelectedFilmKey(filmKeyOf(filmHit.tmdbId, filmHit.titleOriginal));
                            }
                            if (card.tmdbId || title) openDossier(card.tmdbId, activeYear, title);
                          }}
                          className={`cinema-card-motion group relative aspect-[3/4] overflow-hidden rounded-2xl bg-[#0B0C10] text-left ${
                            lit
                              ? '-translate-y-1 shadow-[0_14px_36px_-4px_rgba(0,0,0,0.82),0_0_28px_2px_var(--award-accent-glow-strong)]'
                              : dimmed
                                ? 'opacity-45'
                                : 'hover:-translate-y-1 hover:shadow-[0_16px_38px_-4px_rgba(0,0,0,0.82),0_0_24px_1px_var(--award-accent-glow-strong)]'
                          }`}
                        >
                          {card.personProfileUrl ? (
                            <div className="cinema-scrim-mask-tall pointer-events-none absolute inset-x-0 top-0 bottom-[1px] overflow-hidden">
                              <CinemaImage
                                src={resolveMediaUrl(card.personProfileUrl)}
                                alt={card.recipientName || card.categoryNameZh}
                                className="h-full w-full"
                                imgClassName="object-cover object-top transition duration-500 group-hover:scale-105"
                              />
                            </div>
                          ) : (
                            <div className="flex h-full w-full items-center justify-center bg-gradient-to-br from-[#1C1F2B] via-[#13151B] to-[#0D0F14]">
                              <span className="text-4xl font-extralight tracking-wider text-[var(--award-accent-muted)]">
                                {getInitials(card.recipientName)}
                              </span>
                            </div>
                          )}

                          <div
                            aria-hidden="true"
                            className="pointer-events-none absolute inset-0"
                            style={{
                              background:
                                'linear-gradient(to top, #0B0C10 0%, #0B0C10 4%, rgba(11,12,16,0.86) 24%, rgba(11,12,16,0.18) 54%, transparent 100%)',
                            }}
                          />

                          {lit && (
                            <div className="absolute right-3 top-3 text-[var(--award-accent-bright)]">
                              <AwardBodyIcon body={awardBody} size={18} />
                            </div>
                          )}

                          <div className="absolute inset-x-4 bottom-4">
                            <div className="text-xs font-medium uppercase tracking-[0.14em] text-[var(--award-accent-primary)]">
                              {lang === 'zh' ? card.categoryNameZh : card.categoryNameEn}
                            </div>
                            <div className="mt-1 truncate text-base xl:text-[18px] font-semibold text-white">
                              {card.recipientName || '—'}
                            </div>
                            <div className="mt-0.5 truncate text-xs xl:text-[13px] text-zinc-300">
                              《{lang === 'zh' ? card.filmTitleZh || card.filmTitleEn : card.filmTitleEn || card.filmTitleZh}》
                            </div>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Feature & Craft Full-Bleed 16:9 Cinema Gallery (Oscars mode) */}
              {detail.featureWinners.length > 0 && (
                <div>
                  <div className="mb-5 flex items-baseline justify-between">
                    <div>
                      <h2 className="text-[22px] md:text-[26px] xl:text-[28px] font-semibold tracking-tight text-white">
                        {lang === 'zh' ? '特色长片' : 'Feature Films'}
                      </h2>
                      <p className="mt-1 text-xs uppercase tracking-[0.2em] text-zinc-400/80">
                        ANIMATED · INTERNATIONAL · DOCUMENTARY
                      </p>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                    {detail.featureWinners.map((card, idx) => {
                      const lit = isHonorLit(card);
                      const dimmed = spotlightTmdbId !== null && !lit;
                      const filmTitle =
                        lang === 'zh'
                          ? card.filmTitleZh || card.filmTitleEn
                          : card.filmTitleEn || card.filmTitleZh;
                      return (
                        <button
                          key={`${card.categoryKey}-${card.tmdbId ?? card.filmTitleEn ?? card.filmTitleZh ?? idx}`}
                          type="button"
                          onMouseEnter={() => handleHoverFilm(card.tmdbId)}
                          onMouseLeave={() => handleHoverFilm(null)}
                          onClick={() => {
                            const title = card.filmTitleEn || card.filmTitleZh;
                            if (card.tmdbId) {
                              const filmHit = winningFilms.find((f) => f.tmdbId === card.tmdbId);
                              if (filmHit) setSelectedFilmKey(filmKeyOf(filmHit.tmdbId, filmHit.titleOriginal));
                            }
                            if (card.tmdbId || title) openDossier(card.tmdbId, activeYear, title);
                          }}
                          className={`cinema-card-motion group relative aspect-video w-full overflow-hidden rounded-2xl bg-[#0B0C10] text-left ${
                            lit
                              ? '-translate-y-1 shadow-[0_14px_36px_-4px_rgba(0,0,0,0.82),0_0_28px_2px_var(--award-accent-glow-strong)]'
                              : dimmed
                                ? 'opacity-45'
                                : 'hover:-translate-y-1 hover:shadow-[0_16px_38px_-4px_rgba(0,0,0,0.82),0_0_24px_1px_var(--award-accent-glow-strong)]'
                          }`}
                        >
                          {card.filmBackdropUrl ? (
                            <div className="cinema-scrim-mask pointer-events-none absolute inset-x-0 top-0 bottom-[1px] overflow-hidden">
                              <CinemaImage
                                src={resolveMediaUrl(card.filmBackdropUrl, 680)}
                                alt={filmTitle || ''}
                                blurhash={card.filmBlurhash}
                                dominantColor={card.filmDominantColor}
                                className="h-full w-full"
                                imgClassName="cinema-img-motion object-cover opacity-100 group-hover:scale-105"
                              />
                            </div>
                          ) : (
                            <div className="relative flex h-full w-full items-center justify-center bg-gradient-to-br from-[#191D28] via-[#12151E] to-[#0D0F15] p-6">
                              <div className="pointer-events-none absolute inset-3 rounded-xl border border-white/[0.06]" />
                              <AwardBodyIcon body={awardBody} size={72} className="text-[var(--award-accent-muted)]/14" />
                            </div>
                          )}

                          <div
                            aria-hidden="true"
                            className="pointer-events-none absolute inset-0"
                            style={{
                              background:
                                'linear-gradient(to top, #0B0C10 0%, #0B0C10 4%, rgba(11,12,16,0.92) 26%, rgba(11,12,16,0.36) 56%, transparent 100%)',
                            }}
                          />

                          {/* Top-left crisp category pill */}
                          <span className="absolute left-3.5 top-3.5 rounded-full bg-[#0B0C10]/86 px-3 py-1 text-xs font-medium text-[var(--award-accent-bright)]">
                            {lang === 'zh' ? card.categoryNameZh : card.categoryNameEn}
                          </span>

                          {/* Bottom crisp film title & recipient */}
                          <div className="absolute inset-x-4 bottom-4 flex items-end justify-between gap-2">
                            <div className="min-w-0">
                              <div className="truncate text-lg xl:text-[20px] font-semibold tracking-tight text-white">
                                {filmTitle}
                              </div>
                              {card.recipientName && (
                                <div className="mt-0.5 truncate text-[13px] xl:text-sm text-zinc-300">
                                  {card.recipientName}
                                </div>
                              )}
                            </div>
                            <AwardBodyIcon
                              body={awardBody}
                              size={16}
                              className={
                                lit
                                  ? 'mb-0.5 shrink-0 text-[var(--award-accent-bright)]'
                                  : 'mb-0.5 shrink-0 text-[var(--award-accent-muted)]/80'
                              }
                            />
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {detail.craftWinners.length > 0 && (
                <div>
                  <div className="mb-5 flex items-baseline justify-between">
                    <div>
                      <h2 className="text-[22px] md:text-[26px] xl:text-[28px] font-semibold tracking-tight text-white">
                        {lang === 'zh' ? '视听与工艺' : 'Screenplay & Craft'}
                      </h2>
                      <p className="mt-1 text-xs uppercase tracking-[0.2em] text-zinc-400/80">
                        WRITING · CINEMATOGRAPHY · SOUND · DESIGN
                      </p>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
                    {detail.craftWinners.map((card, idx) => {
                      const lit = isHonorLit(card);
                      const dimmed = spotlightTmdbId !== null && !lit;
                      const filmTitle =
                        lang === 'zh'
                          ? card.filmTitleZh || card.filmTitleEn
                          : card.filmTitleEn || card.filmTitleZh;
                      return (
                        <button
                          key={`${card.categoryKey}-${card.tmdbId ?? card.filmTitleEn ?? card.filmTitleZh ?? idx}`}
                          type="button"
                          onMouseEnter={() => handleHoverFilm(card.tmdbId)}
                          onMouseLeave={() => handleHoverFilm(null)}
                          onClick={() => {
                            const title = card.filmTitleEn || card.filmTitleZh;
                            if (card.tmdbId) {
                              const filmHit = winningFilms.find((f) => f.tmdbId === card.tmdbId);
                              if (filmHit) setSelectedFilmKey(filmKeyOf(filmHit.tmdbId, filmHit.titleOriginal));
                            }
                            if (card.tmdbId || title) openDossier(card.tmdbId, activeYear, title);
                          }}
                          className={`cinema-card-motion group relative aspect-video w-full overflow-hidden rounded-2xl bg-[#0B0C10] text-left ${
                            lit
                              ? '-translate-y-1 shadow-[0_14px_36px_-4px_rgba(0,0,0,0.82),0_0_28px_2px_var(--award-accent-glow-strong)]'
                              : dimmed
                                ? 'opacity-45'
                                : 'hover:-translate-y-1 hover:shadow-[0_16px_38px_-4px_rgba(0,0,0,0.82),0_0_24px_1px_var(--award-accent-glow-strong)]'
                          }`}
                        >
                          {card.filmBackdropUrl ? (
                            <div className="cinema-scrim-mask pointer-events-none absolute inset-x-0 top-0 bottom-[1px] overflow-hidden">
                              <CinemaImage
                                src={resolveMediaUrl(card.filmBackdropUrl, 680)}
                                alt={filmTitle || ''}
                                blurhash={card.filmBlurhash}
                                dominantColor={card.filmDominantColor}
                                className="h-full w-full"
                                imgClassName="cinema-img-motion object-cover opacity-100 group-hover:scale-105"
                              />
                            </div>
                          ) : (
                            <div className="relative flex h-full w-full items-center justify-center bg-gradient-to-br from-[#191D28] via-[#12151E] to-[#0D0F15] p-6">
                              <div className="pointer-events-none absolute inset-3 rounded-xl border border-white/[0.06]" />
                              <AwardBodyIcon body={awardBody} size={64} className="text-[var(--award-accent-muted)]/14" />
                            </div>
                          )}

                          <div
                            aria-hidden="true"
                            className="pointer-events-none absolute inset-0"
                            style={{
                              background:
                                'linear-gradient(to top, #0B0C10 0%, #0B0C10 4%, rgba(11,12,16,0.92) 26%, rgba(11,12,16,0.36) 56%, transparent 100%)',
                            }}
                          />

                          {/* Top-left crisp category pill */}
                          <span className="absolute left-3.5 top-3.5 rounded-full bg-[#0B0C10]/86 px-3 py-1 text-xs font-medium text-[var(--award-accent-bright)]">
                            {lang === 'zh' ? card.categoryNameZh : card.categoryNameEn}
                          </span>

                          {/* Bottom crisp film title & craftsperson */}
                          <div className="absolute inset-x-4 bottom-3.5 flex items-end justify-between gap-2">
                            <div className="min-w-0">
                              <div className="truncate text-base xl:text-[18px] font-semibold tracking-tight text-white">
                                {filmTitle}
                              </div>
                              {card.recipientName && (
                                <div className="mt-0.5 truncate text-xs xl:text-[13px] text-zinc-300">
                                  {card.recipientName}
                                </div>
                              )}
                            </div>
                            <AwardBodyIcon
                              body={awardBody}
                              size={14}
                              className={
                                lit
                                  ? 'mb-0.5 shrink-0 text-[var(--award-accent-bright)]'
                                  : 'mb-0.5 shrink-0 text-[var(--award-accent-muted)]/75'
                              }
                            />
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}
            </section>
          )}
        </>
        )
      ) : (
        /* =================================================================
           VIEW 2 · Chronicle Gallery (按奖项纵览 · 30-year Poster Wall)
           ================================================================= */
        <section className="relative z-10 mx-auto max-w-[1600px] space-y-5 px-4 pt-32 md:px-10 md:pt-36">
          {/* Category Pills Row (default FIRST = 全部汇总) */}
          <div className="no-scrollbar flex items-center gap-2 overflow-x-auto pb-1">
            <button
              type="button"
              onClick={() => startTransition(() => updateParams({ category: 'all' }))}
              className={`relative h-9 shrink-0 rounded-full px-4 text-[13px] xl:text-sm font-medium transition ${
                urlCategory === 'all'
                  ? 'text-black'
                  : 'border border-white/10 bg-white/[0.03] text-zinc-300 hover:bg-white/[0.08] hover:text-white'
              }`}
            >
              {urlCategory === 'all' && (
                <motion.span
                  layoutId="awards-chronicle-category-pill"
                  transition={TAB_SPRING}
                  className="absolute inset-0 rounded-full bg-white"
                />
              )}
              <span className="relative z-10">{lang === 'zh' ? '全部汇总' : 'All'}</span>
            </button>
            {chronicleCategories.map((cat) => {
              const active = urlCategory === cat.key;
              return (
                <button
                  key={cat.key}
                  type="button"
                  onClick={() => startTransition(() => updateParams({ category: cat.key }))}
                  className={`relative h-9 shrink-0 rounded-full px-4 text-[13px] xl:text-sm font-medium transition ${
                    active
                      ? 'text-black'
                      : 'border border-white/10 bg-white/[0.03] text-zinc-300 hover:bg-white/[0.08] hover:text-white'
                  }`}
                >
                  {active && (
                    <motion.span
                      layoutId="awards-chronicle-category-pill"
                      transition={TAB_SPRING}
                      className="absolute inset-0 rounded-full bg-white"
                    />
                  )}
                  <span className="relative z-10">{lang === 'zh' ? cat.nameZh : cat.nameEn}</span>
                </button>
              );
            })}
          </div>

          {/* Curated Tag Filters + Decade Jump + Personal Progress */}
          <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
            {/* Curated tags (Phase 2) */}
            <div className="no-scrollbar flex items-center gap-2 overflow-x-auto pb-0.5">
              <Sparkles className="mr-1 h-4 w-4 shrink-0 text-[var(--award-accent-muted)]" />
              <button
                type="button"
                onClick={() => startTransition(() => updateParams({ tag: null }))}
                className={`relative h-8 shrink-0 rounded-full px-3.5 text-xs xl:text-[13px] transition ${
                  urlTag === null
                    ? 'text-[var(--award-accent-bright)]'
                    : 'border border-white/[0.07] bg-white/[0.02] text-zinc-400 hover:text-white'
                }`}
              >
                {urlTag === null && (
                  <motion.span
                    layoutId="awards-chronicle-tag-pill"
                    transition={TAB_SPRING}
                    className="absolute inset-0 rounded-full border border-[var(--award-accent-border)] bg-[var(--award-accent-glow)]"
                  />
                )}
                <span className="relative z-10">{lang === 'zh' ? '不限标签' : 'All'}</span>
              </button>
              {AWARD_CURATED_TAGS.map((t) => {
                const active = urlTag === t.key;
                return (
                  <button
                    key={t.key}
                    type="button"
                    onClick={() => startTransition(() => updateParams({ tag: active ? null : t.key }))}
                    className={`relative h-8 shrink-0 rounded-full px-3.5 text-xs xl:text-[13px] transition ${
                      active
                        ? 'text-[var(--award-accent-bright)]'
                        : 'border border-white/[0.07] bg-white/[0.02] text-zinc-400 hover:text-white'
                    }`}
                  >
                    {active && (
                      <motion.span
                        layoutId="awards-chronicle-tag-pill"
                        transition={TAB_SPRING}
                        className="absolute inset-0 rounded-full border border-[var(--award-accent-border)] bg-[var(--award-accent-glow)]"
                      />
                    )}
                    <span className="relative z-10">{lang === 'zh' ? t.labelZh : t.labelEn}</span>
                  </button>
                );
              })}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 md:justify-end">
              {/* Personal watch progress */}
              {chronicleQuery.data && chronicleQuery.data.totalCount > 0 && (
                <div className="flex items-center gap-2.5 text-xs xl:text-[13px] tabular-nums text-zinc-300">
                  <span>
                    {lang === 'zh'
                      ? `已看 ${chronicleQuery.data.watchedCount} / ${chronicleQuery.data.totalCount}`
                      : `Watched ${chronicleQuery.data.watchedCount} / ${chronicleQuery.data.totalCount}`}
                  </span>
                  <div className="h-[2px] w-16 overflow-hidden rounded-full bg-white/12">
                    <div
                      className="h-full rounded-full bg-[var(--award-accent-bright)] transition-all duration-500"
                      style={{
                        width: `${Math.min(
                          100,
                          Math.round(
                            (chronicleQuery.data.watchedCount / chronicleQuery.data.totalCount) * 100
                          )
                        )}%`,
                      }}
                    />
                  </div>
                </div>
              )}

              {/* Decade quick jump */}
              <div className="no-scrollbar flex items-center gap-1 overflow-x-auto">
                {DECADE_OPTIONS.map((d) => {
                  const active = (urlDecade ?? null) === d.key;
                  return (
                    <button
                      key={d.key ?? 'all'}
                      type="button"
                      onClick={() => startTransition(() => updateParams({ decade: d.key }))}
                      className={`relative h-8 shrink-0 rounded-full px-3 text-xs xl:text-[13px] tabular-nums transition ${
                        active
                          ? 'font-medium text-white'
                          : 'text-zinc-500 hover:text-zinc-200'
                      }`}
                    >
                      {active && (
                        <motion.span
                          layoutId="awards-chronicle-decade-pill"
                          transition={TAB_SPRING}
                          className="absolute inset-0 rounded-full bg-white/15"
                        />
                      )}
                      <span className="relative z-10">{lang === 'zh' ? d.labelZh : d.labelEn}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          {/* 30-Year 2:3 Poster Wall (PC 6 cols / Mobile 3 cols, ZERO backdrop-filter on cards) */}
          {chronicleQuery.isLoading ? (
            <div className="flex min-h-[380px] items-center justify-center">
              <CinemaLoader />
            </div>
          ) : (chronicleQuery.data?.items.length ?? 0) === 0 ? (
            <div className="rounded-2xl border border-white/[0.06] bg-[#13151B] py-20 text-center text-sm text-zinc-500">
              {lang === 'zh' ? '当前筛选条件下暂无获奖作品' : 'No titles match the current filter'}
            </div>
          ) : (
            <div className="grid grid-cols-3 gap-2.5 sm:grid-cols-4 md:gap-4 lg:grid-cols-6">
              {chronicleQuery.data!.items.map((item) => {
                const title = lang === 'zh' ? item.titleZh || item.titleOriginal : item.titleOriginal;
                return (
                  <div
                    key={`${item.ceremonyYear}-${item.categoryKey}-${item.tmdbId ?? item.titleOriginal}`}
                    className="awards-chronicle-item group flex flex-col"
                  >
                    {/* Clickable year caption above poster -> jumps straight into that year's Stage */}
                    <div className="mb-1.5 flex items-center justify-between px-0.5">
                      <button
                        type="button"
                        onClick={() => handleSelectYear(item.ceremonyYear)}
                        className="text-xs xl:text-[13px] font-medium tabular-nums text-zinc-400 transition hover:text-[var(--award-accent-bright)]"
                      >
                        {item.ceremonyYear}
                      </button>
                      <span className="hidden text-[11px] xl:text-xs tabular-nums text-zinc-500 sm:inline">
                        {formatCeremonyOrdinal(item.ceremonyNumber)}
                      </span>
                    </div>

                    {/* 2:3 Poster */}
                    <button
                      type="button"
                      onClick={() => openDossier(item.tmdbId, item.ceremonyYear, item.titleOriginal || item.titleZh, item.mediaType)}
                      className="cinema-card-motion relative aspect-[2/3] w-full overflow-hidden rounded-xl bg-[#0B0C10] text-left group-hover:-translate-y-1 group-hover:shadow-[0_18px_40px_-4px_rgba(0,0,0,0.82),0_0_26px_1px_var(--award-accent-glow-strong)]"
                    >
                      {item.posterUrl ? (
                        <CinemaImage
                          src={resolveMediaUrl(item.posterUrl, 420)}
                          alt={title}
                          blurhash={item.blurhash}
                          dominantColor={item.dominantColor}
                          className="h-full w-full"
                          imgClassName="cinema-img-motion object-cover group-hover:scale-105"
                        />
                      ) : (
                        <div className="flex h-full w-full flex-col items-center justify-center bg-gradient-to-br from-[#1B1E29] to-[#0E1015] p-3 text-center">
                          <AwardBodyIcon body={awardBody} size={22} className="mb-2 text-[var(--award-accent-muted)]" />
                          <span className="line-clamp-3 text-xs font-medium text-zinc-300">{title}</span>
                        </div>
                      )}

                      {/* Top-right subtle watched check */}
                      {item.isWatched && (
                        <span className="absolute right-1.5 top-1.5 flex h-5 w-5 items-center justify-center rounded-full bg-white text-black shadow-md">
                          <Check className="h-3 w-3 stroke-[2.5]" />
                        </span>
                      )}

                      {/* Desktop Hover Reveal Overlay */}
                      <div className="absolute inset-0 hidden flex-col justify-end bg-gradient-to-t from-[#0B0C10]/95 via-[#0B0C10]/40 to-transparent p-3 opacity-0 transition-opacity duration-300 md:flex group-hover:opacity-100">
                        <div className="truncate text-[13px] font-semibold text-white">{title}</div>
                        <div className="mt-0.5 text-xs tabular-nums text-[var(--award-accent-bright)]">
                          {item.winsCount}W / {item.nominationsCount}N
                        </div>
                      </div>
                    </button>

                    {/* Title & compact badge below poster */}
                    <div className="mt-2 px-0.5">
                      <div className="truncate text-[13px] xl:text-sm font-medium text-zinc-200">{title}</div>
                      <div className="mt-0.5 flex items-center gap-1.5 text-xs text-zinc-400">
                        <AwardBodyIcon body={awardBody} size={12} className="shrink-0 text-[var(--award-accent-primary)]" />
                        <span className="truncate tabular-nums">
                          {urlTag !== null && urlCategory === 'all'
                            ? lang === 'zh'
                              ? `${item.winsCount} 奖 / ${item.nominationsCount} 提`
                              : `${item.winsCount}W / ${item.nominationsCount}N`
                            : lang === 'zh'
                              ? `${item.categoryNameZh} · ${item.winsCount} 奖`
                              : `${item.winsCount}W/${item.nominationsCount}N`}
                        </span>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      )}

      {/* Film-Exclusive Dossier Drawer (PC Portal Right Slide / Mobile vaul Sheet) */}
      <OscarFilmDossierDrawer
        awardBody={awardBody}
        mediaType={urlMediaType}
        tmdbId={urlFilm && Number.isFinite(urlFilm) ? urlFilm : null}
        filmTitle={urlFilm ? null : urlFilmTitle}
        ceremonyYear={urlYear ?? activeYear}
        onClose={closeDossier}
        onJumpToFilm={handleJumpFromDossier}
        onJumpToCrossAward={handleJumpToCrossAward}
      />
    </div>
  );
}
