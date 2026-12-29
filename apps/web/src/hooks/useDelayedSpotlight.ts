import { useCallback, useEffect, useRef, useState } from 'react';

/**
 * Delays cross-card spotlight activation so brief cursor passes never dim sibling cards.
 * - Hovering a new item waits `enterDelayMs` before activating the spotlight.
 * - Moving away clears any pending enter timer immediately; if already lit, waits `leaveDelayMs`
 *   to avoid flickering when sliding between two cards representing the same title.
 * - Moving from one lit item directly to a different item clears the old spotlight immediately
 *   and starts a fresh `enterDelayMs` timer for the new item.
 */
export function useDelayedSpotlight<T>(enterDelayMs = 500, leaveDelayMs = 80) {
  const [spotlight, setSpotlight] = useState<T | null>(null);
  const spotlightRef = useRef<T | null>(null);
  const enterTimerRef = useRef<number | null>(null);
  const leaveTimerRef = useRef<number | null>(null);

  useEffect(() => {
    spotlightRef.current = spotlight;
  }, [spotlight]);

  const clearTimers = useCallback(() => {
    if (enterTimerRef.current !== null) {
      window.clearTimeout(enterTimerRef.current);
      enterTimerRef.current = null;
    }
    if (leaveTimerRef.current !== null) {
      window.clearTimeout(leaveTimerRef.current);
      leaveTimerRef.current = null;
    }
  }, []);

  const clearSpotlight = useCallback(() => {
    clearTimers();
    spotlightRef.current = null;
    setSpotlight(null);
  }, [clearTimers]);

  const onHover = useCallback(
    (value: T | null) => {
      clearTimers();

      if (value === null) {
        if (spotlightRef.current !== null) {
          leaveTimerRef.current = window.setTimeout(() => {
            leaveTimerRef.current = null;
            spotlightRef.current = null;
            setSpotlight(null);
          }, leaveDelayMs);
        }
        return;
      }

      if (spotlightRef.current === value) {
        return;
      }

      if (spotlightRef.current !== null) {
        spotlightRef.current = null;
        setSpotlight(null);
      }

      enterTimerRef.current = window.setTimeout(() => {
        enterTimerRef.current = null;
        spotlightRef.current = value;
        setSpotlight(value);
      }, enterDelayMs);
    },
    [clearTimers, enterDelayMs, leaveDelayMs]
  );

  useEffect(() => clearTimers, [clearTimers]);

  return { spotlight, onHover, clearSpotlight };
}
