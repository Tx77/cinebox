import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { ArrowRight, ArrowUpRight, X } from 'lucide-react';
import {
  EMMY_TRACKS,
  formatCeremonyOrdinal,
  type AwardCeremonyDetail,
  type AwardFilmQueueItem,
  type AwardHonorCard,
  type EmmyTrackKey,
} from '@cinebox/shared';
import { resolveMediaUrl } from '../../lib/api';
import { CINEMA_EASE, TAB_SPRING } from '../../lib/motion';
import { CinemaImage } from '../CinemaImage';
import { ApertureDial } from './ApertureDial';
import { AwardBodyIcon } from './AwardBodyIcon';
import { TypographicScoreMatrix, computeCriticsAndAudience } from './FocusScaleAndMatrix';

const AUTO_SLIDE_MS = 7500;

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

const BAR_SHADES = [
  '#F4F0E8',
  '#C4BFB5',
  '#9A958C',
  '#706C65',
  '#4E4B46',
];

function useIsDesktopLg(): boolean {
  const [matches, setMatches] = useState(() =>
    typeof window !== 'undefined' && window.matchMedia ? window.matchMedia('(min-width: 1024px)').matches : true
  );
  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const mq = window.matchMedia('(min-width: 1024px)');
    const onChange = () => setMatches(mq.matches);
    onChange();
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);
  return matches;
}

interface EmmyTrackWorkbenchProps {
  year: number;
  ceremonyNumber: number;
  detail: AwardCeremonyDetail;
  activeTrack: EmmyTrackKey;
  onSelectTrack: (track: EmmyTrackKey) => void;
  onOpenDossier: (tmdbId: number | null, year: number, title?: string | null) => void;
  pauseExternally?: boolean;
  lang: 'zh' | 'en';
}

/**
 * Signature Emmys Screen 2 & 3: Channel Workbench + Network Dominance Scale.
 *   A. Editorial headline + interactive Network Dominance proportional light-bar
 *   B. 3-Track channel bar synced with the Hero Triptych -> 12-col magazine split
 *      with quiet optical 7.5s auto-rotation + synced hairline progress bar inside active index row
 *   C. Directly coupled 5-col 3:4 Directing & Acting portraits for the active track
 *   D. Writing-first 4-col 16:9 Guest & Craft gallery (fully expanded by default)
 */
