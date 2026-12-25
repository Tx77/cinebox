import { Link } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { Play, Plus, Check } from 'lucide-react';
import { getPrimaryScore, isUpcomingRelease, type MediaCard } from '@cinebox/shared';
import { api, resolveMediaUrl } from '../lib/api';
import { getDisplayTitles } from '../lib/clipboard';
import { useApp } from '../context/AppContext';
import { useUpdateMediaState } from '../hooks/useUpdateMediaState';
import { CinemaImage } from './CinemaImage';
import { ProviderBadge } from './ProviderBadge';

interface MediaCardLandscapeProps {
  item: MediaCard;
  showEpisodeBadge?: boolean;
  className?: string;
}

export function MediaCardLandscape({
  item,
  showEpisodeBadge = false,
  className = '',
}: MediaCardLandscapeProps) {
  const { lang, openTrailer, readOnly } = useApp();
  const qc = useQueryClient();
  const updateState = useUpdateMediaState();
  const { primary } = getDisplayTitles(item, lang);
  const score = getPrimaryScore(item);
  const upcoming = isUpcomingRelease(item.releaseDate);
  const inList = item.userState?.status === 'watchlist' || item.userState?.status === 'watching';
  const imgUrl = resolveMediaUrl(item.backdropUrl || item.posterUrl, 680);
  const hook = lang === 'en' ? item.taglineOriginal : item.taglineZh || item.overviewZh;

  const prefetch = () => {
    void qc.prefetchQuery({
      queryKey: ['media', item.id],
      queryFn: () => api.getMediaDetail(item.id),
      staleTime: 60_000,
    });
  };

  return (
    <div
      className={`cinema-card-motion group relative overflow-hidden rounded-xl bg-[#13151B] hover:z-10 hover:-translate-y-1 hover:scale-[1.028] hover:shadow-[0_22px_48px_rgba(0,0,0,0.72)] ${className}`}
      onMouseEnter={prefetch}
    >
      <Link to={`/media/${item.id}`} className="block">
        <div className="relative aspect-video w-full overflow-hidden bg-zinc-900">
          {imgUrl && (
            <CinemaImage
              src={imgUrl}
              alt={primary}
              blurhash={item.blurhash}
              dominantColor={item.dominantColor}
              className="h-full w-full"
              imgClassName="object-cover group-hover:scale-[1.05]"
            />
          )}
          <div className="absolute inset-0 bg-gradient-to-t from-[#0B0C10]/95 via-[#0B0C10]/20 to-transparent" />

          {item.providers[0] && (
            <ProviderBadge
              providerKey={item.providers[0]}
              variant="card"
              className="absolute left-2.5 top-2.5 transition-opacity duration-200 group-hover:opacity-0"
            />
          )}

          {showEpisodeBadge && item.episodeStatus ? (
            <span className="absolute right-2.5 top-2.5 rounded-full border border-white/15 bg-black/60 px-2.5 py-0.5 text-[11px] font-medium text-zinc-100 backdrop-blur-sm">
              {item.userState?.progressText
                ? `${item.userState.progressText} · ${item.episodeStatus}`
                : item.episodeStatus}
            </span>
          ) : upcoming && item.releaseDate ? (
            <span className="absolute right-2.5 top-2.5 rounded-full border border-white/15 bg-black/60 px-2.5 py-0.5 text-[11px] font-medium text-zinc-100 tabular-nums backdrop-blur-sm transition-opacity duration-200 group-hover:opacity-0">
              {lang === 'zh' ? `待映 · ${item.releaseDate}` : `Upcoming · ${item.releaseDate}`}
            </span>
          ) : null}

          {/* Default minimal title bottom-left */}
          <div className="absolute inset-x-0 bottom-0 p-3.5 transition-opacity duration-200 group-hover:opacity-0">
            <h3 className="truncate text-[15px] font-semibold tracking-tight text-white">{primary}</h3>
          </div>

          {/* Hover reveal rich overlay (PC) */}
          <div className="pointer-events-none absolute inset-0 flex flex-col justify-end bg-gradient-to-t from-[#0B0C10] via-[#0B0C10]/70 to-transparent p-3.5 opacity-0 transition-opacity duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] group-hover:pointer-events-auto group-hover:opacity-100">
            <div className="mb-2 flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5">
                {item.primaryTrailerKey && (
                  <button
                    type="button"
                    aria-label={lang === 'zh' ? '播放预告' : 'Play Trailer'}
                    onClick={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                      openTrailer(item);
                    }}
                    className="cinema-card-motion flex h-8 w-8 items-center justify-center rounded-full bg-white text-black hover:scale-[1.06] hover:bg-zinc-200"
                  >
                    <Play className="ml-0.5 h-3.5 w-3.5 fill-current" />
                  </button>
                )}
                {!readOnly && (
                  <button
                    type="button"
                    aria-label={inList ? '移除想看' : '加入想看'}
                    onClick={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                      updateState.mutate({
                        mediaId: item.id,
                        status: inList ? null : 'watchlist',
                      });
                    }}
                    className={`cinema-card-motion flex h-8 w-8 items-center justify-center rounded-full border hover:scale-[1.06] ${
                      inList
                        ? 'border-white/50 bg-white/20 text-white'
                        : 'border-white/25 bg-black/50 text-white hover:bg-white/20'
                    }`}
                  >
                    {inList ? <Check className="h-3.5 w-3.5" /> : <Plus className="h-3.5 w-3.5" />}
                  </button>
                )}
              </div>
              {score && (
                <span className="rounded-md border border-white/15 bg-black/55 px-2 py-0.5 text-[11px] font-medium text-zinc-100 tabular-nums">
                  {score.label} {score.value}
                </span>
              )}
            </div>
            <h3 className="truncate text-[14px] font-semibold text-white">{primary}</h3>
            {hook && <p className="mt-0.5 line-clamp-1 text-xs text-zinc-300">{hook}</p>}
          </div>
        </div>
      </Link>
    </div>
  );
}
