import { useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { LayoutGroup, motion } from 'motion/react';
import '@fontsource/outfit/300.css';
import '@fontsource/outfit/400.css';
import '@fontsource/outfit/500.css';
import '@fontsource/outfit/600.css';
import { ArrowLeft, Dice5, Pencil, Pin, Search, Trash2, X } from 'lucide-react';
import type { MediaCard, MediaType } from '@cinebox/shared';
import { api, resolveMediaUrl } from '../lib/api';
import { useApp } from '../context/AppContext';
import { CinemaImage } from '../components/CinemaImage';
import { CinemaLoader } from '../components/CinemaLoader';
import { TAB_SPRING } from '../lib/motion';
import { ListsPosterCard } from '../components/lists/ListsPosterCard';
import { CollectionFormModal } from '../components/lists/CollectionFormModal';
import { RandomPickModal } from '../components/lists/RandomPickModal';
import { ConfirmModal } from '../components/ConfirmModal';

export function CollectionDetailPage() {
  const { id } = useParams();
  const collectionId = Number(id);
  const navigate = useNavigate();
  const qc = useQueryClient();
  const { lang, user, userScope, authLoading, openAuthModal, toast } = useApp();

  const [typeFilter, setTypeFilter] = useState<'all' | MediaType>('all');
  const [keyword, setKeyword] = useState('');
  const [editOpen, setEditOpen] = useState(false);
  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false);
  const [pickerState, setPickerState] = useState<{ open: boolean; item: MediaCard | null; loading: boolean }>({
    open: false,
    item: null,
    loading: false,
  });
  const excludeRef = useRef<number[]>([]);

  const colQuery = useQuery({
    queryKey: ['collections', collectionId, userScope],
    queryFn: () => api.getCollectionDetail(collectionId),
    enabled: Boolean(user) && Number.isInteger(collectionId) && collectionId > 0,
  });

  const updateMutation = useMutation({
    mutationFn: (payload: {
      name?: string;
      description?: string | null;
      isPinned?: boolean;
      coverTmdbId?: number | null;
      coverMediaType?: MediaType | null;
    }) => api.updateCollection(collectionId, payload),
    onSuccess: () => {
      setEditOpen(false);
      void qc.invalidateQueries({ queryKey: ['collections', collectionId] });
      void qc.invalidateQueries({ queryKey: ['lists'] });
      toast(lang === 'zh' ? '合集已更新' : 'Collection updated');
    },
    onError: (err) => toast(err instanceof Error ? err.message : '更新失败'),
  });

  const removeItemMutation = useMutation({
    mutationFn: (mediaId: number) => api.removeFromCollection(collectionId, mediaId),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['collections', collectionId] });
      void qc.invalidateQueries({ queryKey: ['lists'] });
      toast(lang === 'zh' ? '已从合集移出' : 'Removed from collection');
    },
    onError: (err) => toast(err instanceof Error ? err.message : '操作失败'),
  });

  const deleteMutation = useMutation({
    mutationFn: () => api.deleteCollection(collectionId),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['lists'] });
      void qc.invalidateQueries({ queryKey: ['profile'] });
      toast(lang === 'zh' ? '合集已删除' : 'Collection deleted');
      navigate('/lists?tab=collections', { replace: true });
    },
    onError: (err) => toast(err instanceof Error ? err.message : '删除失败'),
  });

  const col = colQuery.data;

  const filteredItems = useMemo(() => {
    if (!col) return [];
    const q = keyword.trim().toLowerCase();
    return col.items.filter((item) => {
      if (typeFilter !== 'all' && item.mediaType !== typeFilter) return false;
      if (q) {
        const hay = `${item.titleZh ?? ''} ${item.titleOriginal}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [col, typeFilter, keyword]);

  const rollRandom = async (reset = false) => {
    if (!col) return;
    if (reset) excludeRef.current = [];
    setPickerState((prev) => ({ open: true, item: reset ? null : prev.item, loading: true }));
    try {
      const res = await api.getRandomFromList({
        collectionId: col.id,
        exclude: excludeRef.current,
      });
      if (res.item) excludeRef.current = [...excludeRef.current.slice(-20), res.item.id];
      setPickerState({ open: true, item: res.item, loading: false });
    } catch (err) {
      setPickerState((prev) => ({ ...prev, loading: false }));
      toast(err instanceof Error ? err.message : '抽取失败');
    }
  };

  if (!authLoading && !user) {
    return (
      <div className="flex min-h-[75vh] flex-col items-center justify-center px-6 pt-24 text-center">
        <h1 className="text-[24px] font-bold text-white">
          {lang === 'zh' ? '这份合集收在个人记录里' : 'This Collection Lives in a Personal Log'}
        </h1>
        <p className="mt-2.5 max-w-md text-[14px] leading-relaxed text-zinc-400">
          {lang === 'zh'
            ? '打开自己的记录后即可查看；不想留痕也没关系，片库随时敞开。'
            : 'Open your log to view it, or head back to browse the catalog freely.'}
        </p>
        <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
          <button
            type="button"
            onClick={() => openAuthModal('login')}
            className="rounded-full bg-white px-6 py-2.5 text-[14px] font-semibold text-[#0B0C10] transition hover:bg-zinc-200"
          >
            {lang === 'zh' ? '打开记录' : 'Open Film Log'}
          </button>
          <Link
            to="/catalog"
            className="rounded-full bg-white/[0.08] px-6 py-2.5 text-[14px] font-medium text-zinc-200 transition hover:bg-white/[0.14] hover:text-white"
          >
            {lang === 'zh' ? '去逛片库' : 'Browse Catalog'}
          </Link>
        </div>
      </div>
    );
  }

  if (authLoading || colQuery.isLoading) {
    return <CinemaLoader fullPage />;
  }

  if (!col) {
    return (
      <div className="flex min-h-[70vh] flex-col items-center justify-center px-6 pt-24 text-center">
        <p className="text-[15px] text-zinc-400">
          {lang === 'zh' ? '合集不存在或无访问权限' : 'Collection not found'}
        </p>
        <Link
          to="/lists?tab=collections"
          className="mt-5 rounded-full bg-white/[0.08] px-5 py-2 text-[13px] font-medium text-white hover:bg-white/[0.14]"
        >
          {lang === 'zh' ? '返回我的合集' : 'Back to Collections'}
        </Link>
      </div>
    );
  }

  const coverSourceItem =
    col.items.find((i) => i.tmdbId === col.coverTmdbId && i.mediaType === col.coverMediaType) ??
    col.items.find((i) => Boolean(i.backdropUrl)) ??
    col.items[0] ??
    null;
  const heroUrl = resolveMediaUrl(coverSourceItem?.backdropUrl || coverSourceItem?.posterUrl || null, 1600);

  return (
    <div className="min-h-screen bg-[#0B0C10]">
      {/* Atmospheric full-bleed header */}
      <section className="relative overflow-hidden pb-10 pt-24 md:pt-28">
        {heroUrl && (
          <div className="cinema-scrim-mask pointer-events-none absolute inset-x-0 top-0 bottom-0 overflow-hidden">
            <CinemaImage
              src={heroUrl}
              alt={col.name}
              blurhash={coverSourceItem?.blurhash}
              dominantColor={coverSourceItem?.dominantColor}
              priority
              className="h-full w-full"
              imgClassName="object-cover object-center opacity-42"
            />
          </div>
        )}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0"
          style={{
            background:
              'linear-gradient(to top, #0B0C10 0%, rgba(11,12,16,0.78) 54%, rgba(11,12,16,0.52) 100%)',
          }}
        />

        <div className="relative z-10 mx-auto max-w-[1600px] px-4 md:px-10">
          <Link
            to="/lists?tab=collections"
            className="inline-flex items-center gap-1.5 text-[13px] text-zinc-400 transition hover:text-white"
          >
            <ArrowLeft className="h-4 w-4" />
            {lang === 'zh' ? '返回我的合集' : 'Back to Collections'}
          </Link>

          <div className="mt-5 flex flex-col gap-5 lg:flex-row lg:items-end lg:justify-between">
            <div className="max-w-2xl">
              {col.isPinned && (
                <span className="mb-2 inline-flex items-center gap-1 rounded-full bg-white/[0.08] px-2.5 py-1 text-[12px] font-medium text-[#E8CF9C]">
                  <Pin className="h-3 w-3" />
                  {lang === 'zh' ? '已置顶' : 'Pinned'}
                </span>
              )}
              <h1 className="text-[30px] font-bold tracking-tight text-white md:text-[42px]">
                {col.name}
              </h1>
              {col.description && (
                <p className="mt-2 text-[14px] leading-relaxed text-zinc-300">
                  {col.description}
                </p>
              )}
              <div className="mt-3 flex flex-wrap items-center gap-x-2.5 gap-y-1 font-['Outfit',sans-serif] text-[13px] text-zinc-400 tabular-nums md:text-[14px]">
                <span>{lang === 'zh' ? `${col.stats.totalCount} 部` : `${col.stats.totalCount} titles`}</span>
                <span>·</span>
                <span>{lang === 'zh' ? `${col.stats.movieCount} 电影` : `${col.stats.movieCount} movies`}</span>
                <span>·</span>
                <span>{lang === 'zh' ? `${col.stats.tvCount} 剧集` : `${col.stats.tvCount} shows`}</span>
                {col.stats.watchedCount > 0 && (
                  <>
                    <span>·</span>
                    <span>
                      {lang === 'zh' ? `已看 ${col.stats.watchedCount}` : `${col.stats.watchedCount} watched`}
                    </span>
                  </>
                )}
                {col.stats.avgRating != null && (
                  <>
                    <span>·</span>
                    <span>
                      {lang === 'zh' ? `均分 ${col.stats.avgRating.toFixed(1)}` : `Avg ${col.stats.avgRating.toFixed(1)}`}
                    </span>
                  </>
                )}
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              {col.items.length > 0 && (
                <button
                  type="button"
                  onClick={() => void rollRandom(true)}
                  className="inline-flex items-center gap-2 rounded-full bg-white px-5 py-2 text-[13px] font-semibold text-[#0B0C10] transition hover:bg-zinc-200"
                >
                  <Dice5 className="h-4 w-4" />
                  {lang === 'zh' ? '随机抽一部' : 'Pick One'}
                </button>
              )}
              <button
                type="button"
                onClick={() => updateMutation.mutate({ isPinned: !col.isPinned })}
                className={`inline-flex items-center gap-1.5 rounded-full bg-white/[0.08] px-4 py-2 text-[13px] font-medium transition hover:bg-white/[0.15] ${
                  col.isPinned ? 'text-[#E8CF9C]' : 'text-zinc-200'
                }`}
              >
                <Pin className="h-3.5 w-3.5" />
                {col.isPinned ? (lang === 'zh' ? '取消置顶' : 'Unpin') : lang === 'zh' ? '置顶' : 'Pin'}
              </button>
              <button
                type="button"
                onClick={() => setEditOpen(true)}
                className="inline-flex items-center gap-1.5 rounded-full bg-white/[0.08] px-4 py-2 text-[13px] font-medium text-zinc-200 transition hover:bg-white/[0.15] hover:text-white"
              >
                <Pencil className="h-3.5 w-3.5" />
                {lang === 'zh' ? '编辑' : 'Edit'}
              </button>
              <button
                type="button"
                onClick={() => setConfirmDeleteOpen(true)}
                className="inline-flex h-9 w-9 items-center justify-center rounded-full bg-white/[0.08] text-zinc-300 transition hover:bg-red-500/85 hover:text-white"
                aria-label={lang === 'zh' ? '删除合集' : 'Delete collection'}
              >
                <Trash2 className="h-4 w-4" />
              </button>
            </div>
          </div>
        </div>
      </section>

      {/* Filter bar + Poster Wall */}
      <div className="mx-auto max-w-[1600px] px-4 pb-12 md:px-10">
        {col.items.length > 0 && (
          <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
            <LayoutGroup id={`col-type-${col.id}`}>
              <div className="inline-flex items-center rounded-full bg-white/[0.06] p-1">
                {([
                  { key: 'all', zh: '全部', en: 'All' },
                  { key: 'movie', zh: '电影', en: 'Movie' },
                  { key: 'tv', zh: '剧集', en: 'TV' },
                ] as const).map((opt) => {
                  const active = typeFilter === opt.key;
                  return (
                    <button
                      key={opt.key}
                      type="button"
                      onClick={() => setTypeFilter(opt.key)}
                      className={`relative rounded-full px-3.5 py-1 text-[13px] font-medium transition-colors ${
                        active ? 'text-[#0B0C10]' : 'text-zinc-300 hover:text-white'
                      }`}
                    >
                      {active && (
                        <motion.span
                          layoutId={`col-type-pill-${col.id}`}
                          transition={TAB_SPRING}
                          className="absolute inset-0 rounded-full bg-white"
                        />
                      )}
                      <span className="relative z-10">{lang === 'zh' ? opt.zh : opt.en}</span>
                    </button>
                  );
                })}
              </div>
            </LayoutGroup>

            <div className="relative w-full sm:w-56">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-zinc-500" />
              <input
                type="text"
                value={keyword}
                onChange={(e) => setKeyword(e.target.value)}
                placeholder={lang === 'zh' ? '在合集中筛选...' : 'Filter collection...'}
                className="h-9 w-full rounded-full bg-white/[0.06] pl-8 pr-8 text-base text-white placeholder-zinc-500 outline-none focus:bg-white/[0.1] md:text-[13px]"
              />
              {keyword && (
                <button
                  type="button"
                  onClick={() => setKeyword('')}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-zinc-500 hover:text-white"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
          </div>
        )}

        {filteredItems.length === 0 ? (
          <div className="rounded-3xl bg-[#13151B]/55 px-6 py-20 text-center">
            <p className="text-[15px] text-zinc-300">
              {col.items.length === 0
                ? lang === 'zh'
                  ? '这个合集还没有影片'
                  : 'No titles in this collection yet'
                : lang === 'zh'
                  ? '没有符合筛选条件的作品'
                  : 'No matching titles'}
            </p>
            <p className="mt-1.5 text-[13px] text-zinc-500">
              {lang === 'zh' ? '在任意海报或详情页点击「加入片单」即可收入此合集。' : 'Use + on any poster to add titles here.'}
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-3 gap-3 sm:grid-cols-4 md:gap-4 lg:grid-cols-6">
            {filteredItems.map((item) => (
              <ListsPosterCard
                key={item.id}
                item={item}
                copyFormat={user?.defaultCopyFormat ?? 'original_year'}
                onRemoveFromCollection={(target) => removeItemMutation.mutate(target.id)}
              />
            ))}
          </div>
        )}
      </div>

      <CollectionFormModal
        open={editOpen}
        mode="edit"
        initial={col}
        candidateItems={col.items}
        lang={lang}
        submitting={updateMutation.isPending}
        onClose={() => setEditOpen(false)}
        onSubmit={(payload) => updateMutation.mutate(payload)}
      />

      <RandomPickModal
        open={pickerState.open}
        title={`${col.name} · ${lang === 'zh' ? '随机推荐' : 'Random'}`}
        item={pickerState.item}
        loading={pickerState.loading}
        lang={lang}
        onClose={() => setPickerState((prev) => ({ ...prev, open: false }))}
        onRollAgain={() => void rollRandom(false)}
      />

      <ConfirmModal
        open={confirmDeleteOpen}
        title={lang === 'zh' ? '删除合集' : 'Delete Collection'}
        description={
          lang === 'zh'
            ? `确定删除合集「${col.name}」吗？此操作不会移除影片本身的观影状态。`
            : `Delete collection "${col.name}"? Media watch states will be preserved.`
        }
        confirmLabel={lang === 'zh' ? '删除' : 'Delete'}
        cancelLabel={lang === 'zh' ? '取消' : 'Cancel'}
        danger
        loading={deleteMutation.isPending}
        onClose={() => setConfirmDeleteOpen(false)}
        onConfirm={() => deleteMutation.mutate()}
      />
    </div>
  );
}
