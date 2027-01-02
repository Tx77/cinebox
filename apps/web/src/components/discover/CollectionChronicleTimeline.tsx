import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import useEmblaCarousel from 'embla-carousel-react';
import {
  ArrowRight,
  Check,
  ChevronDown,
  ChevronUp,
  Play,
  Plus,
  Star,
} from 'lucide-react';
import {
  getPrimaryScore,
  type DiscoverAwardSummary,
  type MediaCard,
} from '@cinebox/shared';
import { resolveMediaUrl } from '../../lib/api';
import { getDisplayTitles } from '../../lib/clipboard';
import { useApp } from '../../context/AppContext';
import { useUpdateMediaState } from '../../hooks/useUpdateMediaState';
import { CinemaImage } from '../CinemaImage';
import { AwardBodyIcon } from '../awards/AwardBodyIcon';
import { ChronicleScrubber } from './ChronicleScrubber';

export type ChronicleSortOrder = 'asc' | 'desc';
export type ChronicleLayoutMode = 'duo-arc' | 'hero-strip' | 'decades';

interface YearGroup {
  yearKey: string;
  yearLabel: string;
  decadeKey: string;
  items: MediaCard[];
}

interface DecadeChapter {
  decadeKey: string;
  label: string;
  items: MediaCard[];
  years: YearGroup[];
  avgRating: number | null;
  watchedCount: number;
  heroItem: MediaCard;
  supportItems: MediaCard[];
  factLine: string;
}

interface CollectionChronicleTimelineProps {
  slug: string;
  items: MediaCard[];
  sortOrder: ChronicleSortOrder;
  awardsByMediaId?: Record<number, DiscoverAwardSummary[]>;
  readOnly: boolean;
  lang: 'zh' | 'en';
}

function numericScore(item: MediaCard): number {
  const s = getPrimaryScore(item);
  if (s) {
    const v = Number(s.value);
    if (Number.isFinite(v) && v > 0) return v;
  }
  const r = item.ratings;
  if (r.imdb && r.imdb > 0) return r.imdb;
  if (r.douban && r.douban > 0) return r.douban;
  if (r.tmdb && r.tmdb > 0) return r.tmdb;
  return 0;
}

function rankKey(item: MediaCard): number {
  const score = numericScore(item);
  const votes = Math.max(0, item.voteCount || 0);
  return score * 0.78 + Math.log10(votes + 10) * 0.42;
}

function getDecadeKey(year: number | null): string {
  if (typeof year === 'number' && year >= 1880 && year <= 2100) {
    return `${Math.floor(year / 10) * 10}s`;
  }
  return 'unknown';
}

function pickSynopsis(item: MediaCard): string | null {
  const text = (item.overviewZhRefined || item.overviewZh || item.overviewOriginal || '').trim();
  return text.length > 0 ? text : null;
}

function pickHeroForGroup(
  items: MediaCard[],
  awardsByMediaId?: Record<number, DiscoverAwardSummary[]>
): MediaCard {
  const scored = [...items].sort((a, b) => {
    const aa = awardsByMediaId?.[a.id] ?? [];
    const ba = awardsByMediaId?.[b.id] ?? [];
    const aTop = aa.some((x) => x.isTopWinner) ? 2 : aa.length > 0 ? 1 : 0;
    const bTop = ba.some((x) => x.isTopWinner) ? 2 : ba.length > 0 ? 1 : 0;
    if (aTop !== bTop) return bTop - aTop;
    return rankKey(b) - rankKey(a);
  });
  return scored[0];
}

function computeAvgRating(items: MediaCard[]): number | null {
  const vals = items.map(numericScore).filter((n) => n > 0);
  if (vals.length === 0) return null;
  const sum = vals.reduce((a, b) => a + b, 0);
  return Math.round((sum / vals.length) * 10) / 10;
}

function buildFactLine(
  items: MediaCard[],
  awardsByMediaId: Record<number, DiscoverAwardSummary[]> | undefined,
  lang: 'zh' | 'en',
  scope: 'year' | 'decade'
): string {
  const avg = computeAvgRating(items);
  const parts: string[] = [];
  if (lang === 'zh') {
    parts.push(`${scope === 'year' ? '当年收录' : '本年代收录'} ${items.length} 部`);
    if (avg != null) parts.push(`均分 ${avg.toFixed(1)}`);
  } else {
    parts.push(`${items.length} ${items.length === 1 ? 'title' : 'titles'}`);
    if (avg != null) parts.push(`Avg ${avg.toFixed(1)}`);
  }
  if (awardsByMediaId) {
    let highlight: { item: MediaCard; award: DiscoverAwardSummary } | null = null;
    for (const item of items) {
      const list = awardsByMediaId[item.id];
      if (!list || list.length === 0) continue;
      const top = list.find((a) => a.isTopWinner) ?? list[0];
      if (!highlight || (top.isTopWinner && !highlight.award.isTopWinner)) {
        highlight = { item, award: top };
        if (top.isTopWinner) break;
      }
    }
    if (highlight) {
      const title =
        lang === 'zh'
          ? highlight.item.titleZh || highlight.item.titleOriginal
          : highlight.item.titleOriginal;
      parts.push(
        lang === 'zh'
          ? `含${highlight.award.labelZh}《${title}》`
          : `Incl. ${highlight.award.labelEn} · ${title}`
      );
    }
  }
  return parts.join(' · ');
}

