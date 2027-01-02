import { useEffect, useState } from 'react';
import { useLocation } from 'react-router-dom';
import * as Popover from '@radix-ui/react-popover';
import { Drawer } from 'vaul';
import { LayoutGroup, motion } from 'motion/react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Check, Loader2, Plus } from 'lucide-react';
import type { MediaCard, UserStatus } from '@cinebox/shared';
import { api, resolveMediaUrl } from '../lib/api';
import { getDisplayTitles } from '../lib/clipboard';
import { TAB_SPRING } from '../lib/motion';
import { useApp } from '../context/AppContext';
import { useUpdateMediaState } from '../hooks/useUpdateMediaState';

interface QuickListPopoverProps {
  item: MediaCard;
  trigger: React.ReactNode;
  align?: 'start' | 'center' | 'end';
  side?: 'top' | 'right' | 'bottom' | 'left';
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
}

const STATUS_OPTIONS: { key: UserStatus; zh: string; en: string }[] = [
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

function QuickListBody({
  item,
  layoutPrefix,
  onClose,
}: {
  item: MediaCard;
  layoutPrefix: string;
  onClose: () => void;
}) {
  const { lang, user, userScope, toast } = useApp();
  const qc = useQueryClient();
  const updateState = useUpdateMediaState();
  const [creating, setCreating] = useState(false);
  const [newColName, setNewColName] = useState('');
  const titles = getDisplayTitles(item, lang);
  const posterUrl = resolveMediaUrl(item.posterUrl || item.backdropUrl, 320);

  // Fetch authoritative lists (includes userState & collectionIdsByMediaId) when opened
  const listsQuery = useQuery({
    queryKey: ['lists', userScope],
    queryFn: api.getLists,
    enabled: Boolean(user),
    staleTime: 30_000,
  });

  const listsData = listsQuery.data;
  const cachedFromLists = listsData
    ? listsData.watching.find((m) => m.id === item.id) ??
      listsData.watchlist.find((m) => m.id === item.id) ??
      listsData.watched.find((m) => m.id === item.id) ??
      listsData.skipped.find((m) => m.id === item.id) ??
      listsData.collections.flatMap((c) => c.items).find((m) => m.id === item.id)
    : undefined;

  const currentState = cachedFromLists?.userState ?? item.userState;
  const activeStatus = currentState?.status ?? null;
  const activeRating = currentState?.personalRating ?? null;
  const collections = listsData?.collections ?? [];
  const memberSet = new Set(listsData?.collectionIdsByMediaId?.[item.id] ?? []);

  const toggleColMutation = useMutation({
    mutationFn: async ({ colId, inCol }: { colId: number; inCol: boolean }) => {
      if (inCol) await api.removeFromCollection(colId, item.id);
      else await api.addToCollection(colId, item.id);
    },
    onSuccess: (_data, vars) => {
      void qc.invalidateQueries({ queryKey: ['lists'] });
      void qc.invalidateQueries({ queryKey: ['collections'] });
      void qc.invalidateQueries({ queryKey: ['media', item.id] });
      toast(
        vars.inCol
          ? lang === 'zh'
            ? '已从合集移出'
            : 'Removed from collection'
          : lang === 'zh'
            ? '已加入合集'
            : 'Added to collection'
      );
    },
    onError: (err) => toast(err instanceof Error ? err.message : '操作失败'),
  });

  const createColMutation = useMutation({
    mutationFn: async (name: string) => {
      const col = await api.createCollection(name);
      await api.addToCollection(col.id, item.id);
      return col;
    },
    onSuccess: (col) => {
      setNewColName('');
      setCreating(false);
      void qc.invalidateQueries({ queryKey: ['lists'] });
      void qc.invalidateQueries({ queryKey: ['collections'] });
      void qc.invalidateQueries({ queryKey: ['media', item.id] });
      toast(lang === 'zh' ? `已创建并加入 ${col.name}` : `Added to ${col.name}`);
    },
    onError: (err) => toast(err instanceof Error ? err.message : '创建失败'),
  });

  const handleStatusClick = (s: UserStatus) => {
    const next = activeStatus === s ? null : s;
    updateState.mutate({
      mediaId: item.id,
      status: next,
      personalRating: next ? activeRating : null,
      note: next ? currentState?.note ?? null : null,
    });
  };

  const handleRatingClick = (n: number) => {
    const nextRating = activeRating === n ? null : n;
    const nextStatus: UserStatus = activeStatus ?? (item.mediaType === 'tv' ? 'watching' : 'watched');
    updateState.mutate(
      {
        mediaId: item.id,
        status: nextStatus,
        personalRating: nextRating,
        note: currentState?.note ?? null,
        silent: true,
      },
      {
        onSuccess: () => {
          toast(
            nextRating != null
              ? lang === 'zh'
                ? `已评 ${nextRating} 分`
                : `Rated ${nextRating}/10`
              : lang === 'zh'
                ? '已清除评分'
                : 'Rating cleared'
          );
        },
      }
    );
  };

  return (
    <div className="space-y-4 text-left">
      {/* Header */}
      <div className="flex items-center gap-3">
        <div className="h-12 w-8 shrink-0 overflow-hidden rounded-md bg-[#0B0C10]">
          {posterUrl && <img src={posterUrl} alt={titles.primary} className="h-full w-full object-cover" />}
        </div>
        <div className="min-w-0 flex-1">
          <div className="truncate text-[14px] font-semibold text-white">
            {lang === 'zh' ? `加入片单 · ${titles.primary}` : titles.primary}
          </div>
          {titles.secondary && (
            <div className="truncate font-['Outfit',sans-serif] text-[12px] tracking-[0.06em] text-zinc-400 uppercase">
              {titles.secondary}
            </div>
          )}
        </div>
        <button
          type="button"
          onClick={onClose}
          className="sr-only"
        >
          Close
        </button>
      </div>

      {/* 4-state pill switcher with TAB_SPRING */}
      <LayoutGroup id={`qlp-status-${layoutPrefix}-${item.id}`}>
        <div className="grid grid-cols-4 gap-1 rounded-xl bg-white/[0.05] p-1">
          {STATUS_OPTIONS.map((opt) => {
            const active = activeStatus === opt.key;
            return (
              <button
                key={opt.key}
                type="button"
                disabled={updateState.isPending}
                onClick={() => handleStatusClick(opt.key)}
                className={`relative rounded-lg py-1.5 text-[13px] font-medium transition-colors ${
                  active ? 'text-[#0B0C10]' : 'text-zinc-300 hover:text-white'
                }`}
              >
                {active && (
                  <motion.span
                    layoutId={`qlp-pill-${layoutPrefix}-${item.id}`}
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

      {/* Personal 1-10 integer rating strip (champagne gold #E8CF9C) */}
      <div>
        <div className="mb-2 flex items-center justify-between text-[12px] text-zinc-400">
          <span>{lang === 'zh' ? '个人评分' : 'Your Rating'}</span>
          {activeRating && (
            <span className="font-['Outfit',sans-serif] font-semibold text-[#E8CF9C] tabular-nums">
              {activeRating} / 10
            </span>
          )}
        </div>
        <div className="grid grid-cols-10 gap-1">
          {[1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((n) => {
            const active = activeRating === n;
            return (
              <button
                key={n}
                type="button"
                disabled={updateState.isPending}
                onClick={() => handleRatingClick(n)}
                className={`flex h-8 items-center justify-center rounded-md font-['Outfit',sans-serif] text-[13px] font-semibold tabular-nums transition ${
                  active
                    ? 'bg-[#E8CF9C] text-[#0B0C10]'
                    : 'bg-white/[0.04] text-zinc-300 hover:bg-white/[0.11] hover:text-white'
                }`}
              >
                {n}
              </button>
            );
          })}
        </div>
      </div>

      {/* Hairline divider */}
      <div className="h-px bg-white/[0.07]" />

      {/* Collections checklist */}
      <div className="space-y-1">
        <div className="mb-1.5 text-[12px] text-zinc-400">
          {lang === 'zh' ? '所属合集' : 'Collections'}
        </div>
        {listsQuery.isLoading ? (
          <div className="flex items-center justify-center py-3 text-zinc-400">
            <Loader2 className="h-4 w-4 animate-spin" />
          </div>
        ) : collections.length === 0 ? (
          <div className="py-1.5 text-[13px] text-zinc-500">
            {lang === 'zh' ? '尚未创建自定义合集' : 'No collections yet'}
          </div>
        ) : (
          <div className="max-h-44 space-y-0.5 overflow-y-auto pr-0.5">
            {collections.map((col) => {
              const inCol = memberSet.has(col.id);
              return (
                <button
                  key={col.id}
                  type="button"
                  disabled={toggleColMutation.isPending}
                  onClick={() => toggleColMutation.mutate({ colId: col.id, inCol })}
                  className="flex w-full items-center gap-2.5 rounded-lg px-2 py-2 text-left text-[13px] text-zinc-200 transition hover:bg-white/[0.06]"
                >
                  <span
                    className={`flex h-4 w-4 shrink-0 items-center justify-center rounded-[4px] transition ${
                      inCol
                        ? 'bg-white text-[#0B0C10]'
                        : 'bg-white/[0.08] text-transparent'
                    }`}
                  >
                    <Check className="h-3 w-3 stroke-[3]" />
                  </span>
                  <span className="flex-1 truncate">{col.name}</span>
                  <span className="font-['Outfit',sans-serif] text-[12px] text-zinc-500 tabular-nums">
                    {col.itemCount}
                  </span>
                </button>
              );
            })}
          </div>
        )}

        {/* Inline create collection */}
        {creating ? (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              const trimmed = newColName.trim();
              if (trimmed) createColMutation.mutate(trimmed);
            }}
            className="flex items-center gap-2 pt-2"
          >
            <input
              autoFocus
              value={newColName}
              onChange={(e) => setNewColName(e.target.value)}
              placeholder={lang === 'zh' ? '合集名称' : 'Collection name'}
              maxLength={60}
              className="min-w-0 flex-1 rounded-lg bg-[#0B0C10] px-3 py-1.5 text-base text-white placeholder-zinc-500 outline-none md:text-[13px]"
            />
            <button
              type="submit"
              disabled={!newColName.trim() || createColMutation.isPending}
              className="shrink-0 rounded-full bg-white px-3 py-1.5 text-[13px] font-semibold text-[#0B0C10] disabled:opacity-40"
            >
              {lang === 'zh' ? '添加' : 'Add'}
            </button>
          </form>
        ) : (
          <button
            type="button"
            onClick={() => setCreating(true)}
            className="mt-1 flex w-full items-center gap-2 rounded-lg px-2 py-2 text-[13px] text-zinc-300 transition hover:bg-white/[0.06] hover:text-white"
          >
            <Plus className="h-4 w-4" />
            <span>{lang === 'zh' ? '新建合集' : 'New collection'}</span>
          </button>
        )}
      </div>
    </div>
  );
}

export function QuickListPopover({
  item,
  trigger,
  align = 'end',
  side = 'bottom',
  open: controlledOpen,
  onOpenChange,
}: QuickListPopoverProps) {
  const { requireAuth, user } = useApp();
  const isMobile = useIsMobile();
  const location = useLocation();
  const [internalOpen, setInternalOpen] = useState(false);

  const open = controlledOpen ?? internalOpen;
  const setOpen = (next: boolean) => {
    if (onOpenChange) onOpenChange(next);
    else setInternalOpen(next);
  };

  useEffect(() => {
    if (open) setOpen(false);
    // Close sheet/popover on route navigation
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [location.pathname, location.key]);

  const handleOpenChange = (next: boolean) => {
    if (next && !user) {
      requireAuth(() => setOpen(true));
      return;
    }
    setOpen(next);
  };

  if (isMobile) {
    return (
      <>
        <span
          onClick={(e) => {
            e.preventDefault();
            e.stopPropagation();
            handleOpenChange(true);
          }}
          className="inline-flex"
        >
          {trigger}
        </span>
        <Drawer.Root open={open} onOpenChange={handleOpenChange} modal={true}>
          <Drawer.Portal>
            <Drawer.Overlay className="fixed inset-0 z-[90] bg-black/72" />
            <Drawer.Content className="fixed inset-x-0 bottom-0 z-[91] isolate overflow-hidden rounded-t-[28px] bg-[#13151B] px-5 pb-[calc(1.5rem+env(safe-area-inset-bottom))] pt-3 shadow-[0_-18px_52px_rgba(0,0,0,0.86)] outline-none [transform:translateZ(0)]">
              <div className="mx-auto mb-4 h-1 w-10 rounded-full bg-white/20" aria-hidden="true" />
              <Drawer.Title className="sr-only">加入片单</Drawer.Title>
              <QuickListBody item={item} layoutPrefix="m" onClose={() => setOpen(false)} />
            </Drawer.Content>
          </Drawer.Portal>
        </Drawer.Root>
      </>
    );
  }

  return (
    <Popover.Root open={open} onOpenChange={handleOpenChange}>
      <Popover.Trigger
        asChild
        onClick={(e) => {
          e.stopPropagation();
          if (!user) {
            e.preventDefault();
            requireAuth(() => setOpen(true));
          }
        }}
      >
        {trigger}
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content
          align={align}
          side={side}
          sideOffset={8}
          onClick={(e) => e.stopPropagation()}
          className="z-[115] w-[320px] rounded-2xl bg-[#151821] p-4 shadow-[0_24px_64px_rgba(0,0,0,0.86),0_0_0_1px_rgba(255,255,255,0.06)] outline-none"
        >
          <QuickListBody item={item} layoutPrefix="d" onClose={() => setOpen(false)} />
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}
