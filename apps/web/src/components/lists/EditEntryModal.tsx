import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, LayoutGroup, motion } from 'motion/react';
import { Drawer } from 'vaul';
import { Loader2, Trash2, X } from 'lucide-react';
import type { MediaCard, UserStatus } from '@cinebox/shared';
import { resolveMediaUrl } from '../../lib/api';
import { getDisplayTitles } from '../../lib/clipboard';
import { MODAL_SPRING, TAB_SPRING } from '../../lib/motion';
import { useUpdateMediaState } from '../../hooks/useUpdateMediaState';

interface EditEntryModalProps {
  item: MediaCard | null;
  lang: 'zh' | 'en';
  onClose: () => void;
}

const STATUS_OPTS: { key: UserStatus; zh: string; en: string }[] = [
  { key: 'watchlist', zh: '想看', en: 'Watchlist' },
  { key: 'watching', zh: '在追', en: 'Watching' },
  { key: 'watched', zh: '已看', en: 'Watched' },
  { key: 'skipped', zh: '已跳过', en: 'Skipped' },
];

function useIsMobile() {
  const [isMobile, setIsMobile] = useState(() =>
    typeof window !== 'undefined' ? window.innerWidth < 768 : false
  );
  useEffect(() => {
    const mq = window.matchMedia('(max-width: 767px)');
    const sync = () => setIsMobile(mq.matches);
    sync();
    mq.addEventListener('change', sync);
    return () => mq.removeEventListener('change', sync);
  }, []);
  return isMobile;
}

function EditEntryBody({
  item,
  lang,
  layoutPrefix,
  onClose,
}: {
  item: MediaCard;
  lang: 'zh' | 'en';
  layoutPrefix: string;
  onClose: () => void;
}) {
  const updateState = useUpdateMediaState();
  const [status, setStatus] = useState<UserStatus>(item.userState?.status ?? 'watched');
  const [rating, setRating] = useState<number | null>(item.userState?.personalRating ?? null);
  const [watchedAt, setWatchedAt] = useState<string>(item.userState?.watchedAt ?? '');
  const [note, setNote] = useState<string>(item.userState?.note ?? '');

  useEffect(() => {
    setStatus(item.userState?.status ?? 'watched');
    setRating(item.userState?.personalRating ?? null);
    setWatchedAt(item.userState?.watchedAt ?? '');
    setNote(item.userState?.note ?? '');
  }, [item.id, item.userState?.status, item.userState?.personalRating, item.userState?.watchedAt, item.userState?.note]);

  const titles = getDisplayTitles(item, lang);
  const posterUrl = resolveMediaUrl(item.posterUrl || item.backdropUrl, 320);

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    updateState.mutate(
      {
        mediaId: item.id,
        status,
        personalRating: rating,
        note: note.trim() || null,
        watchedAt: status === 'watched' ? (watchedAt || undefined) : null,
      },
      { onSuccess: () => onClose() }
    );
  };

  const handleRemove = () => {
    updateState.mutate(
      { mediaId: item.id, status: null },
      { onSuccess: () => onClose() }
    );
  };

  return (
    <form onSubmit={handleSave} className="space-y-4">
      <div className="flex items-center gap-3.5">
        <div className="h-16 w-11 shrink-0 overflow-hidden rounded-lg bg-[#0B0C10]">
          {posterUrl && <img src={posterUrl} alt={titles.primary} className="h-full w-full object-cover" />}
        </div>
        <div className="min-w-0 flex-1">
          <h3 className="truncate text-[16px] font-semibold text-white">{titles.primary}</h3>
          {titles.secondary && (
            <p className="truncate font-['Outfit',sans-serif] text-[13px] text-zinc-400">
              {titles.secondary}
            </p>
          )}
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close"
          className="hidden h-8 w-8 items-center justify-center rounded-full bg-white/[0.06] text-zinc-400 hover:bg-white/[0.12] hover:text-white md:flex"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      {/* Status pills */}
      <LayoutGroup id={`edit-entry-status-${layoutPrefix}`}>
        <div className="grid grid-cols-4 gap-1 rounded-xl bg-white/[0.05] p-1">
          {STATUS_OPTS.map((opt) => {
            const active = status === opt.key;
            return (
              <button
                key={opt.key}
                type="button"
                onClick={() => setStatus(opt.key)}
                className={`relative rounded-lg py-1.5 text-[13px] font-medium transition-colors ${
                  active ? 'text-[#0B0C10]' : 'text-zinc-300 hover:text-white'
                }`}
              >
                {active && (
                  <motion.span
                    layoutId={`edit-entry-pill-${layoutPrefix}`}
                    transition={TAB_SPRING}
                    className="absolute inset-0 rounded-lg bg-white"
                  />
                )}
                <span className="relative z-10">{lang === 'zh' ? opt.zh : opt.en}</span>
              </button>
            );
          })}
        </div>
      </LayoutGroup>

      {/* 1-10 Champagne Gold personal rating */}
      <div>
        <div className="mb-2 flex items-center justify-between text-[13px] text-zinc-400">
          <span>{lang === 'zh' ? '个人评分' : 'Your Rating'}</span>
          {rating != null && (
            <span className="font-['Outfit',sans-serif] font-semibold text-[#E8CF9C] tabular-nums">
              {rating} / 10
            </span>
          )}
        </div>
        <div className="grid grid-cols-10 gap-1">
          {[1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((n) => (
            <button
              key={n}
              type="button"
              onClick={() => setRating((prev) => (prev === n ? null : n))}
              className={`flex h-9 items-center justify-center rounded-md font-['Outfit',sans-serif] text-[13px] font-semibold tabular-nums transition ${
                rating === n
                  ? 'bg-[#E8CF9C] text-[#0B0C10]'
                  : 'bg-white/[0.04] text-zinc-300 hover:bg-white/[0.11] hover:text-white'
              }`}
            >
              {n}
            </button>
          ))}
        </div>
      </div>

      {/* Watched Date */}
      {status === 'watched' && (
        <div>
          <label className="mb-1.5 block text-[13px] text-zinc-400">
            {lang === 'zh' ? '观影日期' : 'Watched Date'}
          </label>
          <input
            type="date"
            value={watchedAt}
            onChange={(e) => setWatchedAt(e.target.value)}
            className="w-full rounded-xl bg-[#0B0C10] px-3.5 py-2.5 font-['Outfit',sans-serif] text-base text-white tabular-nums outline-none [color-scheme:dark] focus:shadow-[inset_0_0_0_1px_rgba(255,255,255,0.22)] md:text-[13px]"
          />
        </div>
      )}

      {/* Short note */}
      <div>
        <label className="mb-1.5 block text-[13px] text-zinc-400">
          {lang === 'zh' ? '短评 / 观后记' : 'Short Note'}
        </label>
        <textarea
          rows={3}
          maxLength={600}
          value={note}
          onChange={(e) => setNote(e.target.value)}
          placeholder={lang === 'zh' ? '记下观影时的画面、情绪或一两句话' : 'Write a brief thought'}
          className="w-full resize-none rounded-xl bg-[#0B0C10] px-3.5 py-2.5 text-base text-white placeholder-zinc-500 outline-none focus:shadow-[inset_0_0_0_1px_rgba(255,255,255,0.22)] md:text-[13px]"
        />
      </div>

      <div className="flex items-center justify-between pt-2">
        <button
          type="button"
          onClick={handleRemove}
          disabled={updateState.isPending}
          className="inline-flex items-center gap-1.5 rounded-full px-3 py-2 text-[13px] text-zinc-400 transition hover:bg-red-500/12 hover:text-red-300"
        >
          <Trash2 className="h-3.5 w-3.5" />
          {lang === 'zh' ? '移出片单' : 'Remove'}
        </button>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onClose}
            className="rounded-full bg-white/[0.06] px-4 py-2 text-[13px] font-medium text-zinc-300 transition hover:bg-white/[0.12] hover:text-white"
          >
            {lang === 'zh' ? '取消' : 'Cancel'}
          </button>
          <button
            type="submit"
            disabled={updateState.isPending}
            className="inline-flex items-center gap-1.5 rounded-full bg-white px-5 py-2 text-[13px] font-semibold text-[#0B0C10] transition hover:bg-zinc-200 disabled:opacity-40"
          >
            {updateState.isPending && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
            {lang === 'zh' ? '保存' : 'Save'}
          </button>
        </div>
      </div>
    </form>
  );
}