function groupByYear(
  items: MediaCard[],
  sortOrder: ChronicleSortOrder,
  lang: 'zh' | 'en'
): YearGroup[] {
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

  const sortedYears = [...buckets.keys()].sort((a, b) =>
    sortOrder === 'asc' ? a - b : b - a
  );
  const groups: YearGroup[] = sortedYears.map((yr) => ({
    yearKey: String(yr),
    yearLabel: String(yr),
    decadeKey: getDecadeKey(yr),
    items: [...(buckets.get(yr) ?? [])].sort((a, b) => rankKey(b) - rankKey(a)),
  }));

  if (unknown.length > 0) {
    groups.push({
      yearKey: 'unknown',
      yearLabel: lang === 'zh' ? '待考' : 'TBD',
      decadeKey: 'unknown',
      items: unknown.sort((a, b) => rankKey(b) - rankKey(a)),
    });
  }

  return groups;
}

function resolveLayoutMode(slug: string, items: MediaCard[]): ChronicleLayoutMode {
  if (slug.startsWith('duo-') || items.length <= 20) return 'duo-arc';
  const years = items
    .map((m) => m.releaseYear)
    .filter((y): y is number => typeof y === 'number' && y >= 1880 && y <= 2100);
  if (slug.startsWith('era-')) return 'hero-strip';
  if (years.length > 0) {
    const min = Math.min(...years);
    const max = Math.max(...years);
    const distinct = new Set(years).size;
    if (max - min <= 15 && distinct <= 15) return 'hero-strip';
  }
  return 'decades';
}

