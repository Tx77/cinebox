import type { RatingsBundle } from '@cinebox/shared';

interface RatingsRowProps {
  ratings: RatingsBundle;
  compact?: boolean;
  className?: string;
}

export function RatingsRow({ ratings, compact = false, className = '' }: RatingsRowProps) {
  const entries: { label: string; value: string }[] = [];
  if (ratings.imdb != null && ratings.imdb > 0) {
    entries.push({ label: 'IMDb', value: ratings.imdb.toFixed(1) });
  }
  if (ratings.douban != null && ratings.douban > 0) {
    entries.push({ label: '豆瓣', value: ratings.douban.toFixed(1) });
  }
  if (ratings.rt != null && ratings.rt > 0 && !compact) {
    entries.push({ label: 'RT', value: `${ratings.rt}%` });
  }
  if (ratings.mc != null && ratings.mc > 0 && !compact) {
    entries.push({ label: 'MC', value: `${ratings.mc}` });
  }
  if (entries.length === 0 && ratings.tmdb != null && ratings.tmdb > 0) {
    entries.push({ label: 'TMDB', value: ratings.tmdb.toFixed(1) });
  }

  if (entries.length === 0) return null;

  return (
    <div className={`flex flex-wrap items-center gap-x-3 gap-y-1 tabular-nums ${className}`}>
      {entries.map((entry, idx) => (
        <span key={entry.label} className="inline-flex items-center gap-1.5 text-zinc-200">
          {idx > 0 && <span className="text-zinc-600">·</span>}
          <span className="text-zinc-400">{entry.label}</span>
          <span className="font-medium text-white">{entry.value}</span>
        </span>
      ))}
    </div>
  );
}
