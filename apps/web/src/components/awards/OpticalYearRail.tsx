import { memo, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, LayoutGroup, motion } from 'motion/react';
import { Drawer } from 'vaul';
import { ChevronLeft, ChevronRight, Grid3x3, X } from 'lucide-react';
import {
  formatCeremonyOrdinal,
  getAwardBodyMeta,
  type AwardBody,
  type AwardCeremonySummary,
} from '@cinebox/shared';
import { resolveMediaUrl } from '../../lib/api';
import { CINEMA_EASE, TAB_SPRING } from '../../lib/motion';
import { CinemaImage } from '../CinemaImage';
import { AwardBodyIcon } from './AwardBodyIcon';

interface OpticalYearRailProps {
  awardBody?: AwardBody;
  ceremonies: AwardCeremonySummary[];
  selectedYear: number;
  onSelectYear: (year: number) => void;
  onHoverYear?: (year: number) => void;
  viewMode: 'stage' | 'chronicle';
  onViewModeChange?: (mode: 'stage' | 'chronicle') => void;
  mode: 'hero' | 'sticky';
  lang: 'zh' | 'en';
}

/**
 * Optical magnetic year rail (1996–2026+) with snap-x, pointer drag, wheel horizontal scroll,
 * arrow keys, selected-year centering, hover prefetch, centered borderless 6-column editorial
 * index modal (zero scrollbars on PC!), and collapsed 44px bar + hairline vaul picker on mobile.
 */
