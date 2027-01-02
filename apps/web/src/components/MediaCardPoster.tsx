import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { Bookmark, Check, EyeOff, Play, Plus, Tv } from 'lucide-react';
import { getPrimaryScore, isUpcomingRelease, PROVIDER_MAP, type MediaCard, type UserStatus } from '@cinebox/shared';
import { api, resolveMediaUrl } from '../lib/api';
import { getDisplayTitles } from '../lib/clipboard';
import { useApp } from '../context/AppContext';
import { CinemaImage } from './CinemaImage';
import { ProviderBadge } from './ProviderBadge';
import { QuickListPopover } from './QuickListPopover';

interface MediaCardPosterProps {
  item: MediaCard;
  showStatusDot?: boolean;
  mobileCaption?: boolean;
  preferredProvider?: string;
  rank?: number;
  onLongPress?: (item: MediaCard) => void;
  footerSlot?: React.ReactNode;
}

export function MediaCardPoster({
  item,
  showStatusDot = false,
  mobileCaption = true,
  preferredProvider,
  rank,
  onLongPress,
  footerSlot,
}: MediaCardPosterProps) {
  const showRank = rank != null && rank > 0;
  const displayProvider =
    preferredProvider && item.providers.includes(preferredProvider)
      ? preferredProvider
      : item.providers[0];
  const { lang, openTrailer, userScope } = useApp();
  const qc = useQueryClient();
  const timerRef = useRef<number | null>(null);
  const backdropPreloadTimerRef = useRef<number | null>(null);
  const [longPressed, setLongPressed] = useState(false);
  const [popoverOpen, setPopoverOpen] = useState(false);

  const { primary, secondary } = getDisplayTitles(item, lang);
  const score = getPrimaryScore(item);
  const upcoming = isUpcomingRelease(item.releaseDate);
  const hasImdb = item.ratings.imdb != null && item.ratings.imdb > 0;
  const hasDouban = item.ratings.douban != null && item.ratings.douban > 0;
  const hasTmdb = item.ratings.tmdb != null && item.ratings.tmdb > 0;
  const posterUrl = resolveMediaUrl(item.posterUrl || item.backdropUrl, 420);
  const status = item.userState?.status;

  const prefetch = () => {
    void qc.prefetchQuery({
      queryKey: ['media', item.id, userScope],
      queryFn: () => api.getMediaDetail(item.id),
      staleTime: 60_000,
    });
    if (backdropPreloadTimerRef.current) {
      window.clearTimeout(backdropPreloadTimerRef.current);
    }
    const backdropUrl = resolveMediaUrl(item.backdropUrl, 1600);
    if (backdropUrl) {
      backdropPreloadTimerRef.current = window.setTimeout(() => {
        const img = new Image();
        img.src = backdropUrl;
      }, 100);
    }
  };

  const cancelBackdropPreload = () => {
    if (backdropPreloadTimerRef.current) {
      window.clearTimeout(backdropPreloadTimerRef.current);
      backdropPreloadTimerRef.current = null;
    }
  };

  useEffect(() => {
    return () => {
      if (backdropPreloadTimerRef.current) {
        window.clearTimeout(backdropPreloadTimerRef.current);
      }
    };
  }, []);

  const handleTouchStart = () => {
    if (!onLongPress) return;
    setLongPressed(false);
    timerRef.current = window.setTimeout(() => {
      setLongPressed(true);
      onLongPress(item);
    }, 520);
  };

  const clearLongPress = () => {
    if (timerRef.current) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  };

  const statusBadge = (s: UserStatus | undefined) => {
    if (!s || !showStatusDot) return null;
    if (s === 'watched') {
      return (
        <span className="flex h-6 w-6 items-center justify-center rounded-full border border-emerald-400/40 bg-black/70 text-emerald-300">
          <Check className="h-3.5 w-3.5" />
        </span>
      );
    }
    if (s === 'watchlist') {
      return (
        <span className="flex h-6 w-6 items-center justify-center rounded-full border border-white/30 bg-black/70 text-white">
          <Bookmark className="h-3 w-3 fill-current" />
        </span>
      );
    }
    if (s === 'watching') {
      return (
        <span className="flex h-6 w-6 items-center justify-center rounded-full border border-sky-400/40 bg-black/70 text-sky-300">
          <Tv className="h-3 w-3" />
        </span>
      );
    }
    return (
      <span className="flex h-6 w-6 items-center justify-center rounded-full border border-zinc-500/40 bg-black/70 text-zinc-300">
        <EyeOff className="h-3 w-3" />
      </span>
    );
  };

  return (
    <div
      className="group relative flex flex-col"
      onMouseEnter={prefetch}
      onMouseLeave={cancelBackdropPreload}
      onTouchStart={handleTouchStart}
      onTouchEnd={clearLongPress}
      onTouchMove={clearLongPress}
    >
      <div className="cinema-card-motion relative block aspect-[2/3] w-full overflow-hidden rounded-xl bg-[#0B0C10] md:group-hover:z-20 md:group-hover:-translate-y-1.5 md:group-hover:shadow-[0_24px_54px_rgba(0,0,0,0.78)]">
        <Link
          to={`/media/${item.id}`}
          aria-label={primary}
          onClick={(e) => {
            if (longPressed) {
              e.preventDefault();
              setLongPressed(false);
            }
          }}
          className="absolute inset-0 z-0 block"
        >
          {posterUrl ? (
            <div className="pointer-events-none absolute inset-x-0 top-0 bottom-[1px] overflow-hidden rounded-[inherit]">
              <CinemaImage
                src={posterUrl}
                alt={primary}
                blurhash={item.blurhash}
                dominantColor={item.dominantColor}
                className="h-full w-full"
                imgClassName="cinema-img-motion object-cover md:group-hover:scale-[1.04]"
                fallbackText={primary}
              />
            </div>
          ) : (
            <div className="flex h-full w-full items-center justify-center bg-zinc-900 px-3 text-center text-xs text-zinc-400">
              {primary}
            </div>
          )}

          {/* Top-left rank badge (leaderboard mode) OR subtle primary platform micro-badge */}
          {showRank ? (
            <span
              className={`pointer-events-none absolute left-1.5 top-1.5 rounded-md px-1.5 py-0.5 text-[10px] font-bold leading-none tabular-nums transition-opacity duration-200 md:left-2 md:top-2 md:text-[11px] md:group-hover:opacity-0 ${
                rank <= 3
                  ? 'bg-amber-200/95 text-[#0B0C10] shadow-sm'
                  : 'bg-[#0B0C10]/86 text-zinc-100'
              }`}
            >
              #{rank}
            </span>
          ) : (
            displayProvider && (
              <ProviderBadge
                providerKey={displayProvider}
                variant="subtle"
                className="pointer-events-none absolute left-1.5 top-1.5 transition-opacity duration-200 md:left-2 md:top-2 md:group-hover:opacity-0"
              />
            )
          )}

          {/* Mobile subtle score pill or upcoming micro-badge (top-right) */}
          {score ? (
            <span className="absolute right-1.5 top-1.5 rounded-md bg-[#0B0C10]/86 px-1.5 py-0.5 text-[10px] font-semibold text-white tabular-nums md:hidden">
              {score.value}
            </span>
          ) : upcoming ? (
            <span className="absolute right-1.5 top-1.5 rounded-md bg-[#0B0C10]/86 px-1.5 py-0.5 text-[10px] font-medium text-zinc-100 md:hidden">
              {lang === 'zh' ? '待映' : 'Soon'}
            </span>
          ) : null}

          {/* Optional corner status marker */}
          {showStatusDot && status && (
            <div className="absolute bottom-2 right-2 md:group-hover:opacity-0 transition-opacity">
              {statusBadge(status)}
            </div>
          )}
        </Link>

        {/* PC-only hover overlay (sibling outside Link so Radix Popover Trigger works natively) */}
        <div
          className={`pointer-events-none absolute inset-0 z-10 hidden flex-col justify-end bg-gradient-to-t from-[#0B0C10] via-[#0B0C10]/65 to-transparent p-3.5 transition-opacity duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] md:flex ${
            popoverOpen
              ? 'opacity-100'
              : 'opacity-0 md:group-hover:opacity-100'
          }`}
        >
          <h3 className="line-clamp-2 text-[15px] font-semibold leading-snug text-white">{primary}</h3>
          {secondary && (
            <p className="mt-0.5 truncate text-[12px] uppercase tracking-wider text-zinc-300/80">
              {secondary}
            </p>
          )}
          <div className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[12px] text-zinc-300 tabular-nums">
            {hasImdb && <span>IMDb {item.ratings.imdb!.toFixed(1)}</span>}
            {hasDouban && <span>豆瓣 {item.ratings.douban!.toFixed(1)}</span>}
            {!hasImdb && !hasDouban && hasTmdb && (
              <span>TMDB {item.ratings.tmdb!.toFixed(1)}</span>
            )}
            {upcoming && item.releaseDate ? (
              <span className="text-zinc-200">
                {(hasImdb || hasDouban || hasTmdb ? '· ' : '') +
                  (lang === 'zh' ? `即将上映 · ${item.releaseDate}` : `Upcoming · ${item.releaseDate}`)}
              </span>
            ) : (
              item.releaseYear && <span className="text-zinc-500">· {item.releaseYear}</span>
            )}
            {displayProvider && (
              <span className="text-zinc-400">
                · {PROVIDER_MAP.get(displayProvider)?.shortLabel ?? displayProvider}
              </span>
            )}
          </div>
          <div
            className={`mt-2.5 flex items-center gap-2 ${
              popoverOpen ? 'pointer-events-auto' : 'pointer-events-none md:group-hover:pointer-events-auto'
            }`}
          >
            {item.primaryTrailerKey && (
              <button
                type="button"
                aria-label={lang === 'zh' ? '播放预告' : 'Play Trailer'}
                onClick={(e) => {
                  e.stopPropagation();
                  openTrailer(item);
                }}
                className="cinema-card-motion flex h-8 w-8 items-center justify-center rounded-full bg-white text-black hover:bg-zinc-200"
              >
                <Play className="ml-0.5 h-3.5 w-3.5 fill-current" />
              </button>
            )}
            <QuickListPopover
              item={item}
              open={popoverOpen}
              onOpenChange={setPopoverOpen}
              align="start"
              trigger={
                <button
                  type="button"
                  aria-label={status ? (lang === 'zh' ? '调整片单状态' : 'Manage List') : lang === 'zh' ? '加入片单' : 'Add to List'}
                  className={`cinema-card-motion flex h-8 w-8 items-center justify-center rounded-full ${
                    status
                      ? 'bg-white/24 text-white hover:bg-white/34'
                      : 'bg-[#0B0C10]/82 text-white hover:bg-white/20'
                  }`}
                >
                  {status === 'watched' || status === 'watchlist' ? (
                    <Check className="h-3.5 w-3.5" />
                  ) : status === 'watching' ? (
                    <Tv className="h-3.5 w-3.5" />
                  ) : (
                    <Plus className="h-3.5 w-3.5" />
                  )}
                </button>
              }
            />
          </div>
        </div>
      </div>

      {/* Mobile minimal caption below poster */}
      {mobileCaption && (
        <div className="mt-1.5 px-0.5 md:hidden">
          <div className="truncate text-[12px] font-medium text-zinc-100">{primary}</div>
          <div className="truncate text-[10px] text-zinc-500 tabular-nums">
            {upcoming && item.releaseDate
              ? lang === 'zh'
                ? `待映 · ${item.releaseDate}`
                : `Upcoming · ${item.releaseDate}`
              : item.releaseYear ?? ''}
            {item.userState?.personalRating ? ` · ★${item.userState.personalRating}` : ''}
          </div>
        </div>
      )}

      {footerSlot}
    </div>
  );
}
