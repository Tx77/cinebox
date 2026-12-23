import type { Transition, Variants } from 'motion/react';

/** Apple TV+ / cinema deceleration easing (crisp start, velvet settle) */
export const CINEMA_EASE = [0.22, 1, 0.36, 1] as const;

/** Spring for sliding nav underlines & segmented pills */
export const TAB_SPRING: Transition = {
  type: 'spring',
  stiffness: 420,
  damping: 34,
  mass: 0.8,
};

/** Spring for modal / command palette scale-and-lift entrance */
export const MODAL_SPRING: Transition = {
  type: 'spring',
  stiffness: 360,
  damping: 30,
  mass: 0.85,
};

/** Drawer horizontal slide transition */
export const DRAWER_SPRING: Transition = {
  type: 'spring',
  stiffness: 340,
  damping: 34,
  mass: 0.9,
};

export function staggerContainer(stagger = 0.055, delay = 0.04): Variants {
  return {
    hidden: {},
    show: {
      transition: {
        staggerChildren: stagger,
        delayChildren: delay,
      },
    },
  };
}

export function fadeSlideUp(y = 20, duration = 0.48): Variants {
  return {
    hidden: { opacity: 0, y },
    show: {
      opacity: 1,
      y: 0,
      transition: { duration, ease: CINEMA_EASE },
    },
  };
}

export const sectionRevealProps = {
  initial: { opacity: 0, y: 26 },
  whileInView: { opacity: 1, y: 0 },
  viewport: { once: true, amount: 0.08 as const },
  transition: { duration: 0.52, ease: CINEMA_EASE },
};