export const EmmyTrackWorkbench = memo(function EmmyTrackWorkbench({
  year,
  ceremonyNumber,
  detail,
  activeTrack,
  onSelectTrack,
  onOpenDossier,
  pauseExternally = false,
  lang,
}: EmmyTrackWorkbenchProps) {
  const workbenchRef = useRef<HTMLDivElement | null>(null);
  const slideRemainingRef = useRef<number>(AUTO_SLIDE_MS);
  const slideStartedAtRef = useRef<number>(Date.now());
  const prevProgressKeyRef = useRef<string>('');
  const hoverLeaveTimer = useRef<number | null>(null);

  const isDesktopLg = useIsDesktopLg();
  const [spotlightTmdbId, setSpotlightTmdbId] = useState<number | null>(null);
  const [hoveredRowKey, setHoveredRowKey] = useState<string | null>(null);
  const [networkFilter, setNetworkFilter] = useState<string | null>(null);
  const [craftTabSelected, setCraftTabSelected] = useState(false);
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const [hovered, setHovered] = useState(false);
  const [inView, setInView] = useState(true);
  const [reducedMotion, setReducedMotion] = useState(false);

  const handleHoverFilm = useCallback((tmdbId: number | null) => {
    if (hoverLeaveTimer.current) {
      window.clearTimeout(hoverLeaveTimer.current);
      hoverLeaveTimer.current = null;
    }
    if (tmdbId === null) {
      hoverLeaveTimer.current = window.setTimeout(() => {
        setSpotlightTmdbId(null);
      }, 60);
    } else {
      setSpotlightTmdbId(tmdbId);
    }
  }, []);

  useEffect(() => {
    return () => {
      if (hoverLeaveTimer.current) window.clearTimeout(hoverLeaveTimer.current);
    };
  }, []);

  // Respect prefers-reduced-motion
  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    const sync = () => setReducedMotion(mq.matches);
    sync();
    mq.addEventListener('change', sync);
    return () => mq.removeEventListener('change', sync);
  }, []);

  // Pause auto-rotation when scrolled out of view
  useEffect(() => {
    const el = workbenchRef.current;
    if (!el || typeof IntersectionObserver === 'undefined') return;
    const io = new IntersectionObserver(
      (entries) => {
        const entry = entries[0];
        if (entry) setInView(entry.isIntersecting);
      },
      { threshold: 0.15 }
    );
    io.observe(el);
    return () => io.disconnect();
  }, []);

  // Reset local states on year change
  useEffect(() => {
    setNetworkFilter(null);
    setCraftTabSelected(false);
    setSelectedKey(null);
    setHoveredRowKey(null);
    slideRemainingRef.current = AUTO_SLIDE_MS;
  }, [year]);

  // Reset selection & timer on track switch
  useEffect(() => {
    setCraftTabSelected(false);
    setSelectedKey(null);
    setHoveredRowKey(null);
    slideRemainingRef.current = AUTO_SLIDE_MS;
  }, [activeTrack]);

  const networks = detail.networkBreakdown ?? [];
  const topNetworks = networks.slice(0, 5);
  const totalTopWins = Math.max(
    1,
    topNetworks.reduce((sum, n) => sum + Math.max(0, n.wins), 0)
  );

  const craftOnlyFilms = useMemo(
    () => detail.winningFilms.filter((f) => !f.track),
    [detail.winningFilms]
  );
  const isCraftTab = !networkFilter && craftTabSelected && craftOnlyFilms.length > 0;

  const channelFilms = useMemo(() => {
    if (networkFilter) {
      return detail.winningFilms.filter((f) => f.network === networkFilter);
    }
    if (isCraftTab) {
      return craftOnlyFilms;
    }
    return detail.winningFilms.filter((f) => f.track === activeTrack);
  }, [detail.winningFilms, activeTrack, networkFilter, isCraftTab, craftOnlyFilms]);

  const featuredFilm: AwardFilmQueueItem | null = useMemo(() => {
    if (channelFilms.length === 0) return null;
    if (selectedKey) {
      const hit = channelFilms.find((f) => filmKeyOf(f.tmdbId, f.titleOriginal) === selectedKey);
      if (hit) return hit;
    }
    return channelFilms.find((f) => f.isBestPictureWinner) ?? channelFilms[0];
  }, [channelFilms, selectedKey]);

  const featuredKey = featuredFilm
    ? filmKeyOf(featuredFilm.tmdbId, featuredFilm.titleOriginal)
    : '';
  const activeIdx = Math.max(
    0,
    channelFilms.findIndex((f) => filmKeyOf(f.tmdbId, f.titleOriginal) === featuredKey)
  );

  const canAutoPlay = channelFilms.length > 1 && !reducedMotion;
  const isPaused = !canAutoPlay || hovered || pauseExternally || !inView;

  const stepFilm = useCallback(
    (delta: 1 | -1) => {
      if (channelFilms.length <= 1) return;
      const nextIdx = (activeIdx + delta + channelFilms.length) % channelFilms.length;
      const next = channelFilms[nextIdx];
      if (next) {
        slideRemainingRef.current = AUTO_SLIDE_MS;
        setSelectedKey(filmKeyOf(next.tmdbId, next.titleOriginal));
      }
    },
    [channelFilms, activeIdx]
  );

  const progressKey = `${year}-${networkFilter ?? (isCraftTab ? 'craft' : activeTrack)}-${featuredKey}`;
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

  const actingHonors = useMemo(() => {
    if (isCraftTab) return [];
    const orderMap = new Map<string, number>([
      [`best_${activeTrack}_actor`, 0],
      [`best_${activeTrack}_actress`, 1],
      [`best_${activeTrack}_directing`, 2],
      [`best_${activeTrack}_supporting_actor`, 3],
      [`best_${activeTrack}_supporting_actress`, 4],
    ]);
    return detail.actingDirectingWinners
      .filter((c) => c.track === activeTrack)
      .sort((a, b) => (orderMap.get(a.categoryKey) ?? 99) - (orderMap.get(b.categoryKey) ?? 99));
  }, [detail.actingDirectingWinners, activeTrack, isCraftTab]);

  const craftHonors = useMemo(() => {
    if (isCraftTab) {
      return detail.craftWinners.filter((c) => !c.track);
    }
    const writing = detail.craftWinners.filter(
      (c) => c.track === activeTrack && c.categoryKey.includes('writing')
    );
    const guest = detail.craftWinners.filter(
      (c) => c.track === activeTrack && c.categoryKey.includes('guest')
    );
    const general = detail.craftWinners.filter((c) => !c.track);
    return [...writing, ...guest, ...general];
  }, [detail.craftWinners, activeTrack, isCraftTab]);

  const isHonorLit = (card: AwardHonorCard) =>
    spotlightTmdbId !== null && card.tmdbId !== null && card.tmdbId === spotlightTmdbId;

  const trackWinCounts = useMemo(() => {
    const map: Record<EmmyTrackKey, number> = { drama: 0, comedy: 0, limited: 0 };
    for (const f of detail.winningFilms) {
      if (f.track === 'drama' || f.track === 'comedy' || f.track === 'limited') {
        map[f.track] += 1;
      }
    }
    return map;
  }, [detail.winningFilms]);

  const featuredTitle = featuredFilm
    ? lang === 'zh'
      ? featuredFilm.titleZh || featuredFilm.titleOriginal
      : featuredFilm.titleOriginal
    : '';
  const featuredSub =
    featuredFilm && lang === 'zh' && featuredFilm.titleZh && featuredFilm.titleOriginal !== featuredFilm.titleZh
      ? featuredFilm.titleOriginal
      : null;
  const featuredHasScores = featuredFilm
    ? (() => {
        const s = computeCriticsAndAudience(featuredFilm.ratings);
        return s.criticsScore != null || s.audienceDisplay10 != null;
      })()
    : false;
  const featuredTrackMeta = featuredFilm?.track
    ? EMMY_TRACKS.find((t) => t.key === featuredFilm.track)
    : null;
  const featuredTrackLabel = featuredTrackMeta
    ? lang === 'zh'
      ? featuredTrackMeta.key === 'limited'
        ? '限定剧'
        : `${featuredTrackMeta.shortZh}类`
      : featuredTrackMeta.shortEn
    : lang === 'zh'
      ? '视听工艺'
      : 'Craft';
  const idxText = `${String(activeIdx + 1).padStart(2, '0')} / ${String(channelFilms.length).padStart(2, '0')}`;

  return (
    <div className="mx-auto max-w-[1600px] space-y-14 px-4 pt-10 md:px-10 md:pt-12">
      {/* =====================================================================
          SECTION A · Editorial Headline + Television Network Dominance Scale
          ===================================================================== */}
      <section className="space-y-5">
        <div className="flex flex-col justify-between gap-4 lg:flex-row lg:items-end">
          <div className="min-w-0">
            <div className="text-xs xl:text-[13px] font-medium uppercase tracking-[0.2em] text-[var(--award-accent-muted)]">
              {formatCeremonyOrdinal(ceremonyNumber).toUpperCase()} PRIMETIME EMMYS · {year}
            </div>
            <h2 className="mt-1.5 text-2xl font-semibold leading-snug tracking-tight text-white md:text-[28px] xl:text-[34px]">
              {detail.ceremony.editorialTagline ||
                (detail.ceremony.highlights?.biggestWinner
                  ? lang === 'zh'
                    ? `第 ${ceremonyNumber} 届艾美奖 · 《${detail.ceremony.highlights.biggestWinner.titleZh || detail.ceremony.highlights.biggestWinner.titleEn}》领跑 ${detail.ceremony.highlights.biggestWinner.wins} 项大奖`
                    : `${formatCeremonyOrdinal(ceremonyNumber)} Emmys · ${detail.ceremony.highlights.biggestWinner.titleEn} (${detail.ceremony.highlights.biggestWinner.wins} Wins)`
                  : lang === 'zh'
                    ? `第 ${ceremonyNumber} 届黄金时段艾美奖`
                    : `${formatCeremonyOrdinal(ceremonyNumber)} Primetime Emmy Awards`)}
            </h2>
          </div>

          {detail.ceremony.highlights?.biggestWinner && (
            <span className="self-start rounded-full border border-[var(--award-accent-border)] bg-[var(--award-accent-glow)] px-4 py-1.5 text-xs xl:text-[13px] tabular-nums text-[var(--award-accent-bright)] lg:self-auto">
              {lang === 'zh' ? '当届最大赢家' : 'Most Wins'} ·{' '}
              {detail.ceremony.highlights.biggestWinner.titleZh ||
                detail.ceremony.highlights.biggestWinner.titleEn}{' '}
              {detail.ceremony.highlights.biggestWinner.wins}
              {lang === 'zh' ? ' 奖' : 'W'}
            </span>
          )}
        </div>

        {/* Network Dominance Proportional Light-Bar */}
        {topNetworks.length > 0 && (
          <div className="space-y-3 border-y border-white/[0.08] py-4">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs xl:text-[13px]">
              <span className="font-medium uppercase tracking-[0.18em] text-zinc-300">
                {lang === 'zh' ? '电视网获奖分布' : 'NETWORKS & PLATFORMS'}
              </span>
              {networkFilter && (
                <button
                  type="button"
                  onClick={() => {
                    setNetworkFilter(null);
                    setSelectedKey(null);
                    slideRemainingRef.current = AUTO_SLIDE_MS;
                  }}
                  className="inline-flex items-center gap-1 text-xs xl:text-[13px] text-[var(--award-accent-bright)] hover:underline"
                >
                  <span>
                    {lang === 'zh' ? `清除「${networkFilter}」` : `Clear ${networkFilter}`}
                  </span>
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>

            <div className="flex h-2 w-full gap-[2px] overflow-hidden rounded-full bg-white/[0.06]">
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
                      backgroundColor: isAct ? '#F4F0E8' : BAR_SHADES[i] || '#4E4B46',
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
                      className="h-2 w-2 rounded-full"
                      style={{ backgroundColor: isAct ? '#F4F0E8' : BAR_SHADES[i] || '#4E4B46' }}
                    />
                    <span className="font-medium">{nb.network}</span>
                    <span className={isAct ? 'text-[var(--award-accent-bright)]/85' : 'text-zinc-300'}>
                      {lang === 'zh' ? `${nb.wins} 奖` : `${nb.wins}W`}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </section>

      {/* =====================================================================
          SECTION B · 3-Track Channel Workbench (12-col Split + Auto-Rotation)
          ===================================================================== */}
      <section
        ref={workbenchRef}
        onMouseEnter={() => setHovered(true)}
        onMouseLeave={() => {
          setHovered(false);
          handleHoverFilm(null);
        }}
        className="space-y-6"
      >
        {/* Architectural Track Channel Bar */}
        <div className="flex flex-wrap items-end justify-between gap-4 border-b border-white/[0.1]">
          <div className="no-scrollbar flex items-center gap-7 overflow-x-auto sm:gap-10">
            {EMMY_TRACKS.map((tr, idx) => {
              const isAct = !networkFilter && !isCraftTab && activeTrack === tr.key;
              return (
                <button
                  key={tr.key}
                  type="button"
                  onClick={() => {
                    setNetworkFilter(null);
                    setCraftTabSelected(false);
                    onSelectTrack(tr.key);
                  }}
                  className={`relative flex shrink-0 items-baseline gap-2.5 pb-3.5 text-left transition ${
                    isAct ? 'text-white' : 'text-zinc-300/80 hover:text-white'
                  }`}
                >
                  <span
                    className={`text-xs xl:text-[13px] font-medium tabular-nums ${
                      isAct ? 'text-[var(--award-accent-bright)]' : 'text-zinc-400'
                    }`}
                  >
                    {String(idx + 1).padStart(2, '0')}
                  </span>
                  <span className="text-lg font-semibold tracking-tight xl:text-xl">
                    {lang === 'zh' ? tr.shortZh : tr.shortEn}
                  </span>
                  <span className="hidden text-xs uppercase tracking-[0.16em] text-zinc-400 sm:inline">
                    {tr.shortEn}
                  </span>
                  <span className="text-xs xl:text-[13px] tabular-nums text-zinc-400">
                    {trackWinCounts[tr.key]}
                  </span>
                  {isAct && (
                    <motion.span
                      layoutId="emmy-workbench-track-line"
                      transition={TAB_SPRING}
                      className="absolute inset-x-0 bottom-0 h-[1.5px] bg-[var(--award-accent-bright)]"
                    />
                  )}
                </button>
              );
            })}
            {craftOnlyFilms.length > 0 && (
              <button
                key="craft-only"
                type="button"
                onClick={() => {
                  setNetworkFilter(null);
                  setCraftTabSelected(true);
                  setSelectedKey(null);
                  slideRemainingRef.current = AUTO_SLIDE_MS;
                }}
                className={`relative flex shrink-0 items-baseline gap-2.5 pb-3.5 text-left transition ${
                  isCraftTab ? 'text-white' : 'text-zinc-300/80 hover:text-white'
                }`}
              >
                <span
                  className={`text-xs xl:text-[13px] font-medium tabular-nums ${
                    isCraftTab ? 'text-[var(--award-accent-bright)]' : 'text-zinc-400'
                  }`}
                >
                  04
                </span>
                <span className="text-lg font-semibold tracking-tight xl:text-xl">
                  {lang === 'zh' ? '工艺' : 'Craft'}
                </span>
                <span className="hidden text-xs uppercase tracking-[0.16em] text-zinc-400 sm:inline">
                  Craft
                </span>
                <span className="text-xs xl:text-[13px] tabular-nums text-zinc-400">
                  {craftOnlyFilms.length}
                </span>
                {isCraftTab && (
                  <motion.span
                    layoutId="emmy-workbench-track-line"
                    transition={TAB_SPRING}
                    className="absolute inset-x-0 bottom-0 h-[1.5px] bg-[var(--award-accent-bright)]"
                  />
                )}
              </button>
            )}
          </div>

          {networkFilter && (
            <div className="pb-3 text-[13px] tabular-nums text-[var(--award-accent-bright)]">
              {lang === 'zh'
                ? `已筛选 ${networkFilter} · ${channelFilms.length} 部获奖剧集`
                : `${networkFilter} · ${channelFilms.length} winning series`}
            </div>
          )}
        </div>

        {/* 12-Col Editorial Split: Left Auto-Rotating Stage + Right Borderless Index */}
        {featuredFilm ? (
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-12 lg:gap-8">
            {/* Left 8 cols: Featured Series Stage */}
            <div className="relative isolate flex flex-col justify-end overflow-hidden rounded-3xl border border-white/[0.08] bg-[#0D0F14] lg:col-span-8 lg:min-h-[500px]">
              {/* Quiet top-right counter */}
              <div className="pointer-events-none absolute right-6 top-5 z-20 text-xs font-light tracking-[0.2em] tabular-nums text-zinc-200/85 md:text-sm">
                {idxText}
              </div>

              {/* Backdrop with optical film dissolve + Ken Burns */}
              <div className="relative aspect-video w-full overflow-hidden lg:absolute lg:inset-0 lg:aspect-auto lg:h-full">
                <AnimatePresence mode="sync" initial={false}>
                  <motion.div
                    key={`wb-bg-${progressKey}`}
                    initial={reducedMotion ? { opacity: 0 } : { opacity: 0, scale: 1.055 }}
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
                        src={resolveMediaUrl(featuredFilm.backdropUrl || featuredFilm.posterUrl, 1280)}
                        alt={featuredTitle}
                        blurhash={featuredFilm.blurhash}
                        dominantColor={featuredFilm.dominantColor}
                        priority
                        className="h-full w-full"
                        imgClassName="object-cover object-center"
                      />
                    ) : (
                      <div className="flex h-full w-full items-center justify-center bg-gradient-to-br from-[#19191B] via-[#121214] to-[#0D0F14]">
                        <AwardBodyIcon
                          body="emmys"
                          size={92}
                          className="text-[var(--award-accent-muted)]/18"
                        />
                      </div>
                    )}
                  </motion.div>
                </AnimatePresence>

                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-0 hidden bg-gradient-to-r from-[#0D0F14]/96 via-[#0D0F14]/80 via-48% to-transparent lg:block"
                />
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-0"
                  style={{
                    background:
                      'linear-gradient(to bottom, rgba(13,15,20,0.22) 0%, rgba(13,15,20,0.52) 56%, #0D0F14 96%, #0D0F14 100%)',
                  }}
                />

                {/* Mobile compact dial */}
                {!isDesktopLg && (
                  <div className="absolute right-3 bottom-3 z-10 rounded-full bg-[#0B0C10]/78 p-0.5 ring-1 ring-white/[0.06]">
                    <ApertureDial
                      wins={featuredFilm.winsCount}
                      nominations={featuredFilm.nominationsCount}
                      size={76}
                      lang={lang}
                      compact
                    />
                  </div>
                )}
              </div>

              {/* Copy & Desktop Dial */}
              <div className="relative z-10 flex items-end justify-between gap-6 px-6 pt-4 pb-7 lg:p-11">
                <AnimatePresence mode="wait" initial={false}>
                  <motion.div
                    key={`wb-copy-${progressKey}`}
                    initial={reducedMotion ? { opacity: 0 } : { opacity: 0, y: 12 }}
                    animate={reducedMotion ? { opacity: 1 } : { opacity: 1, y: 0 }}
                    exit={reducedMotion ? { opacity: 0 } : { opacity: 0, y: -8 }}
                    transition={{ duration: 0.36, ease: CINEMA_EASE }}
                    className="min-w-0 max-w-xl"
                  >
                    <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs xl:text-[13px] font-medium uppercase tracking-[0.18em] text-[var(--award-accent-primary)] tabular-nums">
                      <span>{featuredTrackLabel}</span>
                      {featuredFilm.network && (
                        <>
                          <span className="text-zinc-500">·</span>
                          <span className="text-[var(--award-accent-bright)]">{featuredFilm.network}</span>
                        </>
                      )}
                      {featuredFilm.isBestPictureWinner && (
                        <>
                          <span className="text-zinc-500">·</span>
                          <span className="text-[var(--award-accent-bright)]">
                            {lang === 'zh'
                              ? featuredTrackMeta?.key === 'limited'
                                ? '最佳限定剧'
                                : '最佳剧集'
                              : 'TOP WINNER'}
                          </span>
                        </>
                      )}
                    </div>

                    <h3 className="mt-2.5 text-[clamp(1.9rem,3.2vw,3.35rem)] font-bold leading-[1.08] tracking-tight text-white">
                      {featuredTitle}
                    </h3>
                    {featuredSub && (
                      <div className="mt-1.5 text-base font-light uppercase tracking-[0.14em] text-zinc-200/90 lg:text-xl">
                        {featuredSub}
                      </div>
                    )}

                    {featuredFilm.wonCategories.length > 0 && (
                      <p className="mt-3.5 text-sm leading-relaxed text-zinc-200/95 xl:text-[15px]">
                        {featuredFilm.wonCategories.slice(0, 5).join(' · ')}
                        {featuredFilm.wonCategories.length > 5
                          ? ` · +${featuredFilm.wonCategories.length - 5}`
                          : ''}
                      </p>
                    )}

                    {featuredHasScores && (
                      <div className="mt-4">
                        <TypographicScoreMatrix ratings={featuredFilm.ratings} lang={lang} />
                      </div>
                    )}

                    <div className="mt-6">
                      <button
                        type="button"
                        onClick={() => onOpenDossier(featuredFilm.tmdbId, year, featuredFilm.titleOriginal || featuredFilm.titleZh)}
                        className="inline-flex items-center gap-2 rounded-full bg-white px-6 py-3 text-sm font-semibold text-[#0B0C10] shadow-lg transition hover:bg-zinc-200"
                      >
                        {lang === 'zh' ? '查看获奖档案' : 'View Dossier'}
                        <ArrowRight className="h-4 w-4" />
                      </button>
                    </div>
                  </motion.div>
                </AnimatePresence>

                {isDesktopLg && (
                  <div className="shrink-0 rounded-full bg-[#0B0C10]/78 p-1.5 ring-1 ring-white/[0.06]">
                    <ApertureDial
                      wins={featuredFilm.winsCount}
                      nominations={featuredFilm.nominationsCount}
                      size={148}
                      lang={lang}
                    />
                  </div>
                )}
              </div>
            </div>

            {/* Right 4 cols: Borderless Magazine Index with Synced Progress Bar */}
            <div className="flex flex-col lg:col-span-4">
              <div className="mb-2.5 flex items-center justify-between text-xs uppercase tracking-[0.18em] text-zinc-300">
                <span>
                  {networkFilter
                    ? lang === 'zh'
                      ? `${networkFilter} 获奖剧集`
                      : `${networkFilter} WINNERS`
                    : isCraftTab
                      ? lang === 'zh'
                        ? '工艺获奖剧集'
                        : 'CRAFT WINNERS'
                      : lang === 'zh'
                        ? `${activeTrack === 'limited' ? '限定剧' : activeTrack === 'comedy' ? '喜剧类' : '剧情类'}获奖剧集`
                        : 'WINNING SERIES'}
                </span>
                <span className="tabular-nums text-zinc-400">{channelFilms.length}</span>
              </div>

              <div
                onMouseLeave={() => {
                  setHoveredRowKey(null);
                  handleHoverFilm(null);
                }}
                className="divide-y divide-white/[0.07] border-t border-white/[0.1]"
              >
                {channelFilms.map((film, idx) => {
                  const k = filmKeyOf(film.tmdbId, film.titleOriginal);
                  const isAct = k === featuredKey;
                  const isRowHovered = hoveredRowKey === k;
                  const title =
                    lang === 'zh' ? film.titleZh || film.titleOriginal : film.titleOriginal;
                  return (
                    <div
                      key={k}
                      onMouseEnter={() => {
                        setHoveredRowKey(k);
                        handleHoverFilm(film.tmdbId);
                      }}
                      className="group relative flex items-center justify-between gap-3 py-3.5 pl-3.5 pr-2"
                    >
                      {isAct && (
                        <motion.span
                          layoutId="emmy-index-active-bg"
                          transition={TAB_SPRING}
                          aria-hidden="true"
                          className="pointer-events-none absolute inset-0 bg-[var(--award-accent-glow)]"
                        />
                      )}
                      {isRowHovered && (
                        <motion.span
                          layoutId="emmy-index-hover-bg"
                          transition={TAB_SPRING}
                          aria-hidden="true"
                          className="pointer-events-none absolute inset-0 bg-white/[0.06]"
                        />
                      )}
                      {isRowHovered && (
                        <motion.span
                          layoutId="emmy-index-hover-bar"
                          transition={TAB_SPRING}
                          aria-hidden="true"
                          className="pointer-events-none absolute left-0 top-2.5 bottom-2.5 z-[15] w-[2px] rounded-full bg-white/40"
                        />
                      )}
                      {isAct && (
                        <motion.span
                          layoutId="emmy-index-active-bar"
                          transition={TAB_SPRING}
                          aria-hidden="true"
                          className="pointer-events-none absolute left-0 top-2.5 bottom-2.5 z-20 w-[2px] rounded-full bg-[var(--award-accent-bright)]"
                        />
                      )}

                      <button
                        type="button"
                        onClick={() => {
                          slideRemainingRef.current = AUTO_SLIDE_MS;
                          setSelectedKey(k);
                        }}
                        className="relative z-10 flex min-w-0 flex-1 items-baseline gap-3 text-left"
                      >
                        <span
                          className={`shrink-0 text-xs xl:text-[13px] font-medium tabular-nums ${
                            isAct ? 'text-[var(--award-accent-bright)]' : 'text-zinc-400'
                          }`}
                        >
                          {String(idx + 1).padStart(2, '0')}
                        </span>
                        <div className="min-w-0 flex-1">
                          <div
                            className={`truncate text-[15px] xl:text-base ${
                              isAct
                                ? 'font-semibold text-white'
                                : 'font-medium text-zinc-200 group-hover:text-white'
                            }`}
                          >
                            {title}
                          </div>
                          <div className="mt-1 flex items-center gap-2 text-xs xl:text-[13px] tabular-nums text-zinc-300">
                            {film.network && <span>{film.network}</span>}
                            {film.network && <span className="text-zinc-500">·</span>}
                            <span
                              className={
                                isAct ? 'text-[var(--award-accent-bright)]' : 'text-zinc-300'
                              }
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
                          onClick={() => onOpenDossier(film.tmdbId, year, film.titleOriginal || film.titleZh)}
                          className="relative z-10 flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-zinc-400 transition hover:bg-white/10 hover:text-[var(--award-accent-bright)]"
                        >
                          <ArrowUpRight className="h-4 w-4" />
                        </button>
                      )}

                      {/* Synchronized auto-rotation hairline progress bar on active row */}
                      {isAct && canAutoPlay && (
                        <div className="pointer-events-none absolute inset-x-0 bottom-0 z-20 h-[2px] overflow-hidden bg-white/[0.08]">
                          <div
                            key={`wb-prog-${progressKey}`}
                            className="hero-progress-bar h-full w-full bg-[var(--award-accent-bright)]"
                            style={{ animationPlayState: isPaused ? 'paused' : 'running' }}
                          />
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        ) : (
          <div className="rounded-2xl border border-white/[0.06] bg-[#0D0F14] py-14 text-center text-sm text-zinc-400">
            {lang === 'zh' ? '当前筛选下暂无获奖剧集' : 'No winning series match the current filter'}
          </div>
        )}

        {/* Directly coupled 5-column 3:4 Directing & Acting Portraits for activeTrack */}
        {actingHonors.length > 0 && (
          <div className="pt-4">
            <div className="mb-5 flex items-baseline justify-between">
              <div className="flex items-baseline gap-3">
                <h3 className="text-[22px] font-semibold tracking-tight text-white md:text-[26px]">
                  {lang === 'zh' ? '表演与导演荣誉' : 'Directing & Acting Honors'}
                </h3>
                <span className="text-xs xl:text-[13px] uppercase tracking-[0.18em] text-[var(--award-accent-primary)]">
                  {lang === 'zh'
                    ? EMMY_TRACKS.find((t) => t.key === activeTrack)?.shortZh
                    : EMMY_TRACKS.find((t) => t.key === activeTrack)?.shortEn}
                </span>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3.5 sm:grid-cols-3 lg:grid-cols-5">
              {actingHonors.map((card) => {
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
                      if (card.tmdbId || title) onOpenDossier(card.tmdbId, year, title);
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
                      <div className="pointer-events-none absolute inset-x-0 top-0 bottom-[1px] overflow-hidden">
                        <CinemaImage
                          src={resolveMediaUrl(card.personProfileUrl)}
                          alt={card.recipientName || card.categoryNameZh}
                          className="h-full w-full"
                          imgClassName="object-cover object-top transition duration-500 group-hover:scale-105"
                        />
                      </div>
                    ) : (
                      <div className="flex h-full w-full items-center justify-center bg-gradient-to-br from-[#1B1B1D] via-[#131315] to-[#0D0E11]">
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
                        <AwardBodyIcon body="emmys" size={18} />
                      </div>
                    )}

                    <div className="absolute inset-x-4 bottom-4">
                      <div className="text-xs font-medium uppercase tracking-[0.12em] text-[var(--award-accent-primary)]">
                        {lang === 'zh' ? card.categoryNameZh : card.categoryNameEn}
                      </div>
                      <div className="mt-1 truncate text-base font-semibold text-white xl:text-[18px]">
                        {card.recipientName || '—'}
                      </div>
                      <div className="mt-0.5 truncate text-xs text-zinc-200 xl:text-[13px]">
                        《{lang === 'zh' ? card.filmTitleZh || card.filmTitleEn : card.filmTitleEn || card.filmTitleZh}》
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </section>

      {/* =====================================================================
          SECTION C · Writing (First!), Guest & Craft 16:9 Gallery (Fully Expanded)
          ===================================================================== */}
      {craftHonors.length > 0 && (
        <section>
          <div className="mb-5">
            <h2 className="text-[22px] font-semibold tracking-tight text-white md:text-[26px] xl:text-[28px]">
              {lang === 'zh' ? '编剧、客串与视听工艺' : 'Writing, Guest & Craft Honors'}
            </h2>
            <p className="mt-1 text-xs uppercase tracking-[0.2em] text-zinc-300/80">
              WRITING · GUEST · CINEMATOGRAPHY · SOUND · DESIGN
            </p>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
            {craftHonors.map((card, idx) => {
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
                    if (card.tmdbId || title) onOpenDossier(card.tmdbId, year, title);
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
                    <div className="pointer-events-none absolute inset-x-0 top-0 bottom-[1px] overflow-hidden">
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
                    <div className="relative flex h-full w-full items-center justify-center bg-gradient-to-br from-[#19191B] via-[#121214] to-[#0D0E11] p-6">
                      <div className="pointer-events-none absolute inset-3 rounded-xl border border-white/[0.06]" />
                      <AwardBodyIcon
                        body="emmys"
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
                        'linear-gradient(to top, #0B0C10 0%, #0B0C10 4%, rgba(11,12,16,0.92) 26%, rgba(11,12,16,0.36) 56%, transparent 100%)',
                    }}
                  />

                  <span className="absolute left-3.5 top-3.5 rounded-full bg-[#0B0C10]/76 px-3 py-1 text-xs font-medium text-[var(--award-accent-bright)] ring-1 ring-[var(--award-accent-border)]/45">
                    {lang === 'zh' ? card.categoryNameZh : card.categoryNameEn}
                  </span>

                  <div className="absolute inset-x-4 bottom-3.5 flex items-end justify-between gap-2">
                    <div className="min-w-0">
                      <div className="truncate text-base font-semibold tracking-tight text-white xl:text-[18px]">
                        {filmTitle}
                      </div>
                      {card.recipientName && (
                        <div className="mt-0.5 truncate text-xs text-zinc-200 xl:text-[13px]">
                          {card.recipientName}
                        </div>
                      )}
                    </div>
                    <AwardBodyIcon
                      body="emmys"
                      size={14}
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
        </section>
      )}
    </div>
  );
});
