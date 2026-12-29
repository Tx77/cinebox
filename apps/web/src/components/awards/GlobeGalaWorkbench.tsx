import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, LayoutGroup, motion } from 'motion/react';
import { ArrowRight, ArrowUpRight, X } from 'lucide-react';
import {
  GOLDEN_GLOBE_CATEGORY_MAP,
  GLOBE_TRACKS,
  formatCeremonyOrdinal,
  type AwardCeremonyDetail,
  type AwardFilmQueueItem,
  type AwardHonorCard,
  type MediaType,
} from '@cinebox/shared';
import { resolveMediaUrl } from '../../lib/api';
import { useDelayedSpotlight } from '../../hooks/useDelayedSpotlight';
import { CINEMA_EASE, TAB_SPRING } from '../../lib/motion';
import { CinemaImage } from '../CinemaImage';
import { ApertureDial } from './ApertureDial';
import { AwardBodyIcon } from './AwardBodyIcon';

const AUTO_SLIDE_MS = 7500;

const ROSE_BRONZE_SHADES = ['#E5B39B', '#C4836B', '#936555', '#6B4C42', '#473D3B'];

const GLOBE_SHADOW_LIT =
  'shadow-[0_10px_24px_-6px_rgba(0,0,0,0.82),0_0_12px_-2px_rgba(196,131,107,0.28)]';
const GLOBE_SHADOW_HOVER =
  'hover:shadow-[0_10px_24px_-6px_rgba(0,0,0,0.82),0_0_12px_-2px_rgba(196,131,107,0.24)]';

const TV_TOP_CATEGORY_KEYS = new Set(['best_tv_drama', 'best_tv_comedy', 'best_tv_limited']);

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

function filmKeyOf(film: {
  mediaType?: MediaType;
  tmdbId: number | null;
  titleOriginal?: string | null;
  filmTitleEn?: string | null;
}): string {
  const mt = film.mediaType ?? 'movie';
  const title = film.titleOriginal || film.filmTitleEn || 'unknown';
  return film.tmdbId ? `${mt}:t:${film.tmdbId}` : `${mt}:n:${title.toLowerCase()}`;
}

function isMovieAwardFilm(film: AwardFilmQueueItem): boolean {
  const topCat = film.slits.find((s) => s.isWinner)?.categoryKey ?? film.slits[0]?.categoryKey;
  if (topCat) {
    const def = GOLDEN_GLOBE_CATEGORY_MAP.get(topCat);
    if (def?.mediaType) return def.mediaType === 'movie';
  }
  return film.mediaType === 'movie';
}

function isMovieHonorCard(card: AwardHonorCard): boolean {
  const def = GOLDEN_GLOBE_CATEGORY_MAP.get(card.categoryKey);
  if (def?.mediaType) return def.mediaType === 'movie';
  return (card.mediaType ?? 'movie') === 'movie';
}

function categoryOrder(key: string): number {
  return GOLDEN_GLOBE_CATEGORY_MAP.get(key)?.order ?? 99;
}

function formatTrackShort(trackKey: string | null | undefined, lang: 'zh' | 'en'): string | null {
  if (!trackKey) return null;
  const meta = GLOBE_TRACKS.find((t) => t.key === trackKey);
  if (!meta) return null;
  return lang === 'zh' ? meta.shortZh : meta.shortEn;
}

function useDialSize(): { size: number; compact: boolean; isDesktop: boolean } {
  const get = () => {
    if (typeof window === 'undefined') return { size: 136, compact: false, isDesktop: true };
    const w = window.innerWidth;
    if (w < 1024) return { size: 78, compact: true, isDesktop: false };
    return { size: 136, compact: false, isDesktop: true };
  };
  const [bp, setBp] = useState(get);
  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const mq = window.matchMedia('(min-width: 1024px)');
    const onChange = () => setBp(get());
    onChange();
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);
  return bp;
}

type WorkbenchMediumFilter = 'all' | 'movie' | 'tv';

interface TvTopSeriesHonor {
  categoryKey: string;
  categoryNameZh: string;
  categoryNameEn: string;
  film: AwardFilmQueueItem;
}

interface GlobeGalaWorkbenchProps {
  year: number;
  ceremonyNumber: number;
  detail: AwardCeremonyDetail;
  activeMedium: MediaType;
  onSelectMedium: (medium: MediaType) => void;
  onOpenDossier: (
    tmdbId: number | null,
    year: number,
    title?: string | null,
    mediaType?: MediaType
  ) => void;
  pauseExternally?: boolean;
  lang: 'zh' | 'en';
}

/**
 * Signature Golden Globes Screen 2 & 3:
 *   A. Objective edition heading + movie/TV top-winner pills
 *   B. Full-width 5-shade rose-bronze studio/platform bar + conditional single-line Oscar overlap row
 *   C. 12-Col Widescreen Stage + 16:9 Thumbnail Film-Ledger Split (matches Gemini ref 1)
 *   D. Independent-state Hall of Honors (unified 5-col 3:4 acting portraits + 3-col 16:9 movie craft or TV top series cards)
 */
