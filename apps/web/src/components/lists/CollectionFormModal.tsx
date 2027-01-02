import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion } from 'motion/react';
import { Check, Loader2, Pin, X } from 'lucide-react';
import type { CollectionSummary, MediaCard, MediaType } from '@cinebox/shared';
import { resolveMediaUrl } from '../../lib/api';
import { getDisplayTitles } from '../../lib/clipboard';
import { MODAL_SPRING } from '../../lib/motion';

interface CollectionFormModalProps {
  open: boolean;
  mode: 'create' | 'edit';
  initial?: CollectionSummary | null;
  candidateItems?: MediaCard[];
  lang: 'zh' | 'en';
  submitting?: boolean;
  onClose: () => void;
  onSubmit: (data: {
    name: string;
    description: string | null;
    isPinned: boolean;
    coverTmdbId: number | null;
    coverMediaType: MediaType | null;
  }) => void;
}

export function CollectionFormModal({
  open,
  mode,
  initial,
  candidateItems = [],
  lang,
  submitting = false,
  onClose,
  onSubmit,
}: CollectionFormModalProps) {
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [isPinned, setIsPinned] = useState(false);
  const [coverKey, setCoverKey] = useState<string>('');

  useEffect(() => {
    if (!open) return;
    if (mode === 'edit' && initial) {
      setName(initial.name);
      setDescription(initial.description ?? '');
      setIsPinned(initial.isPinned);
      setCoverKey(
        initial.coverTmdbId && initial.coverMediaType
          ? `${initial.coverTmdbId}:${initial.coverMediaType}`
          : ''
      );
    } else {
      setName('');
      setDescription('');
      setIsPinned(false);
      setCoverKey('');
    }
  }, [open, mode, initial]);

  useEffect(() => {
    if (!open) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !submitting) onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [open, submitting, onClose]);

  if (typeof document === 'undefined') return null;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = name.trim();
    if (!trimmed) return;
    let coverTmdbId: number | null = null;
    let coverMediaType: MediaType | null = null;
    if (coverKey) {
      const [idStr, mt] = coverKey.split(':');
      const parsedId = Number(idStr);
      if (Number.isInteger(parsedId) && parsedId > 0 && (mt === 'movie' || mt === 'tv')) {
        coverTmdbId = parsedId;
        coverMediaType = mt;
      }
    }
    onSubmit({
      name: trimmed,
      description: description.trim() || null,
      isPinned,
      coverTmdbId,
      coverMediaType,
    });
  };

  return createPortal(
    <AnimatePresence>
      {open && (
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
            <div className="flex items-center justify-between">
              <h2 className="text-[18px] font-semibold text-white">
                {mode === 'edit'
                  ? lang === 'zh'
                    ? '编辑合集'
                    : 'Edit Collection'
                  : lang === 'zh'
                    ? '新建合集'
                    : 'New Collection'}
              </h2>
              <button
                type="button"
                aria-label="Close"
                onClick={onClose}
                className="flex h-8 w-8 items-center justify-center rounded-full bg-white/[0.06] text-zinc-400 transition hover:bg-white/[0.12] hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleSubmit} className="mt-5 space-y-4">
              <div>
                <label className="mb-1.5 block text-[13px] text-zinc-400">
                  {lang === 'zh' ? '合集名称' : 'Name'}
                </label>
                <input
                  autoFocus
                  required
                  maxLength={60}
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder={lang === 'zh' ? '例如：深夜霓虹与失眠' : 'e.g. Late Night Neon'}
                  className="w-full rounded-xl bg-[#0B0C10] px-3.5 py-2.5 text-base text-white placeholder-zinc-500 outline-none focus:shadow-[inset_0_0_0_1px_rgba(255,255,255,0.22)] md:text-[14px]"
                />
              </div>

              <div>
                <label className="mb-1.5 block text-[13px] text-zinc-400">
                  {lang === 'zh' ? '简介（可选）' : 'Description (optional)'}
                </label>
                <textarea
                  rows={2}
                  maxLength={240}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder={lang === 'zh' ? '写一句策展笔记或观影主题' : 'A short curation note'}
                  className="w-full resize-none rounded-xl bg-[#0B0C10] px-3.5 py-2.5 text-base text-white placeholder-zinc-500 outline-none focus:shadow-[inset_0_0_0_1px_rgba(255,255,255,0.22)] md:text-[13px]"
                />
              </div>

              <button
                type="button"
                onClick={() => setIsPinned((v) => !v)}
                className="flex w-full items-center justify-between rounded-xl bg-white/[0.04] px-3.5 py-2.5 text-[13px] text-zinc-200 transition hover:bg-white/[0.08]"
              >
                <span className="inline-flex items-center gap-2">
                  <Pin className={`h-4 w-4 ${isPinned ? 'text-[#E8CF9C]' : 'text-zinc-500'}`} />
                  {lang === 'zh' ? '在合集列表中置顶' : 'Pin to top'}
                </span>
                <span
                  className={`flex h-5 w-5 items-center justify-center rounded-md transition ${
                    isPinned ? 'bg-[#E8CF9C] text-[#0B0C10]' : 'bg-white/[0.08] text-transparent'
                  }`}
                >
                  <Check className="h-3.5 w-3.5 stroke-[3]" />
                </span>
              </button>

              {mode === 'edit' && candidateItems.length > 0 && (
                <div>
                  <div className="mb-2 flex items-center justify-between text-[13px] text-zinc-400">
                    <span>{lang === 'zh' ? '主封面海报' : 'Primary cover'}</span>
                    {coverKey && (
                      <button
                        type="button"
                        onClick={() => setCoverKey('')}
                        className="text-[12px] text-zinc-400 hover:text-white"
                      >
                        {lang === 'zh' ? '自动拼贴' : 'Auto collage'}
                      </button>
                    )}
                  </div>
                  <div className="no-scrollbar flex gap-2 overflow-x-auto pb-1">
                    {candidateItems.slice(0, 12).map((item) => {
                      const key = `${item.tmdbId}:${item.mediaType}`;
                      const selected = coverKey === key;
                      const url = resolveMediaUrl(item.posterUrl, 320);
                      return (
                        <button
                          key={key}
                          type="button"
                          onClick={() => setCoverKey(selected ? '' : key)}
                          title={getDisplayTitles(item, lang).primary}
                          className={`relative h-20 w-14 shrink-0 overflow-hidden rounded-lg bg-[#0B0C10] transition ${
                            selected ? 'shadow-[0_0_0_2px_#E8CF9C]' : 'opacity-70 hover:opacity-100'
                          }`}
                        >
                          {url && <img src={url} alt="" className="h-full w-full object-cover" />}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              <div className="flex items-center justify-end gap-2.5 pt-2">
                <button
                  type="button"
                  onClick={onClose}
                  className="rounded-full bg-white/[0.06] px-4 py-2 text-[13px] font-medium text-zinc-300 transition hover:bg-white/[0.12] hover:text-white"
                >
                  {lang === 'zh' ? '取消' : 'Cancel'}
                </button>
                <button
                  type="submit"
                  disabled={!name.trim() || submitting}
                  className="inline-flex items-center gap-1.5 rounded-full bg-white px-5 py-2 text-[13px] font-semibold text-[#0B0C10] transition hover:bg-zinc-200 disabled:opacity-40"
                >
                  {submitting && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                  {mode === 'edit'
                    ? lang === 'zh'
                      ? '保存修改'
                      : 'Save'
                    : lang === 'zh'
                      ? '创建合集'
                      : 'Create'}
                </button>
              </div>
            </form>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>,
    document.body
  );
}
