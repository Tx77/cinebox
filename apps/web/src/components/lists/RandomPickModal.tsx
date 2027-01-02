import { useEffect } from 'react';
import { createPortal } from 'react-dom';
import { Link } from 'react-router-dom';
import { AnimatePresence, motion } from 'motion/react';
import { Dice5, X } from 'lucide-react';
import { getPrimaryScore, type MediaCard } from '@cinebox/shared';
import { resolveMediaUrl } from '../../lib/api';
import { getDisplayTitles } from '../../lib/clipboard';
import { MODAL_SPRING } from '../../lib/motion';

interface RandomPickModalProps {
  open: boolean;
  title?: string;
  item: MediaCard | null;
  loading?: boolean;
  lang: 'zh' | 'en';
  onClose: () => void;
  onRollAgain: () => void;
}

export function RandomPickModal({
  open,
  title,
  item,
  loading = false,
  lang,
  onClose,
  onRollAgain,
}: RandomPickModalProps) {
  useEffect(() => {
    if (!open) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [open, onClose]);

  if (typeof document === 'undefined') return null;

  const titles = item ? getDisplayTitles(item, lang) : null;
  const score = item ? getPrimaryScore(item) : null;

  return createPortal(
    <AnimatePresence>
      {open && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.2 }}
          className="pointer-events-auto fixed inset-0 z-[128] flex items-center justify-center bg-black/82 p-4"
          onClick={onClose}
        >
          <motion.div
            initial={{ opacity: 0, scale: 0.94, y: 16 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.96, y: 8 }}
            transition={MODAL_SPRING}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md rounded-3xl bg-[#141720] p-6 text-center shadow-[0_28px_84px_rgba(0,0,0,0.9),0_0_0_1px_rgba(255,255,255,0.06)]"
          >
            <div className="mb-5 flex items-center justify-between">
              <span className="inline-flex items-center gap-2 text-[15px] font-semibold text-white">
                <Dice5 className="h-4 w-4 text-[#E8CF9C]" />
                {title || (lang === 'zh' ? '今晚就看这部？' : "Tonight's Pick")}
              </span>
              <button
                type="button"
                aria-label="Close"
                onClick={onClose}
                className="flex h-8 w-8 items-center justify-center rounded-full bg-white/[0.06] text-zinc-400 transition hover:bg-white/[0.12] hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {item && titles ? (
              <>
                <div className="mx-auto aspect-[2/3] w-44 overflow-hidden rounded-2xl bg-[#0B0C10] shadow-[0_22px_54px_rgba(0,0,0,0.75)]">
                  {item.posterUrl && (
                    <img
                      src={resolveMediaUrl(item.posterUrl, 420) ?? ''}
                      alt={titles.primary}
                      className="h-full w-full object-cover"
                    />
                  )}
                </div>
                <h3 className="mt-5 text-[20px] font-bold tracking-tight text-white">
                  {titles.primary}
                </h3>
                <div className="mt-1 flex items-center justify-center gap-2 font-['Outfit',sans-serif] text-[13px] text-zinc-400 tabular-nums">
                  {item.releaseYear && <span>{item.releaseYear}</span>}
                  {score && (
                    <span>
                      · {score.label} {score.value}
                    </span>
                  )}
                  {item.runtimeMinutes && item.runtimeMinutes > 0 && (
                    <span>· {item.runtimeMinutes}m</span>
                  )}
                </div>
                <p className="mt-2 line-clamp-2 text-[13px] leading-relaxed text-zinc-400">
                  {item.taglineZh || item.overviewZhRefined || item.overviewZh || titles.secondary || ''}
                </p>
                <div className="mt-6 flex justify-center gap-2.5">
                  <button
                    type="button"
                    disabled={loading}
                    onClick={onRollAgain}
                    className="rounded-full bg-white/[0.08] px-5 py-2.5 text-[13px] font-medium text-white transition hover:bg-white/[0.16] disabled:opacity-50"
                  >
                    {lang === 'zh' ? '再抽一次' : 'Roll Again'}
                  </button>
                  <Link
                    to={`/media/${item.id}`}
                    onClick={onClose}
                    className="rounded-full bg-white px-6 py-2.5 text-[13px] font-semibold text-[#0B0C10] transition hover:bg-zinc-200"
                  >
                    {lang === 'zh' ? '查看详情' : 'View Details'}
                  </Link>
                </div>
              </>
            ) : (
              <p className="py-12 text-[14px] text-zinc-400">
                {lang === 'zh' ? '当前筛选范围内没有可抽取的影片' : 'No titles available to pick'}
              </p>
            )}
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>,
    document.body
  );
}