export const GlobeGalaWorkbench = memo(function GlobeGalaWorkbench({
  year,
  ceremonyNumber,
  detail,
  activeMedium,
  onSelectMedium,
  onOpenDossier,
  pauseExternally = false,
  lang,
}: GlobeGalaWorkbenchProps) {
  const workbenchRef = useRef<HTMLDivElement | null>(null);
  const railRef = useRef<HTMLDivElement | null>(null);
  const slideRemainingRef = useRef<number>(AUTO_SLIDE_MS);
  const slideStartedAtRef = useRef<number>(Date.now());
  const prevProgressKeyRef = useRef<string>('');

  const dialBp = useDialSize();
  const [mediumFilter, setMediumFilter] = useState<WorkbenchMediumFilter>(activeMedium);
  // Independent local state for Hall of Honors — never triggers setSearchParams, Hero swap, or scroll jump
  const [honorsMedium, setHonorsMedium] = useState<MediaType>(activeMedium);
  const [networkFilter, setNetworkFilter] = useState<string | null>(null);
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const [hoveredRowKey, setHoveredRowKey] = useState<string | null>(null);
  const {
    spotlight: spotlightKey,
    onHover: handleHoverSpotlight,
    clearSpotlight,
  } = useDelayedSpotlight<string>(500, 80);
  const [hovered, setHovered] = useState(false);
  const [inView, setInView] = useState(true);
  const [reducedMotion, setReducedMotion] = useState(false);

  // Sync Screen 2 almanac filter when user switches Hero hemisphere
  useEffect(() => {
    setMediumFilter(activeMedium);
    setSelectedKey(null);
    setHoveredRowKey(null);
    clearSpotlight();
    slideRemainingRef.current = AUTO_SLIDE_MS;
  }, [activeMedium, clearSpotlight]);

  useEffect(() => {
    setNetworkFilter(null);
    setSelectedKey(null);
    setHoveredRowKey(null);
    clearSpotlight();
    slideRemainingRef.current = AUTO_SLIDE_MS;
  }, [year, clearSpotlight]);

  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    const sync = () => setReducedMotion(mq.matches);
    sync();
    mq.addEventListener('change', sync);
    return () => mq.removeEventListener('change', sync);
  }, []);

  useEffect(() => {
    const el = workbenchRef.current;
    if (!el || typeof IntersectionObserver === 'undefined') return;
    const io = new IntersectionObserver(
      (entries) => {
        const entry = entries[0];
        if (entry) setInView(entry.isIntersecting);
      },
      { threshold: 0.12 }
    );
    io.observe(el);
    return () => io.disconnect();
  }, []);

  const movieCount = useMemo(
    () => detail.winningFilms.filter((f) => isMovieAwardFilm(f)).length,
    [detail.winningFilms]
  );
  const tvCount = detail.winningFilms.length - movieCount;

  const filteredFilms = useMemo(() => {
    let list = detail.winningFilms;
    if (mediumFilter === 'movie') list = list.filter((f) => isMovieAwardFilm(f));
    else if (mediumFilter === 'tv') list = list.filter((f) => !isMovieAwardFilm(f));
    if (networkFilter) {
      list = list.filter(
        (f) =>
          (f.network && f.network === networkFilter) ||
          (f.studios[0] && f.studios[0] === networkFilter)
      );
    }
    return list;
  }, [detail.winningFilms, mediumFilter, networkFilter]);

  const featuredFilm: AwardFilmQueueItem | null = useMemo(() => {
    if (filteredFilms.length === 0) return null;
    if (selectedKey) {
      const hit = filteredFilms.find((f) => filmKeyOf(f) === selectedKey);
      if (hit) return hit;
    }
    return filteredFilms.find((f) => f.isBestPictureWinner) ?? filteredFilms[0];
  }, [filteredFilms, selectedKey]);

  const featuredKey = featuredFilm ? filmKeyOf(featuredFilm) : '';
  const activeIdx = Math.max(
    0,
    filteredFilms.findIndex((f) => filmKeyOf(f) === featuredKey)
  );

  // Reset ledger scroll to top on year/filter change or when the first item is active
  useEffect(() => {
    const rail = railRef.current;
    if (!rail) return;
    rail.scrollTo({ top: 0, behavior: 'auto' });
  }, [year, mediumFilter, networkFilter]);

  // Keep active ledger row visible inside the right list container ONLY (never scroll the window)
  useEffect(() => {
    const rail = railRef.current;
    if (!rail || rail.scrollHeight <= rail.clientHeight + 4) return;
    if (activeIdx === 0) {
      if (rail.scrollTop !== 0) {
        rail.scrollTo({ top: 0, behavior: 'smooth' });
      }
      return;
    }
    const row = rail.querySelector<HTMLElement>(`[data-gg-idx="${activeIdx}"]`);
    if (!row) return;
    const railRect = rail.getBoundingClientRect();
    const rowRect = row.getBoundingClientRect();
    const rowTop = rowRect.top - railRect.top + rail.scrollTop;
    const rowBottom = rowTop + rowRect.height;
    if (rowTop < rail.scrollTop) {
      rail.scrollTo({ top: Math.max(0, rowTop - 8), behavior: 'smooth' });
    } else if (rowBottom > rail.scrollTop + rail.clientHeight) {
      rail.scrollTo({ top: Math.max(0, rowBottom - rail.clientHeight + 8), behavior: 'smooth' });
    }
  }, [activeIdx]);

  const canAutoPlay = filteredFilms.length > 1 && !reducedMotion;
  const isPaused = !canAutoPlay || hovered || pauseExternally || !inView;

  const stepFilm = useCallback(
    (delta: 1 | -1) => {
      if (filteredFilms.length <= 1) return;
      const nextIdx = (activeIdx + delta + filteredFilms.length) % filteredFilms.length;
      const next = filteredFilms[nextIdx];
      if (next) {
        slideRemainingRef.current = AUTO_SLIDE_MS;
        setSelectedKey(filmKeyOf(next));
      }
    },
    [filteredFilms, activeIdx]
  );

  const progressKey = `${year}-${mediumFilter}-${featuredKey}`;
  useEffect(() => {
    if (prevProgressKeyRef.current !== progressKey) {
      prevProgressKeyRef.current = progressKey;
      slideRemainingRef.current = AUTO_SLIDE_MS;
    }
    if (isPaused || !featuredFilm) return;
    const remaining = Math.max(80, slideRemainingRef.current);
    slideStartedAtRef.current = Date.now();
    const timer = window.setTimeout(() => {
      slideRemainingRef.current = AUTO_SLIDE_MS;
      stepFilm(1);
    }, remaining);
    return () => {
      window.clearTimeout(timer);
      const elapsed = Date.now() - slideStartedAtRef.current;
      slideRemainingRef.current = Math.max(80, remaining - elapsed);
    };
  }, [progressKey, isPaused, featuredFilm, stepFilm]);

  const topNetworks = (detail.networkBreakdown ?? []).slice(0, 5);
  const totalTopWins = Math.max(
    1,
    topNetworks.reduce((sum, n) => sum + Math.max(0, n.wins), 0)
  );
  const overlapItems = detail.oscarOverlap?.items ?? [];
  const hasDistributionBand = topNetworks.length > 0 || overlapItems.length > 0;

  // Dual honors lists (zero empty slots, naturally adapts to historical categories)
  const movieActingHonors = useMemo(
    () =>
      detail.actingDirectingWinners
        .filter((c) => isMovieHonorCard(c))
        .sort((a, b) => categoryOrder(a.categoryKey) - categoryOrder(b.categoryKey)),
    [detail.actingDirectingWinners]
  );
  const movieFeatureCraftHonors = useMemo(
    () =>
      [...detail.featureWinners, ...detail.craftWinners]
        .filter((c) => isMovieHonorCard(c))
        .sort((a, b) => categoryOrder(a.categoryKey) - categoryOrder(b.categoryKey)),
    [detail.featureWinners, detail.craftWinners]
  );
  const tvActingHonors = useMemo(
    () =>
      detail.actingDirectingWinners
        .filter((c) => !isMovieHonorCard(c))
        .sort((a, b) => categoryOrder(a.categoryKey) - categoryOrder(b.categoryKey)),
    [detail.actingDirectingWinners]
  );
  const tvTopSeriesHonors = useMemo<TvTopSeriesHonor[]>(() => {
    const out: TvTopSeriesHonor[] = [];
    for (const film of detail.winningFilms) {
      for (const slit of film.slits) {
        if (slit.isWinner && TV_TOP_CATEGORY_KEYS.has(slit.categoryKey)) {
          out.push({
            categoryKey: slit.categoryKey,
            categoryNameZh: slit.categoryNameZh,
            categoryNameEn: slit.categoryNameEn,
            film,
          });
        }
      }
    }
    return out.sort((a, b) => categoryOrder(a.categoryKey) - categoryOrder(b.categoryKey));
  }, [detail.winningFilms]);

  const honorKeyOf = (card: AwardHonorCard) =>
    card.tmdbId
      ? `${card.mediaType ?? (isMovieHonorCard(card) ? 'movie' : 'tv')}:t:${card.tmdbId}`
      : `${card.mediaType ?? 'movie'}:n:${(card.filmTitleEn || card.filmTitleZh || '').toLowerCase()}`;

  const isKeyLit = (key: string) => spotlightKey !== null && key === spotlightKey;

  const featuredTitle = featuredFilm
    ? lang === 'zh'
      ? featuredFilm.titleZh || featuredFilm.titleOriginal
      : featuredFilm.titleOriginal
    : '';
  const featuredSub =
    featuredFilm &&
    lang === 'zh' &&
    featuredFilm.titleZh &&
    featuredFilm.titleOriginal !== featuredFilm.titleZh
      ? featuredFilm.titleOriginal
      : null;
  const featuredTrackLabel = formatTrackShort(featuredFilm?.track, lang);
  const featuredStudio = featuredFilm ? featuredFilm.network || featuredFilm.studios[0] || null : null;
  const idxText = `${String(activeIdx + 1).padStart(2, '0')} / ${String(filteredFilms.length).padStart(2, '0')}`;

  const dualMovieWinner = detail.dualBiggestWinners?.movie ?? null;
  const dualTvWinner = detail.dualBiggestWinners?.tv ?? null;

  const handleScreen2MediumClick = (m: WorkbenchMediumFilter) => {
    setMediumFilter(m);
    setSelectedKey(null);
    setHoveredRowKey(null);
    clearSpotlight();
    slideRemainingRef.current = AUTO_SLIDE_MS;
    if (m === 'movie' || m === 'tv') {
      onSelectMedium(m);
    }
  };

  const renderActingGrid = (cards: AwardHonorCard[]) => (
    <div className="grid grid-cols-2 gap-3.5 sm:grid-cols-3 lg:grid-cols-5">
      {cards.map((card, idx) => {
        const ck = honorKeyOf(card);
        const lit = isKeyLit(ck);
        const dimmed = spotlightKey !== null && !lit;
        const mediaType: MediaType = card.mediaType ?? (isMovieHonorCard(card) ? 'movie' : 'tv');
        const subNote = card.characterOrNote?.includes('·')
          ? card.characterOrNote.split('·')[0].trim()
          : null;
        return (
          <button
            key={`${card.categoryKey}-${card.personTmdbId ?? card.recipientName ?? idx}-${idx}`}
            type="button"
            onMouseEnter={() => handleHoverSpotlight(ck)}
            onMouseLeave={() => handleHoverSpotlight(null)}
            onClick={() => {
              const title = card.filmTitleEn || card.filmTitleZh;
              if (card.tmdbId || title) {
                onOpenDossier(card.tmdbId, year, title, mediaType);
              }
            }}
            className={`cinema-card-motion group relative aspect-[3/4] overflow-hidden rounded-2xl bg-[#0B0C10] text-left ${
              lit
                ? `-translate-y-1 ${GLOBE_SHADOW_LIT}`
                : dimmed
                  ? 'opacity-45'
                  : `hover:-translate-y-1 ${GLOBE_SHADOW_HOVER}`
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
              <div className="flex h-full w-full items-center justify-center bg-gradient-to-br from-[#1F1716] via-[#131112] to-[#0B0C10]">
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
                  'linear-gradient(to top, #0B0C10 0%, #0B0C10 4%, rgba(11,12,16,0.88) 28%, rgba(11,12,16,0.20) 56%, transparent 100%)',
              }}
            />

            {lit && (
              <div className="absolute right-3 top-3 text-[var(--award-accent-bright)]">
                <AwardBodyIcon body="golden_globes" size={18} />
              </div>
            )}

            {subNote && (
              <span className="absolute left-3 top-3 rounded-full bg-[#0B0C10]/86 px-2.5 py-0.5 text-xs font-medium text-[var(--award-accent-bright)]">
                {subNote === 'Drama/Comedy Series'
                  ? lang === 'zh'
                    ? '剧情 / 音乐喜剧'
                    : 'Drama/Comedy'
                  : subNote === 'Limited Series/TV Movie'
                    ? lang === 'zh'
                      ? '限定剧'
                      : 'Limited'
                    : subNote}
              </span>
            )}

            <div className="absolute inset-x-4 bottom-4">
              <div className="text-[13px] font-medium leading-snug text-[var(--award-accent-primary)]">
                {lang === 'zh' ? card.categoryNameZh : card.categoryNameEn}
              </div>
              <div className="mt-1 truncate text-base font-semibold text-white xl:text-[18px]">
                {card.recipientName || '—'}
              </div>
              <div className="mt-0.5 truncate text-[13px] text-zinc-200 xl:text-sm">
                《
                {lang === 'zh'
                  ? card.filmTitleZh || card.filmTitleEn
                  : card.filmTitleEn || card.filmTitleZh}
                》
              </div>
            </div>
          </button>
        );
      })}
    </div>
  );

  return (
    <div className="mx-auto max-w-[1600px] space-y-12 px-4 pt-10 md:px-10 md:pt-12">
      {/* =====================================================================
          SECTION A · Objective Edition Heading + Top-Winner Pills
          ===================================================================== */}
      <section className="space-y-6">
        <div className="flex flex-col justify-between gap-4 lg:flex-row lg:items-end">
          <div className="min-w-0">
            <div className="text-[13px] font-medium uppercase tracking-[0.18em] tabular-nums text-[var(--award-accent-muted)]">
              {formatCeremonyOrdinal(ceremonyNumber).toUpperCase()} GOLDEN GLOBE AWARDS · {year}
            </div>
            <h2 className="mt-1.5 text-2xl font-semibold leading-snug tracking-tight text-white md:text-[28px] xl:text-[32px]">
              {detail.ceremony.editorialTagline ||
                (lang === 'zh'
                  ? `第 ${ceremonyNumber} 届金球奖获奖作品`
                  : `${formatCeremonyOrdinal(ceremonyNumber)} Golden Globes`)}
            </h2>
          </div>

          {(dualMovieWinner || dualTvWinner) && (
            <div className="flex flex-wrap items-center gap-2.5 text-[13px] tabular-nums">
              {dualMovieWinner && (
                <button
                  type="button"
                  onClick={() =>
                    onOpenDossier(
                      dualMovieWinner.tmdbId,
                      year,
                      dualMovieWinner.titleEn || dualMovieWinner.titleZh,
                      'movie'
                    )
                  }
                  className="rounded-full bg-[var(--award-accent-glow)] px-4 py-1.5 text-[var(--award-accent-bright)] ring-1 ring-[var(--award-accent-border)]/60 transition hover:brightness-110"
                >
                  {lang === 'zh' ? '电影最多获奖' : 'Top Film'} ·{' '}
                  {lang === 'zh'
                    ? dualMovieWinner.titleZh || dualMovieWinner.titleEn
                    : dualMovieWinner.titleEn || dualMovieWinner.titleZh}{' '}
                  {dualMovieWinner.wins}
                  {lang === 'zh' ? ' 奖' : 'W'}
                </button>
              )}
              {dualTvWinner && (
                <button
                  type="button"
                  onClick={() =>
                    onOpenDossier(
                      dualTvWinner.tmdbId,
                      year,
                      dualTvWinner.titleEn || dualTvWinner.titleZh,
                      'tv'
                    )
                  }
                  className="rounded-full bg-white/[0.06] px-4 py-1.5 text-zinc-100 ring-1 ring-white/15 transition hover:bg-white/[0.12]"
                >
                  {lang === 'zh' ? '剧集最多获奖' : 'Top Series'} ·{' '}
                  {lang === 'zh'
                    ? dualTvWinner.titleZh || dualTvWinner.titleEn
                    : dualTvWinner.titleEn || dualTvWinner.titleZh}{' '}
                  {dualTvWinner.wins}
                  {lang === 'zh' ? ' 奖' : 'W'}
                </button>
              )}
            </div>
          )}
        </div>

        {/* ===================================================================
            SECTION B · Full-Width Studio/Platform Bar + Conditional Oscar Row
            (Hidden cleanly when neither dataset is present — zero empty boxes)
            =================================================================== */}
        {hasDistributionBand && (
          <div className="space-y-4 border-y border-white/[0.08] py-5">
            {topNetworks.length > 0 && (
              <div className="space-y-3.5">
                <div className="flex flex-wrap items-center justify-between gap-2 text-[13px] xl:text-sm">
                  <span className="font-medium tracking-[0.06em] text-zinc-200">
                    {lang === 'zh' ? '出品方 / 平台获奖分布' : 'STUDIOS & PLATFORMS'}
                  </span>
                  {networkFilter && (
                    <button
                      type="button"
                      onClick={() => {
                        setNetworkFilter(null);
                        setSelectedKey(null);
                        slideRemainingRef.current = AUTO_SLIDE_MS;
                      }}
                      className="inline-flex items-center gap-1 text-[13px] text-[var(--award-accent-bright)] hover:underline"
                    >
                      <span>
                        {lang === 'zh' ? `清除「${networkFilter}」` : `Clear ${networkFilter}`}
                      </span>
                      <X className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>

                <div className="flex h-2.5 w-full gap-[2px] overflow-hidden rounded-full bg-white/[0.06]">
                  {topNetworks.map((nb, i) => {
                    const isAct = networkFilter === nb.network;
                    const dimmed = networkFilter !== null && !isAct;
                    const pct = Math.max(4, (Math.max(0, nb.wins) / totalTopWins) * 100);
                    return (
                      <button
                        key={nb.network}
                        type="button"
                        aria-label={`${nb.network} ${nb.wins} wins`}
                        onClick={() => {
                          setNetworkFilter((prev) => (prev === nb.network ? null : nb.network));
                          setSelectedKey(null);
                          slideRemainingRef.current = AUTO_SLIDE_MS;
                        }}
                        style={{
                          width: `${pct}%`,
                          backgroundColor: isAct ? '#E5B39B' : ROSE_BRONZE_SHADES[i] || '#473D3B',
                        }}
                        className={`h-full transition-opacity duration-200 first:rounded-l-full last:rounded-r-full ${
                          dimmed ? 'opacity-25 hover:opacity-65' : 'opacity-100 hover:brightness-110'
                        }`}
                      />
                    );
                  })}
                </div>

                <div className="flex flex-wrap items-center gap-x-6 gap-y-2 text-[13px] xl:text-sm tabular-nums">
                  {topNetworks.map((nb, i) => {
                    const isAct = networkFilter === nb.network;
                    const dimmed = networkFilter !== null && !isAct;
                    return (
                      <button
                        key={`lbl-${nb.network}`}
                        type="button"
                        onClick={() => {
                          setNetworkFilter((prev) => (prev === nb.network ? null : nb.network));
                          setSelectedKey(null);
                          slideRemainingRef.current = AUTO_SLIDE_MS;
                        }}
                        className={`inline-flex items-center gap-2 transition ${
                          isAct
                            ? 'text-[var(--award-accent-bright)]'
                            : dimmed
                              ? 'text-zinc-500 hover:text-zinc-200'
                              : 'text-zinc-100 hover:text-white'
                        }`}
                      >
                        <span
                          className="h-2.5 w-2.5 rounded-full"
                          style={{
                            backgroundColor: isAct
                              ? '#E5B39B'
                              : ROSE_BRONZE_SHADES[i] || '#473D3B',
                          }}
                        />
                        <span className="font-medium">{nb.network}</span>
                        <span
                          className={
                            isAct ? 'text-[var(--award-accent-bright)]/90' : 'text-zinc-400'
                          }
                        >
                          {lang === 'zh' ? `${nb.wins} 奖` : `${nb.wins}W`}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {overlapItems.length > 0 && (
              <div
                className={`flex flex-wrap items-center gap-x-2.5 gap-y-2 text-[13px] tabular-nums ${
                  topNetworks.length > 0 ? 'border-t border-white/[0.06] pt-4' : ''
                }`}
              >
                <span className="mr-1 inline-flex items-center gap-1.5 font-medium text-zinc-300">
                  <AwardBodyIcon body="oscars" size={14} className="text-[#D4B475]" />
                  {lang === 'zh' ? '同年奥斯卡亦获奖' : 'Also Won Oscars'}
                </span>
                {overlapItems.slice(0, 6).map((item) => {
                  const title =
                    lang === 'zh'
                      ? item.titleZh || item.titleEn || '—'
                      : item.titleEn || item.titleZh || '—';
                  return (
                    <button
                      key={`${item.tmdbId ?? title}`}
                      type="button"
                      onClick={() =>
                        onOpenDossier(
                          item.tmdbId,
                          year,
                          item.titleEn || item.titleZh,
                          'movie'
                        )
                      }
                      className="inline-flex items-center gap-1.5 rounded-full bg-white/[0.05] px-3.5 py-1 text-[13px] text-zinc-200 transition hover:bg-[rgba(212,180,117,0.16)] hover:text-[#E8CF9C]"
                    >
                      <span className="max-w-[180px] truncate">{title}</span>
                      <span className="text-[#E8CF9C]/90">
                        {lang === 'zh' ? `${item.oscarWins} 奖` : `${item.oscarWins}W`}
                      </span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </section>

      {/* =====================================================================
          SECTION C · 12-Col Widescreen Stage + 16:9 Thumbnail Film-Ledger Split
          ===================================================================== */}
      <section
        ref={workbenchRef}
        onMouseEnter={() => setHovered(true)}
        onMouseLeave={() => {
          setHovered(false);
          handleHoverSpotlight(null);
        }}
        className="space-y-6"
      >
        {/* Left-aligned numbered architectural bottom-hairline tabs (monolingual!) */}
        <div className="flex flex-wrap items-end justify-between gap-4 border-b border-white/[0.1]">
          <LayoutGroup id="globe-screen2-switcher">
            <div className="no-scrollbar flex items-center gap-7 overflow-x-auto sm:gap-9">
              {(
                [
                  {
                    key: 'all',
                    num: '01',
                    label: lang === 'zh' ? '全部' : 'All',
                    count: detail.winningFilms.length,
                  },
                  {
                    key: 'movie',
                    num: '02',
                    label: lang === 'zh' ? '电影' : 'Film',
                    count: movieCount,
                  },
                  {
                    key: 'tv',
                    num: '03',
                    label: lang === 'zh' ? '剧集' : 'TV',
                    count: tvCount,
                  },
                ] as const
              ).map((tab) => {
                const active = mediumFilter === tab.key;
                return (
                  <button
                    key={tab.key}
                    type="button"
                    onClick={() => handleScreen2MediumClick(tab.key)}
                    className={`relative flex shrink-0 items-baseline gap-2 pb-3.5 text-left transition ${
                      active ? 'text-white' : 'text-zinc-400 hover:text-zinc-100'
                    }`}
                  >
                    <span
                      className={`text-[13px] font-medium tabular-nums ${
                        active ? 'text-[var(--award-accent-bright)]' : 'text-zinc-500'
                      }`}
                    >
                      {tab.num}
                    </span>
                    <span className="text-lg font-semibold tracking-tight md:text-[20px]">
                      {tab.label}
                    </span>
                    <span
                      className={`text-[13px] tabular-nums ${
                        active ? 'text-[var(--award-accent-bright)]' : 'text-zinc-500'
                      }`}
                    >
                      {tab.count}
                    </span>
                    {active && (
                      <motion.span
                        layoutId="globe-workbench-medium-line"
                        transition={TAB_SPRING}
                        className="absolute inset-x-0 bottom-0 h-[2px] bg-[var(--award-accent-bright)]"
                      />
                    )}
                  </button>
                );
              })}
            </div>
          </LayoutGroup>

          {networkFilter && (
            <div className="pb-3 text-[13px] tabular-nums text-[var(--award-accent-bright)]">
              {lang === 'zh'
                ? `已筛选 ${networkFilter} · ${filteredFilms.length} 部获奖作品`
                : `${networkFilter} · ${filteredFilms.length} winning titles`}
            </div>
          )}
        </div>

        {/* Main 12-Col Split: Left 8 Full-Bleed Widescreen Stage + Right 4 Thumbnail Ledger */}
        {featuredFilm ? (
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-12 lg:gap-7">
            {/* Left 8 cols: Borderless Full-Bleed Widescreen Stage */}
            <div className="relative isolate flex flex-col justify-end overflow-hidden rounded-3xl bg-[#0D0F14] shadow-[0_20px_52px_-12px_rgba(0,0,0,0.82)] lg:col-span-8 lg:min-h-[540px] xl:min-h-[580px]">
              {/* Quiet top-right index counter */}
              <div className="pointer-events-none absolute right-6 top-5 z-20 text-[13px] font-light tracking-[0.18em] tabular-nums text-zinc-200/85 md:text-sm">
                {idxText}
              </div>

              {/* Full-bleed backdrop layer with optical dissolve + Ken Burns */}
              <div className="relative aspect-video w-full isolate overflow-hidden bg-[#0D0F14] lg:absolute lg:inset-0 lg:aspect-auto lg:h-full">
                <div className="cinema-scrim-mask pointer-events-none absolute inset-x-0 top-0 bottom-2 overflow-hidden">
                  <AnimatePresence mode="sync" initial={false}>
                    <motion.div
                      key={`gg-stage-bg-${progressKey}`}
                      initial={reducedMotion ? { opacity: 0 } : { opacity: 0, scale: 1.05 }}
                      animate={reducedMotion ? { opacity: 1 } : { opacity: 1, scale: 1.01 }}
                      exit={{ opacity: 0 }}
                      transition={
                        reducedMotion
                          ? { duration: 0.2 }
                          : {
                              opacity: { duration: 0.78, ease: CINEMA_EASE },
                              scale: { duration: 7.5, ease: 'linear' },
                            }
                      }
                      className="absolute inset-0"
                    >
                      {featuredFilm.backdropUrl || featuredFilm.posterUrl ? (
                        <CinemaImage
                          src={resolveMediaUrl(featuredFilm.backdropUrl || featuredFilm.posterUrl, 1600)}
                          alt={featuredTitle}
                          blurhash={featuredFilm.blurhash}
                          dominantColor={featuredFilm.dominantColor}
                          priority
                          className="h-full w-full"
                          imgClassName="object-cover object-[center_20%]"
                        />
                      ) : (
                        <div className="flex h-full w-full items-center justify-center bg-gradient-to-br from-[#231917] via-[#141214] to-[#0D0F14]">
                          <AwardBodyIcon
                            body="golden_globes"
                            size={92}
                            className="text-[var(--award-accent-muted)]/18"
                          />
                        </div>
                      )}
                    </motion.div>
                  </AnimatePresence>
                </div>

                {/* Desktop left-to-right readability gradient */}
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-0 hidden bg-gradient-to-r from-[#0D0F14]/92 via-[#0D0F14]/55 via-48% to-transparent lg:block"
                />
                {/* Bottom-up cinematic scrim */}
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-0"
                  style={{
                    background:
                      'linear-gradient(to bottom, rgba(13,15,20,0.12) 0%, rgba(13,15,20,0.34) 48%, rgba(13,15,20,0.92) 84%, #0D0F14 100%)',
                  }}
                />

                {/* Mobile/Tablet compact dial tucked in bottom-right of 16:9 still */}
                {!dialBp.isDesktop && (
                  <div className="absolute right-3 bottom-3 z-10 rounded-full bg-[#0B0C10]/78 p-0.5 ring-1 ring-white/[0.06]">
                    <ApertureDial
                      wins={featuredFilm.winsCount}
                      nominations={featuredFilm.nominationsCount}
                      size={dialBp.size}
                      lang={lang}
                      compact
                    />
                  </div>
                )}
              </div>

              {/* Bottom Copy Stack + Desktop ApertureDial */}
              <div className="relative z-10 flex items-end justify-between gap-6 px-6 pt-4 pb-7 lg:p-10 xl:p-11">
                <AnimatePresence mode="wait" initial={false}>
                  <motion.div
                    key={`gg-stage-copy-${progressKey}`}
                    initial={reducedMotion ? { opacity: 0 } : { opacity: 0, y: 10 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={reducedMotion ? { opacity: 0 } : { opacity: 0, y: -8 }}
                    transition={{ duration: 0.34, ease: CINEMA_EASE }}
                    className="min-w-0 max-w-2xl"
                  >
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[13px] font-medium uppercase tracking-[0.14em] tabular-nums text-[var(--award-accent-bright)]">
                      <span>
                        {formatCeremonyOrdinal(ceremonyNumber).toUpperCase()} GOLDEN GLOBES · {year}
                      </span>
                      {featuredTrackLabel && (
                        <>
                          <span className="text-zinc-500">·</span>
                          <span className="text-[var(--award-accent-primary)]">{featuredTrackLabel}</span>
                        </>
                      )}
                      {featuredStudio && (
                        <>
                          <span className="text-zinc-500">·</span>
                          <span className="normal-case tracking-normal text-zinc-200">{featuredStudio}</span>
                        </>
                      )}
                      {featuredFilm.releaseYear && (
                        <>
                          <span className="text-zinc-500">·</span>
                          <span className="text-zinc-400">{featuredFilm.releaseYear}</span>
                        </>
                      )}
                    </div>

                    <h3 className="mt-2.5 text-[clamp(2rem,3.1vw,3.35rem)] font-bold leading-[1.08] tracking-tight text-white">
                      {featuredTitle}
                    </h3>
                    {featuredSub && (
                      <div className="mt-1.5 text-base font-light uppercase tracking-[0.14em] text-zinc-200/85 lg:text-lg">
                        {featuredSub}
                      </div>
                    )}

                    {featuredFilm.wonCategories.length > 0 && (
                      <p className="mt-3 text-sm leading-relaxed text-zinc-200/90 xl:text-[15px]">
                        {featuredFilm.wonCategories.slice(0, 5).join(' · ')}
                        {featuredFilm.wonCategories.length > 5
                          ? ` · +${featuredFilm.wonCategories.length - 5}`
                          : ''}
                      </p>
                    )}

                    {/* CTA + Compact Inline Multi-Source Scores (only real > 0 values) */}
                    <div className="mt-6 flex flex-wrap items-center gap-x-5 gap-y-3">
                      <button
                        type="button"
                        onClick={() =>
                          onOpenDossier(
                            featuredFilm.tmdbId,
                            year,
                            featuredFilm.titleOriginal || featuredFilm.titleZh,
                            featuredFilm.mediaType
                          )
                        }
                        className="inline-flex shrink-0 items-center gap-2 rounded-full bg-white px-6 py-2.5 text-sm font-semibold text-[#0B0C10] shadow-lg transition hover:bg-zinc-200"
                      >
                        {lang === 'zh' ? '查看金球档案' : 'View Dossier'}
                        <ArrowRight className="h-4 w-4" />
                      </button>

                      {(() => {
                        const r = featuredFilm.ratings;
                        const items: { key: string; label: string; value: string; accent?: boolean }[] = [];
                        if (r?.imdb != null && r.imdb > 0) {
                          items.push({ key: 'imdb', label: 'IMDb', value: r.imdb.toFixed(1) });
                        }
                        if (r?.mc != null && r.mc > 0) {
                          items.push({ key: 'mc', label: 'MC', value: String(Math.round(r.mc)), accent: true });
                        }
                        if (r?.rt != null && r.rt > 0) {
                          items.push({ key: 'rt', label: 'RT', value: `${Math.round(r.rt)}%` });
                        }
                        if (r?.douban != null && r.douban > 0) {
                          items.push({
                            key: 'douban',
                            label: lang === 'zh' ? '豆瓣' : 'Douban',
                            value: r.douban.toFixed(1),
                          });
                        }
                        if (r?.tmdb != null && r.tmdb > 0) {
                          items.push({ key: 'tmdb', label: 'TMDB', value: r.tmdb.toFixed(1) });
                        }
                        if (items.length === 0) return null;
                        return (
                          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[13px] xl:text-sm tabular-nums text-zinc-300">
                            {items.map((it, idx) => (
                              <span key={it.key} className="inline-flex items-center gap-1.5">
                                {idx > 0 && <span className="mr-1.5 text-zinc-600">·</span>}
                                <span className="text-zinc-400">{it.label}</span>
                                <strong
                                  className={
                                    it.accent
                                      ? 'font-semibold text-[var(--award-accent-bright)]'
                                      : 'font-semibold text-white'
                                  }
                                >
                                  {it.value}
                                </strong>
                              </span>
                            ))}
                          </div>
                        );
                      })()}
                    </div>
                  </motion.div>
                </AnimatePresence>

                {dialBp.isDesktop && (
                  <div className="shrink-0 rounded-full bg-[#0B0C10]/78 p-1.5 ring-1 ring-white/[0.06]">
                    <ApertureDial
                      wins={featuredFilm.winsCount}
                      nominations={featuredFilm.nominationsCount}
                      size={dialBp.size}
                      lang={lang}
                    />
                  </div>
                )}
              </div>
            </div>

            {/* Right 4 cols: Borderless 16:9 Thumbnail Film-Ledger */}
            <div className="flex min-w-0 flex-col lg:col-span-4">
              <div className="mb-3 flex items-baseline justify-between">
                <span className="text-[15px] font-semibold tracking-tight text-white xl:text-base">
                  {networkFilter
                    ? lang === 'zh'
                      ? `${networkFilter} 获奖作品`
                      : `${networkFilter} WINNERS`
                    : mediumFilter === 'movie'
                      ? lang === 'zh'
                        ? '电影获奖作品'
                        : 'WINNING FILMS'
                      : mediumFilter === 'tv'
                        ? lang === 'zh'
                          ? '剧集获奖作品'
                          : 'WINNING SERIES'
                        : lang === 'zh'
                          ? '全部获奖作品'
                          : 'ALL WINNERS'}
                </span>
                <span className="text-sm font-medium tabular-nums text-zinc-300">
                  {String(filteredFilms.length).padStart(2, '0')}
                </span>
              </div>

              <LayoutGroup id="globe-ledger-list">
                <div
                  ref={railRef}
                  onMouseLeave={() => {
                    setHoveredRowKey(null);
                    handleHoverSpotlight(null);
                  }}
                  className="no-scrollbar relative divide-y divide-white/[0.07] border-t border-white/[0.1] lg:max-h-[540px] lg:overflow-y-auto xl:max-h-[580px]"
                >
                  {filteredFilms.map((film, idx) => {
                    const k = filmKeyOf(film);
                    const isAct = k === featuredKey;
                    const isRowHovered = hoveredRowKey === k;
                    const title =
                      lang === 'zh' ? film.titleZh || film.titleOriginal : film.titleOriginal;
                    const metaCredit = film.network || film.studios[0] || null;
                    return (
                      <div
                        key={k}
                        data-gg-idx={idx}
                        onMouseEnter={() => {
                          setHoveredRowKey(k);
                          handleHoverSpotlight(k);
                        }}
                        className="group relative flex items-center gap-3.5 py-3 pl-3.5 pr-2"
                      >
                        {isAct && (
                          <motion.span
                            layoutId="gg-ledger-active-bg"
                            transition={TAB_SPRING}
                            aria-hidden="true"
                            className="pointer-events-none absolute inset-0 bg-[var(--award-accent-glow)]"
                          />
                        )}
                        {isRowHovered && (
                          <motion.span
                            layoutId="gg-ledger-hover-bg"
                            transition={TAB_SPRING}
                            aria-hidden="true"
                            className="pointer-events-none absolute inset-0 bg-white/[0.06]"
                          />
                        )}
                        {isRowHovered && (
                          <motion.span
                            layoutId="gg-ledger-hover-bar"
                            transition={TAB_SPRING}
                            aria-hidden="true"
                            className="pointer-events-none absolute left-0 top-2.5 bottom-2.5 z-[15] w-[2.5px] rounded-full bg-white/40"
                          />
                        )}
                        {isAct && (
                          <motion.span
                            layoutId="gg-ledger-active-bar"
                            transition={TAB_SPRING}
                            aria-hidden="true"
                            className="pointer-events-none absolute left-0 top-2.5 bottom-2.5 z-20 w-[2.5px] rounded-full bg-[var(--award-accent-bright)]"
                          />
                        )}

                        <button
                          type="button"
                          onClick={() => {
                            slideRemainingRef.current = AUTO_SLIDE_MS;
                            setSelectedKey(k);
                          }}
                          className="relative z-10 flex min-w-0 flex-1 items-center gap-3 text-left"
                        >
                          {/* 16:9 Mini Thumbnail (zero border) */}
                          <div className="relative aspect-video w-[88px] shrink-0 overflow-hidden rounded-lg bg-[#13151B] sm:w-[98px]">
                            {film.backdropUrl || film.posterUrl ? (
                              <CinemaImage
                                src={resolveMediaUrl(film.backdropUrl || film.posterUrl, 320)}
                                alt={title}
                                blurhash={film.blurhash}
                                dominantColor={film.dominantColor}
                                className="h-full w-full"
                                imgClassName="cinema-img-motion object-cover group-hover:scale-105"
                              />
                            ) : (
                              <div className="flex h-full w-full items-center justify-center bg-gradient-to-br from-[#231917] via-[#141214] to-[#0D0F14]">
                                <AwardBodyIcon
                                  body="golden_globes"
                                  size={18}
                                  className="text-[var(--award-accent-muted)]/45"
                                />
                              </div>
                            )}
                          </div>

                          <div className="min-w-0 flex-1">
                            <div className="flex min-w-0 items-baseline gap-2">
                              <span
                                className={`shrink-0 text-[13px] font-medium tabular-nums ${
                                  isAct ? 'text-[var(--award-accent-bright)]' : 'text-zinc-400'
                                }`}
                              >
                                {String(idx + 1).padStart(2, '0')}
                              </span>
                              <span
                                className={`truncate text-[15px] font-semibold ${
                                  isAct
                                    ? 'text-white'
                                    : 'text-zinc-200 group-hover:text-white'
                                }`}
                              >
                                {title}
                              </span>
                            </div>
                            <div className="mt-1 flex items-center gap-1.5 truncate text-[13px] tabular-nums text-zinc-400">
                              {metaCredit && (
                                <>
                                  <span className="truncate">{metaCredit}</span>
                                  <span className="text-zinc-600">·</span>
                                </>
                              )}
                              <span
                                className={`shrink-0 ${
                                  isAct ? 'text-[var(--award-accent-bright)]' : 'text-zinc-300'
                                }`}
                              >
                                {lang === 'zh'
                                  ? `${film.winsCount} 奖 / ${film.nominationsCount} 提`
                                  : `${film.winsCount}W / ${film.nominationsCount}N`}
                              </span>
                            </div>
                          </div>
                        </button>

                        {(film.tmdbId || film.titleOriginal || film.titleZh) && (
                          <button
                            type="button"
                            aria-label={lang === 'zh' ? '查看档案' : 'View dossier'}
                            onClick={() =>
                              onOpenDossier(
                                film.tmdbId,
                                year,
                                film.titleOriginal || film.titleZh,
                                film.mediaType
                              )
                            }
                            className="relative z-10 flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-zinc-400 transition hover:bg-white/10 hover:text-[var(--award-accent-bright)]"
                          >
                            <ArrowUpRight className="h-4 w-4" />
                          </button>
                        )}

                        {isAct && canAutoPlay && (
                          <div className="pointer-events-none absolute inset-x-0 bottom-0 z-20 h-[2px] overflow-hidden bg-white/[0.08]">
                            <div
                              key={`gg-ledger-prog-${progressKey}`}
                              className="hero-progress-bar h-full w-full bg-[var(--award-accent-bright)]"
                              style={{ animationPlayState: isPaused ? 'paused' : 'running' }}
                            />
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </LayoutGroup>
            </div>
          </div>
        ) : (
          <div className="rounded-2xl bg-[#0D0F14] py-14 text-center text-sm text-zinc-300">
            <p>{lang === 'zh' ? '当前筛选下暂无获奖作品' : 'No winning titles match the current filter'}</p>
            {networkFilter && (
              <button
                type="button"
                onClick={() => {
                  setNetworkFilter(null);
                  setSelectedKey(null);
                }}
                className="mt-3 text-[13px] font-medium text-[var(--award-accent-bright)] hover:underline"
              >
                {lang === 'zh' ? '清除出品方 / 平台筛选' : 'Clear studio/platform filter'}
              </button>
            )}
          </div>
        )}
      </section>

      {/* =====================================================================
          SECTION D · Hall of Honors (Local State — Never Jumps Page / Hero)
          Film & TV acting portraits unified to 5-col 3:4 + 3-col 16:9 galleries
          ===================================================================== */}
      <section className="space-y-8 pt-2">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <h2 className="text-2xl font-semibold tracking-tight text-white md:text-[28px] xl:text-[32px]">
              {lang === 'zh' ? '荣誉殿堂' : 'Hall of Honors'}
            </h2>
            <p className="mt-1 text-[13px] uppercase tracking-[0.14em] text-zinc-400">
              {honorsMedium === 'tv'
                ? lang === 'zh'
                  ? '剧集表演与三大剧集大奖'
                  : 'TELEVISION ACTING & SERIES HONORS'
                : lang === 'zh'
                  ? '表演、导演、特色与工艺荣誉'
                  : 'ACTING · DIRECTING · FEATURE & CRAFT'}
            </p>
          </div>

          <LayoutGroup id="globe-honors-switcher">
            <div className="inline-flex items-center rounded-full bg-white/[0.06] p-1">
              {(
                [
                  { key: 'movie', zh: '电影', en: 'Film' },
                  { key: 'tv', zh: '剧集', en: 'TV' },
                ] as const
              ).map((opt) => {
                const isAct = honorsMedium === opt.key;
                return (
                  <button
                    key={opt.key}
                    type="button"
                    onClick={() => {
                      setHonorsMedium(opt.key);
                      clearSpotlight();
                    }}
                    className={`relative rounded-full px-5 py-1.5 text-[13px] font-medium transition ${
                      isAct ? 'text-[#0B0C10]' : 'text-zinc-300 hover:text-white'
                    }`}
                  >
                    {isAct && (
                      <motion.span
                        layoutId="globe-honors-tab"
                        transition={TAB_SPRING}
                        className="absolute inset-0 rounded-full bg-[var(--award-accent-bright)]"
                      />
                    )}
                    <span className="relative z-10">{lang === 'zh' ? opt.zh : opt.en}</span>
                  </button>
                );
              })}
            </div>
          </LayoutGroup>
        </div>

        <AnimatePresence mode="wait" initial={false}>
          {honorsMedium === 'movie' ? (
            <motion.div
              key={`honors-movie-${year}`}
              initial={reducedMotion ? { opacity: 0 } : { opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={reducedMotion ? { opacity: 0 } : { opacity: 0, y: -6 }}
              transition={{ duration: 0.24, ease: CINEMA_EASE }}
              className="space-y-8"
            >
              {movieActingHonors.length > 0 && renderActingGrid(movieActingHonors)}

              {movieFeatureCraftHonors.length > 0 && (
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
                  {movieFeatureCraftHonors.map((card, idx) => {
                    const ck = honorKeyOf(card);
                    const lit = isKeyLit(ck);
                    const dimmed = spotlightKey !== null && !lit;
                    const filmTitle =
                      lang === 'zh'
                        ? card.filmTitleZh || card.filmTitleEn
                        : card.filmTitleEn || card.filmTitleZh;
                    return (
                      <button
                        key={`${card.categoryKey}-${card.tmdbId ?? card.filmTitleEn ?? idx}-${idx}`}
                        type="button"
                        onMouseEnter={() => handleHoverSpotlight(ck)}
                        onMouseLeave={() => handleHoverSpotlight(null)}
                        onClick={() => {
                          const title = card.filmTitleEn || card.filmTitleZh;
                          if (card.tmdbId || title) {
                            onOpenDossier(card.tmdbId, year, title, card.mediaType ?? 'movie');
                          }
                        }}
                        className={`cinema-card-motion group relative aspect-video w-full overflow-hidden rounded-2xl bg-[#0B0C10] text-left ${
                          lit
                            ? `-translate-y-1 ${GLOBE_SHADOW_LIT}`
                            : dimmed
                              ? 'opacity-45'
                              : `hover:-translate-y-1 ${GLOBE_SHADOW_HOVER}`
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
                          <div className="relative flex h-full w-full items-center justify-center bg-gradient-to-br from-[#1F1716] via-[#131112] to-[#0D0E11] p-6">
                            <AwardBodyIcon
                              body="golden_globes"
                              size={64}
                              className="text-[var(--award-accent-muted)]/14"
                            />
                          </div>
                        )}

                        <div
                          aria-hidden="true"
                          className="pointer-events-none absolute inset-0"
                          style={{
                            background:
                              'linear-gradient(to top, #0B0C10 0%, #0B0C10 4%, rgba(11,12,16,0.92) 28%, rgba(11,12,16,0.34) 56%, transparent 100%)',
                          }}
                        />

                        <span className="absolute left-3.5 top-3.5 rounded-full bg-[#0B0C10]/86 px-3 py-1 text-[13px] font-medium text-[var(--award-accent-bright)]">
                          {lang === 'zh' ? card.categoryNameZh : card.categoryNameEn}
                        </span>

                        <div className="absolute inset-x-4 bottom-4 flex items-end justify-between gap-2">
                          <div className="min-w-0">
                            <div className="truncate text-lg font-semibold tracking-tight text-white xl:text-[20px]">
                              {filmTitle}
                            </div>
                            {(card.recipientName || card.characterOrNote) && (
                              <div className="mt-0.5 truncate text-[13px] text-zinc-200 xl:text-sm">
                                {card.recipientName || card.characterOrNote}
                              </div>
                            )}
                          </div>
                          <AwardBodyIcon
                            body="golden_globes"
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
              )}
            </motion.div>
          ) : (
            <motion.div
              key={`honors-tv-${year}`}
              initial={reducedMotion ? { opacity: 0 } : { opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={reducedMotion ? { opacity: 0 } : { opacity: 0, y: -6 }}
              transition={{ duration: 0.24, ease: CINEMA_EASE }}
              className="space-y-8"
            >
              {tvActingHonors.length > 0 && renderActingGrid(tvActingHonors)}

              {tvTopSeriesHonors.length > 0 && (
                <div className="space-y-4">
                  <div className="text-[13px] font-medium tracking-[0.12em] text-[var(--award-accent-primary)]">
                    {lang === 'zh' ? '剧集大奖' : 'SERIES HONORS'}
                  </div>
                  <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
                    {tvTopSeriesHonors.map((item) => {
                      const f = item.film;
                      const fk = filmKeyOf(f);
                      const lit = isKeyLit(fk);
                      const dimmed = spotlightKey !== null && !lit;
                      const title =
                        lang === 'zh' ? f.titleZh || f.titleOriginal : f.titleOriginal;
                      const metaParts = [
                        f.network || f.studios[0] || null,
                        lang === 'zh'
                          ? `${f.winsCount} 项获奖 / ${f.nominationsCount} 项提名`
                          : `${f.winsCount} wins / ${f.nominationsCount} noms`,
                      ].filter(Boolean);
                      return (
                        <button
                          key={`${item.categoryKey}-${fk}`}
                          type="button"
                          onMouseEnter={() => handleHoverSpotlight(fk)}
                          onMouseLeave={() => handleHoverSpotlight(null)}
                          onClick={() =>
                            onOpenDossier(
                              f.tmdbId,
                              year,
                              f.titleOriginal || f.titleZh,
                              'tv'
                            )
                          }
                          className={`cinema-card-motion group relative aspect-video w-full overflow-hidden rounded-2xl bg-[#0B0C10] text-left ${
                            lit
                              ? `-translate-y-1 ${GLOBE_SHADOW_LIT}`
                              : dimmed
                                ? 'opacity-45'
                                : `hover:-translate-y-1 ${GLOBE_SHADOW_HOVER}`
                          }`}
                        >
                          {f.backdropUrl || f.posterUrl ? (
                            <div className="cinema-scrim-mask pointer-events-none absolute inset-x-0 top-0 bottom-[1px] overflow-hidden">
                              <CinemaImage
                                src={resolveMediaUrl(f.backdropUrl || f.posterUrl, 680)}
                                alt={title}
                                blurhash={f.blurhash}
                                dominantColor={f.dominantColor}
                                className="h-full w-full"
                                imgClassName="cinema-img-motion object-cover opacity-100 group-hover:scale-105"
                              />
                            </div>
                          ) : (
                            <div className="relative flex h-full w-full items-center justify-center bg-gradient-to-br from-[#1F1716] via-[#131112] to-[#0D0E11] p-6">
                              <AwardBodyIcon
                                body="golden_globes"
                                size={64}
                                className="text-[var(--award-accent-muted)]/14"
                              />
                            </div>
                          )}

                          <div
                            aria-hidden="true"
                            className="pointer-events-none absolute inset-0"
                            style={{
                              background:
                                'linear-gradient(to top, #0B0C10 0%, #0B0C10 4%, rgba(11,12,16,0.92) 28%, rgba(11,12,16,0.34) 56%, transparent 100%)',
                            }}
                          />

                          <span className="absolute left-3.5 top-3.5 rounded-full bg-[#0B0C10]/86 px-3 py-1 text-[13px] font-medium text-[var(--award-accent-bright)]">
                            {lang === 'zh' ? item.categoryNameZh : item.categoryNameEn}
                          </span>

                          <div className="absolute inset-x-4 bottom-4 flex items-end justify-between gap-2">
                            <div className="min-w-0">
                              <div className="truncate text-lg font-semibold tracking-tight text-white xl:text-[20px]">
                                {title}
                              </div>
                              <div className="mt-0.5 truncate text-[13px] tabular-nums text-zinc-200 xl:text-sm">
                                {metaParts.join(' · ')}
                              </div>
                            </div>
                            <AwardBodyIcon
                              body="golden_globes"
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
            </motion.div>
          )}
        </AnimatePresence>
      </section>
    </div>
  );
});