export function EditEntryModal({ item, lang, onClose }: EditEntryModalProps) {
  const isMobile = useIsMobile();

  useEffect(() => {
    if (isMobile || !item) return;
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
  }, [isMobile, item, onClose]);

  if (typeof document === 'undefined') return null;

  if (isMobile) {
    return (
      <Drawer.Root open={Boolean(item)} onOpenChange={(o) => !o && onClose()} modal={true}>
        <Drawer.Portal>
          <Drawer.Overlay className="fixed inset-0 z-[90] bg-black/74" />
          <Drawer.Content className="fixed inset-x-0 bottom-0 z-[91] isolate overflow-hidden rounded-t-[28px] bg-[#141720] px-5 pb-[calc(1.5rem+env(safe-area-inset-bottom))] pt-3 shadow-[0_-18px_52px_rgba(0,0,0,0.86)] outline-none [transform:translateZ(0)]">
            <div className="mx-auto mb-4 h-1 w-10 rounded-full bg-white/20" aria-hidden="true" />
            <Drawer.Title className="sr-only">编辑记录</Drawer.Title>
            {item && <EditEntryBody item={item} lang={lang} layoutPrefix="m" onClose={onClose} />}
          </Drawer.Content>
        </Drawer.Portal>
      </Drawer.Root>
    );
  }

  return createPortal(
    <AnimatePresence>
      {item && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.18 }}
          className="pointer-events-auto fixed inset-0 z-[128] flex items-center justify-center bg-black/78 p-4"
          onClick={onClose}
        >
          <motion.div
            initial={{ opacity: 0, scale: 0.94, y: 14 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.96, y: 8 }}
            transition={MODAL_SPRING}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md rounded-3xl bg-[#141720] p-6 shadow-[0_28px_80px_rgba(0,0,0,0.88),0_0_0_1px_rgba(255,255,255,0.06)]"
          >
            <EditEntryBody item={item} lang={lang} layoutPrefix="d" onClose={onClose} />
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>,
    document.body
  );
}
