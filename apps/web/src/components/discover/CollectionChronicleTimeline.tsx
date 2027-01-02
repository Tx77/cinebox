import { useMemo } from 'react';
import { Link } from 'react-router-dom';
import useEmblaCarousel from 'embla-carousel-react';
import { Star } from 'lucide-react';
import { getPrimaryScore, type MediaCard } from '@cinebox/shared';
import { resolveMediaUrl } from '../../lib/api';
import { getDisplayTitles } from '../../lib/clipboard';
import { CinemaImage } from '../CinemaImage';

interface YearGroup {
  yearKey: string;
  yearLabel: string;
  items: MediaCard[];
}

function groupByYear(items: MediaCard[], lang: 'zh' | 'en'): YearGroup[] {
  const buckets = new Map<number, MediaCard[]>();
  const unknown: MediaCard[] = [];

  for (const item of items) {
    if (typeof item.releaseYear === 'number' && item.releaseYear > 0) {
      const list = buckets.get(item.releaseYear);
      if (list) list.push(item);
      else buckets.set(item.releaseYear, [item]);
    } else {
      unknown.push(item);
    }
  }

  const sortedYears = [...buckets.keys()].sort((a, b) => a - b);
  const groups: YearGroup[] = sortedYears.map((yr) => ({
    yearKey: String(yr),
    yearLabel: String(yr),
    items: buckets.get(yr) ?? [],
  }));

  if (unknown.length > 0) {
    groups.push({
      yearKey: 'unknown',
      yearLabel: lang === 'zh' ? '待考' : 'TBD',
      items: unknown,
    });
  }

  return groups;
}

function ChronicleCard({ item, lang }: { item: MediaCard; lang: 'zh' | 'en' }) {
  const { primary, secondary } = getDisplayTitles(item, lang);
  const score = getPrimaryScore(item);
  const imgUrl = resolveMediaUrl(item.backdropUrl || item.posterUrl, 680);

  return (
    <Link
      to={`/media/${item.id}`}
      className="cinema-card-motion group relative block aspect-video overflow-hidden rounded-xl bg-[#0B0C10] shadow-[0_12px_28px_-10px_rgba(0,0,0,0.82)] hover:z-10 hover:-translate-y-1 hover:shadow-[0_20px_42px_-10px_rgba(0,0,0,0.88),0_0_18px_-4px_rgba(255,255,255,0.14)]"
    >
      {imgUrl && (
        <div className="cinema-scrim-mask pointer-events-none absolute inset-x-0 top-0 bottom-[1px] overflow-hidden rounded-[inherit]">
          <CinemaImage
            src={imgUrl}
            alt={primary}
            blurhash={item.blurhash}
            dominantColor={item.dominantColor}
            className="h-full w-full"
            imgClassName="cinema-img-motion object-cover object-center opacity-92 group-hover:opacity-100"
          />
        </div>
      )}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0"
        style={{
          background:
            'linear-gradient(to top, #0B0C10 0%, rgba(11,12,16,0.86) 28%, rgba(11,12,16,0.22) 64%, rgba(11,12,16,0.06) 100%)',
        }}
      />

      <div className="absolute inset-x-3.5 bottom-3 z-10 flex items-baseline justify-between gap-2">
        <div className="min-w-0">
          <h4 className="truncate text-[14px] font-medium text-white">{primary}</h4>
          {secondary && (
            <p className="mt-0.5 truncate text-xs text-zinc-400">{secondary}</p>
          )}
        </div>
        {score && (
          <span className="inline-flex shrink-0 items-center gap-1 text-[13px] font-medium text-zinc-100 tabular-nums">
            <Star className="h-3 w-3 fill-amber-200/90 text-amber-200/90" />
            {score.value}
          </span>
        )}
      </div>
    </Link>
  );
}

function MobileYearRow({ items, lang }: { items: MediaCard[]; lang: 'zh' | 'en' }) {
  const [emblaRef] = useEmblaCarousel({ align: 'start', dragFree: true });

  if (items.length === 1) {
    return <ChronicleCard item={items[0]} lang={lang} />;
  }

  return (
    <div ref={emblaRef} className="-my-2 overflow-hidden py-2">
      <div className="flex gap-3">
        {items.map((item) => (
          <div key={item.id} className="min-w-0 flex-[0_0_78%]">
            <ChronicleCard item={item} lang={lang} />
          </div>
        ))}
      </div>
    </div>
  );
}

export function CollectionChronicleTimeline({
  items,
  lang,
}: {
  items: MediaCard[];
  lang: 'zh' | 'en';
}) {
  const groups = useMemo(() => groupByYear(items, lang), [items, lang]);

  if (groups.length === 0) return null;

  return (
    <div className="relative">
      {/* Continuous 1px vertical timeline rule (desktop only) */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute bottom-4 left-[128px] top-4 hidden w-px bg-white/[0.10] md:block xl:left-[144px]"
      />

      <div className="space-y-9 md:space-y-10">
        {groups.map((group) => (
          <section
            key={group.yearKey}
            className="chronicle-year-row relative flex flex-col gap-3.5 md:flex-row md:items-start md:gap-0"
          >
            {/* Desktop Left Year Anchor + Dot */}
            <div className="hidden shrink-0 items-center justify-between md:flex md:w-[128px] md:pr-6 xl:w-[144px]">
              <span className="font-['Outfit',sans-serif] text-[34px] font-extralight leading-none tracking-[-0.02em] text-zinc-200 tabular-nums xl:text-[42px]">
                {group.yearLabel}
              </span>
              <span
                aria-hidden="true"
                className="relative z-10 -mr-[28.5px] h-2 w-2 rounded-full bg-zinc-400/90 shadow-[0_0_0_4px_#0B0C10]"
              />
            </div>

            {/* Mobile Inline Year Anchor Bar */}
            <div className="flex items-baseline gap-3 md:hidden">
              <span className="font-['Outfit',sans-serif] text-[26px] font-extralight leading-none tracking-[-0.02em] text-zinc-100 tabular-nums">
                {group.yearLabel}
              </span>
              <span aria-hidden="true" className="h-px flex-1 bg-white/[0.08]" />
              <span className="text-[13px] text-zinc-500 tabular-nums">
                {group.items.length} {lang === 'zh' ? '部' : ''}
              </span>
            </div>

            {/* Desktop 4-col grid */}
            <div className="hidden min-w-0 flex-1 grid-cols-2 gap-4 md:grid md:pl-8 lg:grid-cols-4">
              {group.items.map((item) => (
                <ChronicleCard key={item.id} item={item} lang={lang} />
              ))}
            </div>

            {/* Mobile horizontal swipe / single card */}
            <div className="md:hidden">
              <MobileYearRow items={group.items} lang={lang} />
            </div>
          </section>
        ))}
      </div>
    </div>
  );
}
