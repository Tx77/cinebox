import { memo } from 'react';
import type { AwardBody } from '@cinebox/shared';
import { OscarLaurelIcon } from './OscarLaurelIcon';

interface IconProps {
  className?: string;
  size?: number;
}

/**
 * Minimal architectural Emmys three-orbit atom emblem (currentColor -> --award-accent-primary).
 * Vector paths copied verbatim from docs/design-specs/emmys/assets/emmy-atom-minimal.svg.
 */
export const EmmyAtomIcon = memo(function EmmyAtomIcon({
  className = '',
  size = 16,
}: IconProps) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 24 24"
      width={size}
      height={size}
      fill="none"
      stroke="currentColor"
      strokeWidth={1.35}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className={className}
    >
      <ellipse cx="12" cy="12" rx="9.5" ry="3.8" />
      <ellipse cx="12" cy="12" rx="9.5" ry="3.8" transform="rotate(60 12 12)" />
      <ellipse cx="12" cy="12" rx="9.5" ry="3.8" transform="rotate(120 12 12)" />
      <circle cx="12" cy="12" r="1.5" fill="currentColor" stroke="none" />
    </svg>
  );
});

/**
 * Minimal architectural Golden Globes meridian sphere emblem (1.35px stroke, matching Oscars & Emmys).
 */
export const GlobeMeridianIcon = memo(function GlobeMeridianIcon({
  className = '',
  size = 16,
}: IconProps) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 24 24"
      width={size}
      height={size}
      fill="none"
      stroke="currentColor"
      strokeWidth={1.35}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className={className}
    >
      <circle cx="12" cy="12" r="9" />
      <ellipse cx="12" cy="12" rx="4.2" ry="9" />
      <path d="M3.5 9.2h17" />
      <path d="M3.5 14.8h17" />
    </svg>
  );
});

interface AwardBodyIconProps extends IconProps {
  body: AwardBody;
}

export const AwardBodyIcon = memo(function AwardBodyIcon({
  body,
  className = '',
  size = 16,
}: AwardBodyIconProps) {
  if (body === 'emmys') {
    return <EmmyAtomIcon size={size} className={className} />;
  }
  if (body === 'golden_globes') {
    return <GlobeMeridianIcon size={size} className={className} />;
  }
  return <OscarLaurelIcon size={size} className={className} />;
});