export const OpticalYearRail = memo(function OpticalYearRail({
  awardBody = 'oscars',
  ceremonies,
  selectedYear,
  onSelectYear,
  onHoverYear,
  viewMode,
  onViewModeChange,
  mode,
  lang,
}: OpticalYearRailProps) {
  const meta = getAwardBodyMeta(awardBody);
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const dragState = useRef<{ down: boolean; startX: number; startLeft: number; moved: boolean }>({
    down: false,
    startX: 0,
    startLeft: 0,
    moved: false,
  });
  const [indexOpen, setIndexOpen] = useState(false);
  const [indexDecade, setIndexDecade] = useState<string | null>(null);
  const [previewYear, setPreviewYear] = useState<number>(selectedYear);
  const [mobileSheetOpen, setMobileSheetOpen] = useState(false);
  const [mobileDecade, setMobileDecade] = useState<string | null>(null);

  const ordered = useMemo(
    () => [...ceremonies].sort((a, b) => b.ceremonyYear - a.ceremonyYear),
    [ceremonies]
  );
  const availableDecades = useMemo(
    () =>
      [...new Set(ordered.map((c) => `${Math.floor(c.ceremonyYear / 10) * 10}s`))].sort(
        (a, b) => Number(b.slice(0, 4)) - Number(a.slice(0, 4))
      ),
    [ordered]
  );
  const indexFiltered = useMemo(() => {
    if (!indexDecade) return ordered;
    const min = Number(indexDecade.slice(0, 4));
    return ordered.filter((c) => c.ceremonyYear >= min && c.ceremonyYear <= min + 9);
  }, [ordered, indexDecade]);
  const mobileFiltered = useMemo(() => {
    if (!mobileDecade) return ordered;
    const min = Number(mobileDecade.slice(0, 4));
    return ordered.filter((c) => c.ceremonyYear >= min && c.ceremonyYear <= min + 9);
  }, [ordered, mobileDecade]);
  const activeIdx = Math.max(
    0,
    ordered.findIndex((c) => c.ceremonyYear === selectedYear)
  );
  const activeCeremony = ordered[activeIdx];
  const previewCeremony =
    ordered.find((c) => c.ceremonyYear === previewYear) ?? activeCeremony;

  // Reset preview to current year whenever the editorial index opens
  useEffect(() => {
    if (indexOpen) setPreviewYear(selectedYear);
  }, [indexOpen, selectedYear]);

  // Close editorial index modal on Escape
  useEffect(() => {
    if (!indexOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setIndexOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [indexOpen]);

  // Auto-center selected year button smoothly
  useEffect(() => {
    const container = scrollRef.current;
    if (!container) return;
    const btn = container.querySelector<HTMLButtonElement>(`[data-year="${selectedYear}"]`);
    if (!btn) return;
    const targetLeft = btn.offsetLeft - container.clientWidth / 2 + btn.clientWidth / 2;
    container.scrollTo({ left: Math.max(0, targetLeft), behavior: 'smooth' });
  }, [selectedYear, mode]);

  const stepYear = (delta: -1 | 1) => {
    const nextIdx = Math.max(0, Math.min(ordered.length - 1, activeIdx + delta));
    const target = ordered[nextIdx];
    if (target) onSelectYear(target.ceremonyYear);
  };

  const handleWheel = (e: React.WheelEvent<HTMLDivElement>) => {
    const el = scrollRef.current;
    if (!el) return;
    if (Math.abs(e.deltaY) > Math.abs(e.deltaX)) {
      el.scrollLeft += e.deltaY;
    }
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!scrollRef.current) return;
    dragState.current = {
      down: true,
      startX: e.clientX,
      startLeft: scrollRef.current.scrollLeft,
      moved: false,
    };
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragState.current.down || !scrollRef.current) return;
    const dx = e.clientX - dragState.current.startX;
    if (Math.abs(dx) > 5) dragState.current.moved = true;
    scrollRef.current.scrollLeft = dragState.current.startLeft - dx;
  };

  const handlePointerUp = () => {
    dragState.current.down = false;
    window.setTimeout(() => {
      dragState.current.moved = false;
    }, 30);
  };

  const yearLabelText = activeCeremony
    ? `${formatCeremonyOrdinal(activeCeremony.ceremonyNumber)} · ${activeCeremony.ceremonyYear}`
    : `${selectedYear}`;
  const earliestYear = ordered[ordered.length - 1]?.ceremonyYear;
  const latestYear = ordered[0]?.ceremonyYear;
  const earliestNum = ordered[ordered.length - 1]?.ceremonyNumber;
  const latestNum = ordered[0]?.ceremonyNumber;
  const indexHeadingZh =
    earliestNum && latestNum
      ? `第 ${earliestNum}–${latestNum} 届${meta.nameZh}典藏目录`
      : `${meta.nameZh}历届目录`;
  const indexHeadingEn =
    earliestNum && latestNum
      ? `${formatCeremonyOrdinal(earliestNum)}–${formatCeremonyOrdinal(latestNum)} ${meta.nameEn} Archive Index`
      : `${meta.nameEn} Archive Index`;

  // Shared centered editorial index modal (no scrollbars, 6 columns x 5-6 rows fits on one screen!)
  // Only build the 31-edition matrix DOM subtree while the modal is open.
  const editorialIndexModal =
    typeof document !== 'undefined'
      ? createPortal(
          <AnimatePresence>
            {indexOpen && (
            <motion.div
              key="optical-index-backdrop"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.18 }}
              onClick={() => setIndexOpen(false)}
              className="fixed inset-0 z-[130] flex items-center justify-center bg-black/78 px-6 py-6 backdrop-blur-md"
            >
                <motion.div
                  data-award-theme={awardBody}
                  role="dialog"
                  aria-modal="true"
                  aria-label={lang === 'zh' ? indexHeadingZh : indexHeadingEn}
                  initial={{ opacity: 0, y: 14, scale: 0.98 }}
                  animate={{ opacity: 1, y: 0, scale: 1 }}
                  exit={{ opacity: 0, y: 8, scale: 0.985 }}
                  transition={{ duration: 0.24, ease: CINEMA_EASE }}
                  onClick={(e) => e.stopPropagation()}
                  className="awards-typography relative flex max-h-[86vh] w-full max-w-5xl flex-col overflow-hidden rounded-3xl border border-white/[0.1] bg-[#0E1015]/96 shadow-[0_32px_90px_rgba(0,0,0,0.85)]"
                  style={{
                    backgroundImage:
                      'radial-gradient(ellipse 65% 45% at 50% 0%, var(--award-accent-ambient), transparent 72%)',
                  }}
                >
                  {/* Top Bar */}
                  <div className="flex shrink-0 items-center justify-between border-b border-white/[0.07] px-7 py-4">
                    <div className="flex items-center gap-3">
                      <AwardBodyIcon
                        body={awardBody}
                        size={18}
                        className="text-[var(--award-accent-primary)]"
                      />
                      <h3 className="text-base font-semibold tracking-tight text-white">
                        {lang === 'zh' ? indexHeadingZh : indexHeadingEn}
                      </h3>
                      {earliestYear && latestYear && (
                        <span className="rounded-full bg-white/[0.05] px-2.5 py-0.5 text-[11px] tabular-nums text-zinc-400">
                          {earliestYear} – {latestYear} · {ordered.length} {lang === 'zh' ? '届' : 'editions'}
                        </span>
                      )}
                    </div>
                    <button
                      type="button"
                      aria-label={lang === 'zh' ? '关闭' : 'Close'}
                      onClick={() => setIndexOpen(false)}
                      className="flex h-8 w-8 items-center justify-center rounded-full border border-white/10 bg-white/[0.04] text-zinc-300 transition hover:bg-white/12 hover:text-white"
                    >
                      <X className="h-4 w-4" />
                    </button>
                  </div>

                  {/* Borderless Live Hover Preview Strip */}
                  {previewCeremony && (
                    <div className="flex shrink-0 items-center gap-6 border-b border-white/[0.07] px-7 py-4">
                      <div className="relative aspect-video w-[184px] shrink-0 overflow-hidden rounded-xl bg-[#151820]">
                        {previewCeremony.bestPicture?.backdropUrl ||
                        previewCeremony.bestPicture?.posterUrl ? (
                          <CinemaImage
                            src={resolveMediaUrl(
                              previewCeremony.bestPicture.backdropUrl ||
                                previewCeremony.bestPicture.posterUrl,
                              420
                            )}
                            alt={
                              previewCeremony.bestPicture.titleZh ||
                              previewCeremony.bestPicture.titleEn ||
                              ''
                            }
                            blurhash={previewCeremony.bestPicture.blurhash}
                            dominantColor={previewCeremony.bestPicture.dominantColor}
                            keepPreviousImage
                            className="h-full w-full"
                            imgClassName="object-cover"
                          />
                        ) : (
                          <div className="flex h-full w-full items-center justify-center">
                            <AwardBodyIcon
                              body={awardBody}
                              size={28}
                              className="text-[var(--award-accent-muted)]/45"
                            />
                          </div>
                        )}
                      </div>

                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
                          <span className="text-3xl font-extralight leading-none tracking-tight tabular-nums text-[var(--award-accent-bright)]">
                            {formatCeremonyOrdinal(previewCeremony.ceremonyNumber)}
                          </span>
                          <span className="text-xl font-light tabular-nums text-zinc-300">
                            {previewCeremony.ceremonyYear}
                          </span>
                          {previewCeremony.bestPicture?.network && (
                            <span className="rounded-full border border-[var(--award-accent-border)] bg-[var(--award-accent-glow)] px-2.5 py-0.5 text-[11px] font-medium text-[var(--award-accent-bright)]">
                              {previewCeremony.bestPicture.network}
                            </span>
                          )}
                        </div>
                        <div className="mt-1.5 flex flex-wrap items-baseline gap-x-3 gap-y-0.5">
                          {awardBody === 'golden_globes' && (
                            <span className="text-[11px] font-medium uppercase tracking-[0.12em] text-[var(--award-accent-primary)]">
                              {lang === 'zh' ? '电影 · 剧情片' : 'Film · Drama'}
                            </span>
                          )}
                          <span className="truncate text-lg font-semibold text-white">
                            {lang === 'zh'
                              ? previewCeremony.bestPicture?.titleZh ||
                                previewCeremony.bestPicture?.titleEn ||
                                '—'
                              : previewCeremony.bestPicture?.titleEn ||
                                previewCeremony.bestPicture?.titleZh ||
                                '—'}
                          </span>
                          {awardBody === 'golden_globes' && previewCeremony.bestSeries && (
                            <>
                              <span className="text-zinc-600">/</span>
                              <span className="text-[11px] font-medium uppercase tracking-[0.12em] text-[#9BA7B8]">
                                {lang === 'zh' ? '剧集 · 剧情类' : 'TV · Drama'}
                              </span>
                              <span className="truncate text-lg font-semibold text-zinc-100">
                                {lang === 'zh'
                                  ? previewCeremony.bestSeries.titleZh ||
                                    previewCeremony.bestSeries.titleEn ||
                                    '—'
                                  : previewCeremony.bestSeries.titleEn ||
                                    previewCeremony.bestSeries.titleZh ||
                                    '—'}
                              </span>
                            </>
                          )}
                          {awardBody !== 'golden_globes' &&
                            lang === 'zh' &&
                            previewCeremony.bestPicture?.titleZh &&
                            previewCeremony.bestPicture?.titleEn &&
                            previewCeremony.bestPicture.titleEn !==
                              previewCeremony.bestPicture.titleZh && (
                              <span className="truncate text-xs uppercase tracking-[0.12em] text-zinc-400">
                                {previewCeremony.bestPicture.titleEn}
                              </span>
                            )}
                        </div>
                        <div className="mt-1 text-xs tabular-nums text-zinc-400">
                          {lang === 'zh'
                            ? `${previewCeremony.wonFilmsCount} 部获奖作品 · ${previewCeremony.totalNominations} 项提名记录`
                            : `${previewCeremony.wonFilmsCount} winning titles · ${previewCeremony.totalNominations} records`}
                          {awardBody === 'emmys' && (
                            <span className="ml-2 text-zinc-500">
                              {lang === 'zh' ? '（剧情类最佳剧集）' : '(Best Drama Series)'}
                            </span>
                          )}
                        </div>
                      </div>
                    </div>
                  )}

                  {/* Optional Decade Quick Jump for multi-decade archives (> 36 editions) */}
                  {ordered.length > 36 && (
                    <LayoutGroup id={`awards-index-decades-${awardBody}`}>
                    <div className="no-scrollbar flex shrink-0 items-center gap-1.5 overflow-x-auto border-b border-white/[0.06] px-7 py-2.5">
                      {[null, ...availableDecades].map((dk) => {
                        const active = indexDecade === dk;
                        return (
                          <button
                            key={dk ?? 'all'}
                            type="button"
                            onClick={() => setIndexDecade(dk)}
                            className={`relative h-7 shrink-0 rounded-full px-3 text-[13px] tabular-nums transition ${
                              active ? 'font-medium text-white' : 'text-zinc-400 hover:text-zinc-100'
                            }`}
                          >
                            {active && (
                              <motion.span
                                layoutId="awards-index-decade-pill"
                                transition={TAB_SPRING}
                                className="absolute inset-0 rounded-full bg-white/15"
                              />
                            )}
                            <span className="relative z-10">{dk ?? (lang === 'zh' ? '全部' : 'All')}</span>
                          </button>
                        );
                      })}
                    </div>
                    </LayoutGroup>
                  )}

                  {/* Borderless 6-Column Index Matrix (scrollable when > 1 screen) */}
                  <div className="no-scrollbar grid min-h-0 flex-1 grid-cols-6 gap-x-5 overflow-y-auto overscroll-contain px-7 pt-3 pb-6">
                    {indexFiltered.map((c) => {
                      const active = c.ceremonyYear === selectedYear;
                      const isPreview = c.ceremonyYear === previewYear;
                      const title =
                        lang === 'zh'
                          ? c.bestPicture?.titleZh || c.bestPicture?.titleEn || '—'
                          : c.bestPicture?.titleEn || c.bestPicture?.titleZh || '—';
                      return (
                        <button
                          key={c.ceremonyYear}
                          type="button"
                          onMouseEnter={() => {
                            setPreviewYear(c.ceremonyYear);
                            onHoverYear?.(c.ceremonyYear);
                          }}
                          onFocus={() => setPreviewYear(c.ceremonyYear)}
                          onClick={() => {
                            onSelectYear(c.ceremonyYear);
                            setIndexOpen(false);
                          }}
                          className={`group relative flex flex-col border-b py-2.5 pl-2.5 pr-1 text-left transition ${
                            active
                              ? 'border-[var(--award-accent-border)] bg-[var(--award-accent-glow)]'
                              : isPreview
                                ? 'border-white/25 bg-white/[0.03]'
                                : 'border-white/[0.06] hover:border-white/20 hover:bg-white/[0.025]'
                          }`}
                        >
                          {/* Architectural left hairline slit on active / hover */}
                          <span
                            aria-hidden="true"
                            className={`absolute left-0 top-2 bottom-2 w-[2px] rounded-full transition-opacity ${
                              active
                                ? 'bg-[var(--award-accent-bright)] opacity-100'
                                : isPreview
                                  ? 'bg-[var(--award-accent-primary)] opacity-65'
                                  : 'bg-white opacity-0 group-hover:opacity-30'
                            }`}
                          />
                          <div className="flex items-baseline justify-between gap-1 tabular-nums">
                            <span
                              className={`text-[15px] font-light tracking-tight transition ${
                                active
                                  ? 'font-medium text-[var(--award-accent-bright)]'
                                  : 'text-zinc-100 group-hover:text-white'
                              }`}
                            >
                              {c.ceremonyYear}
                            </span>
                            <span className="text-[10px] tracking-wide text-zinc-500">
                              {formatCeremonyOrdinal(c.ceremonyNumber)}
                            </span>
                          </div>
                          <div className="mt-0.5 truncate text-[11px] text-zinc-400 transition group-hover:text-zinc-200">
                            {title}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </motion.div>
              </motion.div>
            )}
          </AnimatePresence>,
          document.body
        )
      : null;

  // Mobile sticky collapsed 44px capsule bar
  if (mode === 'sticky') {
    return (
      <>
        {/* Mobile collapsed 44px bar */}
        <div className="flex h-11 items-center justify-between gap-2 px-4 md:hidden">
          <div className="flex items-center gap-1">
            <button
              type="button"
              aria-label={lang === 'zh' ? '更新一届' : 'Newer ceremony'}
              disabled={activeIdx <= 0}
              onClick={() => stepYear(-1)}
              className="flex h-7 w-7 items-center justify-center rounded-full text-zinc-300 transition hover:bg-white/10 disabled:opacity-30"
            >
              <ChevronLeft className="h-4 w-4" />
            </button>

            <button
              type="button"
              onClick={() => setMobileSheetOpen(true)}
              className="flex items-center gap-1.5 rounded-full border border-[var(--award-accent-border)] bg-[var(--award-accent-glow)] px-3 py-1 text-xs font-medium tabular-nums text-[var(--award-accent-bright)]"
            >
              <span>{yearLabelText}</span>
              <Grid3x3 className="h-3 w-3 opacity-80" />
            </button>

            <button
              type="button"
              aria-label={lang === 'zh' ? '更早一届' : 'Older ceremony'}
              disabled={activeIdx >= ordered.length - 1}
              onClick={() => stepYear(1)}
              className="flex h-7 w-7 items-center justify-center rounded-full text-zinc-300 transition hover:bg-white/10 disabled:opacity-30"
            >
              <ChevronRight className="h-4 w-4" />
            </button>
          </div>

          {onViewModeChange && (
            <LayoutGroup id={`awards-mobile-view-${awardBody}`}>
            <div className="flex items-center rounded-full border border-white/10 bg-white/[0.04] p-0.5 text-[11px]">
              <button
                type="button"
                onClick={() => onViewModeChange('stage')}
                className={`relative rounded-full px-2.5 py-0.5 transition ${
                  viewMode === 'stage' ? 'font-medium text-black' : 'text-zinc-400'
                }`}
              >
                {viewMode === 'stage' && (
                  <motion.span
                    layoutId="awards-mobile-view-pill"
                    transition={TAB_SPRING}
                    className="absolute inset-0 rounded-full bg-white"
                  />
                )}
                <span className="relative z-10">{lang === 'zh' ? '按届' : 'Years'}</span>
              </button>
              <button
                type="button"
                onClick={() => onViewModeChange('chronicle')}
                className={`relative rounded-full px-2.5 py-0.5 transition ${
                  viewMode === 'chronicle' ? 'font-medium text-black' : 'text-zinc-400'
                }`}
              >
                {viewMode === 'chronicle' && (
                  <motion.span
                    layoutId="awards-mobile-view-pill"
                    transition={TAB_SPRING}
                    className="absolute inset-0 rounded-full bg-white"
                  />
                )}
                <span className="relative z-10">{lang === 'zh' ? '按奖项' : 'Awards'}</span>
              </button>
            </div>
            </LayoutGroup>
          )}
        </div>

        {/* Desktop sticky optical rail with centered borderless editorial index trigger */}
        <div className="hidden h-[52px] items-center gap-4 px-10 md:flex">
          <div className="shrink-0 rounded-full border border-[var(--award-accent-border)] bg-[var(--award-accent-glow)] px-3.5 py-1 text-xs xl:text-[13px] font-medium tabular-nums text-[var(--award-accent-bright)]">
            {yearLabelText}
          </div>

          <LayoutGroup id={`awards-year-rail-${awardBody}`}>
          <div
            ref={scrollRef}
            tabIndex={0}
            role="tablist"
            aria-label={lang === 'zh' ? `${meta.nameZh}历届年份` : `${meta.nameEn} year rail`}
            onWheel={handleWheel}
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerUp}
            onPointerCancel={handlePointerUp}
            onKeyDown={(e) => {
              if (e.key === 'ArrowLeft') {
                e.preventDefault();
                stepYear(-1);
              } else if (e.key === 'ArrowRight') {
                e.preventDefault();
                stepYear(1);
              }
            }}
            className="no-scrollbar relative flex min-w-0 flex-1 snap-x snap-mandatory items-center gap-1 overflow-x-auto outline-none cursor-grab active:cursor-grabbing"
          >
            {ordered.map((c) => {
              const active = c.ceremonyYear === selectedYear;
              return (
                <button
                  key={c.ceremonyYear}
                  data-year={c.ceremonyYear}
                  role="tab"
                  aria-selected={active}
                  type="button"
                  onMouseEnter={() => onHoverYear?.(c.ceremonyYear)}
                  onClick={() => {
                    if (dragState.current.moved) return;
                    onSelectYear(c.ceremonyYear);
                  }}
                  className="group flex shrink-0 snap-center flex-col items-center justify-center px-3 py-1"
                >
                  <span
                    className={`text-[13px] xl:text-sm tabular-nums transition ${
                      active
                        ? 'font-semibold text-[var(--award-accent-bright)]'
                        : 'text-zinc-500 group-hover:text-zinc-200'
                    }`}
                  >
                    {c.ceremonyYear}
                  </span>
                  <span className="relative mt-1 flex h-2.5 w-2 items-center justify-center">
                    {active ? (
                      <motion.span
                        layoutId="awards-year-rail-tick"
                        transition={TAB_SPRING}
                        className="block h-2.5 w-[2px] rounded-full bg-[var(--award-accent-bright)] shadow-[0_0_8px_var(--award-accent-shadow)]"
                      />
                    ) : (
                      <span className="block h-1.5 w-px rounded-full bg-white/20 transition-colors group-hover:bg-white/45" />
                    )}
                  </span>
                </button>
              );
            })}
          </div>
          </LayoutGroup>

          <button
            type="button"
            onClick={() => setIndexOpen(true)}
            className="inline-flex shrink-0 items-center gap-1.5 rounded-full border border-white/12 bg-white/[0.04] px-3.5 py-1.5 text-xs xl:text-[13px] font-medium text-zinc-200 transition hover:border-[var(--award-accent-border)] hover:text-[var(--award-accent-bright)]"
          >
            <Grid3x3 className="h-3.5 w-3.5" />
            {lang === 'zh' ? '历届速览' : 'All Years'}
          </button>
        </div>

        {editorialIndexModal}

        {/* Mobile vaul borderless hairline quick picker */}
        <Drawer.Root open={mobileSheetOpen} onOpenChange={setMobileSheetOpen}>
          <Drawer.Portal>
            <Drawer.Overlay className="fixed inset-0 z-[90] bg-black/78 backdrop-blur-sm" />
            <Drawer.Content
              data-award-theme={awardBody}
              className="awards-typography fixed inset-x-0 bottom-0 z-[91] max-h-[80dvh] isolate overflow-hidden rounded-t-3xl bg-[#0E1015] px-5 pb-[calc(1rem+env(safe-area-inset-bottom))] pt-3 shadow-[0_-18px_52px_rgba(0,0,0,0.86)] outline-none [transform:translateZ(0)]"
            >
              <div className="mx-auto mb-3 h-1 w-10 rounded-full bg-white/20" />
              <div className="mb-3 flex items-center justify-between border-b border-white/[0.08] pb-3">
                <Drawer.Title className="flex items-center gap-2 text-sm font-semibold text-white">
                  <AwardBodyIcon
                    body={awardBody}
                    size={15}
                    className="text-[var(--award-accent-primary)]"
                  />
                  {lang === 'zh' ? `选择${meta.nameZh}届次` : `Select ${meta.nameEn} Edition`}
                </Drawer.Title>
                {earliestYear && latestYear && (
                  <span className="text-xs tabular-nums text-zinc-400">
                    {earliestYear} – {latestYear}
                  </span>
                )}
              </div>
              {ordered.length > 36 && (
                <LayoutGroup id={`awards-mobile-index-decades-${awardBody}`}>
                <div className="no-scrollbar mb-3 flex items-center gap-1.5 overflow-x-auto pb-0.5">
                  {[null, ...availableDecades].map((dk) => {
                    const active = mobileDecade === dk;
                    return (
                      <button
                        key={dk ?? 'all'}
                        type="button"
                        onClick={() => setMobileDecade(dk)}
                        className={`relative h-7 shrink-0 rounded-full px-3 text-[13px] tabular-nums transition ${
                          active ? 'font-medium text-white' : 'text-zinc-400 hover:text-zinc-100'
                        }`}
                      >
                        {active && (
                          <motion.span
                            layoutId="awards-mobile-index-decade-pill"
                            transition={TAB_SPRING}
                            className="absolute inset-0 rounded-full bg-white/15"
                          />
                        )}
                        <span className="relative z-10">{dk ?? (lang === 'zh' ? '全部' : 'All')}</span>
                      </button>
                    );
                  })}
                </div>
                </LayoutGroup>
              )}
              <div className="no-scrollbar grid max-h-[56dvh] grid-cols-3 gap-x-3 overflow-y-auto pb-4">
                {mobileFiltered.map((c) => {
                  const active = c.ceremonyYear === selectedYear;
                  return (
                    <button
                      key={c.ceremonyYear}
                      type="button"
                      onClick={() => {
                        onSelectYear(c.ceremonyYear);
                        setMobileSheetOpen(false);
                      }}
                      className={`relative border-b py-2.5 pl-2 text-left transition ${
                        active
                          ? 'border-[var(--award-accent-border)] bg-[var(--award-accent-glow)]'
                          : 'border-white/[0.06]'
                      }`}
                    >
                      {active && (
                        <span
                          aria-hidden="true"
                          className="absolute left-0 top-2 bottom-2 w-[2px] rounded-full bg-[var(--award-accent-bright)]"
                        />
                      )}
                      <div className="flex items-baseline justify-between tabular-nums">
                        <span
                          className={`text-[14px] ${
                            active
                              ? 'font-semibold text-[var(--award-accent-bright)]'
                              : 'font-light text-white'
                          }`}
                        >
                          {c.ceremonyYear}
                        </span>
                        <span className="text-[10px] text-zinc-500">
                          {formatCeremonyOrdinal(c.ceremonyNumber)}
                        </span>
                      </div>
                      <div className="mt-0.5 truncate text-[11px] text-zinc-400">
                        {c.bestPicture?.titleZh || c.bestPicture?.titleEn || '—'}
                      </div>
                    </button>
                  );
                })}
              </div>
            </Drawer.Content>
          </Drawer.Portal>
        </Drawer.Root>
      </>
    );
  }

  // Hero mode: full-width precision magnetic optical rail at the bottom of Screen 1
  return (
    <div className="relative w-full select-none">
      <div className="pointer-events-none absolute inset-x-0 top-[22px] h-px bg-white/[0.12]" />
      <div
        ref={scrollRef}
        tabIndex={0}
        role="tablist"
        aria-label={lang === 'zh' ? `${meta.nameZh}届次年份光轨` : `${meta.nameEn} year rail`}
        onWheel={handleWheel}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
        onKeyDown={(e) => {
          if (e.key === 'ArrowLeft') {
            e.preventDefault();
            stepYear(-1);
          } else if (e.key === 'ArrowRight') {
            e.preventDefault();
            stepYear(1);
          }
        }}
        className="no-scrollbar flex touch-pan-x snap-x snap-mandatory items-start gap-2 overflow-x-auto px-4 pb-1 outline-none cursor-grab active:cursor-grabbing md:gap-4 md:px-10"
      >
        {ordered.map((c) => {
          const active = c.ceremonyYear === selectedYear;
          const isMajor = c.ceremonyYear % 5 === 0 || active;
          return (
            <button
              key={c.ceremonyYear}
              data-year={c.ceremonyYear}
              role="tab"
              aria-selected={active}
              type="button"
              onMouseEnter={() => onHoverYear?.(c.ceremonyYear)}
              onClick={() => {
                if (dragState.current.moved) return;
                onSelectYear(c.ceremonyYear);
              }}
              className="group relative flex shrink-0 snap-center flex-col items-center px-3 pt-1 pb-1 md:px-4"
            >
              <div className="flex h-9 items-center justify-center gap-2.5">
                <span className="h-1.5 w-px bg-white/[0.12]" />
                <span
                  className={`block rounded-full transition-all duration-200 ${
                    active
                      ? 'h-8 w-[2px] bg-[var(--award-accent-bright)] shadow-[0_0_14px_var(--award-accent-shadow)]'
                      : isMajor
                        ? 'h-4 w-px bg-[var(--award-accent-muted)] group-hover:bg-[var(--award-accent-primary)]'
                        : 'h-2.5 w-px bg-white/25 group-hover:bg-white/60'
                  }`}
                />
                <span className="h-1.5 w-px bg-white/[0.12]" />
              </div>

              <span
                className={`mt-1.5 tabular-nums transition ${
                  active
                    ? 'text-[14px] font-semibold tracking-wider text-[var(--award-accent-bright)]'
                    : isMajor
                      ? 'text-[12px] text-zinc-300 group-hover:text-white'
                      : 'text-[11px] text-zinc-500 group-hover:text-zinc-200'
                }`}
              >
                {c.ceremonyYear}
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
});
