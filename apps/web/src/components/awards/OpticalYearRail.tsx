import { useEffect, useRef, useState } from 'react';
import * as Popover from '@radix-ui/react-popover';
import { Drawer } from 'vaul';
import { ChevronLeft, ChevronRight, Grid3x3 } from 'lucide-react';
import { formatCeremonyOrdinal, type AwardCeremonySummary } from '@cinebox/shared';

interface OpticalYearRailProps {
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
 * arrow keys, selected-year centering, hover prefetch, Radix 30-year Popover on PC,
 * and collapsed 44px bar + vaul quick-picker sheet on mobile.
 */
export function OpticalYearRail({
  ceremonies,
  selectedYear,
  onSelectYear,
  onHoverYear,
  viewMode,
  onViewModeChange,
  mode,
  lang,
}: OpticalYearRailProps) {
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const dragState = useRef<{ down: boolean; startX: number; startLeft: number; moved: boolean }>({
    down: false,
    startX: 0,
    startLeft: 0,
    moved: false,
  });
  const [popoverOpen, setPopoverOpen] = useState(false);
  const [mobileSheetOpen, setMobileSheetOpen] = useState(false);

  const ordered = [...ceremonies].sort((a, b) => b.ceremonyYear - a.ceremonyYear);
  const activeIdx = Math.max(
    0,
    ordered.findIndex((c) => c.ceremonyYear === selectedYear)
  );
  const activeCeremony = ordered[activeIdx];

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
    // ordered is DESC (newest left, oldest right); prev/left goes newer (+1 year), right goes older (-1 year)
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
              className="flex items-center gap-1.5 rounded-full border border-[var(--oscar-gold-border)] bg-[var(--oscar-gold-glow)] px-3 py-1 text-xs font-medium tabular-nums text-[var(--oscar-gold-bright)]"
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
            <div className="flex items-center rounded-full border border-white/10 bg-white/[0.04] p-0.5 text-[11px]">
              <button
                type="button"
                onClick={() => onViewModeChange('stage')}
                className={`rounded-full px-2.5 py-0.5 transition ${
                  viewMode === 'stage' ? 'bg-white font-medium text-black' : 'text-zinc-400'
                }`}
              >
                {lang === 'zh' ? '舞台' : 'Stage'}
              </button>
              <button
                type="button"
                onClick={() => onViewModeChange('chronicle')}
                className={`rounded-full px-2.5 py-0.5 transition ${
                  viewMode === 'chronicle' ? 'bg-white font-medium text-black' : 'text-zinc-400'
                }`}
              >
                {lang === 'zh' ? '纵览' : 'Grid'}
              </button>
            </div>
          )}
        </div>

        {/* Desktop sticky optical rail with Radix Popover 30-year grid */}
        <div className="hidden h-[52px] items-center gap-4 px-10 md:flex">
          <div className="shrink-0 rounded-full border border-[var(--oscar-gold-border)] bg-[var(--oscar-gold-glow)] px-3.5 py-1 text-xs xl:text-[13px] font-medium tabular-nums text-[var(--oscar-gold-bright)]">
            {yearLabelText}
          </div>

          <div
            ref={scrollRef}
            tabIndex={0}
            role="tablist"
            aria-label={lang === 'zh' ? '奥斯卡届次年份光轨' : 'Oscars year rail'}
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
                        ? 'font-semibold text-[var(--oscar-gold-bright)]'
                        : 'text-zinc-500 group-hover:text-zinc-200'
                    }`}
                  >
                    {c.ceremonyYear}
                  </span>
                  <span
                    className={`mt-1 block rounded-full transition-all ${
                      active
                        ? 'h-2.5 w-[2px] bg-[var(--oscar-gold-bright)] shadow-[0_0_8px_rgba(232,207,156,0.7)]'
                        : 'h-1.5 w-px bg-white/20 group-hover:bg-white/45'
                    }`}
                  />
                </button>
              );
            })}
          </div>

          <Popover.Root open={popoverOpen} onOpenChange={setPopoverOpen}>
            <Popover.Trigger asChild>
              <button
                type="button"
                className="inline-flex shrink-0 items-center gap-1.5 rounded-full border border-white/12 bg-white/[0.04] px-3.5 py-1.5 text-xs xl:text-[13px] font-medium text-zinc-200 transition hover:border-[var(--oscar-gold-border)] hover:text-[var(--oscar-gold-bright)]"
              >
                <Grid3x3 className="h-3.5 w-3.5" />
                {lang === 'zh' ? '30年速览' : 'All Years'}
              </button>
            </Popover.Trigger>
            <Popover.Portal>
              <Popover.Content
                sideOffset={10}
                align="end"
                className="awards-typography z-[130] w-[460px] rounded-2xl border border-white/12 bg-[#111319]/96 p-4 shadow-[0_28px_72px_rgba(0,0,0,0.85)] backdrop-blur-2xl"
              >
                <div className="mb-3 flex items-center justify-between text-xs">
                  <span className="font-medium tracking-[0.1em] text-[var(--oscar-gold-bright)] uppercase">
                    {lang === 'zh' ? '第 68–98 届奥斯卡速览' : '68th–98th Oscars Index'}
                  </span>
                  <span className="tabular-nums text-zinc-400">
                    {ordered.length} {lang === 'zh' ? '届' : 'editions'}
                  </span>
                </div>
                <div className="grid max-h-[380px] grid-cols-3 gap-2 overflow-y-auto pr-1">
                  {ordered.map((c) => {
                    const active = c.ceremonyYear === selectedYear;
                    return (
                      <button
                        key={c.ceremonyYear}
                        type="button"
                        onMouseEnter={() => onHoverYear?.(c.ceremonyYear)}
                        onClick={() => {
                          onSelectYear(c.ceremonyYear);
                          setPopoverOpen(false);
                        }}
                        className={`rounded-xl border px-3 py-2 text-left transition ${
                          active
                            ? 'border-[var(--oscar-gold-border)] bg-[var(--oscar-gold-glow)]'
                            : 'border-white/[0.06] bg-white/[0.02] hover:border-white/20 hover:bg-white/[0.06]'
                        }`}
                      >
                        <div className="flex items-baseline justify-between tabular-nums">
                          <span
                            className={`text-sm font-semibold ${
                              active ? 'text-[var(--oscar-gold-bright)]' : 'text-white'
                            }`}
                          >
                            {c.ceremonyYear}
                          </span>
                          <span className="text-[11px] text-zinc-500">
                            {formatCeremonyOrdinal(c.ceremonyNumber)}
                          </span>
                        </div>
                        <div className="mt-0.5 truncate text-xs text-zinc-400">
                          {c.bestPicture?.titleZh || c.bestPicture?.titleEn || '—'}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </Popover.Content>
            </Popover.Portal>
          </Popover.Root>
        </div>

        {/* Mobile vaul 30-year quick picker */}
        <Drawer.Root open={mobileSheetOpen} onOpenChange={setMobileSheetOpen}>
          <Drawer.Portal>
            <Drawer.Overlay className="fixed inset-0 z-[59] bg-black/70 backdrop-blur-sm" />
            <Drawer.Content className="awards-typography fixed inset-x-0 bottom-0 z-[60] max-h-[78dvh] rounded-t-3xl border-t border-white/12 bg-[#0F1117] px-4 pb-[calc(1rem+env(safe-area-inset-bottom))] pt-3 outline-none">
              <div className="mx-auto mb-3 h-1 w-10 rounded-full bg-white/20" />
              <div className="mb-3 flex items-center justify-between px-1">
                <Drawer.Title className="text-sm font-semibold text-white">
                  {lang === 'zh' ? '选择奥斯卡届次' : 'Select Ceremony Year'}
                </Drawer.Title>
                <span className="text-xs tabular-nums text-zinc-400">
                  1996 – {ordered[0]?.ceremonyYear ?? 2026}
                </span>
              </div>
              <div className="grid max-h-[60dvh] grid-cols-3 gap-2 overflow-y-auto pb-4">
                {ordered.map((c) => {
                  const active = c.ceremonyYear === selectedYear;
                  return (
                    <button
                      key={c.ceremonyYear}
                      type="button"
                      onClick={() => {
                        onSelectYear(c.ceremonyYear);
                        setMobileSheetOpen(false);
                      }}
                      className={`rounded-xl border px-2.5 py-2.5 text-left transition ${
                        active
                          ? 'border-[var(--oscar-gold-border)] bg-[var(--oscar-gold-glow)]'
                          : 'border-white/[0.06] bg-white/[0.03]'
                      }`}
                    >
                      <div className="flex items-baseline justify-between tabular-nums">
                        <span
                          className={`text-[13px] font-semibold ${
                            active ? 'text-[var(--oscar-gold-bright)]' : 'text-white'
                          }`}
                        >
                          {c.ceremonyYear}
                        </span>
                        <span className="text-[11px] text-zinc-500">
                          {formatCeremonyOrdinal(c.ceremonyNumber)}
                        </span>
                      </div>
                      <div className="mt-1 truncate text-[11px] text-zinc-400">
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
        aria-label={lang === 'zh' ? '奥斯卡届次年份光轨' : 'Oscars year rail'}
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
              {/* Optical hairline ticks */}
              <div className="flex h-9 items-center justify-center gap-2.5">
                <span className="h-1.5 w-px bg-white/[0.12]" />
                <span
                  className={`block rounded-full transition-all duration-200 ${
                    active
                      ? 'h-8 w-[2px] bg-[var(--oscar-gold-bright)] shadow-[0_0_14px_rgba(232,207,156,0.85)]'
                      : isMajor
                        ? 'h-4 w-px bg-[var(--oscar-gold-muted)] group-hover:bg-[var(--oscar-gold-primary)]'
                        : 'h-2.5 w-px bg-white/25 group-hover:bg-white/60'
                  }`}
                />
                <span className="h-1.5 w-px bg-white/[0.12]" />
              </div>

              <span
                className={`mt-1.5 tabular-nums transition ${
                  active
                    ? 'text-[14px] font-semibold tracking-wider text-[var(--oscar-gold-bright)]'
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
}
