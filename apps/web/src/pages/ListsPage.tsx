import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AnimatePresence, LayoutGroup, motion } from 'motion/react';
import { Dice5, Plus, Trash2, X } from 'lucide-react';
import { GENRE_DEFS, type MediaCard } from '@cinebox/shared';
import { api, resolveMediaUrl } from '../lib/api';
import { getDisplayTitles } from '../lib/clipboard';
import { useApp } from '../context/AppContext';
import { MediaCardPoster } from '../components/MediaCardPoster';
import { CinemaSelect } from '../components/CinemaSelect';
import { CINEMA_EASE, MODAL_SPRING, TAB_SPRING } from '../lib/motion';

type ListsTab = 'watching' | 'watchlist' | 'watched' | 'collections' | 'skipped';
const VALID_TABS: ListsTab[] = ['watching', 'watchlist', 'watched', 'collections', 'skipped'];

export function ListsPage() {
  const { lang, toast, readOnly } = useApp();
  const qc = useQueryClient();
  const [searchParams] = useSearchParams();
  const paramTab = searchParams.get('tab') as ListsTab | null;
  const [tab, setTab] = useState<ListsTab>(
    paramTab && VALID_TABS.includes(paramTab) ? paramTab : 'watchlist'
  );
  const [maxRuntime, setMaxRuntime] = useState<number>(0);
  const [genreFilter, setGenreFilter] = useState('all');
  const [newColName, setNewColName] = useState('');
  const [picked, setPicked] = useState<MediaCard | null>(null);
  const [pickerOpen, setPickerOpen] = useState(false);

  const listsQuery = useQuery({
    queryKey: ['lists'],
    queryFn: api.getLists,
  });

  const createColMutation = useMutation({
    mutationFn: () => api.createCollection(newColName.trim()),
    onSuccess: () => {
      setNewColName('');
      void qc.invalidateQueries({ queryKey: ['lists'] });
      toast(lang === 'zh' ? '已创建合集' : 'Collection created');
    },
  });

  const deleteColMutation = useMutation({
    mutationFn: (id: number) => api.deleteCollection(id),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['lists'] });
      toast(lang === 'zh' ? '已删除合集' : 'Collection deleted');
    },
  });

  const pickTonight = async () => {
    const res = await api.getRandomFromList({
      status: 'watchlist',
      genre: genreFilter === 'all' ? undefined : genreFilter,
      maxRuntime: maxRuntime > 0 ? maxRuntime : undefined,
    });
    setPicked(res.item);
    setPickerOpen(true);
  };

  const data = listsQuery.data;
  const counts = data?.counts ?? { watching: 0, watchlist: 0, watched: 0, skipped: 0, collections: 0 };

  const filterList = (list: MediaCard[]) =>
    list.filter((i) => {
      if (genreFilter !== 'all' && !i.genres.includes(genreFilter)) return false;
      if (maxRuntime > 0 && i.runtimeMinutes && i.runtimeMinutes > maxRuntime) return false;
      return true;
    });

  const activeItems =
    tab === 'watching'
      ? filterList(data?.watching ?? [])
      : tab === 'watchlist'
        ? filterList(data?.watchlist ?? [])
        : tab === 'watched'
          ? filterList(data?.watched ?? [])
          : tab === 'skipped'
            ? filterList(data?.skipped ?? [])
            : [];

  return (
    <div className="mx-auto max-w-[1600px] px-4 pt-20 md:px-10 md:pt-24">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <h1 className="text-2xl font-bold tracking-tight text-white md:text-3xl">
          {lang === 'zh' ? '我的片单' : 'My Lists'}
        </h1>
        <button
          type="button"
          onClick={() => void pickTonight()}
          className="inline-flex items-center gap-2 rounded-full border border-white/25 bg-white/[0.08] px-4 py-2 text-xs font-semibold text-white transition hover:bg-white hover:text-black"
        >
          <Dice5 className="h-4 w-4" />
          {lang === 'zh' ? '今晚帮我挑一部' : 'Pick One Tonight'}
        </button>
      </div>

      {/* Underline tabs */}
      <LayoutGroup id="lists-tabs-group">
      <div className="no-scrollbar mt-5 flex gap-6 overflow-x-auto border-b border-white/[0.08]">
        {([
          { key: 'watching', zh: '在追', en: 'Watching', cnt: counts.watching },
          { key: 'watchlist', zh: '想看', en: 'Watchlist', cnt: counts.watchlist },
          { key: 'watched', zh: '已看', en: 'Watched', cnt: counts.watched },
          { key: 'collections', zh: '我的合集', en: 'Collections', cnt: counts.collections },
          { key: 'skipped', zh: '已跳过', en: 'Skipped', cnt: counts.skipped },
        ] as const).map((t) => (
          <button
            key={t.key}
            type="button"
            onClick={() => setTab(t.key)}
            className={`relative shrink-0 pb-3 text-sm font-medium transition tabular-nums ${
              tab === t.key ? 'text-white' : 'text-zinc-400 hover:text-zinc-200'
            }`}
          >
            {lang === 'zh' ? t.zh : t.en} <span className="ml-1 text-xs text-zinc-500">({t.cnt})</span>
            {tab === t.key && (
              <motion.span
                layoutId="lists-tab-underline"
                transition={TAB_SPRING}
                className="absolute inset-x-0 bottom-0 h-[2px] rounded-full bg-white"
              />
            )}
          </button>
        ))}
      </div>
      </LayoutGroup>

      {/* Secondary filter strip */}
      {tab !== 'collections' && (
        <div className="mt-4 flex flex-wrap items-center gap-2.5">
          <CinemaSelect
            value={genreFilter}
            onValueChange={setGenreFilter}
            ariaLabel={lang === 'zh' ? '类型筛选' : 'Genre filter'}
            options={[
              { value: 'all', label: lang === 'zh' ? '全部类型' : 'All Genres' },
              ...GENRE_DEFS.slice(0, 10).map((g) => ({
                value: g.key,
                label: lang === 'zh' ? g.labelZh : g.labelEn,
              })),
            ]}
          />

          <button
            type="button"
            onClick={() => setMaxRuntime((v) => (v === 120 ? 0 : 120))}
            className={`rounded-full border px-3.5 py-1.5 text-xs transition ${
              maxRuntime === 120
                ? 'border-white/45 bg-white/15 text-white'
                : 'border-white/12 bg-white/[0.04] text-zinc-300 hover:text-white'
            }`}
          >
            {lang === 'zh' ? '时长 ≤ 120 分钟' : 'Under 120m'}
          </button>
        </div>
      )}

      {/* Collections View */}
      {tab === 'collections' ? (
        <div className="mt-6 space-y-8">
          {!readOnly && (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (newColName.trim()) createColMutation.mutate();
              }}
              className="flex max-w-md gap-2"
            >
              <input
                value={newColName}
                onChange={(e) => setNewColName(e.target.value)}
                placeholder={lang === 'zh' ? '新建自定义合集，如：周末连刷' : 'New collection name...'}
                className="flex-1 rounded-full border border-white/15 bg-[#13151B] px-4 py-2 text-xs text-white placeholder-zinc-500 outline-none focus:border-white/35"
              />
              <button
                type="submit"
                disabled={!newColName.trim() || createColMutation.isPending}
                className="inline-flex items-center gap-1 rounded-full bg-white px-4 py-2 text-xs font-semibold text-black disabled:opacity-40"
              >
                <Plus className="h-3.5 w-3.5" />
                {lang === 'zh' ? '创建' : 'Create'}
              </button>
            </form>
          )}

          {data?.collections.map((col) => (
            <section key={col.id} className="rounded-2xl border border-white/[0.08] bg-[#13151B]/60 p-5">
              <div className="mb-4 flex items-center justify-between">
                <div>
                  <h2 className="text-base font-semibold text-white">{col.name}</h2>
                  {col.description && <p className="mt-0.5 text-xs text-zinc-400">{col.description}</p>}
                </div>
                {!readOnly && (
                  <button
                    type="button"
                    onClick={() => deleteColMutation.mutate(col.id)}
                    className="text-zinc-500 hover:text-red-300"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                )}
              </div>
              {col.items.length === 0 ? (
                <div className="text-xs text-zinc-500">
                  {readOnly ? '暂无影片' : '暂无影片，可在影片详情页点击「加入合集」。'}
                </div>
              ) : (
                <div className="grid grid-cols-3 gap-3 md:grid-cols-6 md:gap-4">
                  {col.items.map((item) => (
                    <MediaCardPoster key={item.id} item={item} />
                  ))}
                </div>
              )}
            </section>
          ))}
        </div>
      ) : activeItems.length === 0 ? (
        <div className="mt-14 rounded-2xl border border-white/[0.08] bg-[#13151B] py-16 text-center text-sm text-zinc-400">
          {lang === 'zh' ? '这里暂时空空如也' : 'Nothing here yet'}
        </div>
      ) : (
        <div className="mt-6 grid grid-cols-3 gap-3 md:grid-cols-6 md:gap-4">
          {activeItems.map((item) => (
            <MediaCardPoster
              key={item.id}
              item={item}
              showStatusDot
              footerSlot={
                (item.userState?.personalRating || item.userState?.note || item.userState?.progressText) && (
                  <div className="mt-1.5 hidden px-0.5 md:block">
                    <div className="flex items-center justify-between text-[11px] text-zinc-300 tabular-nums">
                      <span className="truncate font-medium">
                        {getDisplayTitles(item, lang).primary}
                      </span>
                      {item.userState?.personalRating && (
                        <span className="shrink-0 text-amber-300">★ {item.userState.personalRating}</span>
                      )}
                    </div>
                    {item.userState?.progressText && (
                      <div className="mt-0.5 truncate text-[10px] text-sky-300">
                        {item.userState.progressText}
                      </div>
                    )}
                    {item.userState?.note && (
                      <div className="mt-0.5 line-clamp-1 text-[10px] text-zinc-500">
                        {item.userState.note}
                      </div>
                    )}
                  </div>
                )
              }
            />
          ))}
        </div>
      )}

      {/* Random Tonight Picker Modal */}
      <AnimatePresence>
        {pickerOpen && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.2 }}
            className="fixed inset-0 z-[98] flex items-center justify-center bg-black/80 p-4 backdrop-blur-md"
            onClick={() => setPickerOpen(false)}
          >
            <motion.div
              initial={{ opacity: 0, scale: 0.92, y: 18 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.94, y: 10 }}
              transition={MODAL_SPRING}
              className="glass-panel w-full max-w-md rounded-3xl border border-white/15 p-6 text-center shadow-2xl"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="mb-4 flex items-center justify-between">
                <span className="text-sm font-semibold text-white">
                  {lang === 'zh' ? '今晚就看这部？' : 'Tonight’s Pick'}
                </span>
                <button type="button" onClick={() => setPickerOpen(false)} className="text-zinc-400 hover:text-white">
                  <X className="h-4 w-4" />
                </button>
              </div>
              {picked ? (
                <>
                  <div className="mx-auto aspect-[2/3] w-44 overflow-hidden rounded-2xl border border-white/15 shadow-2xl">
                    {picked.posterUrl && (
                      <img src={resolveMediaUrl(picked.posterUrl, 420) ?? ''} alt={picked.titleOriginal} className="h-full w-full object-cover" />
                    )}
                  </div>
                  <h3 className="mt-4 text-lg font-bold text-white">{getDisplayTitles(picked, lang).primary}</h3>
                  <p className="mt-1 line-clamp-2 text-xs text-zinc-400">
                    {picked.taglineZh || picked.overviewZh || picked.titleOriginal}
                  </p>
                  <div className="mt-5 flex justify-center gap-2.5">
                    <button
                      type="button"
                      onClick={() => void pickTonight()}
                      className="rounded-full border border-white/20 bg-white/10 px-4 py-2 text-xs font-medium text-white hover:bg-white/20"
                    >
                      {lang === 'zh' ? '再抽一次' : 'Roll Again'}
                    </button>
                    <Link
                      to={`/media/${picked.id}`}
                      className="rounded-full bg-white px-5 py-2 text-xs font-semibold text-black hover:bg-zinc-200"
                    >
                      {lang === 'zh' ? '查看详情' : 'View Details'}
                    </Link>
                  </div>
                </>
              ) : (
                <p className="py-10 text-xs text-zinc-400">当前「想看」筛选范围内没有可抽取的影片。</p>
              )}
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
