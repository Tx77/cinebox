import { memo, useCallback, useEffect, useMemo, useRef, useState, useTransition } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { AnimatePresence, LayoutGroup, motion, useReducedMotion } from 'motion/react';
import { ArrowLeft, ArrowRight, Check, ChevronLeft, ChevronRight, Sparkles } from 'lucide-react';
import {
  AWARD_CURATED_TAGS,
  formatCeremonyOrdinal,
  getAwardBodyMeta,
  getAwardChronicleCategories,
  type AwardBody,
  type AwardCollectionCover,
  type AwardCollectionItem,
  type AwardCuratedTagKey,
  type AwardYearCollectionCard,
  type EmmyTrackKey,
  type MediaType,
} from '@cinebox/shared';
import { api, resolveMediaUrl } from '../../lib/api';
import { useApp } from '../../context/AppContext';
import { CINEMA_EASE, TAB_SPRING } from '../../lib/motion';
import { CinemaImage } from '../CinemaImage';
import { CinemaLoader } from '../CinemaLoader';
import { AwardBodyIcon } from './AwardBodyIcon';

const EMMY_FILTER_OPTIONS: { key: 'all' | EmmyTrackKey; zh: string; en: string }[] = [
  { key: 'all', zh: '全部', en: 'All' },
  { key: 'drama', zh: '剧情', en: 'Drama' },
  { key: 'comedy', zh: '喜剧', en: 'Comedy' },
  { key: 'limited', zh: '限定剧', en: 'Limited' },
];

const GLOBE_FILTER_OPTIONS: { key: 'all' | MediaType; zh: string; en: string }[] = [
  { key: 'all', zh: '全部', en: 'All' },
  { key: 'movie', zh: '电影', en: 'Film' },
  { key: 'tv', zh: '剧集', en: 'TV' },
];

type DetailStatusFilter = 'all' | 'won' | 'nominated';

interface ChronicleFolioViewProps {
  awardBody: AwardBody;
  category: string;
  decade: string | null;
  availableDecades?: string[];
  tag: AwardCuratedTagKey | null;
  collectionYear: number | null;
  lang: 'zh' | 'en';
  onUpdateParams: (patch: Record<string, string | number | null | undefined>, replace?: boolean) => void;
  onSelectYearStage: (year: number) => void;
  onOpenDossier: (tmdbId: number | null, year: number, title?: string | null, mediaType?: MediaType) => void;
}

const BackPeekLayer = memo(function BackPeekLayer({
  cover,
  depth,
}: {
  cover: AwardCollectionCover;
  depth: 1 | 2;
}) {
  const src = cover.posterUrl ? resolveMediaUrl(cover.posterUrl, 320) : null;
  const geomClass =
    depth === 1
      ? '-top-[5px] z-10 w-[92%] opacity-60 shadow-[0_-3px_12px_rgba(0,0,0,0.65)] group-hover/folio:-translate-y-[5px] group-hover/folio:opacity-82 group-focus-visible/folio:-translate-y-[5px] group-focus-visible:opacity-82'
      : '-top-[10px] z-0 w-[84%] opacity-35 shadow-[0_-2px_10px_rgba(0,0,0,0.55)] group-hover/folio:-translate-y-[6px] group-hover/folio:opacity-60 group-focus-visible/folio:-translate-y-[6px] group-focus-visible:opacity-60';

  return (
    <div
      aria-hidden="true"
      className={`cinema-card-motion pointer-events-none absolute left-1/2 h-full -translate-x-1/2 overflow-hidden rounded-xl bg-[#161922] ${geomClass}`}
      style={
        !src && cover.dominantColor
          ? { background: `linear-gradient(160deg, ${cover.dominantColor}55, #141720)` }
          : undefined
      }
    >
      {src && (
        <img
          src={src}
          alt=""
          loading="lazy"
          decoding="async"
          className="h-full w-full object-cover object-top"
        />
      )}
    </div>
  );
});

