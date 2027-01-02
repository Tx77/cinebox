import { Link } from 'react-router-dom';
import { Dice5, Film, Pencil, Pin, Trash2 } from 'lucide-react';
import type { CollectionSummary } from '@cinebox/shared';
import { resolveMediaUrl } from '../../lib/api';

interface CollectionFolioCardProps {
  collection: CollectionSummary;
  lang: 'zh' | 'en';
  onEdit: (col: CollectionSummary) => void;
  onTogglePin: (col: CollectionSummary) => void;
  onRandomPick: (col: CollectionSummary) => void;
  onDelete: (col: CollectionSummary) => void;
}

function formatMonthStamp(iso: string): string {
  const m = iso.match(/^(\d{4})-(\d{2})/);
  if (!m) return '';
  return `${m[1]}.${m[2]}`;
}

export function CollectionFolioCard({
  collection,
  lang,
  onEdit,
  onTogglePin,
  onRandomPick,
  onDelete,
}: CollectionFolioCardProps) {
  const covers = collection.coverUrls.slice(0, 3);
  const stamp = formatMonthStamp(collection.updatedAt);

  return (
    <article className="cinema-card-motion group relative aspect-[16/10] w-full overflow-hidden rounded-2xl bg-[#13151B] shadow-[0_14px_38px_rgba(0,0,0,0.48)] hover:-translate-y-1 hover:shadow-[0_22px_52px_rgba(0,0,0,0.72),0_0_0_1px_rgba(255,255,255,0.08)]">
      {/* Full-bleed clickable surface */}
      <Link
        to={`/lists/collections/${collection.id}`}
        className="absolute inset-0 block"
        aria-label={collection.name}
      >
        {/* 0 / 1 / 2 / 3+ feathered cover collage inside .cinema-scrim-mask */}
        <div className="cinema-scrim-mask pointer-events-none absolute inset-0 overflow-hidden bg-[#13151B]">
          {covers.length === 0 ? (
            <div
              className="flex h-full w-full items-center justify-center"
              style={{
                background:
                  'radial-gradient(circle at 50% 35%, rgba(232,207,156,0.09) 0%, rgba(255,255,255,0.03) 40%, rgba(19,21,27,1) 82%)',
              }}
            >
              <Film className="h-9 w-9 text-zinc-700" strokeWidth={1.3} />
            </div>
          ) : covers.length === 1 ? (
            <img
              src={resolveMediaUrl(covers[0], 680) ?? ''}
              alt={collection.name}
              loading="lazy"
              className="cinema-img-motion h-full w-full object-cover object-center opacity-88 group-hover:scale-[1.03] group-hover:opacity-100"
            />
          ) : covers.length === 2 ? (
            <div className="flex h-full w-full">
              <div className="relative h-full w-[56%] shrink-0 overflow-hidden">
                <img
                  src={resolveMediaUrl(covers[0], 680) ?? ''}
                  alt=""
                  loading="lazy"
                  className="cinema-img-motion h-full w-full object-cover object-center group-hover:scale-[1.04]"
                />
              </div>
              <div
                className="relative -ml-[12%] h-full w-[56%] shrink-0 overflow-hidden"
                style={{
                  maskImage: 'linear-gradient(to right, transparent 0%, #000 28%, #000 100%)',
                  WebkitMaskImage: 'linear-gradient(to right, transparent 0%, #000 28%, #000 100%)',
                }}
              >
                <img
                  src={resolveMediaUrl(covers[1], 680) ?? ''}
                  alt=""
                  loading="lazy"
                  className="cinema-img-motion h-full w-full object-cover object-center group-hover:scale-[1.04]"
                />
              </div>
            </div>
          ) : (
            <div className="flex h-full w-full">
              <div className="relative h-full w-[38%] shrink-0 overflow-hidden">
                <img
                  src={resolveMediaUrl(covers[0], 420) ?? ''}
                  alt=""
                  loading="lazy"
                  className="cinema-img-motion h-full w-full object-cover object-center group-hover:scale-[1.04]"
                />
              </div>
              <div
                className="relative -ml-[6%] h-full w-[38%] shrink-0 overflow-hidden"
                style={{
                  maskImage: 'linear-gradient(to right, transparent 0%, #000 22%, #000 100%)',
                  WebkitMaskImage: 'linear-gradient(to right, transparent 0%, #000 22%, #000 100%)',
                }}
              >
                <img
                  src={resolveMediaUrl(covers[1], 420) ?? ''}
                  alt=""
                  loading="lazy"
                  className="cinema-img-motion h-full w-full object-cover object-center group-hover:scale-[1.04]"
                />
              </div>
              <div
                className="relative -ml-[6%] h-full w-[36%] shrink-0 overflow-hidden"
                style={{
                  maskImage: 'linear-gradient(to right, transparent 0%, #000 22%, #000 100%)',
                  WebkitMaskImage: 'linear-gradient(to right, transparent 0%, #000 22%, #000 100%)',
                }}
              >
                <img
                  src={resolveMediaUrl(covers[2], 420) ?? ''}
                  alt=""
                  loading="lazy"
                  className="cinema-img-motion h-full w-full object-cover object-center group-hover:scale-[1.04]"
                />
              </div>
            </div>
          )}
        </div>

        {/* Bottom cinema scrim */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0"
          style={{
            background:
              'linear-gradient(to top, rgba(11,12,16,0.96) 0%, rgba(11,12,16,0.72) 42%, rgba(11,12,16,0.12) 76%, rgba(11,12,16,0.28) 100%)',
          }}
        />

        {/* Pinned eyebrow */}
        {collection.isPinned && (
          <span className="absolute left-4 top-3.5 inline-flex items-center gap-1 rounded-full bg-[#0B0C10]/82 px-2.5 py-1 text-[12px] font-medium text-[#E8CF9C]">
            <Pin className="h-3 w-3" />
            {lang === 'zh' ? '已置顶' : 'Pinned'}
          </span>
        )}

        {/* Text metadata (honest personal stats only — no fake community numbers) */}
        <div className="absolute inset-x-0 bottom-0 p-5">
          <h3 className="truncate text-[18px] font-semibold tracking-tight text-white xl:text-[20px]">
            {collection.name}
          </h3>
          {collection.description && (
            <p className="mt-1 line-clamp-1 text-[13px] text-zinc-300/85">
              {collection.description}
            </p>
          )}
          <div className="mt-2 font-['Outfit',sans-serif] text-[13px] text-zinc-400 tabular-nums">
            {lang === 'zh' ? `${collection.itemCount} 部` : `${collection.itemCount} titles`}
            {stamp && (
              <>
                <span className="mx-1.5 text-zinc-600">·</span>
                {lang === 'zh' ? `更新于 ${stamp}` : `Updated ${stamp}`}
              </>
            )}
          </div>
        </div>
      </Link>

      {/* Subtle hover action buttons (no backdrop-blur on cards) */}
      <div className="absolute right-3 top-3 z-10 flex items-center gap-1.5 opacity-100 transition-opacity duration-200 md:opacity-0 md:group-hover:opacity-100">
        {collection.itemCount > 0 && (
          <button
            type="button"
            title={lang === 'zh' ? '合集内随机挑一部' : 'Random pick'}
            onClick={(e) => {
              e.preventDefault();
              e.stopPropagation();
              onRandomPick(collection);
            }}
            className="flex h-8 w-8 items-center justify-center rounded-full bg-[#0B0C10]/84 text-zinc-200 transition hover:bg-white hover:text-[#0B0C10]"
          >
            <Dice5 className="h-3.5 w-3.5" />
          </button>
        )}
        <button
          type="button"
          title={collection.isPinned ? (lang === 'zh' ? '取消置顶' : 'Unpin') : lang === 'zh' ? '置顶' : 'Pin'}
          onClick={(e) => {
            e.preventDefault();
            e.stopPropagation();
            onTogglePin(collection);
          }}
          className={`flex h-8 w-8 items-center justify-center rounded-full bg-[#0B0C10]/84 transition hover:bg-white hover:text-[#0B0C10] ${
            collection.isPinned ? 'text-[#E8CF9C]' : 'text-zinc-200'
          }`}
        >
          <Pin className="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          title={lang === 'zh' ? '编辑合集' : 'Edit'}
          onClick={(e) => {
            e.preventDefault();
            e.stopPropagation();
            onEdit(collection);
          }}
          className="flex h-8 w-8 items-center justify-center rounded-full bg-[#0B0C10]/84 text-zinc-200 transition hover:bg-white hover:text-[#0B0C10]"
        >
          <Pencil className="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          title={lang === 'zh' ? '删除合集' : 'Delete'}
          onClick={(e) => {
            e.preventDefault();
            e.stopPropagation();
            onDelete(collection);
          }}
          className="flex h-8 w-8 items-center justify-center rounded-full bg-[#0B0C10]/84 text-zinc-200 transition hover:bg-red-500/90 hover:text-white"
        >
          <Trash2 className="h-3.5 w-3.5" />
        </button>
      </div>
    </article>
  );
}
