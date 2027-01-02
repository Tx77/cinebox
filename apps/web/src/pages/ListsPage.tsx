import { useMemo, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { LayoutGroup, motion } from 'motion/react';
import '@fontsource/outfit/300.css';
import '@fontsource/outfit/400.css';
import '@fontsource/outfit/500.css';
import '@fontsource/outfit/600.css';
import {
  Bookmark,
  Copy,
  Dice5,
  LayoutGrid,
  List,
  Pencil,
  Play,
  Plus,
  Search,
  X,
} from 'lucide-react';
import {
  formatCopyText,
  GENRE_DEFS,
  getPrimaryScore,
  type CollectionSummary,
  type MediaCard,
  type MediaType,
} from '@cinebox/shared';
import { api, resolveMediaUrl } from '../lib/api';
import { copyTextSafe, getDisplayTitles } from '../lib/clipboard';
import { useApp } from '../context/AppContext';
import { CinemaSelect } from '../components/CinemaSelect';
import { CinemaLoader } from '../components/CinemaLoader';
import { TAB_SPRING } from '../lib/motion';
import { ListsPosterCard } from '../components/lists/ListsPosterCard';
import { CollectionFolioCard } from '../components/lists/CollectionFolioCard';
import { CollectionFormModal } from '../components/lists/CollectionFormModal';
import { EditEntryModal } from '../components/lists/EditEntryModal';
import { RandomPickModal } from '../components/lists/RandomPickModal';
import { ConfirmModal } from '../components/ConfirmModal';

type ListsTab = 'watchlist' | 'watching' | 'watched' | 'collections' | 'skipped';
type SortKey = 'updated' | 'watched_at' | 'personal_rating' | 'rating' | 'year';
type ViewMode = 'grid' | 'diary';

const VALID_TABS: ListsTab[] = ['watchlist', 'watching', 'watched', 'collections', 'skipped'];

function getEntryDateStr(item: MediaCard): string {
  if (item.userState?.watchedAt && /^\d{4}-\d{2}-\d{2}/.test(item.userState.watchedAt)) {
    return item.userState.watchedAt.slice(0, 10);
  }
  if (item.userState?.updatedAt && /^\d{4}-\d{2}-\d{2}/.test(item.userState.updatedAt)) {
    return item.userState.updatedAt.slice(0, 10);
  }
  return '';
}

function groupByYearMonth(items: MediaCard[]): { key: string; label: string; items: MediaCard[] }[] {
  const map = new Map<string, MediaCard[]>();
  for (const item of items) {
    const d = getEntryDateStr(item);
    const key = d ? `${d.slice(0, 4)}-${d.slice(5, 7)}` : 'unknown';
    const arr = map.get(key) ?? [];
    arr.push(item);
    map.set(key, arr);
  }
  return Array.from(map.entries()).map(([key, list]) => ({
    key,
    label: key === 'unknown' ? '更早记录' : `${key.slice(0, 4)} · ${key.slice(5, 7)}`,
    items: list,
  }));
}

export function ListsPage() {
  const { lang, toast, user, userScope, authLoading, openAuthModal, openTrailer } = useApp();
  const qc = useQueryClient();
  const [searchParams, setSearchParams] = useSearchParams();
  const paramTab = searchParams.get('tab') as ListsTab | null;

  const activeTab: ListsTab =
    paramTab && VALID_TABS.includes(paramTab) ? paramTab : 'watchlist';

  const setActiveTab = (next: ListsTab) => {
    const sp = new URLSearchParams(searchParams);
    sp.set('tab', next);
    setSearchParams(sp, { replace: true });
    if (next === 'watched' && sortBy === 'updated') {
      setSortBy('watched_at');
    } else if (next !== 'watched' && sortBy === 'watched_at') {
      setSortBy('updated');
    }
  };

  const [typeFilter, setTypeFilter] = useState<'all' | MediaType>('all');
  const [genreFilter, setGenreFilter] = useState('all');
  const [maxRuntime, setMaxRuntime] = useState<number>(0);
  const [highRatedOnly, setHighRatedOnly] = useState(false);
  const [keyword, setKeyword] = useState('');
  const [sortBy, setSortBy] = useState<SortKey>(activeTab === 'watched' ? 'watched_at' : 'updated');
  const [viewMode, setViewMode] = useState<ViewMode>('grid');

  // Modals
  const [colModal, setColModal] = useState<{ open: boolean; mode: 'create' | 'edit'; target: CollectionSummary | null }>({
    open: false,
    mode: 'create',
    target: null,
  });
  const [editingEntry, setEditingEntry] = useState<MediaCard | null>(null);
  const [pickerState, setPickerState] = useState<{
    open: boolean;
    title: string;
    collectionId?: number;
    item: MediaCard | null;
    loading: boolean;
  }>({ open: false, title: '', item: null, loading: false });
  const [confirmDeleteCol, setConfirmDeleteCol] = useState<CollectionSummary | null>(null);
  const excludeHistoryRef = useRef<number[]>([]);

  // NEVER fire /api/lists when unauthenticated
  const listsQuery = useQuery({
    queryKey: ['lists', userScope],
    queryFn: api.getLists,
    enabled: Boolean(user),
    staleTime: 60_000,
  });

  const createColMutation = useMutation({
    mutationFn: (payload: { name: string; description: string | null; isPinned: boolean }) =>
      api.createCollection(payload.name, payload.description ?? undefined, { isPinned: payload.isPinned }),
    onSuccess: () => {
      setColModal({ open: false, mode: 'create', target: null });
      void qc.invalidateQueries({ queryKey: ['lists'] });
      void qc.invalidateQueries({ queryKey: ['profile'] });
      toast(lang === 'zh' ? '已创建合集' : 'Collection created');
    },
    onError: (err) => toast(err instanceof Error ? err.message : '创建失败'),
  });

  const updateColMutation = useMutation({
    mutationFn: (vars: {
      id: number;
      name?: string;
      description?: string | null;
      isPinned?: boolean;
      coverTmdbId?: number | null;
      coverMediaType?: MediaType | null;
    }) => {
      const { id, ...body } = vars;
      return api.updateCollection(id, body);
    },
    onSuccess: (_data, vars) => {
      setColModal({ open: false, mode: 'create', target: null });
      void qc.invalidateQueries({ queryKey: ['lists'] });
      void qc.invalidateQueries({ queryKey: ['collections', vars.id] });
      toast(lang === 'zh' ? '合集已更新' : 'Collection updated');
    },
    onError: (err) => toast(err instanceof Error ? err.message : '更新失败'),
  });

  const deleteColMutation = useMutation({
    mutationFn: (id: number) => api.deleteCollection(id),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['lists'] });
      void qc.invalidateQueries({ queryKey: ['profile'] });
      toast(lang === 'zh' ? '已删除合集' : 'Collection deleted');
    },
    onError: (err) => toast(err instanceof Error ? err.message : '删除失败'),
  });

  const runRandomPick = async (opts?: { collectionId?: number; title?: string; reset?: boolean }) => {
    if (!user) {
      openAuthModal('login');
      return;
    }
    if (opts?.reset) excludeHistoryRef.current = [];
    const targetColId = opts?.collectionId ?? pickerState.collectionId;
    const modalTitle =
      opts?.title ||
      pickerState.title ||
      (lang === 'zh' ? '今晚就看这部？' : "Tonight's Pick");

    setPickerState((prev) => ({
      open: true,
      title: modalTitle,
      collectionId: targetColId,
      item: opts?.reset ? null : prev.item,
      loading: true,
    }));

    try {
      const res = await api.getRandomFromList({
        status: targetColId ? undefined : 'watchlist',
        collectionId: targetColId,
        genre: !targetColId && genreFilter !== 'all' ? genreFilter : undefined,
        maxRuntime: !targetColId && maxRuntime > 0 ? maxRuntime : undefined,
        exclude: excludeHistoryRef.current,
      });
      if (res.item) {
        excludeHistoryRef.current = [...excludeHistoryRef.current.slice(-20), res.item.id];
      }
      setPickerState((prev) => ({ ...prev, item: res.item, loading: false }));
    } catch (err) {
      setPickerState((prev) => ({ ...prev, loading: false }));
      toast(err instanceof Error ? err.message : '抽取失败');
    }
  };

  const data = listsQuery.data;
  const counts = data?.counts ?? { watching: 0, watchlist: 0, watched: 0, skipped: 0, collections: 0 };
  const copyFormat = user?.defaultCopyFormat ?? 'original_year';

  const rawItems = useMemo(() => {
    if (!data) return [];
    if (activeTab === 'watchlist') return data.watchlist;
    if (activeTab === 'watching') return data.watching;
    if (activeTab === 'watched') return data.watched;
    if (activeTab === 'skipped') return data.skipped;
    return [];
  }, [data, activeTab]);

  const filteredItems = useMemo(() => {
    const q = keyword.trim().toLowerCase();
    const list = rawItems.filter((item) => {
      if (typeFilter !== 'all' && item.mediaType !== typeFilter) return false;
      if (genreFilter !== 'all' && !item.genres.includes(genreFilter)) return false;
      if (maxRuntime > 0 && (!item.runtimeMinutes || item.runtimeMinutes > maxRuntime)) return false;
      if (highRatedOnly) {
        const score = getPrimaryScore(item)?.raw ?? 0;
        const pScore = item.userState?.personalRating ?? 0;
        if (score < 8 && pScore < 8) return false;
      }
      if (q) {
        const hay = `${item.titleZh ?? ''} ${item.titleOriginal} ${item.userState?.note ?? ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    const sorted = [...list];
    sorted.sort((a, b) => {
      if (sortBy === 'watched_at') {
        const da = getEntryDateStr(a);
        const db = getEntryDateStr(b);
        if (db !== da) return db.localeCompare(da);
      } else if (sortBy === 'personal_rating') {
        const pa = a.userState?.personalRating ?? 0;
        const pb = b.userState?.personalRating ?? 0;
        if (pb !== pa) return pb - pa;
      } else if (sortBy === 'rating') {
        const ra = getPrimaryScore(a)?.raw ?? 0;
        const rb = getPrimaryScore(b)?.raw ?? 0;
        if (rb !== ra) return rb - ra;
      } else if (sortBy === 'year') {
        const ya = a.releaseYear ?? 0;
        const yb = b.releaseYear ?? 0;
        if (yb !== ya) return yb - ya;
      }
      return (b.userState?.updatedAt || '').localeCompare(a.userState?.updatedAt || '');
    });
    return sorted;
  }, [rawItems, typeFilter, genreFilter, maxRuntime, highRatedOnly, keyword, sortBy]);

  const diaryGroups = useMemo(() => groupByYearMonth(filteredItems), [filteredItems]);

  const editingColCandidates = useMemo(() => {
    if (!colModal.target || !data) return [];
    const hit = data.collections.find((c) => c.id === colModal.target!.id);
    return hit?.items ?? [];
  }, [colModal.target, data]);

  // Guest elegant empty state — zero API requests to /api/lists
  if (!authLoading && !user) {
    return (
      <div className="relative flex min-h-[78vh] items-center justify-center overflow-hidden px-5 pt-24">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0"
          style={{
            background:
              'radial-gradient(56% 42% at 50% 34%, rgba(232,207,156,0.08) 0%, rgba(255,255,255,0.02) 40%, rgba(11,12,16,0) 75%)',
          }}
        />
        <div className="relative z-10 max-w-md text-center">
          <div className="mx-auto mb-6 flex h-14 w-14 items-center justify-center rounded-2xl bg-white/[0.06] text-[#E8CF9C]">
            <Bookmark className="h-6 w-6" strokeWidth={1.6} />
          </div>
          <h1 className="text-[28px] font-bold tracking-tight text-white md:text-[32px]">
            {lang === 'zh' ? '一处安放片单与观后感' : 'A Quiet Shelf for Your Films'}
          </h1>
          <p className="mt-3 text-[14px] leading-relaxed text-zinc-400">
            {lang === 'zh'
              ? '不留名也能逛遍片库、翻看颁奖季档案；只是哪天想把心仪的片子、评分和合集存下来，随时可以在这里打开一份自己的记录。'
              : "Feel free to browse the catalog and awards archive without signing in. Whenever you'd like to keep ratings, watchlists, and collections, open a log here."}
          </p>
          <div className="mt-7 flex flex-wrap items-center justify-center gap-3">
            <button
              type="button"
              onClick={() => openAuthModal('login')}
              className="rounded-full bg-white px-7 py-2.5 text-[14px] font-semibold text-[#0B0C10] transition hover:bg-zinc-200"
            >
              {lang === 'zh' ? '打开记录' : 'Open Film Log'}
            </button>
            <Link
              to="/catalog"
              className="rounded-full bg-white/[0.08] px-6 py-2.5 text-[14px] font-medium text-zinc-200 transition hover:bg-white/[0.14] hover:text-white"
            >
              {lang === 'zh' ? '继续逛片库' : 'Keep Browsing'}
            </Link>
          </div>
        </div>
      </div>
    );
  }

  if (authLoading || (listsQuery.isLoading && !data)) {
    return <CinemaLoader fullPage />;
  }

  const handleDeleteCollection = (col: CollectionSummary) => {
    setConfirmDeleteCol(col);
  };

  const statSegments: string[] = [];
  if (lang === 'zh') {
    statSegments.push(`${counts.watchlist} 想看`);
    if (counts.watching > 0) statSegments.push(`${counts.watching} 在追`);
    statSegments.push(`${counts.watched} 已看`);
    statSegments.push(`${counts.collections} 合集`);
  } else {
    statSegments.push(`${counts.watchlist} Watchlist`);
    if (counts.watching > 0) statSegments.push(`${counts.watching} Watching`);
    statSegments.push(`${counts.watched} Watched`);
    statSegments.push(`${counts.collections} Collections`);
  }

  const tabs: { key: ListsTab; zh: string; en: string; cnt: number }[] = [
    { key: 'watchlist', zh: '想看', en: 'Watchlist', cnt: counts.watchlist },
    { key: 'watching', zh: '在追', en: 'Watching', cnt: counts.watching },
    { key: 'watched', zh: '已看', en: 'Watched', cnt: counts.watched },
    { key: 'collections', zh: '我的合集', en: 'Collections', cnt: counts.collections },
    { key: 'skipped', zh: '已跳过', en: 'Skipped', cnt: counts.skipped },
  ];

  const hasActiveFilter =
    typeFilter !== 'all' || genreFilter !== 'all' || maxRuntime > 0 || highRatedOnly || Boolean(keyword.trim());

  return (
    <div className="mx-auto max-w-[1600px] px-4 pt-20 pb-10 md:px-10 md:pt-24">
      {/* Header matching specs 01~03 */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-[28px] font-bold tracking-tight text-white md:text-[36px]">
            {lang === 'zh' ? '我的片单' : 'My Lists'}
          </h1>
          <p className="mt-1.5 font-['Outfit',sans-serif] text-[13px] tracking-[0.02em] text-zinc-400 tabular-nums md:text-[14px]">
            {statSegments.join(' · ')}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={() =>
              void runRandomPick({
                title: lang === 'zh' ? '今晚就看这部？' : "Tonight's Pick",
                reset: true,
              })
            }
            className="inline-flex items-center gap-2 rounded-full bg-white px-5 py-2 text-[13px] font-semibold text-[#0B0C10] transition hover:bg-zinc-200"
          >
            <Dice5 className="h-4 w-4" />
            {lang === 'zh' ? '今晚挑一部' : 'Pick Tonight'}
          </button>
          <button
            type="button"
            onClick={() => setColModal({ open: true, mode: 'create', target: null })}
            className="inline-flex items-center gap-1.5 rounded-full bg-white/[0.08] px-4 py-2 text-[13px] font-medium text-white transition hover:bg-white/[0.15]"
          >
            <Plus className="h-4 w-4" />
            {lang === 'zh' ? '新建合集' : 'New Collection'}
          </button>
        </div>
      </div>

      {/* 5 Underline Sub-Tabs with TAB_SPRING */}
      <LayoutGroup id="lists-tabs-group">
        <div
          role="tablist"
          aria-label={lang === 'zh' ? '片单分类' : 'List sections'}
          className="no-scrollbar mt-6 flex gap-6 overflow-x-auto border-b border-white/[0.07]"
        >
          {tabs.map((t) => {
            const active = activeTab === t.key;
            return (
              <button
                key={t.key}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setActiveTab(t.key)}
                className={`relative shrink-0 pb-3.5 text-[14px] font-medium transition tabular-nums ${
                  active ? 'text-white' : 'text-zinc-400 hover:text-zinc-200'
                }`}
              >
                <span className="relative z-10 inline-flex items-baseline gap-1.5">
                  <span>{lang === 'zh' ? t.zh : t.en}</span>
                  <span className="font-['Outfit',sans-serif] text-[12px] text-zinc-500">
                    {t.cnt}
                  </span>
                </span>
                {active && (
                  <motion.span
                    layoutId="lists-tab-underline"
                    transition={TAB_SPRING}
                    className="absolute inset-x-0 bottom-0 h-[2px] rounded-full bg-white"
                  />
                )}
              </button>
            );
          })}
        </div>
      </LayoutGroup>

      {/* Unified Borderless Filter Toolbar (non-collections tabs) */}
      {activeTab !== 'collections' && (
        <div className="mt-5 flex flex-col gap-3 xl:flex-row xl:items-center xl:justify-between">
          <div className="flex flex-wrap items-center gap-2.5">
            {/* Type segmented capsule with layoutId spring */}
            <LayoutGroup id="lists-type-group">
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
                          layoutId="lists-type-pill"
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

            <CinemaSelect
              value={genreFilter}
              onValueChange={setGenreFilter}
              ariaLabel={lang === 'zh' ? '类型筛选' : 'Genre filter'}
              className="border-0 ring-0"
              options={[
                { value: 'all', label: lang === 'zh' ? '全部类型' : 'All Genres' },
                ...GENRE_DEFS.map((g) => ({
                  value: g.key,
                  label: lang === 'zh' ? g.labelZh : g.labelEn,
                })),
              ]}
            />

            <button
              type="button"
              onClick={() => setMaxRuntime((v) => (v === 120 ? 0 : 120))}
              className={`rounded-full px-3.5 py-1.5 text-[13px] font-medium transition ${
                maxRuntime === 120
                  ? 'bg-white text-[#0B0C10]'
                  : 'bg-white/[0.06] text-zinc-300 hover:bg-white/[0.11] hover:text-white'
              }`}
            >
              {lang === 'zh' ? '时长 ≤ 120m' : '≤ 120m'}
            </button>

            <button
              type="button"
              onClick={() => setHighRatedOnly((v) => !v)}
              className={`rounded-full px-3.5 py-1.5 font-['Outfit',sans-serif] text-[13px] font-medium tabular-nums transition ${
                highRatedOnly
                  ? 'bg-white text-[#0B0C10]'
                  : 'bg-white/[0.06] text-zinc-300 hover:bg-white/[0.11] hover:text-white'
              }`}
            >
              8.0+
            </button>

            {hasActiveFilter && (
              <button
                type="button"
                onClick={() => {
                  setTypeFilter('all');
                  setGenreFilter('all');
                  setMaxRuntime(0);
                  setHighRatedOnly(false);
                  setKeyword('');
                }}
                className="text-[13px] text-zinc-400 transition hover:text-white"
              >
                {lang === 'zh' ? '重置' : 'Reset'}
              </button>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            {/* Instant client-side keyword filter */}
            <div className="relative flex-1 sm:w-52 sm:flex-none">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-zinc-500" />
              <input
                type="text"
                value={keyword}
                onChange={(e) => setKeyword(e.target.value)}
                placeholder={lang === 'zh' ? '在片单中筛选...' : 'Filter list...'}
                className="h-9 w-full rounded-full bg-white/[0.06] pl-8 pr-8 text-base text-white placeholder-zinc-500 outline-none transition focus:bg-white/[0.1] md:text-[13px]"
              />
              {keyword && (
                <button
                  type="button"
                  aria-label="Clear filter"
                  onClick={() => setKeyword('')}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-zinc-500 hover:text-white"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>

            <CinemaSelect
              value={sortBy}
              onValueChange={(v) => setSortBy(v as SortKey)}
              ariaLabel={lang === 'zh' ? '排序方式' : 'Sort'}
              className="border-0 ring-0"
              options={[
                { value: 'updated', label: lang === 'zh' ? '最近更新' : 'Recently Updated' },
                { value: 'watched_at', label: lang === 'zh' ? '观影日期' : 'Watched Date' },
                { value: 'personal_rating', label: lang === 'zh' ? '个人评分' : 'Your Rating' },
                { value: 'rating', label: lang === 'zh' ? '片库评分' : 'Library Rating' },
                { value: 'year', label: lang === 'zh' ? '上映年份' : 'Release Year' },
              ]}
            />

            {/* Grid / Diary View Switcher */}
            <LayoutGroup id="lists-view-group">
              <div className="inline-flex items-center rounded-full bg-white/[0.06] p-1">
                <button
                  type="button"
                  onClick={() => setViewMode('grid')}
                  title={lang === 'zh' ? '海报墙' : 'Poster Grid'}
                  aria-label={lang === 'zh' ? '海报墙视图' : 'Poster Grid view'}
                  className={`relative flex h-7 w-8 items-center justify-center rounded-full transition-colors ${
                    viewMode === 'grid' ? 'text-[#0B0C10]' : 'text-zinc-400 hover:text-white'
                  }`}
                >
                  {viewMode === 'grid' && (
                    <motion.span
                      layoutId="lists-view-pill"
                      transition={TAB_SPRING}
                      className="absolute inset-0 rounded-full bg-white"
                    />
                  )}
                  <LayoutGrid className="relative z-10 h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => setViewMode('diary')}
                  title={lang === 'zh' ? '观影日志' : 'Diary Log'}
                  aria-label={lang === 'zh' ? '观影日志视图' : 'Diary Log view'}
                  className={`relative flex h-7 w-8 items-center justify-center rounded-full transition-colors ${
                    viewMode === 'diary' ? 'text-[#0B0C10]' : 'text-zinc-400 hover:text-white'
                  }`}
                >
                  {viewMode === 'diary' && (
                    <motion.span
                      layoutId="lists-view-pill"
                      transition={TAB_SPRING}
                      className="absolute inset-0 rounded-full bg-white"
                    />
                  )}
                  <List className="relative z-10 h-3.5 w-3.5" />
                </button>
              </div>
            </LayoutGroup>
          </div>
        </div>
      )}

      {/* Collections Tab (3-column Folio cards) */}
      {activeTab === 'collections' ? (
        <div className="mt-7">
          {!data || data.collections.length === 0 ? (
            <div className="flex flex-col items-center justify-center rounded-3xl bg-[#13151B]/60 px-6 py-20 text-center">
              <p className="text-[15px] text-zinc-300">
                {lang === 'zh' ? '还没有自定义合集' : 'No custom collections yet'}
              </p>
              <p className="mt-1.5 text-[13px] text-zinc-500">
                {lang === 'zh'
                  ? '按导演、氛围或观影主题整理属于你的私藏片单。'
                  : 'Curate private collections by director, mood, or theme.'}
              </p>
              <button
                type="button"
                onClick={() => setColModal({ open: true, mode: 'create', target: null })}
                className="mt-6 inline-flex items-center gap-1.5 rounded-full bg-white px-5 py-2.5 text-[13px] font-semibold text-[#0B0C10] transition hover:bg-zinc-200"
              >
                <Plus className="h-4 w-4" />
                {lang === 'zh' ? '新建首个合集' : 'Create First Collection'}
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3">
              {data.collections.map((col) => (
                <CollectionFolioCard
                  key={col.id}
                  collection={col}
                  lang={lang}
                  onEdit={(target) => setColModal({ open: true, mode: 'edit', target })}
                  onTogglePin={(target) =>
                    updateColMutation.mutate({ id: target.id, isPinned: !target.isPinned })
                  }
                  onRandomPick={(target) =>
                    void runRandomPick({
                      collectionId: target.id,
                      title: `${target.name} · ${lang === 'zh' ? '随机推荐' : 'Random'}`,
                      reset: true,
                    })
                  }
                  onDelete={handleDeleteCollection}
                />
              ))}
            </div>
          )}
        </div>
      ) : filteredItems.length === 0 ? (
        <div className="mt-10 flex flex-col items-center justify-center rounded-3xl bg-[#13151B]/55 px-6 py-20 text-center">
          <p className="text-[15px] text-zinc-300">
            {hasActiveFilter
              ? lang === 'zh'
                ? '没有符合当前筛选条件的作品'
                : 'No titles match the current filters'
              : lang === 'zh'
                ? '这一栏暂时空空如也'
                : 'Nothing here yet'}
          </p>
          <p className="mt-1.5 text-[13px] text-zinc-500">
            {lang === 'zh'
              ? '浏览片库或专题时，点击海报上的 + 即可快速归档。'
              : 'Tap + on any poster to add films to your list.'}
          </p>
        </div>
      ) : viewMode === 'grid' ? (
        /* Poster Wall (PC 6 cols / H5 3 cols, borderless 2:3) */
        <div className="mt-7 grid grid-cols-3 gap-3 sm:grid-cols-4 md:gap-4 lg:grid-cols-6">
          {filteredItems.map((item) => (
            <ListsPosterCard
              key={item.id}
              item={item}
              copyFormat={copyFormat}
              onEditEntry={(target) => setEditingEntry(target)}
            />
          ))}
        </div>
      ) : (
        /* Diary Log View (grouped by YYYY · MM, 1px hairline separators only) */
        <div className="mt-7 space-y-9">
          {diaryGroups.map((group) => (
            <section key={group.key}>
              <div className="flex items-baseline justify-between border-b border-white/[0.08] pb-2.5">
                <h2 className="font-['Outfit',sans-serif] text-[20px] font-light tracking-[0.06em] text-white tabular-nums md:text-[24px]">
                  {group.label}
                </h2>
                <span className="font-['Outfit',sans-serif] text-[13px] text-zinc-500 tabular-nums">
                  {lang === 'zh' ? `${group.items.length} 部` : `${group.items.length}`}
                </span>
              </div>

              <div>
                {group.items.map((item) => {
                  const titles = getDisplayTitles(item, lang);
                  const dStr = getEntryDateStr(item);
                  const mmdd = dStr ? `${dStr.slice(5, 7)}.${dStr.slice(8, 10)}` : '--.--';
                  const poster = resolveMediaUrl(item.posterUrl || item.backdropUrl, 320);
                  const pRating = item.userState?.personalRating ?? null;
                  const note = item.userState?.note?.trim() || '';

                  return (
                    <div
                      key={item.id}
                      className="group flex items-center gap-3 border-b border-white/[0.06] py-3.5 transition-colors hover:bg-white/[0.02] md:gap-5"
                    >
                      <span className="w-12 shrink-0 font-['Outfit',sans-serif] text-[13px] text-zinc-400 tabular-nums md:w-14 md:text-[14px]">
                        {mmdd}
                      </span>

                      <Link
                        to={`/media/${item.id}`}
                        className="relative aspect-[2/3] w-11 shrink-0 overflow-hidden rounded-md bg-[#13151B] md:w-12"
                      >
                        {poster && (
                          <img
                            src={poster}
                            alt={titles.primary}
                            loading="lazy"
                            className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.04]"
                          />
                        )}
                      </Link>

                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-0.5">
                          <Link
                            to={`/media/${item.id}`}
                            className="truncate text-[15px] font-medium text-white transition hover:text-[#E8CF9C]"
                          >
                            {titles.primary}
                          </Link>
                          {titles.secondary && (
                            <span className="hidden truncate font-['Outfit',sans-serif] text-[13px] text-zinc-500 sm:inline">
                              {titles.secondary}
                            </span>
                          )}
                          {item.releaseYear && (
                            <span className="font-['Outfit',sans-serif] text-[12px] text-zinc-500 tabular-nums">
                              {item.releaseYear}
                            </span>
                          )}
                        </div>
                        {note && (
                          <p className="mt-1 line-clamp-1 text-[13px] text-zinc-300/85">
                            {note}
                          </p>
                        )}
                      </div>

                      {pRating != null && (
                        <span className="shrink-0 font-['Outfit',sans-serif] text-[14px] font-semibold text-[#E8CF9C] tabular-nums md:min-w-[44px] md:text-right">
                          ★ {pRating}
                        </span>
                      )}

                      <div className="flex shrink-0 items-center gap-1">
                        {item.primaryTrailerKey && (
                          <button
                            type="button"
                            title={lang === 'zh' ? '播放预告' : 'Trailer'}
                            onClick={() => openTrailer(item)}
                            className="hidden h-8 w-8 items-center justify-center rounded-full text-zinc-400 transition hover:bg-white/[0.08] hover:text-white sm:flex"
                          >
                            <Play className="ml-0.5 h-3.5 w-3.5 fill-current" />
                          </button>
                        )}
                        <button
                          type="button"
                          title={lang === 'zh' ? '复制搜索词' : 'Copy'}
                          onClick={async () => {
                            const txt = formatCopyText(item, copyFormat);
                            const ok = await copyTextSafe(txt);
                            toast(ok ? `已复制：${txt}` : '复制失败');
                          }}
                          className="hidden h-8 w-8 items-center justify-center rounded-full text-zinc-400 transition hover:bg-white/[0.08] hover:text-white sm:flex"
                        >
                          <Copy className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          title={lang === 'zh' ? '编辑评分、短评与日期' : 'Edit entry'}
                          onClick={() => setEditingEntry(item)}
                          className="flex h-8 w-8 items-center justify-center rounded-full text-zinc-400 transition hover:bg-white/[0.08] hover:text-white"
                        >
                          <Pencil className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>
          ))}
        </div>
      )}

      {/* Collection Create / Edit Modal */}
      <CollectionFormModal
        open={colModal.open}
        mode={colModal.mode}
        initial={colModal.target}
        candidateItems={editingColCandidates}
        lang={lang}
        submitting={createColMutation.isPending || updateColMutation.isPending}
        onClose={() => setColModal({ open: false, mode: 'create', target: null })}
        onSubmit={(payload) => {
          if (colModal.mode === 'edit' && colModal.target) {
            updateColMutation.mutate({ id: colModal.target.id, ...payload });
          } else {
            createColMutation.mutate({
              name: payload.name,
              description: payload.description,
              isPinned: payload.isPinned,
            });
          }
        }}
      />

      {/* Diary Entry Edit Modal / Mobile Drawer */}
      <EditEntryModal
        item={editingEntry}
        lang={lang}
        onClose={() => setEditingEntry(null)}
      />

      {/* Random Pick Modal */}
      <RandomPickModal
        open={pickerState.open}
        title={pickerState.title}
        item={pickerState.item}
        loading={pickerState.loading}
        lang={lang}
        onClose={() => setPickerState((prev) => ({ ...prev, open: false }))}
        onRollAgain={() => void runRandomPick({ reset: false })}
      />

      {/* Delete Collection Confirm Modal */}
      <ConfirmModal
        open={Boolean(confirmDeleteCol)}
        title={lang === 'zh' ? '删除合集' : 'Delete Collection'}
        description={
          confirmDeleteCol
            ? lang === 'zh'
              ? `确定删除合集「${confirmDeleteCol.name}」吗？此操作不会移除影片本身的观影状态。`
              : `Delete collection "${confirmDeleteCol.name}"? Media watch states will be preserved.`
            : undefined
        }
        confirmLabel={lang === 'zh' ? '删除' : 'Delete'}
        cancelLabel={lang === 'zh' ? '取消' : 'Cancel'}
        danger
        loading={deleteColMutation.isPending}
        onClose={() => setConfirmDeleteCol(null)}
        onConfirm={() => {
          if (!confirmDeleteCol) return;
          deleteColMutation.mutate(confirmDeleteCol.id, {
            onSuccess: () => setConfirmDeleteCol(null),
          });
        }}
      />
    </div>
  );
}