const ArchivalFolioCard = memo(function ArchivalFolioCard({
  collection,
  awardBody,
  lang,
  index,
  reduceMotion,
  onSelectYearStage,
  onOpenCollection,
  onSchedulePrefetch,
  onCancelPrefetch,
}: {
  collection: AwardYearCollectionCard;
  awardBody: AwardBody;
  lang: 'zh' | 'en';
  index: number;
  reduceMotion: boolean;
  onSelectYearStage: (year: number) => void;
  onOpenCollection: (year: number) => void;
  onSchedulePrefetch: (year: number) => void;
  onCancelPrefetch: () => void;
}) {
  const primaryTitle =
    lang === 'zh'
      ? collection.primary.titleZh || collection.primary.titleOriginal
      : collection.primary.titleOriginal;
  const displayCaption =
    collection.totalWorksCount > 1
      ? lang === 'zh'
        ? `${primaryTitle} 等`
        : `${primaryTitle} & more`
      : primaryTitle;
  const watchedPct =
    collection.totalWorksCount > 0
      ? Math.min(100, Math.round((collection.watchedCount / collection.totalWorksCount) * 100))
      : 0;

  const back1 = collection.backCovers[0] ?? null;
  const back2 = collection.backCovers[1] ?? null;

  const cardInner = (
    <>
      {/* Year caption above stack (click year to jump straight into that ceremony's Stage) */}
      <div className="mb-2 flex items-center justify-between px-0.5">
        <button
          type="button"
          onClick={() => onSelectYearStage(collection.ceremonyYear)}
          className="text-xs xl:text-[13px] font-medium tabular-nums text-zinc-300 transition hover:text-[var(--award-accent-bright)]"
        >
          {collection.ceremonyYear}
        </button>
        <span className="hidden text-xs tabular-nums text-zinc-500 sm:inline">
          {formatCeremonyOrdinal(collection.ceremonyNumber)}
        </span>
      </div>

      {/* Three-layer Archival Folio stack (main 2:3 front cover + 2 real back poster peeks, zero border/rotation) */}
      <button
        type="button"
        onClick={() => onOpenCollection(collection.ceremonyYear)}
        onMouseEnter={() => onSchedulePrefetch(collection.ceremonyYear)}
        onMouseLeave={onCancelPrefetch}
        onFocus={() => onSchedulePrefetch(collection.ceremonyYear)}
        onBlur={onCancelPrefetch}
        aria-label={
          lang === 'zh'
            ? `展开 ${collection.ceremonyYear} 年第 ${collection.ceremonyNumber} 届全部片单（共 ${collection.totalWorksCount} 部）`
            : `Open ${collection.ceremonyYear} ${formatCeremonyOrdinal(collection.ceremonyNumber)} collection (${collection.totalWorksCount} works)`
        }
        className="folio-cover-btn group/folio relative w-full rounded-xl pt-[10px] text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--award-accent-primary)]/70"
      >
        <div className="relative aspect-[2/3] w-full">
          {back2 && <BackPeekLayer cover={back2} depth={2} />}
          {back1 && <BackPeekLayer cover={back1} depth={1} />}

          {/* Primary Front Cover (Layer 1) */}
          <div className="cinema-card-motion relative z-20 h-full w-full overflow-hidden rounded-xl bg-[#0B0C10] group-hover/folio:-translate-y-1 group-hover/folio:shadow-[0_18px_40px_-4px_rgba(0,0,0,0.84),0_0_24px_1px_var(--award-accent-glow-strong)] group-focus-visible/folio:-translate-y-1 group-focus-visible/folio:shadow-[0_18px_40px_-4px_rgba(0,0,0,0.84),0_0_24px_1px_var(--award-accent-glow-strong)]">
            {collection.primary.posterUrl ? (
              <div className="folio-cover-img-layer h-full w-full">
                <CinemaImage
                  src={resolveMediaUrl(collection.primary.posterUrl, 420)}
                  alt={primaryTitle}
                  blurhash={collection.primary.blurhash}
                  dominantColor={collection.primary.dominantColor}
                  priority={index < 6}
                  className="h-full w-full"
                  imgClassName="cinema-img-motion object-cover"
                />
              </div>
            ) : (
              <div className="flex h-full w-full flex-col items-center justify-center bg-gradient-to-br from-[#1B1E29] to-[#0E1015] p-3 text-center">
                <AwardBodyIcon body={awardBody} size={24} className="mb-2 text-[var(--award-accent-muted)]" />
                <span className="line-clamp-3 text-[13px] font-medium text-zinc-200">{primaryTitle}</span>
              </div>
            )}

            {/* Top-right single clean borderless count badge (stationary state stays uncluttered) */}
            <span className="absolute right-2 top-2 rounded-full bg-[#0B0C10]/84 px-2 py-0.5 text-xs font-medium tabular-nums text-zinc-100 shadow-sm">
              {lang === 'zh' ? `${collection.totalWorksCount} 部` : `${collection.totalWorksCount}`}
            </span>

            {/* Desktop Hover Reveal Overlay (zero live backdrop-blur; dark bottom reaches opaque well above rounded bottom) */}
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 hidden flex-col justify-end p-3.5 opacity-0 transition-opacity duration-300 md:flex group-hover/folio:opacity-100 group-focus-visible/folio:opacity-100"
              style={{
                background:
                  'linear-gradient(to top, #0B0C10 0%, #0B0C10 20%, rgba(11,12,16,0.92) 48%, rgba(11,12,16,0.34) 76%, transparent 100%)',
              }}
            >
              <div className="space-y-1">
                {collection.highlightTitles.slice(0, 3).map((h, i) => {
                  const t = lang === 'zh' ? h.titleZh || h.titleOriginal : h.titleOriginal;
                  return (
                    <div
                      key={`${collection.ceremonyYear}-hl-${i}`}
                      className={`truncate text-xs leading-snug ${
                        i === 0 ? 'font-semibold text-white' : 'text-zinc-300/90'
                      }`}
                    >
                      {t}
                    </div>
                  );
                })}
              </div>
              <div className="mt-2.5 inline-flex items-center gap-1 text-xs font-medium text-[var(--award-accent-bright)]">
                <span>{lang === 'zh' ? '展开当届片单' : 'View Folio'}</span>
                <ArrowRight className="h-3.5 w-3.5" />
              </div>
            </div>
          </div>
        </div>
      </button>

      {/* Metadata below poster */}
      <div className="mt-2.5 px-0.5">
        <div className="truncate text-[13px] xl:text-sm font-medium text-zinc-100">{displayCaption}</div>
        <div className="mt-0.5 flex items-center gap-1.5 text-xs text-zinc-400">
          <AwardBodyIcon
            body={awardBody}
            size={13}
            className="shrink-0 text-[var(--award-accent-primary)]"
          />
          <span className="truncate tabular-nums">
            {lang === 'zh'
              ? `${collection.winningCount} 获奖 · ${collection.nomineeOnlyCount} 提名`
              : `${collection.winningCount}W · ${collection.nomineeOnlyCount}N`}
          </span>
        </div>
        {collection.watchedCount > 0 && (
          <div
            className="mt-1.5 h-[2px] w-full overflow-hidden rounded-full bg-white/10"
            title={
              lang === 'zh'
                ? `已看 ${collection.watchedCount} / ${collection.totalWorksCount}`
                : `Watched ${collection.watchedCount} / ${collection.totalWorksCount}`
            }
          >
            <div
              className="h-full rounded-full bg-[var(--award-accent-bright)]"
              style={{ width: `${watchedPct}%` }}
            />
          </div>
        )}
      </div>
    </>
  );

  // Whisper-light stagger only for first 12 cards; cards 12+ render immediately without Motion wrapper overhead
  if (index < 12 && !reduceMotion) {
    return (
      <motion.div
        initial={{ opacity: 0, y: 8 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.24, delay: index * 0.012, ease: CINEMA_EASE }}
        className="awards-chronicle-item group flex flex-col"
      >
        {cardInner}
      </motion.div>
    );
  }

  return <div className="awards-chronicle-item group flex flex-col">{cardInner}</div>;
});

