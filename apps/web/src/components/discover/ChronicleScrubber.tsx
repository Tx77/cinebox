import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { CINEMA_EASE } from '../../lib/motion';

export interface ChronicleScrubberItem {
  key: string;
  label: string;
  count: number;
  decade?: string;
}

interface ChronicleScrubberProps {
  items: ChronicleScrubberItem[];
  activeKey: string | null;
  lang: 'zh' | 'en';
  minYears?: number;
  heroThresholdPx?: number;
  onJumpYear: (yearKey: string, instant: boolean) => void;
}

function isDecadeTick(label: string): boolean {
  const n = Number(label);
  return Number.isInteger(n) && n >= 1880 && n <= 2100 && n % 10 === 0;
}

function clamp(n: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, n));
}

/**
 * Reusable right-edge optical timeline scrubber for long chronological views.
 * - PC & iPad landscape (>= md): quiet floating 1px density ticks with magnetic wave,
 *   left-side borderless 48px Outfit numeral readout, click smooth-scroll & drag rAF jump.
 * - Mobile (< md): minimal 4px edge indicator fading after 1.8s scroll idle; narrow 28px
 *   touch-action:none drag strip with floating readout offset left & 56px above thumb
 *   plus subtle haptic tick on year change.
 */
export function ChronicleScrubber({
  items,
  activeKey,
  lang,
  minYears = 5,
  heroThresholdPx = 280,
  onJumpYear,
}: ChronicleScrubberProps) {
  const [pastHero, setPastHero] = useState(false);
  const [mobileScrollActive, setMobileScrollActive] = useState(false);
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);
  const [hoverY, setHoverY] = useState<number>(0);
  const [dragging, setDragging] = useState(false);
  const [dragIdx, setDragIdx] = useState<number | null>(null);
  const [dragY, setDragY] = useState<number>(0);
  const [desktopTrackHovered, setDesktopTrackHovered] = useState(false);
  const [desktopTrackH, setDesktopTrackH] = useState<number>(360);
  const [mobileTrackH, setMobileTrackH] = useState<number>(360);

  const desktopTrackRef = useRef<HTMLDivElement | null>(null);
  const mobileTrackRef = useRef<HTMLDivElement | null>(null);
  const idleTimerRef = useRef<number | null>(null);
  const rafRef = useRef<number | null>(null);
  const pendingJumpRef = useRef<{ key: string; instant: boolean } | null>(null);
  const lastDragKeyRef = useRef<string | null>(null);
  const pointerDownInfoRef = useRef<{ y: number; moved: boolean; isMobile: boolean } | null>(null);

  const eligible = items.length >= minYears;

  const maxCount = useMemo(
    () => items.reduce((m, it) => (it.count > m ? it.count : m), 1),
    [items]
  );

  const activeIdx = useMemo(() => {
    if (!activeKey) return 0;
    const found = items.findIndex((it) => it.key === activeKey);
    return found >= 0 ? found : 0;
  }, [items, activeKey]);

  const scheduleJump = useCallback(
    (yearKey: string, instant: boolean) => {
      pendingJumpRef.current = { key: yearKey, instant };
      if (rafRef.current !== null) return;
      rafRef.current = window.requestAnimationFrame(() => {
        rafRef.current = null;
        const req = pendingJumpRef.current;
        pendingJumpRef.current = null;
        if (req) onJumpYear(req.key, req.instant);
      });
    },
    [onJumpYear]
  );

  useEffect(() => {
    return () => {
      if (rafRef.current !== null) window.cancelAnimationFrame(rafRef.current);
      if (idleTimerRef.current !== null) window.clearTimeout(idleTimerRef.current);
    };
  }, []);

  // Reveal scrubber after leaving Hero area; on mobile, fade out after 1.8s idle.
  useEffect(() => {
    if (!eligible) return;
    const updateScrollState = () => {
      const y = window.scrollY;
      setPastHero(y > heroThresholdPx);
      setMobileScrollActive(true);
      if (idleTimerRef.current !== null) window.clearTimeout(idleTimerRef.current);
      idleTimerRef.current = window.setTimeout(() => {
        setMobileScrollActive(false);
      }, 1800);
    };
    setPastHero(window.scrollY > heroThresholdPx);
    window.addEventListener('scroll', updateScrollState, { passive: true });
    return () => {
      window.removeEventListener('scroll', updateScrollState);
      if (idleTimerRef.current !== null) window.clearTimeout(idleTimerRef.current);
    };
  }, [eligible, heroThresholdPx]);

  const resolveIndexFromClientY = useCallback(
    (trackEl: HTMLDivElement | null, clientY: number) => {
      if (!trackEl || items.length === 0) return { idx: 0, relY: 0, height: 1 };
      const rect = trackEl.getBoundingClientRect();
      const height = Math.max(1, rect.height);
      const relY = clamp(clientY - rect.top, 0, height);
      const ratio = relY / height;
      const idx = clamp(Math.round(ratio * (items.length - 1)), 0, items.length - 1);
      return { idx, relY, height };
    },
    [items.length]
  );

  const handlePointerDown = useCallback(
    (isMobile: boolean) => (e: React.PointerEvent<HTMLDivElement>) => {
      if (!eligible) return;
      const trackEl = isMobile ? mobileTrackRef.current : desktopTrackRef.current;
      if (!trackEl) return;
      e.preventDefault();
      try {
        e.currentTarget.setPointerCapture(e.pointerId);
      } catch {
        // Ignore if capture unsupported
      }
      const { idx, relY } = resolveIndexFromClientY(trackEl, e.clientY);
      pointerDownInfoRef.current = { y: e.clientY, moved: false, isMobile };
      setDragging(true);
      setDragIdx(idx);
      setDragY(relY);
      lastDragKeyRef.current = items[idx]?.key ?? null;
      if (isMobile) {
        setMobileScrollActive(true);
        if (idleTimerRef.current !== null) window.clearTimeout(idleTimerRef.current);
      }
    },
    [eligible, items, resolveIndexFromClientY]
  );

  const handlePointerMove = useCallback(
    (isMobile: boolean) => (e: React.PointerEvent<HTMLDivElement>) => {
      const trackEl = isMobile ? mobileTrackRef.current : desktopTrackRef.current;
      if (!trackEl) return;
      const { idx, relY, height } = resolveIndexFromClientY(trackEl, e.clientY);
      if (isMobile) setMobileTrackH(height);
      else setDesktopTrackH(height);

      if (dragging && pointerDownInfoRef.current) {
        e.preventDefault();
        if (Math.abs(e.clientY - pointerDownInfoRef.current.y) > 4) {
          pointerDownInfoRef.current.moved = true;
        }
        setDragIdx(idx);
        setDragY(relY);
        const key = items[idx]?.key;
        if (key && key !== lastDragKeyRef.current) {
          lastDragKeyRef.current = key;
          if (isMobile && typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
            try {
              navigator.vibrate(6);
            } catch {
              // Ignore vibration restrictions
            }
          }
          scheduleJump(key, true);
        }
        return;
      }

      if (!isMobile) {
        setHoverIdx(idx);
        setHoverY(relY);
      }
    },
    [dragging, items, resolveIndexFromClientY, scheduleJump]
  );

  const finishPointer = useCallback(
    (isMobile: boolean) => (e: React.PointerEvent<HTMLDivElement>) => {
      if (!dragging) return;
      const info = pointerDownInfoRef.current;
      pointerDownInfoRef.current = null;
      try {
        if (e.currentTarget.hasPointerCapture(e.pointerId)) {
          e.currentTarget.releasePointerCapture(e.pointerId);
        }
      } catch {
        // Ignore release errors
      }
      const trackEl = isMobile ? mobileTrackRef.current : desktopTrackRef.current;
      const { idx } = resolveIndexFromClientY(trackEl, e.clientY);
      const targetKey = items[idx]?.key;
      const wasTap = info ? !info.moved : false;

      setDragging(false);
      setDragIdx(null);
      lastDragKeyRef.current = null;

      if (targetKey && wasTap) {
        scheduleJump(targetKey, false);
      }
      if (isMobile) {
        if (idleTimerRef.current !== null) window.clearTimeout(idleTimerRef.current);
        idleTimerRef.current = window.setTimeout(() => {
          setMobileScrollActive(false);
        }, 1800);
      }
    },
    [dragging, items, resolveIndexFromClientY, scheduleJump]
  );

  if (!eligible) return null;

  const focusedDesktopIdx = dragging && !pointerDownInfoRef.current?.isMobile ? dragIdx : hoverIdx;
  const focusedDesktopY = dragging && !pointerDownInfoRef.current?.isMobile ? dragY : hoverY;
  const focusedDesktopItem =
    focusedDesktopIdx !== null ? items[focusedDesktopIdx] ?? null : null;

  const activeMobileItem = dragging && pointerDownInfoRef.current?.isMobile && dragIdx !== null
    ? items[dragIdx] ?? null
    : null;
  const activeMobilePct = items.length > 1 ? (activeIdx / (items.length - 1)) * 100 : 0;

  // Compact vertical spacing for large year sets so ticks fit cleanly in 48vh
  const tickCount = items.length;
  const desktopBubbleTop = clamp(focusedDesktopY - 38, -8, Math.max(0, desktopTrackH - 76));
  const mobileBubbleTop = clamp(dragY - 56 - 30, -24, Math.max(0, mobileTrackH - 80));

  return (
    <>
      {/* =================================================================
          PC & iPad Landscape (>= md): Floating Optical Right-Edge Scrubber
          ================================================================= */}
      <aside
        aria-label={lang === 'zh' ? '光学时间轴缩略器' : 'Optical timeline scrubber'}
        className={`fixed right-1.5 top-1/2 z-40 hidden h-[48vh] max-h-[460px] min-h-[168px] -translate-y-1/2 select-none flex-col items-end justify-center transition-opacity duration-300 md:flex lg:right-2.5 ${
          pastHero ? 'pointer-events-auto' : 'pointer-events-none opacity-0'
        } ${
          !pastHero
            ? ''
            : desktopTrackHovered || dragging
              ? 'opacity-100'
              : 'opacity-45 hover:opacity-100'
        }`}
        onMouseEnter={() => setDesktopTrackHovered(true)}
        onMouseLeave={() => {
          setDesktopTrackHovered(false);
          if (!dragging) setHoverIdx(null);
        }}
      >
        <div
          ref={desktopTrackRef}
          onPointerDown={handlePointerDown(false)}
          onPointerMove={handlePointerMove(false)}
          onPointerUp={finishPointer(false)}
          onPointerCancel={finishPointer(false)}
          className="relative flex h-full w-7 touch-none cursor-ns-resize flex-col items-end justify-between py-1"
        >
          {items.map((item, idx) => {
            const isActive = idx === activeIdx;
            const isDecade = isDecadeTick(item.label);
            const dist = focusedDesktopIdx !== null ? Math.abs(idx - focusedDesktopIdx) : 99;
            const ratio = Math.min(1, Math.log1p(item.count) / Math.log1p(Math.max(2, maxCount)));
            const baseWidth = Math.round(6 + ratio * 10) + (isDecade ? 2 : 0);

            let tickWidth = isActive ? 22 : baseWidth;
            if (!isActive && focusedDesktopIdx !== null && dist <= 3) {
              const boost = dist === 0 ? 12 : dist === 1 ? 8 : dist === 2 ? 4 : 2;
              tickWidth = Math.min(26, baseWidth + boost);
            }

            const showQuietLabel =
              isActive && focusedDesktopIdx === null && tickCount <= 80;

            return (
              <div
                key={item.key}
                className="relative flex w-full items-center justify-end"
                style={{ flex: '1 1 0%', minHeight: '2px' }}
              >
                {showQuietLabel && (
                  <span className="pointer-events-none absolute right-[26px] whitespace-nowrap rounded-md bg-[#0B0C10]/82 px-1.5 py-0.5 font-['Outfit',sans-serif] text-[12px] font-medium leading-none tracking-[0.04em] text-zinc-200/90 tabular-nums">
                    {item.label}
                  </span>
                )}
                <span
                  className={`block h-[1px] rounded-full transition-[width,background-color,opacity,box-shadow] duration-150 ${
                    isActive
                      ? 'bg-white shadow-[0_0_10px_rgba(255,255,255,0.68)]'
                      : dist === 0
                        ? 'bg-white/90'
                        : isDecade
                          ? 'bg-white/48'
                          : 'bg-white/24'
                  }`}
                  style={{ width: `${tickWidth}px` }}
                />
              </div>
            );
          })}

          {/* Floating big Outfit numeral readout aligned to pointer Y */}
          <AnimatePresence>
            {focusedDesktopItem && (desktopTrackHovered || (dragging && !pointerDownInfoRef.current?.isMobile)) && (
              <motion.div
                key="desktop-scrubber-bubble"
                initial={{ opacity: 0, x: 8, scale: 0.96 }}
                animate={{ opacity: 1, x: 0, scale: 1 }}
                exit={{ opacity: 0, x: 6, scale: 0.97 }}
                transition={{ duration: 0.14, ease: CINEMA_EASE }}
                style={{ top: `${desktopBubbleTop}px` }}
                className="pointer-events-none absolute right-[48px] z-50 rounded-2xl bg-[#111319]/88 px-4 py-2.5 text-right shadow-[0_18px_42px_rgba(0,0,0,0.82)] backdrop-blur-xl"
              >
                <div className="font-['Outfit',sans-serif] text-[48px] font-extralight leading-none tracking-[-0.03em] text-white tabular-nums">
                  {focusedDesktopItem.label}
                </div>
                <div className="mt-1 whitespace-nowrap text-[12px] font-medium text-zinc-300 tabular-nums">
                  {lang === 'zh'
                    ? `${focusedDesktopItem.count} 部作品`
                    : `${focusedDesktopItem.count} ${focusedDesktopItem.count === 1 ? 'title' : 'titles'}`}
                </div>
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      </aside>

      {/* =================================================================
          Mobile H5 (< md): Whisper-thin Edge Cursor + 28px Drag Strip
          ================================================================= */}
      <div
        aria-label={lang === 'zh' ? '时间轴快速定位条' : 'Quick timeline scrubber'}
        className={`fixed bottom-[16vh] right-0 top-[24vh] z-40 flex w-[28px] select-none items-center justify-end transition-opacity duration-300 md:hidden ${
          pastHero ? 'pointer-events-auto' : 'pointer-events-none opacity-0'
        } ${
          !pastHero
            ? ''
            : dragging && pointerDownInfoRef.current?.isMobile
              ? 'opacity-100'
              : mobileScrollActive
                ? 'opacity-85'
                : 'opacity-20'
        }`}
      >
        <div
          ref={mobileTrackRef}
          onPointerDown={handlePointerDown(true)}
          onPointerMove={handlePointerMove(true)}
          onPointerUp={finishPointer(true)}
          onPointerCancel={finishPointer(true)}
          className="relative flex h-full w-full touch-none flex-col items-end justify-between py-2 pr-[4px]"
        >
          {/* Resting 4px-offset thin edge progress bar */}
          {!(dragging && pointerDownInfoRef.current?.isMobile) && (
            <div className="pointer-events-none relative h-full w-[3px] rounded-full bg-white/[0.10]">
              <span
                className="absolute inset-x-0 h-6 -translate-y-1/2 rounded-full bg-white/75 shadow-[0_0_8px_rgba(255,255,255,0.45)] transition-[top] duration-150"
                style={{ top: `${activeMobilePct}%` }}
              />
            </div>
          )}

          {/* Expanded optical ticks only while thumb drags */}
          {dragging &&
            pointerDownInfoRef.current?.isMobile &&
            items.map((item, idx) => {
              const dist = dragIdx !== null ? Math.abs(idx - dragIdx) : 99;
              const ratio = Math.min(1, Math.log1p(item.count) / Math.log1p(Math.max(2, maxCount)));
              const baseW = Math.round(5 + ratio * 7);
              const w = dist === 0 ? 22 : dist === 1 ? 15 : dist === 2 ? 11 : baseW;
              return (
                <div
                  key={item.key}
                  className="flex w-full items-center justify-end"
                  style={{ flex: '1 1 0%', minHeight: '2px' }}
                >
                  <span
                    className={`block h-[1px] rounded-full transition-[width,background-color] duration-100 ${
                      dist === 0
                        ? 'bg-white shadow-[0_0_8px_rgba(255,255,255,0.72)]'
                        : isDecadeTick(item.label)
                          ? 'bg-white/55'
                          : 'bg-white/28'
                    }`}
                    style={{ width: `${w}px` }}
                  />
                </div>
              );
            })}

          {/* Mobile readout offset LEFT & 56px ABOVE thumb to avoid right-hand occlusion */}
          <AnimatePresence>
            {activeMobileItem && (
              <motion.div
                key="mobile-scrubber-bubble"
                initial={{ opacity: 0, x: 8, scale: 0.94 }}
                animate={{ opacity: 1, x: 0, scale: 1 }}
                exit={{ opacity: 0, x: 6, scale: 0.95 }}
                transition={{ duration: 0.12, ease: CINEMA_EASE }}
                style={{ top: `${mobileBubbleTop}px` }}
                className="pointer-events-none absolute right-[40px] z-50 rounded-2xl bg-[#111319]/92 px-3.5 py-2 text-right shadow-[0_18px_42px_rgba(0,0,0,0.85)] backdrop-blur-xl"
              >
                <div className="font-['Outfit',sans-serif] text-[38px] font-extralight leading-none tracking-[-0.03em] text-white tabular-nums">
                  {activeMobileItem.label}
                </div>
                <div className="mt-0.5 whitespace-nowrap text-[12px] font-medium text-zinc-300 tabular-nums">
                  {lang === 'zh'
                    ? `${activeMobileItem.count} 部作品`
                    : `${activeMobileItem.count} ${activeMobileItem.count === 1 ? 'title' : 'titles'}`}
                </div>
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      </div>
    </>
  );
}
