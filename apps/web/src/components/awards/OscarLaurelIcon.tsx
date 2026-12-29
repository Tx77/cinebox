import { memo } from 'react';

interface OscarLaurelIconProps {
  className?: string;
  size?: number;
}

/**
 * Minimal architectural Oscars laurel wreath (currentColor -> --oscar-gold-primary).
 * Vector paths copied verbatim from docs/design-specs/oscars/assets/oscar-laurel-minimal.svg.
 */
export const OscarLaurelIcon = memo(function OscarLaurelIcon({
  className = '',
  size = 16,
}: OscarLaurelIconProps) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 48 48"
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
      <path d="M18 39C10.5 34.5 7 26.5 9.5 17.5C10.8 12.8 13.8 9.2 17.5 7.5" opacity={0.9} />
      <path d="M30 39C37.5 34.5 41 26.5 38.5 17.5C37.2 12.8 34.2 9.2 30.5 7.5" opacity={0.9} />
      <path d="M10.5 15.5C8 14.5 7 12.5 8 10.5C10 11 11.2 12.8 10.5 15.5Z" />
      <path d="M9 22.5C6.2 22 5 20.2 5.8 18C7.8 18.2 9.2 19.8 9 22.5Z" />
      <path d="M10.2 29.5C7.4 29.6 6 28 6.5 25.8C8.6 25.8 10.2 27 10.2 29.5Z" />
      <path d="M13.8 35.5C11.2 36.2 9.5 35 9.6 32.8C11.6 32.4 13.4 33.4 13.8 35.5Z" />
      <path d="M37.5 15.5C40 14.5 41 12.5 40 10.5C38 11 36.8 12.8 37.5 15.5Z" />
      <path d="M39 22.5C41.8 22 43 20.2 42.2 18C40.2 18.2 38.8 19.8 39 22.5Z" />
      <path d="M37.8 29.5C40.6 29.6 42 28 41.5 25.8C39.4 25.8 37.8 27 37.8 29.5Z" />
      <path d="M34.2 35.5C36.8 36.2 38.5 35 38.4 32.8C36.4 32.4 34.6 33.4 34.2 35.5Z" />
      <path d="M20.5 40.5L27.5 40.5" opacity={0.65} />
    </svg>
  );
});