function AwardMicroBadges({
  awards,
  lang,
  max = 2,
}: {
  awards?: DiscoverAwardSummary[];
  lang: 'zh' | 'en';
  max?: number;
}) {
  if (!awards || awards.length === 0) return null;
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      {awards.slice(0, max).map((aw) => {
        const tone =
          aw.body === 'oscars'
            ? 'bg-[rgba(212,180,117,0.16)] text-[#E8CF9C]'
            : aw.body === 'emmys'
              ? 'bg-[rgba(244,240,232,0.13)] text-[#F4F0E8]'
              : 'bg-[rgba(196,131,107,0.16)] text-[#E5B39B]';
        return (
          <span
            key={`${aw.body}-${aw.categoryKey}-${aw.year}`}
            className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[12px] font-medium tabular-nums ${tone}`}
          >
            <AwardBodyIcon body={aw.body} size={11} className="shrink-0" />
            <span>{lang === 'zh' ? aw.labelZh : aw.labelEn}</span>
          </span>
        );
      })}
    </div>
  );
}

function ActionButtons({
  item,
  readOnly,
  lang,
  compact = false,
}: {
  item: MediaCard;
  readOnly: boolean;
  lang: 'zh' | 'en';
  compact?: boolean;
}) {
  const { openTrailer } = useApp();
  const { requireAuth } = useApp();
  const updateState = useUpdateMediaState();
  const isWatchlist = item.userState?.status === 'watchlist';
  const isWatched = item.userState?.status === 'watched';
  const btnPad = compact ? 'h-8 px-3 text-[12px]' : 'h-9 px-4 text-[13px]';

  return (
    <div className="flex flex-wrap items-center gap-2">
      {item.primaryTrailerKey && (
        <button
          type="button"
          onClick={() => openTrailer(item, item.primaryTrailerKey!)}
          className={`inline-flex items-center gap-1.5 rounded-full bg-white font-semibold text-[#0B0C10] shadow-[0_10px_24px_rgba(0,0,0,0.45)] transition hover:bg-zinc-200 ${btnPad}`}
        >
          <Play className="h-3.5 w-3.5 fill-current" />
          <span>{lang === 'zh' ? '播预告' : 'Trailer'}</span>
        </button>
      )}
      <Link
        to={`/media/${item.id}`}
        className={`inline-flex items-center gap-1.5 rounded-full bg-white/[0.10] font-medium text-zinc-100 transition hover:bg-white/[0.18] ${btnPad}`}
      >
        <span>{lang === 'zh' ? '详情' : 'Details'}</span>
        <ArrowRight className="h-3.5 w-3.5" />
      </Link>
      {!readOnly && (
        <button
          type="button"
          disabled={updateState.isPending}
          onClick={() =>
            requireAuth(() =>
              updateState.mutate({
                mediaId: item.id,
                status: isWatchlist ? null : isWatched ? 'watched' : 'watchlist',
              })
            )
          }
          className={`inline-flex items-center gap-1.5 rounded-full font-medium transition disabled:opacity-60 ${btnPad} ${
            isWatched
              ? 'bg-emerald-400/18 text-emerald-200 hover:bg-emerald-400/26'
              : isWatchlist
                ? 'bg-white/[0.18] text-white hover:bg-white/[0.26]'
                : 'bg-white/[0.07] text-zinc-200 hover:bg-white/[0.14]'
          }`}
        >
          {isWatched || isWatchlist ? (
            <Check className="h-3.5 w-3.5" />
          ) : (
            <Plus className="h-3.5 w-3.5" />
          )}
          <span>
            {isWatched
              ? lang === 'zh'
                ? '已看'
                : 'Watched'
              : isWatchlist
                ? lang === 'zh'
                  ? '已想看'
                  : 'Saved'
                : lang === 'zh'
                  ? '想看'
                  : 'Watchlist'}
          </span>
        </button>
      )}
    </div>
  );
}

function ChronicleCard({
  item,
  lang,
  award,
  aspectClass = 'aspect-video',
  large = false,
}: {
  item: MediaCard;
  lang: 'zh' | 'en';
  award?: DiscoverAwardSummary;
  aspectClass?: string;
  large?: boolean;
}) {
  const { primary, secondary } = getDisplayTitles(item, lang);
  const score = getPrimaryScore(item);
  const imgUrl = resolveMediaUrl(item.backdropUrl || item.posterUrl, large ? 1280 : 680);

  return (
    <Link
      to={`/media/${item.id}`}
      className={`cinema-card-motion group relative block ${aspectClass} overflow-hidden rounded-2xl bg-[#0B0C10] shadow-[0_14px_30px_-10px_rgba(0,0,0,0.84)] hover:z-10 hover:-translate-y-1 hover:shadow-[0_22px_46px_-10px_rgba(0,0,0,0.9),0_0_20px_-4px_rgba(255,255,255,0.14)]`}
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
            'linear-gradient(to top, #0B0C10 0%, rgba(11,12,16,0.88) 28%, rgba(11,12,16,0.22) 64%, rgba(11,12,16,0.06) 100%)',
        }}
      />

      {award && (
        <span
          className={`absolute left-3 top-3 z-10 inline-flex items-center gap-1 rounded-full bg-[#0B0C10]/82 px-2.5 py-0.5 text-[12px] font-medium ${
            award.body === 'oscars'
              ? 'text-[#E8CF9C]'
              : award.body === 'emmys'
                ? 'text-[#F4F0E8]'
                : 'text-[#E5B39B]'
          }`}
        >
          <AwardBodyIcon body={award.body} size={11} />
          <span className="max-w-[160px] truncate">{lang === 'zh' ? award.labelZh : award.labelEn}</span>
        </span>
      )}

      <div className={`absolute inset-x-3.5 bottom-3 z-10 flex items-end justify-between gap-2 ${large ? 'md:inset-x-5 md:bottom-4' : ''}`}>
        <div className="min-w-0">
          <div className="flex items-center gap-2 text-[12px] text-zinc-400 tabular-nums">
            {item.releaseYear && <span>{item.releaseYear}</span>}
          </div>
          <h4 className={`mt-0.5 truncate font-semibold text-white ${large ? 'text-[17px] md:text-[20px]' : 'text-[14px]'}`}>
            {primary}
          </h4>
          {secondary && (
            <p className="mt-0.5 truncate text-[12px] text-zinc-400">{secondary}</p>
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

/**
 * Layout A helper: Thin rating arc SVG across chronological works with interactive jump nodes.
 */
function RatingArcStrip({
  items,
  lang,
  onJumpItem,
}: {
  items: MediaCard[];
  lang: 'zh' | 'en';
  onJumpItem: (id: number) => void;
}) {
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);
  const rated = useMemo(
    () =>
      items
        .map((item) => ({ item, score: numericScore(item) }))
        .filter((x) => x.score > 0),
    [items]
  );

  const avg = computeAvgRating(items);
  const years = items
    .map((m) => m.releaseYear)
    .filter((y): y is number => typeof y === 'number' && y > 0);
  const spanLabel =
    years.length > 0
      ? Math.min(...years) === Math.max(...years)
        ? String(Math.min(...years))
        : `${Math.min(...years)} – ${Math.max(...years)}`
      : null;

  if (items.length === 0) return null;

  const w = 880;
  const h = 112;
  const padX = 28;
  const padY = 22;
  const scores = rated.map((r) => r.score);
  const minS = scores.length > 0 ? Math.max(0, Math.min(...scores) - 0.5) : 5;
  const maxS = scores.length > 0 ? Math.min(10, Math.max(...scores) + 0.4) : 10;
  const rangeS = Math.max(0.8, maxS - minS);

  const points = rated.map((r, idx) => {
    const x =
      rated.length === 1
        ? w / 2
        : padX + (idx / (rated.length - 1)) * (w - padX * 2);
    const y = padY + (1 - (r.score - minS) / rangeS) * (h - padY * 2);
    return { ...r, x, y };
  });

  const linePath = points
    .map((pt, i) => `${i === 0 ? 'M' : 'L'} ${pt.x.toFixed(1)} ${pt.y.toFixed(1)}`)
    .join(' ');
  const hovered = hoveredIdx !== null ? points[hoveredIdx] ?? null : null;

  return (
    <div className="mb-8 rounded-3xl bg-[#12141B] px-5 py-4 shadow-[0_14px_34px_-12px_rgba(0,0,0,0.82)] md:px-7 md:py-5">
      <div className="flex flex-wrap items-center justify-between gap-2 text-[13px] text-zinc-300 tabular-nums">
        <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
          {spanLabel && (
            <>
              <span className="font-['Outfit',sans-serif] text-[14px] font-medium text-white">
                {spanLabel}
              </span>
              <span className="text-zinc-600">·</span>
            </>
          )}
          <span>
            {items.length} {lang === 'zh' ? '部作品' : 'titles'}
          </span>
          {avg != null && (
            <>
              <span className="text-zinc-600">·</span>
              <span className="inline-flex items-center gap-1 text-zinc-100">
                <Star className="h-3.5 w-3.5 fill-amber-200/90 text-amber-200/90" />
                {lang === 'zh' ? `均分 ${avg.toFixed(1)}` : `Avg ${avg.toFixed(1)}`}
              </span>
            </>
          )}
        </div>
        {points.length >= 2 && (
          <span className="hidden text-[12px] text-zinc-500 md:inline">
            {lang === 'zh' ? '点击圆点跳转至对应作品' : 'Click a node to jump to title'}
          </span>
        )}
      </div>

      {/* Desktop interactive SVG rating wave */}
      {points.length >= 2 && (
        <div className="relative mt-3 hidden md:block">
          <svg
            viewBox={`0 0 ${w} ${h}`}
            className="h-[112px] w-full overflow-visible"
            role="img"
            aria-label={lang === 'zh' ? '评分变化曲线' : 'Rating arc chart'}
          >
            <line
              x1={padX}
              y1={h - padY}
              x2={w - padX}
              y2={h - padY}
              stroke="rgba(255,255,255,0.08)"
              strokeWidth="1"
            />
            <path
              d={linePath}
              fill="none"
              stroke="rgba(255,255,255,0.42)"
              strokeWidth="1.5"
              strokeLinejoin="round"
              strokeLinecap="round"
            />
            {points.map((pt, idx) => {
              const active = idx === hoveredIdx;
              return (
                <g
                  key={pt.item.id}
                  onMouseEnter={() => setHoveredIdx(idx)}
                  onMouseLeave={() => setHoveredIdx(null)}
                  onClick={() => onJumpItem(pt.item.id)}
                  className="cursor-pointer"
                >
                  <circle cx={pt.x} cy={pt.y} r="14" fill="transparent" />
                  <circle
                    cx={pt.x}
                    cy={pt.y}
                    r={active ? 5.5 : 3.5}
                    fill={active ? '#FFFFFF' : '#E4E4E7'}
                    opacity={active ? 1 : 0.78}
                  />
                  {(idx === 0 || idx === points.length - 1 || active) && pt.item.releaseYear && (
                    <text
                      x={pt.x}
                      y={h - 4}
                      textAnchor="middle"
                      fontSize="11"
                      fill={active ? '#FFFFFF' : 'rgba(161,161,170,0.85)'}
                      fontFamily="Outfit, sans-serif"
                    >
                      {pt.item.releaseYear}
                    </text>
                  )}
                </g>
              );
            })}
          </svg>

          {hovered && (
            <div
              className="pointer-events-none absolute -top-1 z-20 -translate-x-1/2 whitespace-nowrap rounded-full bg-[#0B0C10]/92 px-3 py-1 text-[12px] text-zinc-100 shadow-[0_12px_28px_rgba(0,0,0,0.8)] backdrop-blur-md tabular-nums"
              style={{
                left: `${Math.min(88, Math.max(12, (hovered.x / w) * 100))}%`,
              }}
            >
              <span className="font-medium text-white">
                {lang === 'zh'
                  ? hovered.item.titleZh || hovered.item.titleOriginal
                  : hovered.item.titleOriginal}
              </span>
              <span className="mx-1.5 text-zinc-500">·</span>
              <span>{hovered.item.releaseYear ?? '—'}</span>
              <span className="mx-1.5 text-zinc-500">·</span>
              <span className="text-amber-200">{hovered.score.toFixed(1)}</span>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

/**
 * Shared magazine 16:9 story row (7-col still + 5-col details) for Layout A & Layout B hero pick.
 */
function MagazineHeroRow({
  item,
  awards,
  readOnly,
  lang,
  badgeLabel,
  reverse = false,
  showYearAnchor = false,
  id,
}: {
  item: MediaCard;
  awards?: DiscoverAwardSummary[];
  readOnly: boolean;
  lang: 'zh' | 'en';
  badgeLabel?: string | null;
  reverse?: boolean;
  showYearAnchor?: boolean;
  id?: string;
}) {
  const { primary, secondary } = getDisplayTitles(item, lang);
  const score = getPrimaryScore(item);
  const synopsis = pickSynopsis(item);
  const imgUrl = resolveMediaUrl(item.backdropUrl || item.posterUrl, 1280);

  return (
    <article
      id={id}
      className="grid grid-cols-1 gap-4 rounded-3xl bg-[#111319] p-3.5 shadow-[0_16px_38px_-12px_rgba(0,0,0,0.82)] md:grid-cols-12 md:items-center md:gap-7 md:p-5"
    >
      {/* 7-col 16:9 still */}
      <div className={reverse ? 'md:order-2 md:col-span-7' : 'md:col-span-7'}>
        <Link
          to={`/media/${item.id}`}
          className="cinema-card-motion group relative block aspect-video overflow-hidden rounded-2xl bg-[#0B0C10] shadow-[0_14px_30px_-10px_rgba(0,0,0,0.82)] hover:-translate-y-1 hover:shadow-[0_22px_44px_-10px_rgba(0,0,0,0.88),0_0_20px_-4px_rgba(255,255,255,0.14)]"
        >
          {imgUrl && (
            <div className="cinema-scrim-mask pointer-events-none absolute inset-x-0 top-0 bottom-[1px] overflow-hidden rounded-[inherit]">
              <CinemaImage
                src={imgUrl}
                alt={primary}
                blurhash={item.blurhash}
                dominantColor={item.dominantColor}
                className="h-full w-full"
                imgClassName="cinema-img-motion object-cover object-center opacity-95 group-hover:opacity-100"
              />
            </div>
          )}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0"
            style={{
              background:
                'linear-gradient(to top, rgba(11,12,16,0.78) 0%, rgba(11,12,16,0.16) 44%, transparent 100%)',
            }}
          />
          {badgeLabel && (
            <span className="absolute left-3.5 top-3.5 z-10 rounded-full bg-[#0B0C10]/84 px-3 py-1 text-[12px] font-medium text-zinc-100">
              {badgeLabel}
            </span>
          )}
        </Link>
      </div>

      {/* 5-col details */}
      <div className={`flex min-w-0 flex-col justify-center gap-3 px-1 pb-1 md:px-2 md:pb-0 ${reverse ? 'md:order-1 md:col-span-5' : 'md:col-span-5'}`}>
        <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1 tabular-nums">
          {showYearAnchor && (
            <span className="font-['Outfit',sans-serif] text-[34px] font-extralight leading-none tracking-[-0.02em] text-zinc-100 md:text-[42px]">
              {item.releaseYear ?? (lang === 'zh' ? '待考' : 'TBD')}
            </span>
          )}
          {score && (
            <span className="inline-flex items-center gap-1 rounded-full bg-white/[0.08] px-2.5 py-0.5 text-[13px] font-medium text-zinc-100">
              <Star className="h-3.5 w-3.5 fill-amber-200/90 text-amber-200/90" />
              {score.value}
            </span>
          )}
          {item.runtimeMinutes && item.mediaType === 'movie' && (
            <span className="text-[13px] text-zinc-400">{item.runtimeMinutes} min</span>
          )}
          {item.mediaType === 'tv' && (
            <span className="text-[13px] text-zinc-400">{lang === 'zh' ? '剧集' : 'Series'}</span>
          )}
        </div>

        <div>
          <h3 className="text-[20px] font-semibold leading-snug tracking-tight text-white md:text-[24px]">
            {primary}
          </h3>
          {secondary && (
            <p className="mt-1 font-['Outfit',sans-serif] text-[13px] tracking-[0.06em] text-zinc-400">
              {secondary}
            </p>
          )}
        </div>

        <AwardMicroBadges awards={awards} lang={lang} />

        {synopsis && (
          <p className="line-clamp-3 text-[13px] leading-relaxed text-zinc-300/90 md:text-[14px]">
            {synopsis}
          </p>
        )}

        <div className="pt-1">
          <ActionButtons item={item} readOnly={readOnly} lang={lang} />
        </div>
      </div>
    </article>
  );
}

/**
 * Compact horizontal swipe row on mobile, 3-col grid on PC, capped at 6 with expand toggle.
 */
function YearCompanionStrip({
  items,
  awardsByMediaId,
  lang,
}: {
  items: MediaCard[];
  awardsByMediaId?: Record<number, DiscoverAwardSummary[]>;
  lang: 'zh' | 'en';
}) {
  const [expanded, setExpanded] = useState(false);
  const [emblaRef] = useEmblaCarousel({ align: 'start', dragFree: true });
  if (items.length === 0) return null;

  const visible = expanded ? items : items.slice(0, 6);
  const hasMore = items.length > 6;

  return (
    <div className="mt-4">
      {/* PC 3-col grid */}
      <div className="hidden grid-cols-2 gap-3.5 md:grid lg:grid-cols-3">
        {visible.map((item) => (
          <ChronicleCard
            key={item.id}
            item={item}
            lang={lang}
            award={awardsByMediaId?.[item.id]?.[0]}
          />
        ))}
      </div>

      {/* Mobile horizontal swipe */}
      <div ref={emblaRef} className="-my-2 overflow-hidden py-2 md:hidden">
        <div className="flex gap-3">
          {visible.map((item) => (
            <div key={item.id} className="min-w-0 flex-[0_0_76%]">
              <ChronicleCard
                item={item}
                lang={lang}
                award={awardsByMediaId?.[item.id]?.[0]}
              />
            </div>
          ))}
        </div>
      </div>

      {hasMore && (
        <div className="mt-3.5 flex justify-start">
          <button
            type="button"
            onClick={() => setExpanded((v) => !v)}
            className="inline-flex h-8 items-center gap-1.5 rounded-full bg-white/[0.06] px-3.5 text-[12px] font-medium text-zinc-200 transition hover:bg-white/[0.14] hover:text-white tabular-nums"
          >
            {expanded ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
            <span>
              {expanded
                ? lang === 'zh'
                  ? '收起同年其余作品'
                  : 'Collapse'
                : lang === 'zh'
                  ? `展开本年全部 ${items.length + 1} 部`
                  : `Show all ${items.length + 1} titles`}
            </span>
          </button>
        </div>
      )}
    </div>
  );
}

/**
 * Mobile horizontal swipe / single card row inside an expanded decade chapter.
 */
function MobileYearCompactRow({
  items,
  awardsByMediaId,
  lang,
}: {
  items: MediaCard[];
  awardsByMediaId?: Record<number, DiscoverAwardSummary[]>;
  lang: 'zh' | 'en';
}) {
  const [emblaRef] = useEmblaCarousel({ align: 'start', dragFree: true });
  if (items.length === 1) {
    return (
      <ChronicleCard
        item={items[0]}
        lang={lang}
        award={awardsByMediaId?.[items[0].id]?.[0]}
      />
    );
  }
  return (
    <div ref={emblaRef} className="-my-2 overflow-hidden py-2">
      <div className="flex gap-3">
        {items.map((item) => (
          <div key={item.id} className="min-w-0 flex-[0_0_78%]">
            <ChronicleCard
              item={item}
              lang={lang}
              award={awardsByMediaId?.[item.id]?.[0]}
            />
          </div>
        ))}
      </div>
    </div>
  );
}

export function CollectionChronicleTimeline({
  slug,
  items,
  sortOrder,
  awardsByMediaId,
  readOnly,
  lang,
}: CollectionChronicleTimelineProps) {
  const layoutMode = useMemo(() => resolveLayoutMode(slug, items), [slug, items]);
  const groups = useMemo(
    () => groupByYear(items, sortOrder, lang),
    [items, sortOrder, lang]
  );

  // Decade chapters for Layout C
  const decadeChapters = useMemo<DecadeChapter[]>(() => {
    if (layoutMode !== 'decades') return [];
    const map = new Map<string, YearGroup[]>();
    for (const g of groups) {
      const list = map.get(g.decadeKey);
      if (list) list.push(g);
      else map.set(g.decadeKey, [g]);
    }
    const chapters: DecadeChapter[] = [];
    for (const [decadeKey, yearGroups] of map.entries()) {
      const chapterItems = yearGroups.flatMap((yg) => yg.items);
      const heroItem = pickHeroForGroup(chapterItems, awardsByMediaId);
      const supportItems = [...chapterItems]
        .filter((m) => m.id !== heroItem.id)
        .sort((a, b) => rankKey(b) - rankKey(a))
        .slice(0, 3);
      chapters.push({
        decadeKey,
        label: decadeKey === 'unknown' ? (lang === 'zh' ? '待考' : 'TBD') : decadeKey,
        items: chapterItems,
        years: yearGroups,
        avgRating: computeAvgRating(chapterItems),
        watchedCount: chapterItems.filter((m) => m.userState?.status === 'watched').length,
        heroItem,
        supportItems,
        factLine: buildFactLine(chapterItems, awardsByMediaId, lang, 'decade'),
      });
    }
    return chapters;
  }, [layoutMode, groups, awardsByMediaId, lang]);

  const [expandedDecades, setExpandedDecades] = useState<Set<string>>(() => new Set());
  const [activeYearKey, setActiveYearKey] = useState<string | null>(groups[0]?.yearKey ?? null);
  const pendingJumpRef = useRef<{ yearKey: string; instant: boolean } | null>(null);

  // Reset expanded decades when slug changes
  useEffect(() => {
    setExpandedDecades(new Set());
  }, [slug]);

  const scrollToYearElement = useCallback((yearKey: string, instant: boolean): boolean => {
    const el = document.getElementById(`chronicle-year-${yearKey}`);
    if (!el) return false;
    const top = Math.max(0, el.getBoundingClientRect().top + window.scrollY - 128);
    setActiveYearKey(yearKey);
    window.scrollTo({ top, behavior: instant ? 'auto' : 'smooth' });
    return true;
  }, []);

  // Complete pending jump right after a collapsed decade expands into DOM
  useEffect(() => {
    const pending = pendingJumpRef.current;
    if (!pending) return;
    const timer = window.requestAnimationFrame(() => {
      window.requestAnimationFrame(() => {
        if (scrollToYearElement(pending.yearKey, pending.instant)) {
          pendingJumpRef.current = null;
        }
      });
    });
    return () => window.cancelAnimationFrame(timer);
  }, [expandedDecades, scrollToYearElement]);

  // Scroll spy for activeYearKey across year rows (or collapsed decade chapters in Layout C)
  useEffect(() => {
    if (groups.length === 0) return;
    const onScroll = () => {
      const anchorY = Math.round(window.innerHeight * 0.30);
      let current = groups[0].yearKey;

      if (layoutMode === 'decades') {
        for (const ch of decadeChapters) {
          if (expandedDecades.has(ch.decadeKey)) {
            for (const yg of ch.years) {
              const el = document.getElementById(`chronicle-year-${yg.yearKey}`);
              if (el && el.getBoundingClientRect().top <= anchorY) {
                current = yg.yearKey;
              }
            }
          } else {
            const decEl = document.getElementById(`chronicle-decade-${ch.decadeKey}`);
            if (decEl && decEl.getBoundingClientRect().top <= anchorY) {
              current = ch.years[0]?.yearKey ?? current;
            }
          }
        }
      } else {
        for (const g of groups) {
          const el = document.getElementById(`chronicle-year-${g.yearKey}`);
          if (!el) continue;
          if (el.getBoundingClientRect().top <= anchorY) {
            current = g.yearKey;
          } else {
            break;
          }
        }
      }
      setActiveYearKey(current);
    };
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, [groups, layoutMode, decadeChapters, expandedDecades]);

  const handleJumpYear = useCallback(
    (yearKey: string, instant: boolean) => {
      if (layoutMode === 'decades') {
        const targetGroup = groups.find((g) => g.yearKey === yearKey);
        if (targetGroup && !expandedDecades.has(targetGroup.decadeKey)) {
          pendingJumpRef.current = { yearKey, instant };
          setExpandedDecades((prev) => {
            const next = new Set(prev);
            next.add(targetGroup.decadeKey);
            return next;
          });
          return;
        }
      }
      scrollToYearElement(yearKey, instant);
    },
    [layoutMode, groups, expandedDecades, scrollToYearElement]
  );

  const handleJumpItem = useCallback((id: number) => {
    const el = document.getElementById(`chronicle-item-${id}`);
    if (!el) return;
    const top = Math.max(0, el.getBoundingClientRect().top + window.scrollY - 128);
    window.scrollTo({ top, behavior: 'smooth' });
  }, []);

  const scrubberItems = useMemo(
    () =>
      groups.map((g) => ({
        key: g.yearKey,
        label: g.yearLabel,
        count: g.items.length,
        decade: g.decadeKey,
      })),
    [groups]
  );

  const orderedFlatItems = useMemo(() => {
    if (layoutMode !== 'duo-arc') return [];
    return groups.flatMap((g) => g.items);
  }, [layoutMode, groups]);

  if (items.length === 0) {
    return (
      <div className="rounded-3xl bg-[#12141B] py-16 text-center text-[14px] text-zinc-400">
        {lang === 'zh' ? '当前筛选条件下暂无作品' : 'No titles match current filters'}
      </div>
    );
  }

  return (
    <div className="relative">
      {/* Shared Right-Edge Optical Timeline Scrubber (syncs cleanly with asc/desc & Layout C expand) */}
      <ChronicleScrubber
        items={scrubberItems}
        activeKey={activeYearKey}
        lang={lang}
        onJumpYear={handleJumpYear}
      />

      {/* =================================================================
          LAYOUT A · Duo / Compact Creative Arc Magazine Chronicle
          ================================================================= */}
      {layoutMode === 'duo-arc' && (
        <div>
          <RatingArcStrip
            items={orderedFlatItems}
            lang={lang}
            onJumpItem={handleJumpItem}
          />
          <div className="space-y-6 md:space-y-7">
            {orderedFlatItems.map((item, idx) => {
              const yearKey =
                typeof item.releaseYear === 'number' && item.releaseYear > 0
                  ? String(item.releaseYear)
                  : 'unknown';
              const isFirstOfYear =
                idx === 0 ||
                (orderedFlatItems[idx - 1].releaseYear ?? -1) !== (item.releaseYear ?? -1);
              return (
                <div
                  key={item.id}
                  id={isFirstOfYear ? `chronicle-year-${yearKey}` : undefined}
                >
                  <MagazineHeroRow
                    id={`chronicle-item-${item.id}`}
                    item={item}
                    awards={awardsByMediaId?.[item.id]}
                    readOnly={readOnly}
                    lang={lang}
                    reverse={idx % 2 === 1}
                    showYearAnchor
                  />
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* =================================================================
          LAYOUT B · Year Hero 1+N Filmstrip (Era / Span <= 15 years)
          ================================================================= */}
      {layoutMode === 'hero-strip' && (
        <div className="space-y-12 md:space-y-14">
          {groups.map((group) => {
            const heroItem = pickHeroForGroup(group.items, awardsByMediaId);
            const restItems = group.items.filter((m) => m.id !== heroItem.id);
            const heroAwards = awardsByMediaId?.[heroItem.id];
            const topAward = heroAwards?.find((a) => a.isTopWinner) ?? heroAwards?.[0];
            const badgeLabel = topAward
              ? lang === 'zh'
                ? topAward.labelZh
                : topAward.labelEn
              : lang === 'zh'
                ? '当年口碑最高'
                : 'Top Rated';
            const factLine = buildFactLine(group.items, awardsByMediaId, lang, 'year');

            return (
              <section
                key={group.yearKey}
                id={`chronicle-year-${group.yearKey}`}
                className="chronicle-year-row"
              >
                <div className="mb-4 flex flex-wrap items-baseline justify-between gap-2">
                  <div className="flex flex-wrap items-baseline gap-x-3.5 gap-y-1">
                    <h2 className="font-['Outfit',sans-serif] text-[36px] font-extralight leading-none tracking-[-0.025em] text-white tabular-nums md:text-[46px]">
                      {group.yearLabel}
                    </h2>
                    <span className="text-[13px] text-zinc-400 tabular-nums">{factLine}</span>
                  </div>
                </div>

                <MagazineHeroRow
                  item={heroItem}
                  awards={heroAwards}
                  readOnly={readOnly}
                  lang={lang}
                  badgeLabel={badgeLabel}
                />

                {restItems.length > 0 && (
                  <YearCompanionStrip
                    items={restItems}
                    awardsByMediaId={awardsByMediaId}
                    lang={lang}
                  />
                )}
              </section>
            );
          })}
        </div>
      )}

      {/* =================================================================
          LAYOUT C · Long-Span Decade Chapters (1+3 Showcase + Expandable Years)
          ================================================================= */}
      {layoutMode === 'decades' && (
        <div className="space-y-10 md:space-y-12">
          {decadeChapters.map((chapter) => {
            const isExpanded = expandedDecades.has(chapter.decadeKey);
            const watchedPct =
              chapter.items.length > 0
                ? Math.min(100, Math.round((chapter.watchedCount / chapter.items.length) * 100))
                : 0;

            return (
              <section
                key={chapter.decadeKey}
                id={`chronicle-decade-${chapter.decadeKey}`}
                className="rounded-3xl bg-[#101218] p-4 shadow-[0_18px_42px_-16px_rgba(0,0,0,0.86)] md:p-7"
              >
                {/* Chapter Header */}
                <div className="flex flex-col justify-between gap-3 md:flex-row md:items-end">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1">
                      <h2 className="font-['Outfit',sans-serif] text-[38px] font-extralight leading-none tracking-[-0.03em] text-white tabular-nums md:text-[52px]">
                        {chapter.label}
                      </h2>
                      {!readOnly && (
                        <span className="inline-flex items-center gap-2 text-[13px] text-zinc-300 tabular-nums">
                          <span>
                            {lang === 'zh'
                              ? `已看 ${chapter.watchedCount} / ${chapter.items.length}`
                              : `Watched ${chapter.watchedCount} / ${chapter.items.length}`}
                          </span>
                          <span className="h-[3px] w-14 overflow-hidden rounded-full bg-white/10">
                            <span
                              className="block h-full rounded-full bg-white/80"
                              style={{ width: `${watchedPct}%` }}
                            />
                          </span>
                        </span>
                      )}
                    </div>
                    <p className="mt-2 text-[13px] text-zinc-400 tabular-nums md:text-[14px]">
                      {chapter.factLine}
                    </p>
                  </div>

                  <button
                    type="button"
                    onClick={() =>
                      setExpandedDecades((prev) => {
                        const next = new Set(prev);
                        if (next.has(chapter.decadeKey)) next.delete(chapter.decadeKey);
                        else next.add(chapter.decadeKey);
                        return next;
                      })
                    }
                    className="inline-flex h-9 shrink-0 items-center gap-1.5 self-start rounded-full bg-white/[0.08] px-4 text-[13px] font-medium text-zinc-100 transition hover:bg-white/[0.16] md:self-auto tabular-nums"
                  >
                    {isExpanded ? (
                      <ChevronUp className="h-4 w-4" />
                    ) : (
                      <ChevronDown className="h-4 w-4" />
                    )}
                    <span>
                      {isExpanded
                        ? lang === 'zh'
                          ? '收起逐年明细'
                          : 'Collapse Years'
                        : lang === 'zh'
                          ? `展开该年代逐年明细 (${chapter.years.length} 年)`
                          : `Expand ${chapter.years.length} Years`}
                    </span>
                  </button>
                </div>

                {/* 1 Hero + 3 Supporting Asymmetric Showcase */}
                <div className="mt-5 grid grid-cols-1 gap-3.5 md:grid-cols-12 md:gap-4">
                  <div className="md:col-span-7">
                    <ChronicleCard
                      item={chapter.heroItem}
                      lang={lang}
                      award={awardsByMediaId?.[chapter.heroItem.id]?.[0]}
                      large
                    />
                  </div>
                  {chapter.supportItems.length > 0 && (
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-3 md:col-span-5 md:grid-cols-1 md:gap-3">
                      {chapter.supportItems.map((sup) => (
                        <ChronicleCard
                          key={sup.id}
                          item={sup}
                          lang={lang}
                          award={awardsByMediaId?.[sup.id]?.[0]}
                          aspectClass="aspect-video md:aspect-[16/5.3]"
                        />
                      ))}
                    </div>
                  )}
                </div>

                {/* Expandable Year-by-Year Breakdown */}
                {isExpanded && (
                  <div className="relative mt-8 space-y-8 border-t border-white/[0.07] pt-7">
                    {/* Continuous 1px vertical timeline rule (desktop) */}
                    <div
                      aria-hidden="true"
                      className="pointer-events-none absolute bottom-4 left-[112px] top-10 hidden w-px bg-white/[0.10] md:block xl:left-[126px]"
                    />
                    {chapter.years.map((group) => (
                      <div
                        key={group.yearKey}
                        id={`chronicle-year-${group.yearKey}`}
                        className="chronicle-year-row relative flex flex-col gap-3 md:flex-row md:items-start md:gap-0"
                      >
                        <div className="hidden shrink-0 items-center justify-between md:flex md:w-[112px] md:pr-5 xl:w-[126px]">
                          <span className="font-['Outfit',sans-serif] text-[30px] font-extralight leading-none tracking-[-0.02em] text-zinc-200 tabular-nums xl:text-[36px]">
                            {group.yearLabel}
                          </span>
                          <span
                            aria-hidden="true"
                            className="relative z-10 -mr-[24.5px] h-2 w-2 rounded-full bg-zinc-400/90 shadow-[0_0_0_4px_#101218]"
                          />
                        </div>

                        <div className="flex items-baseline gap-3 md:hidden">
                          <span className="font-['Outfit',sans-serif] text-[24px] font-extralight leading-none tracking-[-0.02em] text-zinc-100 tabular-nums">
                            {group.yearLabel}
                          </span>
                          <span aria-hidden="true" className="h-px flex-1 bg-white/[0.08]" />
                          <span className="text-[12px] text-zinc-500 tabular-nums">
                            {group.items.length} {lang === 'zh' ? '部' : ''}
                          </span>
                        </div>

                        <div className="hidden min-w-0 flex-1 grid-cols-2 gap-3.5 md:grid md:pl-7 lg:grid-cols-3 xl:grid-cols-4">
                          {group.items.map((item) => (
                            <ChronicleCard
                              key={item.id}
                              item={item}
                              lang={lang}
                              award={awardsByMediaId?.[item.id]?.[0]}
                            />
                          ))}
                        </div>

                        <div className="md:hidden">
                          <MobileYearCompactRow
                            items={group.items}
                            awardsByMediaId={awardsByMediaId}
                            lang={lang}
                          />
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </section>
            );
          })}
        </div>
      )}
    </div>
  );
}
