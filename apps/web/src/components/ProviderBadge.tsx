import { Link } from 'react-router-dom';
import { PROVIDER_MAP } from '@cinebox/shared';

interface ProviderBadgeProps {
  providerKey: string;
  variant?: 'prominent' | 'card' | 'subtle';
  clickable?: boolean;
  className?: string;
}

/**
 * Tiered streaming platform badge following Cinebox's restrained cinema aesthetics:
 * - prominent: Detail page & Home Hero (frosted pill, 6px dot, full label, optional link)
 * - card: Home 16:9 horizontal cards (crisp small frosted label, 5px dot)
 * - subtle: 2:3 poster grids (low-contrast tiny micro-label, 4px dot, never steals poster focus)
 */
export function ProviderBadge({
  providerKey,
  variant = 'subtle',
  clickable = false,
  className = '',
}: ProviderBadgeProps) {
  const def = PROVIDER_MAP.get(providerKey);
  if (!def) return null;

  const isProminent = variant === 'prominent';
  const isCard = variant === 'card';
  const label = isProminent ? def.label : def.shortLabel;

  const styleClasses = isProminent
    ? 'inline-flex items-center gap-1.5 rounded-full bg-white/[0.09] px-2.5 py-1 text-[11px] font-medium text-zinc-100 ring-1 ring-white/[0.14] backdrop-blur-md transition hover:bg-white/[0.18] hover:ring-white/30'
    : isCard
      ? 'inline-flex items-center gap-1.5 rounded-md bg-black/55 px-2 py-0.5 text-[10px] font-medium text-zinc-100/90 ring-1 ring-white/[0.08] backdrop-blur-sm'
      : 'inline-flex items-center gap-1 rounded bg-black/48 px-1.5 py-[2px] text-[9px] font-medium tracking-wide text-zinc-200/80 backdrop-blur-xs';

  const dotSize = isProminent ? 'h-1.5 w-1.5' : isCard ? 'h-[5px] w-[5px]' : 'h-1 w-1 opacity-80';

  const content = (
    <>
      <span
        aria-hidden="true"
        className={`shrink-0 rounded-full ${dotSize}`}
        style={{ backgroundColor: def.dotColor }}
      />
      <span className="truncate leading-none">{label}</span>
    </>
  );

  if (clickable) {
    return (
      <Link
        to={`/catalog?provider=${encodeURIComponent(providerKey)}`}
        className={`${styleClasses} ${className}`}
      >
        {content}
      </Link>
    );
  }

  return <span className={`${styleClasses} ${className}`}>{content}</span>;
}