const CollectionWorkCard = memo(function CollectionWorkCard({
  item,
  awardBody,
  isWinnerSection,
  lang,
  onOpenDossier,
}: {
  item: AwardCollectionItem;
  awardBody: AwardBody;
  isWinnerSection: boolean;
  lang: 'zh' | 'en';
  onOpenDossier: (tmdbId: number | null, year: number, title?: string | null, mediaType?: MediaType) => void;
}) {
  const title = lang === 'zh' ? item.titleZh || item.titleOriginal : item.titleOriginal;
  const wonCats = lang === 'zh' ? item.wonCategoriesZh : item.wonCategoriesEn;
  const hoverShadow = isWinnerSection
    ? 'group-hover:shadow-[0_18px_40px_-4px_rgba(0,0,0,0.84),0_0_24px_1px_var(--award-accent-glow-strong)]'
    : 'group-hover:shadow-[0_18px_38px_-4px_rgba(0,0,0,0.82),0_0_18px_0px_rgba(255,255,255,0.08)]';

  return (
    <div className="awards-chronicle-item group flex flex-col">
      <button
        type="button"
        onClick={() => onOpenDossier(item.tmdbId, item.ceremonyYear, item.titleOriginal || item.titleZh, item.mediaType)}
        className={`folio-cover-btn cinema-card-motion relative aspect-[2/3] w-full overflow-hidden rounded-xl bg-[#0B0C10] text-left group-hover:-translate-y-1 ${hoverShadow}`}
      >
        {item.posterUrl ? (
          <div className="folio-cover-img-layer h-full w-full">
            <CinemaImage
              src={resolveMediaUrl(item.posterUrl, 420)}
              alt={title}
              blurhash={item.blurhash}
              dominantColor={item.dominantColor}
              className="h-full w-full"
              imgClassName="cinema-img-motion object-cover"
            />
          </div>
        ) : (
          <div className="flex h-full w-full flex-col items-center justify-center bg-gradient-to-br from-[#1B1E29] to-[#0E1015] p-3 text-center">
            <AwardBodyIcon body={awardBody} size={22} className="mb-2 text-[var(--award-accent-muted)]" />
            <span className="line-clamp-3 text-[13px] font-medium text-zinc-300">{title}</span>
          </div>
        )}

        {/* Top winner restrained borderless theme badge */}
        {item.isTopWinner && (
          <span className="absolute left-1.5 top-1.5 inline-flex items-center gap-1 rounded-full bg-[#0B0C10]/88 px-2 py-0.5 text-xs font-medium text-[var(--award-accent-bright)]">
            <AwardBodyIcon body={awardBody} size={12} className="shrink-0" />
            <span className="hidden sm:inline">{lang === 'zh' ? '头奖' : 'Top'}</span>
          </span>
        )}

        {/* Top-right watched check */}
        {item.isWatched && (
          <span className="absolute right-1.5 top-1.5 flex h-5 w-5 items-center justify-center rounded-full bg-white text-black shadow-md">
            <Check className="h-3 w-3 stroke-[2.5]" />
          </span>
        )}

        {/* Desktop Hover Reveal Overlay */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 hidden flex-col justify-end p-3 opacity-0 transition-opacity duration-300 md:flex group-hover:opacity-100"
          style={{
            background:
              'linear-gradient(to top, #0B0C10 0%, #0B0C10 18%, rgba(11,12,16,0.90) 48%, rgba(11,12,16,0.28) 76%, transparent 100%)',
          }}
        >
          <div className="truncate text-[13px] font-semibold text-white">{title}</div>
          {isWinnerSection ? (
            <>
              {wonCats.slice(0, 2).map((cat, idx) => (
                <div key={`${cat}-${idx}`} className="mt-0.5 truncate text-xs text-zinc-300">
                  {cat}
                </div>
              ))}
              <div className="mt-1 text-xs font-medium tabular-nums text-[var(--award-accent-bright)]">
                {lang === 'zh'
                  ? `${item.winsCount} 奖 / ${item.nominationsCount} 提`
                  : `${item.winsCount}W / ${item.nominationsCount}N`}
              </div>
            </>
          ) : (
            <div className="mt-1 text-xs tabular-nums text-zinc-300">
              {lang === 'zh' ? `${item.nominationsCount} 项提名` : `${item.nominationsCount} noms`}
            </div>
          )}
        </div>
      </button>

      {/* Metadata below poster */}
      <div className="mt-2 px-0.5">
        <div
          className={`truncate text-[13px] xl:text-sm font-medium ${
            isWinnerSection ? 'text-zinc-100' : 'text-zinc-200'
          }`}
        >
          {title}
        </div>
        <div className="mt-0.5 flex items-center gap-1.5 text-xs tabular-nums">
          {isWinnerSection ? (
            <>
              <AwardBodyIcon
                body={awardBody}
                size={12}
                className="shrink-0 text-[var(--award-accent-primary)]"
              />
              <span className="truncate text-zinc-300">
                {lang === 'zh'
                  ? `${item.winsCount} 奖 / ${item.nominationsCount} 提`
                  : `${item.winsCount}W / ${item.nominationsCount}N`}
              </span>
            </>
          ) : (
            <span className="truncate text-zinc-400">
              {lang === 'zh' ? `${item.nominationsCount} 项提名` : `${item.nominationsCount} noms`}
            </span>
          )}
        </div>
      </div>
    </div>
  );
});

export function ChronicleFolioView({
  awardBody,
  category,
  decade,
  availableDecades,
  tag,
  collectionYear,
  lang,
  onUpdateParams,
  onSelectYearStage,
  onOpenDossier,
}: ChronicleFolioViewProps) {
  const qc = useQueryClient();
  const reduceMotion = Boolean(useReducedMotion());
  const { userScope } = useApp();
  const [, startTransition] = useTransition();

  const awardMeta = getAwardBodyMeta(awardBody);
  const chronicleCategories = getAwardChronicleCategories(awardBody);

  // Per-body scroll restoration ref for returning from single-year collection detail
  const scrollMapRef = useRef<Partial<Record<AwardBody, number>>>({});
  const pendingRestoreRef = useRef<number | null>(null);
  const prevCollectionYearRef = useRef<number | null>(collectionYear);
  const prevAwardBodyRef = useRef<AwardBody>(awardBody);
  const prefetchTimerRef = useRef<number | null>(null);

  // Local 0ms filter state inside single-year collection detail
  const [statusFilter, setStatusFilter] = useState<DetailStatusFilter>('all');
  const [subFilter, setSubFilter] = useState<string>('all');
  const [localTagFilter, setLocalTagFilter] = useState<AwardCuratedTagKey | null>(null);

  // Reset award-specific dimension filter when switching award body
  useEffect(() => {
    if (prevAwardBodyRef.current !== awardBody) {
      prevAwardBodyRef.current = awardBody;
      pendingRestoreRef.current = null;
      setSubFilter('all');
      setStatusFilter('all');
      setLocalTagFilter(null);
    }
  }, [awardBody]);

  // Manage scroll position across collection drill-down & browser back
  useEffect(() => {
    const prev = prevCollectionYearRef.current;
    prevCollectionYearRef.current = collectionYear;

    if (prev === null && collectionYear !== null) {
      window.scrollTo({ top: 0, behavior: 'auto' });
    } else if (prev !== null && collectionYear === null) {
      const saved = scrollMapRef.current[awardBody];
      if (typeof saved === 'number' && saved >= 0) {
        pendingRestoreRef.current = saved;
      }
    }
  }, [collectionYear, awardBody]);

  useEffect(() => {
    return () => {
      if (prefetchTimerRef.current !== null) {
        window.clearTimeout(prefetchTimerRef.current);
      }
    };
  }, []);

  const schedulePrefetch = useCallback(
    (year: number) => {
      if (prefetchTimerRef.current !== null) {
        window.clearTimeout(prefetchTimerRef.current);
      }
      prefetchTimerRef.current = window.setTimeout(() => {
        prefetchTimerRef.current = null;
        void qc.prefetchQuery({
          queryKey: ['awards', 'chronicle', 'detail', userScope, awardBody, year],
          queryFn: () => api.getAwardChronicle({ body: awardBody, collectionYear: year }),
          staleTime: 2 * 60_000,
        });
      }, 120);
    },
    [qc, awardBody, userScope]
  );

  const cancelPrefetch = useCallback(() => {
    if (prefetchTimerRef.current !== null) {
      window.clearTimeout(prefetchTimerRef.current);
      prefetchTimerRef.current = null;
    }
  }, []);

  const handleOpenCollection = useCallback(
    (year: number) => {
      cancelPrefetch();
      scrollMapRef.current[awardBody] = window.scrollY;
      startTransition(() => {
        onUpdateParams({
          collectionYear: year,
          year: null,
          film: null,
          filmTitle: null,
          mediaType: null,
        });
      });
    },
    [awardBody, cancelPrefetch, onUpdateParams]
  );

  const handleBackToCollections = useCallback(() => {
    const saved = scrollMapRef.current[awardBody];
    if (typeof saved === 'number' && saved >= 0) {
      pendingRestoreRef.current = saved;
    }
    startTransition(() => {
      onUpdateParams({
        collectionYear: null,
        year: null,
        film: null,
        filmTitle: null,
        mediaType: null,
      });
    });
  }, [awardBody, onUpdateParams]);

  const handleSwitchAdjacentYear = useCallback(
    (year: number) => {
      cancelPrefetch();
      startTransition(() => {
        onUpdateParams({
          collectionYear: year,
          year: null,
          film: null,
          filmTitle: null,
          mediaType: null,
        });
      });
      window.scrollTo({ top: 0, behavior: 'auto' });
    },
    [cancelPrefetch, onUpdateParams]
  );

  const handleExitComplete = useCallback(() => {
    if (collectionYear !== null) return;
    const saved = pendingRestoreRef.current;
    if (saved === null) return;
    pendingRestoreRef.current = null;
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        window.scrollTo({ top: saved, behavior: 'auto' });
      });
    });
  }, [collectionYear]);

  // Outer query (collections when category === 'all' && tag === null, else category/tag poster wall)
  const outerQuery = useQuery({
    queryKey: ['awards', 'chronicle', userScope, awardBody, category, decade ?? 'all', tag ?? 'all'],
    queryFn: () =>
      api.getAwardChronicle({
        body: awardBody,
        category,
        decade,
        tag,
      }),
    enabled: collectionYear === null,
    staleTime: 2 * 60_000,
    placeholderData: (prev) => (prev && prev.awardBody === awardBody ? prev : undefined),
  });

  // Single-year collection detail query (only runs when drilled down)
  const detailQuery = useQuery({
    queryKey: ['awards', 'chronicle', 'detail', userScope, awardBody, collectionYear],
    queryFn: () =>
      api.getAwardChronicle({
        body: awardBody,
        collectionYear: collectionYear!,
      }),
    enabled: collectionYear !== null,
    staleTime: 2 * 60_000,
    placeholderData: (prev) =>
      prev && prev.awardBody === awardBody && prev.collectionDetail ? prev : undefined,
  });

  const detail = detailQuery.data?.collectionDetail ?? null;
  const cachedCollectionCount =
    qc.getQueryData<{ totalCount?: number }>(['awards', 'chronicle', awardBody, 'all', 'all', 'all'])
      ?.totalCount ??
    outerQuery.data?.collections?.length ??
    null;

  // Derived 0ms filtered items inside single-year collection detail
  const baseSubAndTagItems = useMemo(() => {
    if (!detail) return [];
    return detail.items.filter((item) => {
      if (subFilter !== 'all') {
        if (awardBody === 'emmys') {
          if (item.track !== subFilter && !item.tracks.includes(subFilter)) return false;
        } else if (awardBody === 'golden_globes') {
          const mt = subFilter as MediaType;
          if (item.mediaType !== mt && !item.mediaTypes.includes(mt)) return false;
        }
      }
      if (localTagFilter !== null && !item.curatedTags.includes(localTagFilter)) return false;
      return true;
    });
  }, [detail, subFilter, localTagFilter, awardBody]);

  const statusCounts = useMemo(() => {
    let won = 0;
    let nominated = 0;
    for (const item of baseSubAndTagItems) {
      if (item.winsCount > 0) won += 1;
      else nominated += 1;
    }
    return { all: baseSubAndTagItems.length, won, nominated };
  }, [baseSubAndTagItems]);

  const tagCounts = useMemo(() => {
    const map = new Map<AwardCuratedTagKey, number>();
    if (!detail) return map;
    for (const item of detail.items) {
      if (subFilter !== 'all') {
        if (awardBody === 'emmys' && item.track !== subFilter && !item.tracks.includes(subFilter)) continue;
        if (
          awardBody === 'golden_globes' &&
          item.mediaType !== subFilter &&
          !item.mediaTypes.includes(subFilter as MediaType)
        ) {
          continue;
        }
      }
      for (const tk of item.curatedTags) {
        map.set(tk, (map.get(tk) ?? 0) + 1);
      }
    }
    return map;
  }, [detail, subFilter, awardBody]);

  const filteredDetailItems = useMemo(() => {
    if (statusFilter === 'won') return baseSubAndTagItems.filter((i) => i.winsCount > 0);
    if (statusFilter === 'nominated') return baseSubAndTagItems.filter((i) => i.winsCount === 0);
    return baseSubAndTagItems;
  }, [baseSubAndTagItems, statusFilter]);

  const detailWinners = useMemo(
    () => filteredDetailItems.filter((i) => i.winsCount > 0),
    [filteredDetailItems]
  );
  const detailNominees = useMemo(
    () => filteredDetailItems.filter((i) => i.winsCount === 0),
    [filteredDetailItems]
  );

  // Determine whether outer view is in folio collections mode
  const isCollectionsMode =
    collectionYear === null && category === 'all' && tag === null;
  const activeViewKey =
    collectionYear !== null
      ? `detail-${awardBody}-${collectionYear}`
      : isCollectionsMode
        ? `collections-${awardBody}-${decade ?? 'all'}`
        : `category-${awardBody}-${category}-${decade ?? 'all'}-${tag ?? 'all'}`;

  const viewMotionProps = reduceMotion
    ? { initial: false as const, animate: { opacity: 1 }, exit: { opacity: 0 }, transition: { duration: 0.12 } }
    : {
        initial: { opacity: 0, y: 10, scale: 0.992 },
        animate: { opacity: 1, y: 0, scale: 1 },
        exit: { opacity: 0, y: -8, scale: 0.994 },
        transition: { duration: 0.24, ease: CINEMA_EASE },
      };

  const backLabel =
    lang === 'zh'
      ? decade
        ? '返回年代合集'
        : cachedCollectionCount
          ? `返回 ${cachedCollectionCount} 年合集`
          : '返回历届合集'
      : decade
        ? 'Back to Era'
        : 'Back to Folios';

  const watchedPctDetail =
    detail && detail.totalWorksCount > 0
      ? Math.min(100, Math.round((detail.watchedCount / detail.totalWorksCount) * 100))
      : 0;

  return (
    <LayoutGroup id="awards-chronicle">
      <section className="relative z-10 mx-auto max-w-[1600px] space-y-5 px-4 pt-32 md:px-10 md:pt-36">
        {/* Outer Category / Tag / Decade bars (hidden during single-year collection drill-down for clean immersion) */}
        {collectionYear === null && (
          <>
            {/* Category Pills Row (default FIRST = 全部汇总) */}
            <div className="no-scrollbar flex items-center gap-2 overflow-x-auto pb-1">
              <button
                type="button"
                onClick={() =>
                  startTransition(() => onUpdateParams({ category: 'all', collectionYear: null }))
                }
                className={`relative h-9 shrink-0 rounded-full px-4 text-[13px] xl:text-sm font-medium transition ${
                  category === 'all'
                    ? 'text-black'
                    : 'bg-white/[0.05] text-zinc-300 hover:bg-white/[0.10] hover:text-white'
                }`}
              >
                {category === 'all' && (
                  <motion.span
                    layoutId="awards-chronicle-category-pill"
                    transition={TAB_SPRING}
                    className="absolute inset-0 rounded-full bg-white"
                  />
                )}
                <span className="relative z-10">{lang === 'zh' ? '全部汇总' : 'All'}</span>
              </button>
              {chronicleCategories.map((cat) => {
                const active = category === cat.key;
                return (
                  <button
                    key={cat.key}
                    type="button"
                    onClick={() =>
                      startTransition(() => onUpdateParams({ category: cat.key, collectionYear: null }))
                    }
                    className={`relative h-9 shrink-0 rounded-full px-4 text-[13px] xl:text-sm font-medium transition ${
                      active
                        ? 'text-black'
                        : 'bg-white/[0.05] text-zinc-300 hover:bg-white/[0.10] hover:text-white'
                    }`}
                  >
                    {active && (
                      <motion.span
                        layoutId="awards-chronicle-category-pill"
                        transition={TAB_SPRING}
                        className="absolute inset-0 rounded-full bg-white"
                      />
                    )}
                    <span className="relative z-10">{lang === 'zh' ? cat.nameZh : cat.nameEn}</span>
                  </button>
                );
              })}
            </div>

            {/* Curated Tag Filters + Decade Jump + Personal Progress */}
            <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
              <div className="no-scrollbar flex items-center gap-2 overflow-x-auto pb-0.5">
                <Sparkles className="mr-1 h-4 w-4 shrink-0 text-[var(--award-accent-muted)]" />
                <button
                  type="button"
                  onClick={() =>
                    startTransition(() => onUpdateParams({ tag: null, collectionYear: null }))
                  }
                  className={`relative h-8 shrink-0 rounded-full px-3.5 text-[13px] transition ${
                    tag === null
                      ? 'text-[var(--award-accent-bright)]'
                      : 'bg-white/[0.04] text-zinc-400 hover:text-white'
                  }`}
                >
                  {tag === null && (
                    <motion.span
                      layoutId="awards-chronicle-tag-pill"
                      transition={TAB_SPRING}
                      className="absolute inset-0 rounded-full bg-[var(--award-accent-glow)]"
                    />
                  )}
                  <span className="relative z-10">{lang === 'zh' ? '不限标签' : 'All'}</span>
                </button>
                {AWARD_CURATED_TAGS.map((t) => {
                  const active = tag === t.key;
                  return (
                    <button
                      key={t.key}
                      type="button"
                      onClick={() =>
                        startTransition(() =>
                          onUpdateParams({ tag: active ? null : t.key, collectionYear: null })
                        )
                      }
                      className={`relative h-8 shrink-0 rounded-full px-3.5 text-[13px] transition ${
                        active
                          ? 'text-[var(--award-accent-bright)]'
                          : 'bg-white/[0.04] text-zinc-400 hover:text-white'
                      }`}
                    >
                      {active && (
                        <motion.span
                          layoutId="awards-chronicle-tag-pill"
                          transition={TAB_SPRING}
                          className="absolute inset-0 rounded-full bg-[var(--award-accent-glow)]"
                        />
                      )}
                      <span className="relative z-10">{lang === 'zh' ? t.labelZh : t.labelEn}</span>
                    </button>
                  );
                })}
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 md:justify-end">
                {/* Personal watch progress */}
                {outerQuery.data && outerQuery.data.totalCount > 0 && (
                  <div className="flex items-center gap-2.5 text-[13px] tabular-nums text-zinc-300">
                    <span>
                      {lang === 'zh'
                        ? `已看 ${outerQuery.data.watchedCount} / ${outerQuery.data.totalCount}`
                        : `Watched ${outerQuery.data.watchedCount} / ${outerQuery.data.totalCount}`}
                    </span>
                    <div className="h-[2px] w-16 overflow-hidden rounded-full bg-white/12">
                      <div
                        className="h-full rounded-full bg-[var(--award-accent-bright)] transition-all duration-500"
                        style={{
                          width: `${Math.min(
                            100,
                            Math.round((outerQuery.data.watchedCount / outerQuery.data.totalCount) * 100)
                          )}%`,
                        }}
                      />
                    </div>
                  </div>
                )}

                {/* Decade quick jump (dynamically derived from archived years) */}
                {(() => {
                  const decList =
                    outerQuery.data?.availableDecades && outerQuery.data.availableDecades.length > 0
                      ? outerQuery.data.availableDecades
                      : availableDecades && availableDecades.length > 0
                        ? availableDecades
                        : ['2020s', '2010s', '2000s', '1990s', '1980s', '1970s'];
                  const decOptions: { key: string | null; labelZh: string; labelEn: string }[] = [
                    { key: null, labelZh: '全部年代', labelEn: 'All Eras' },
                    ...decList.map((dk) => ({ key: dk, labelZh: dk, labelEn: dk })),
                  ];
                  return (
                    <div className="no-scrollbar flex items-center gap-1 overflow-x-auto">
                      {decOptions.map((d) => {
                        const active = (decade ?? null) === d.key;
                        return (
                          <button
                            key={d.key ?? 'all'}
                            type="button"
                            onClick={() =>
                              startTransition(() => onUpdateParams({ decade: d.key, collectionYear: null }))
                            }
                            className={`relative h-8 shrink-0 rounded-full px-3 text-[13px] tabular-nums transition ${
                              active ? 'font-medium text-white' : 'text-zinc-400 hover:text-zinc-100'
                            }`}
                          >
                            {active && (
                              <motion.span
                                layoutId="awards-chronicle-decade-pill"
                                transition={TAB_SPRING}
                                className="absolute inset-0 rounded-full bg-white/15"
                              />
                            )}
                            <span className="relative z-10">{lang === 'zh' ? d.labelZh : d.labelEn}</span>
                          </button>
                        );
                      })}
                    </div>
                  );
                })()}
              </div>
            </div>
          </>
        )}

        {/* Compositor-only AnimatePresence mode="wait" across collections / collection_detail / category */}
        <AnimatePresence mode="wait" initial={false} onExitComplete={handleExitComplete}>
          {collectionYear !== null ? (
            <motion.div key={activeViewKey} {...viewMotionProps} className="space-y-6">
              {detailQuery.isLoading && !detail ? (
                <div className="flex min-h-[420px] items-center justify-center">
                  <CinemaLoader />
                </div>
              ) : !detail ? (
                <div className="rounded-3xl bg-[#13151B] py-20 text-center">
                  <p className="text-sm text-zinc-400">
                    {lang === 'zh' ? '未能加载该届年度片单' : 'Unable to load this year’s collection'}
                  </p>
                  <button
                    type="button"
                    onClick={handleBackToCollections}
                    className="mt-5 inline-flex items-center gap-2 rounded-full bg-white px-5 py-2 text-[13px] font-semibold text-black transition hover:bg-zinc-200"
                  >
                    <ArrowLeft className="h-4 w-4" />
                    {backLabel}
                  </button>
                </div>
              ) : (
                <>
                  {/* Lightweight immersive collection header (no real-time backdrop-blur, Skia scrim mask) */}
                  <div className="relative isolate overflow-hidden rounded-3xl bg-[#111319] px-5 py-5 shadow-[0_20px_54px_-12px_rgba(0,0,0,0.8)] sm:px-7 sm:py-7 md:px-9 md:py-8">
                    {detail.heroBackdropUrl && (
                      <div className="cinema-scrim-mask pointer-events-none absolute inset-x-0 top-0 bottom-[1px] overflow-hidden">
                        <CinemaImage
                          src={resolveMediaUrl(detail.heroBackdropUrl, 1280)}
                          alt={detail.heroTitleZh || detail.heroTitleOriginal || ''}
                          blurhash={detail.heroBlurhash}
                          dominantColor={detail.heroDominantColor}
                          priority
                          className="h-full w-full"
                          imgClassName="object-cover object-[center_24%] opacity-38"
                        />
                      </div>
                    )}
                    <div
                      aria-hidden="true"
                      className="pointer-events-none absolute inset-0"
                      style={{
                        background:
                          'linear-gradient(to right, rgba(11,12,16,0.92) 0%, rgba(11,12,16,0.78) 54%, rgba(11,12,16,0.68) 100%)',
                      }}
                    />
                    <div
                      aria-hidden="true"
                      className="pointer-events-none absolute inset-0"
                      style={{
                        background:
                          'linear-gradient(to top, #0E1016 0%, rgba(14,16,22,0.52) 48%, rgba(14,16,22,0.22) 100%)',
                      }}
                    />

                    <div className="relative z-10 flex flex-col gap-5">
                      {/* Top row: back + adjacent years + enter stage */}
                      <div className="flex flex-wrap items-center justify-between gap-2.5">
                        <button
                          type="button"
                          onClick={handleBackToCollections}
                          className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-full bg-white/[0.09] px-4 text-[13px] font-medium text-zinc-100 transition hover:bg-white/[0.16]"
                        >
                          <ArrowLeft className="h-4 w-4" />
                          <span>{backLabel}</span>
                        </button>

                        <div className="flex flex-wrap items-center gap-2">
                          <div className="inline-flex items-center rounded-full bg-white/[0.06] p-0.5">
                            <button
                              type="button"
                              disabled={!detail.adjacentYears.prev}
                              onClick={() =>
                                detail.adjacentYears.prev &&
                                handleSwitchAdjacentYear(detail.adjacentYears.prev)
                              }
                              aria-label={
                                detail.adjacentYears.prev
                                  ? `${lang === 'zh' ? '上一年' : 'Previous year'} ${detail.adjacentYears.prev}`
                                  : undefined
                              }
                              className="inline-flex h-8 items-center gap-1 rounded-full px-3 text-[13px] text-zinc-200 transition hover:bg-white/[0.1] disabled:opacity-35"
                            >
                              <ChevronLeft className="h-3.5 w-3.5" />
                              <span className="tabular-nums">
                                {lang === 'zh' ? '上一年' : 'Prev'}
                              </span>
                            </button>
                            <button
                              type="button"
                              disabled={!detail.adjacentYears.next}
                              onClick={() =>
                                detail.adjacentYears.next &&
                                handleSwitchAdjacentYear(detail.adjacentYears.next)
                              }
                              aria-label={
                                detail.adjacentYears.next
                                  ? `${lang === 'zh' ? '下一年' : 'Next year'} ${detail.adjacentYears.next}`
                                  : undefined
                              }
                              className="inline-flex h-8 items-center gap-1 rounded-full px-3 text-[13px] text-zinc-200 transition hover:bg-white/[0.1] disabled:opacity-35"
                            >
                              <span className="tabular-nums">
                                {lang === 'zh' ? '下一年' : 'Next'}
                              </span>
                              <ChevronRight className="h-3.5 w-3.5" />
                            </button>
                          </div>

                          <button
                            type="button"
                            onClick={() => onSelectYearStage(detail.ceremonyYear)}
                            className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-full bg-[var(--award-accent-glow)] px-4 text-[13px] font-medium text-[var(--award-accent-bright)] transition hover:bg-[var(--award-accent-primary)]/25"
                          >
                            <span>{lang === 'zh' ? '进入当届舞台' : 'Open Stage'}</span>
                            <ArrowRight className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </div>

                      {/* Main info row */}
                      <div className="flex flex-col gap-5 md:flex-row md:items-end md:justify-between">
                        <div className="min-w-0">
                          <div className="flex items-baseline gap-2.5">
                            <span className="text-[clamp(2.35rem,4.4vw,3.75rem)] font-extralight leading-none tracking-[-0.03em] tabular-nums text-[var(--award-accent-bright)]">
                              {detail.ceremonyYear}
                            </span>
                            <span className="text-sm md:text-base font-light tabular-nums text-zinc-400">
                              · {formatCeremonyOrdinal(detail.ceremonyNumber)}
                            </span>
                          </div>
                          <h1 className="mt-2 text-xl md:text-2xl xl:text-[26px] font-semibold tracking-tight text-white">
                            {lang === 'zh'
                              ? `第 ${detail.ceremonyNumber} 届${awardMeta.nameZh} · 全部入围片单`
                              : `${formatCeremonyOrdinal(detail.ceremonyNumber)} ${awardMeta.nameEn} · Full Nominees & Winners`}
                          </h1>
                          <p className="mt-1.5 text-[13px] xl:text-sm tabular-nums text-zinc-300">
                            {lang === 'zh'
                              ? `共 ${detail.totalWorksCount} 部 · ${detail.winningCount} 获奖 · ${detail.nomineeOnlyCount} 提名`
                              : `${detail.totalWorksCount} works · ${detail.winningCount} winners · ${detail.nomineeOnlyCount} nominees`}
                          </p>
                        </div>

                        {/* Right watch progress rail */}
                        <div className="w-full shrink-0 md:w-56">
                          <div className="flex items-center justify-between text-[13px] tabular-nums text-zinc-300">
                            <span>{lang === 'zh' ? '当届已看' : 'Watched'}</span>
                            <span className="font-medium text-white">
                              {detail.watchedCount} / {detail.totalWorksCount}
                            </span>
                          </div>
                          <div className="mt-2 h-[3px] w-full overflow-hidden rounded-full bg-white/12">
                            <div
                              className="h-full rounded-full bg-[var(--award-accent-bright)] transition-all duration-500"
                              style={{ width: `${watchedPctDetail}%` }}
                            />
                          </div>
                        </div>
                      </div>
                    </div>
                  </div>

                  {/* 0ms local useMemo filter bar (all pills use layoutId + TAB_SPRING) */}
                  <div className="space-y-3">
                    <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                      {/* Status segmented pills */}
                      <div className="no-scrollbar inline-flex items-center gap-1 self-start overflow-x-auto rounded-full bg-white/[0.05] p-1">
                        {(
                          [
                            {
                              key: 'all' as const,
                              label: lang === 'zh' ? `全部 (${statusCounts.all})` : `All (${statusCounts.all})`,
                            },
                            {
                              key: 'won' as const,
                              label:
                                lang === 'zh'
                                  ? `仅看获奖 (${statusCounts.won})`
                                  : `Winners (${statusCounts.won})`,
                            },
                            {
                              key: 'nominated' as const,
                              label:
                                lang === 'zh'
                                  ? `仅看提名 (${statusCounts.nominated})`
                                  : `Nominees (${statusCounts.nominated})`,
                            },
                          ] as const
                        ).map((opt) => {
                          const active = statusFilter === opt.key;
                          return (
                            <button
                              key={opt.key}
                              type="button"
                              onClick={() => setStatusFilter(opt.key)}
                              className={`relative h-8 shrink-0 rounded-full px-3.5 text-[13px] font-medium tabular-nums transition ${
                                active ? 'text-[#0B0C10]' : 'text-zinc-300 hover:text-white'
                              }`}
                            >
                              {active && (
                                <motion.span
                                  layoutId="chronicle-detail-status"
                                  transition={TAB_SPRING}
                                  className="absolute inset-0 rounded-full bg-white"
                                />
                              )}
                              <span className="relative z-10">{opt.label}</span>
                            </button>
                          );
                        })}
                      </div>

                      {/* Award-specific track / medium filter */}
                      {awardBody === 'emmys' && (
                        <div className="no-scrollbar inline-flex items-center gap-1 self-start overflow-x-auto rounded-full bg-white/[0.05] p-1 sm:self-auto">
                          {EMMY_FILTER_OPTIONS.map((opt) => {
                            const active = subFilter === opt.key;
                            return (
                              <button
                                key={opt.key}
                                type="button"
                                onClick={() => setSubFilter(opt.key)}
                                className={`relative h-8 shrink-0 rounded-full px-3.5 text-[13px] font-medium transition ${
                                  active ? 'text-[#0B0C10]' : 'text-zinc-300 hover:text-white'
                                }`}
                              >
                                {active && (
                                  <motion.span
                                    layoutId="chronicle-detail-emmy-track"
                                    transition={TAB_SPRING}
                                    className="absolute inset-0 rounded-full bg-[var(--award-accent-bright)]"
                                  />
                                )}
                                <span className="relative z-10">{lang === 'zh' ? opt.zh : opt.en}</span>
                              </button>
                            );
                          })}
                        </div>
                      )}

                      {awardBody === 'golden_globes' && (
                        <div className="no-scrollbar inline-flex items-center gap-1 self-start overflow-x-auto rounded-full bg-white/[0.05] p-1 sm:self-auto">
                          {GLOBE_FILTER_OPTIONS.map((opt) => {
                            const active = subFilter === opt.key;
                            return (
                              <button
                                key={opt.key}
                                type="button"
                                onClick={() => setSubFilter(opt.key)}
                                className={`relative h-8 shrink-0 rounded-full px-3.5 text-[13px] font-medium transition ${
                                  active ? 'text-[#0B0C10]' : 'text-zinc-300 hover:text-white'
                                }`}
                              >
                                {active && (
                                  <motion.span
                                    layoutId="chronicle-detail-globe-medium"
                                    transition={TAB_SPRING}
                                    className="absolute inset-0 rounded-full bg-[var(--award-accent-bright)]"
                                  />
                                )}
                                <span className="relative z-10">{lang === 'zh' ? opt.zh : opt.en}</span>
                              </button>
                            );
                          })}
                        </div>
                      )}
                    </div>

                    {/* Curated tags row */}
                    <div className="no-scrollbar flex items-center gap-2 overflow-x-auto pb-0.5">
                      <Sparkles className="mr-1 h-4 w-4 shrink-0 text-[var(--award-accent-muted)]" />
                      <button
                        type="button"
                        onClick={() => setLocalTagFilter(null)}
                        className={`relative h-8 shrink-0 rounded-full px-3.5 text-[13px] transition ${
                          localTagFilter === null
                            ? 'text-[var(--award-accent-bright)]'
                            : 'bg-white/[0.04] text-zinc-400 hover:text-white'
                        }`}
                      >
                        {localTagFilter === null && (
                          <motion.span
                            layoutId="chronicle-detail-tag"
                            transition={TAB_SPRING}
                            className="absolute inset-0 rounded-full bg-[var(--award-accent-glow)]"
                          />
                        )}
                        <span className="relative z-10">{lang === 'zh' ? '不限标签' : 'All'}</span>
                      </button>
                      {AWARD_CURATED_TAGS.map((t) => {
                        const active = localTagFilter === t.key;
                        const cnt = tagCounts.get(t.key) ?? 0;
                        return (
                          <button
                            key={t.key}
                            type="button"
                            onClick={() => setLocalTagFilter(active ? null : t.key)}
                            className={`relative h-8 shrink-0 rounded-full px-3.5 text-[13px] tabular-nums transition ${
                              active
                                ? 'text-[var(--award-accent-bright)]'
                                : cnt === 0
                                  ? 'bg-white/[0.02] text-zinc-500 hover:text-zinc-300'
                                  : 'bg-white/[0.04] text-zinc-300 hover:text-white'
                            }`}
                          >
                            {active && (
                              <motion.span
                                layoutId="chronicle-detail-tag"
                                transition={TAB_SPRING}
                                className="absolute inset-0 rounded-full bg-[var(--award-accent-glow)]"
                              />
                            )}
                            <span className="relative z-10">
                              {lang === 'zh' ? t.labelZh : t.labelEn}
                              {cnt > 0 ? ` (${cnt})` : ''}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* Two-section or flat 2:3 poster wall */}
                  {filteredDetailItems.length === 0 ? (
                    <div className="rounded-2xl bg-[#13151B] py-16 text-center">
                      <p className="text-sm text-zinc-400">
                        {lang === 'zh' ? '当届暂无符合当前筛选的作品' : 'No works match the current filters'}
                      </p>
                      <button
                        type="button"
                        onClick={() => {
                          setStatusFilter('all');
                          setSubFilter('all');
                          setLocalTagFilter(null);
                        }}
                        className="mt-4 rounded-full bg-white/[0.09] px-4 py-1.5 text-[13px] font-medium text-white transition hover:bg-white/[0.16]"
                      >
                        {lang === 'zh' ? '重置筛选' : 'Reset Filters'}
                      </button>
                    </div>
                  ) : statusFilter === 'all' ? (
                    <div className="space-y-10">
                      {detailWinners.length > 0 && (
                        <div>
                          <div className="mb-4 flex items-center gap-3">
                            <h2 className="text-lg md:text-xl font-semibold tracking-tight text-white">
                              {lang === 'zh' ? '获奖作品' : 'Winners'}
                            </h2>
                            <span className="rounded-full bg-[var(--award-accent-glow)] px-2.5 py-0.5 text-xs font-medium tabular-nums text-[var(--award-accent-bright)]">
                              {detailWinners.length}
                            </span>
                            <div className="h-px flex-1 bg-white/[0.07]" />
                          </div>
                          <div className="grid grid-cols-3 gap-x-2.5 gap-y-5 sm:grid-cols-4 md:gap-x-4 md:gap-y-6 lg:grid-cols-6">
                            {detailWinners.map((item) => (
                              <CollectionWorkCard
                                key={`${item.ceremonyYear}-${item.mediaType}-${item.tmdbId ?? item.titleOriginal}`}
                                item={item}
                                awardBody={awardBody}
                                isWinnerSection
                                lang={lang}
                                onOpenDossier={onOpenDossier}
                              />
                            ))}
                          </div>
                        </div>
                      )}

                      {detailNominees.length > 0 && (
                        <div>
                          <div className="mb-4 flex items-center gap-3">
                            <h2 className="text-lg md:text-xl font-semibold tracking-tight text-zinc-200">
                              {lang === 'zh' ? '入围提名' : 'Nominees'}
                            </h2>
                            <span className="rounded-full bg-white/[0.07] px-2.5 py-0.5 text-xs font-medium tabular-nums text-zinc-300">
                              {detailNominees.length}
                            </span>
                            <div className="h-px flex-1 bg-white/[0.06]" />
                          </div>
                          <div className="grid grid-cols-3 gap-x-2.5 gap-y-5 sm:grid-cols-4 md:gap-x-4 md:gap-y-6 lg:grid-cols-6">
                            {detailNominees.map((item) => (
                              <CollectionWorkCard
                                key={`${item.ceremonyYear}-${item.mediaType}-${item.tmdbId ?? item.titleOriginal}`}
                                item={item}
                                awardBody={awardBody}
                                isWinnerSection={false}
                                lang={lang}
                                onOpenDossier={onOpenDossier}
                              />
                            ))}
                          </div>
                        </div>
                      )}
                    </div>
                  ) : (
                    <div className="grid grid-cols-3 gap-x-2.5 gap-y-5 sm:grid-cols-4 md:gap-x-4 md:gap-y-6 lg:grid-cols-6">
                      {filteredDetailItems.map((item) => (
                        <CollectionWorkCard
                          key={`${item.ceremonyYear}-${item.mediaType}-${item.tmdbId ?? item.titleOriginal}`}
                          item={item}
                          awardBody={awardBody}
                          isWinnerSection={statusFilter === 'won'}
                          lang={lang}
                          onOpenDossier={onOpenDossier}
                        />
                      ))}
                    </div>
                  )}
                </>
              )}
            </motion.div>
          ) : isCollectionsMode ? (
            <motion.div key={activeViewKey} {...viewMotionProps}>
              {outerQuery.isLoading ? (
                <div className="flex min-h-[380px] items-center justify-center">
                  <CinemaLoader />
                </div>
              ) : (outerQuery.data?.collections?.length ?? 0) === 0 ? (
                <div className="rounded-2xl bg-[#13151B] py-20 text-center text-sm text-zinc-400">
                  {lang === 'zh' ? '当前年代暂无典藏合集' : 'No collections match the current era'}
                </div>
              ) : (
                <div className="grid grid-cols-3 gap-x-2.5 gap-y-6 sm:grid-cols-4 md:gap-x-4 md:gap-y-8 lg:grid-cols-6">
                  {outerQuery.data!.collections!.map((col, idx) => (
                    <ArchivalFolioCard
                      key={`${awardBody}-folio-${col.ceremonyYear}`}
                      collection={col}
                      awardBody={awardBody}
                      lang={lang}
                      index={idx}
                      reduceMotion={reduceMotion}
                      onSelectYearStage={onSelectYearStage}
                      onOpenCollection={handleOpenCollection}
                      onSchedulePrefetch={schedulePrefetch}
                      onCancelPrefetch={cancelPrefetch}
                    />
                  ))}
                </div>
              )}
            </motion.div>
          ) : (
            /* Specific category / curated tag flat wall (preserves tie winners!) */
            <motion.div key={activeViewKey} {...viewMotionProps}>
              {outerQuery.isLoading ? (
                <div className="flex min-h-[380px] items-center justify-center">
                  <CinemaLoader />
                </div>
              ) : (outerQuery.data?.items.length ?? 0) === 0 ? (
                <div className="rounded-2xl bg-[#13151B] py-20 text-center text-sm text-zinc-400">
                  {lang === 'zh' ? '当前筛选条件下暂无获奖作品' : 'No titles match the current filter'}
                </div>
              ) : (
                <div className="grid grid-cols-3 gap-x-2.5 gap-y-5 sm:grid-cols-4 md:gap-x-4 md:gap-y-6 lg:grid-cols-6">
                  {outerQuery.data!.items.map((item, idx) => {
                    const title =
                      lang === 'zh' ? item.titleZh || item.titleOriginal : item.titleOriginal;
                    return (
                      <div
                        key={`${item.ceremonyYear}-${item.categoryKey}-${item.mediaType ?? 'm'}-${item.tmdbId ?? item.titleOriginal}-${idx}`}
                        className="awards-chronicle-item group flex flex-col"
                      >
                        <div className="mb-1.5 flex items-center justify-between px-0.5">
                          <button
                            type="button"
                            onClick={() => onSelectYearStage(item.ceremonyYear)}
                            className="text-xs xl:text-[13px] font-medium tabular-nums text-zinc-300 transition hover:text-[var(--award-accent-bright)]"
                          >
                            {item.ceremonyYear}
                          </button>
                          <span className="hidden text-xs tabular-nums text-zinc-500 sm:inline">
                            {formatCeremonyOrdinal(item.ceremonyNumber)}
                          </span>
                        </div>

                        <button
                          type="button"
                          onClick={() =>
                            onOpenDossier(
                              item.tmdbId,
                              item.ceremonyYear,
                              item.titleOriginal || item.titleZh,
                              item.mediaType
                            )
                          }
                          className="folio-cover-btn cinema-card-motion relative aspect-[2/3] w-full overflow-hidden rounded-xl bg-[#0B0C10] text-left group-hover:-translate-y-1 group-hover:shadow-[0_18px_40px_-4px_rgba(0,0,0,0.82),0_0_26px_1px_var(--award-accent-glow-strong)]"
                        >
                          {item.posterUrl ? (
                            <div className="folio-cover-img-layer h-full w-full">
                              <CinemaImage
                                src={resolveMediaUrl(item.posterUrl, 420)}
                                alt={title}
                                blurhash={item.blurhash}
                                dominantColor={item.dominantColor}
                                className="h-full w-full"
                                imgClassName="cinema-img-motion object-cover"
                              />
                            </div>
                          ) : (
                            <div className="flex h-full w-full flex-col items-center justify-center bg-gradient-to-br from-[#1B1E29] to-[#0E1015] p-3 text-center">
                              <AwardBodyIcon
                                body={awardBody}
                                size={22}
                                className="mb-2 text-[var(--award-accent-muted)]"
                              />
                              <span className="line-clamp-3 text-[13px] font-medium text-zinc-300">
                                {title}
                              </span>
                            </div>
                          )}

                          {item.isWatched && (
                            <span className="absolute right-1.5 top-1.5 flex h-5 w-5 items-center justify-center rounded-full bg-white text-black shadow-md">
                              <Check className="h-3 w-3 stroke-[2.5]" />
                            </span>
                          )}

                          <div
                            aria-hidden="true"
                            className="pointer-events-none absolute inset-0 hidden flex-col justify-end p-3 opacity-0 transition-opacity duration-300 md:flex group-hover:opacity-100"
                            style={{
                              background:
                                'linear-gradient(to top, #0B0C10 0%, #0B0C10 18%, rgba(11,12,16,0.90) 48%, rgba(11,12,16,0.28) 76%, transparent 100%)',
                            }}
                          >
                            <div className="truncate text-[13px] font-semibold text-white">{title}</div>
                            <div className="mt-0.5 text-xs tabular-nums text-[var(--award-accent-bright)]">
                              {lang === 'zh'
                                ? `${item.winsCount} 奖 / ${item.nominationsCount} 提`
                                : `${item.winsCount}W / ${item.nominationsCount}N`}
                            </div>
                          </div>
                        </button>

                        <div className="mt-2 px-0.5">
                          <div className="truncate text-[13px] xl:text-sm font-medium text-zinc-200">
                            {title}
                          </div>
                          <div className="mt-0.5 flex items-center gap-1.5 text-xs text-zinc-400">
                            <AwardBodyIcon
                              body={awardBody}
                              size={12}
                              className="shrink-0 text-[var(--award-accent-primary)]"
                            />
                            <span className="truncate tabular-nums">
                              {tag !== null && category === 'all'
                                ? lang === 'zh'
                                  ? `${item.winsCount} 奖 / ${item.nominationsCount} 提`
                                  : `${item.winsCount}W / ${item.nominationsCount}N`
                                : lang === 'zh'
                                  ? `${item.categoryNameZh} · ${item.winsCount} 奖`
                                  : `${item.winsCount}W/${item.nominationsCount}N`}
                            </span>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </motion.div>
          )}
        </AnimatePresence>
      </section>
    </LayoutGroup>
  );
}
