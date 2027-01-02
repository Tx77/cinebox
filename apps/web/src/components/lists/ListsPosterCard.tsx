import { useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { Copy, Play, Plus, SlidersHorizontal, X } from 'lucide-react';
import { formatCopyText, getPrimaryScore, type CopyFormat, type MediaCard } from '@cinebox/shared';
import { api, resolveMediaUrl } from '../../lib/api';
import { copyTextSafe, getDisplayTitles } from '../../lib/clipboard';
import { useApp } from '../../context/AppContext';
import { CinemaImage } from '../CinemaImage';
import { QuickListPopover } from '../QuickListPopover';

interface ListsPosterCardProps {
  item: MediaCard;
  copyFormat?: CopyFormat;
  onRemoveFromCollection?: (item: MediaCard) => void;
  onEditEntry?: (item: MediaCard) => void;
}

/**
 * Borderless 2:3 poster card tailored for /lists and /lists/collections/:id.
 * Enforces .cinema-scrim-mask-tall, zero card border, zero backdrop-blur,
 * neutral external scores, champagne-gold personal rating, and 3 hover actions.
 */
export function ListsPosterCard({
  item,
  copyFormat = 'original_year',
  onRemoveFromCollection,
  onEditEntry,
}: ListsPosterCardProps) {
  const { lang, openTrailer, toast, userScope } = useApp();
  const qc = useQueryClient();
  const [popoverOpen, setPopoverOpen] = useState(false);
  const longPressTimerRef = useRef<number | null>(null);
  const longPressedRef = useRef(false);

  const { primary, secondary } = getDisplayTitles(item, lang);
  const posterUrl = resolveMediaUrl(item.posterUrl || item.backdropUrl, 420);
  const personalRating = item.userState?.personalRating ?? null;
  const externalScore = getPrimaryScore(item);

  const prefetch = () => {
    void qc.prefetchQuery({
      queryKey: ['media', item.id, userScope],
      queryFn: () => api.getMediaDetail(item.id),
      staleTime: 60_000,
    });
  };

  const handleTouchStart = () => {
    if (!onEditEntry) return;
    longPressedRef.current = false;
    longPressTimerRef.current = window.setTimeout(() => {
      longPressedRef.current = true;
      onEditEntry(item);
    }, 520);
  };

  const clearLongPress = () => {
    if (longPressTimerRef.current) {
      window.clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }
  };

  const handleCopy = async (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    const txt = formatCopyText(item, copyFormat);
    const ok = await copyTextSafe(txt);
    toast(
      ok
        ? lang === 'zh'
          ? `已复制：${txt}`
          : `Copied: ${txt}`
        : lang === 'zh'
          ? '复制失败'
          : 'Copy failed'
    );
  };

  return (
    <div
      className="group relative flex flex-col"
      onMouseEnter={prefetch}
      onTouchStart={handleTouchStart}
      onTouchEnd={clearLongPress}
      onTouchMove={clearLongPress}
    >
      <div className="cinema-card-motion relative block aspect-[2/3] w-full overflow-hidden rounded-xl bg-[#13151B] shadow-[0_12px_30px_rgba(0,0,0,0.46)] md:group-hover:z-20 md:group-hover:-translate-y-1 md:group-hover:shadow-[0_20px_48px_rgba(0,0,0,0.74),0_0_0_1px_rgba(255,255,255,0.08)]">
        <Link
          to={`/media/${item.id}`}
          aria-label={primary}
          onClick={(e) => {
            if (longPressedRef.current) {
              e.preventDefault();
              longPressedRef.current = false;
            }
          }}
          className="absolute inset-0 z-0 block"
        >
          <div className="cinema-scrim-mask-tall pointer-events-none absolute inset-0 overflow-hidden bg-[#13151B]">
            {posterUrl ? (
              <CinemaImage
                src={posterUrl}
                alt={primary}
                blurhash={item.blurhash}
                dominantColor={item.dominantColor}
                className="h-full w-full"
                imgClassName="cinema-img-motion object-cover md:group-hover:scale-[1.03]"
                fallbackText={primary}
              />
            ) : (
              <div className="flex h-full w-full items-center justify-center px-3 text-center text-[13px] text-zinc-400">
                {primary}
              </div>
            )}
          </div>

          {/* Resting minimal bottom gradient purely to guarantee crisp corner transition */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-0 bottom-0 h-[34%] bg-gradient-to-t from-[#0B0C10]/70 via-[#0B0C10]/20 to-transparent md:opacity-45 md:transition-opacity md:duration-300 md:group-hover:opacity-0"
          />

          {/* Personal rating micro-badge (champagne gold #E8CF9C, no border, no blur) */}
          {personalRating != null && (
            <span
              className={`absolute right-2 top-2 rounded-md bg-[#0B0C10]/86 px-1.5 py-0.5 font-['Outfit',sans-serif] text-[12px] font-semibold text-[#E8CF9C] tabular-nums transition-opacity duration-200 ${
                popoverOpen ? 'opacity-0' : 'md:group-hover:opacity-0'
              }`}
            >
              ★ {personalRating}
            </span>
          )}
        </Link>

        {/* Optional remove from collection button (sibling outside Link) */}
        {onRemoveFromCollection && (
          <button
            type="button"
            title={lang === 'zh' ? '从合集移出' : 'Remove from collection'}
            onClick={(e) => {
              e.stopPropagation();
              onRemoveFromCollection(item);
            }}
            className="absolute left-2 top-2 z-20 flex h-7 w-7 items-center justify-center rounded-full bg-[#0B0C10]/86 text-zinc-200 opacity-100 transition hover:bg-red-500/90 hover:text-white md:opacity-0 md:group-hover:opacity-100"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        )}

        {/* PC-only hover scrim + 3 actions (sibling outside Link; clicks on empty area pass through to Link) */}
        <div
          className={`pointer-events-none absolute inset-0 z-10 hidden flex-col justify-end bg-gradient-to-t from-[#0B0C10]/96 via-[#0B0C10]/68 to-transparent p-3.5 transition-opacity duration-250 md:flex ${
            popoverOpen
              ? 'opacity-100'
              : 'opacity-0 md:group-hover:opacity-100'
          }`}
        >
          <h3 className="line-clamp-2 text-[15px] font-semibold leading-snug text-white">
            {primary}
          </h3>
          {secondary && (
            <p className="mt-0.5 truncate font-['Outfit',sans-serif] text-[12px] text-zinc-300/80">
              {secondary}
            </p>
          )}
          <div className="mt-1.5 flex items-center gap-2 font-['Outfit',sans-serif] text-[12px] tabular-nums">
            {externalScore && (
              <span className="text-zinc-300">
                {externalScore.label} {externalScore.value}
              </span>
            )}
            {personalRating != null && (
              <span className="font-semibold text-[#E8CF9C]">★ {personalRating}</span>
            )}
            {item.releaseYear && <span className="text-zinc-500">{item.releaseYear}</span>}
          </div>

          <div
            className={`mt-3 flex items-center gap-2 ${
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
                className="flex h-8 w-8 items-center justify-center rounded-full bg-white text-[#0B0C10] transition hover:bg-zinc-200"
              >
                <Play className="ml-0.5 h-3.5 w-3.5 fill-current" />
              </button>
            )}
            <button
              type="button"
              aria-label={lang === 'zh' ? '复制搜索词' : 'Copy search text'}
              onClick={handleCopy}
              className="flex h-8 w-8 items-center justify-center rounded-full bg-[#0B0C10]/86 text-zinc-100 transition hover:bg-white/22"
            >
              <Copy className="h-3.5 w-3.5" />
            </button>
            <QuickListPopover
              item={item}
              open={popoverOpen}
              onOpenChange={setPopoverOpen}
              align="start"
              trigger={
                <button
                  type="button"
                  aria-label={lang === 'zh' ? '快速归类与评分' : 'Manage list'}
                  className="flex h-8 w-8 items-center justify-center rounded-full bg-[#0B0C10]/86 text-zinc-100 transition hover:bg-white/22"
                >
                  {item.userState?.status ? (
                    <SlidersHorizontal className="h-3.5 w-3.5" />
                  ) : (
                    <Plus className="h-3.5 w-3.5" />
                  )}
                </button>
              }
            />
          </div>
        </div>
      </div>

      {/* Mobile clean single-line caption below poster (no borders, >= 12px) */}
      <div className="mt-1.5 px-0.5 md:hidden">
        <div className="truncate text-[13px] font-medium text-zinc-100">{primary}</div>
        <div className="flex items-center gap-1.5 font-['Outfit',sans-serif] text-[12px] text-zinc-500 tabular-nums">
          <span>{item.releaseYear ?? ''}</span>
          {personalRating != null && (
            <span className="font-medium text-[#E8CF9C]">★ {personalRating}</span>
          )}
        </div>
      </div>
    </div>
  );
}
