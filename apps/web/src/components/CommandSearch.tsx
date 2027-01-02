import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AnimatePresence, motion } from 'motion/react';
import { ArrowRight, Globe, Loader2, Plus, Search, User, X } from 'lucide-react';
import { getPrimaryScore, type TmdbSearchResult } from '@cinebox/shared';
import { api, resolveMediaUrl } from '../lib/api';
import { getDisplayTitles } from '../lib/clipboard';
import { useApp } from '../context/AppContext';
import { MODAL_SPRING } from '../lib/motion';
import { CinemaImage } from './CinemaImage';

export function CommandSearch() {
  const { searchOpen, setSearchOpen, lang, toast, canManageCatalog, userScope } = useApp();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [query, setQuery] = useState('');
  const [onlineMode, setOnlineMode] = useState(false);

  useEffect(() => {
    if (searchOpen) {
      setOnlineMode(false);
      window.setTimeout(() => inputRef.current?.focus(), 30);
    }
  }, [searchOpen]);

  const trimmed = query.trim();

  const localQuery = useQuery({
    queryKey: ['search', userScope, trimmed],
    queryFn: () => api.searchLocal(trimmed),
    enabled: searchOpen && trimmed.length > 0,
  });

  const tmdbQuery = useQuery({
    queryKey: ['tmdb-search', trimmed],
    queryFn: () => api.searchTmdb(trimmed),
    enabled: canManageCatalog && searchOpen && onlineMode && trimmed.length > 0,
  });

  const importMutation = useMutation({
    mutationFn: (r: TmdbSearchResult) => api.importTmdb(r.tmdbId, r.mediaType, 'watchlist'),
    onSuccess: (res) => {
      void qc.invalidateQueries({ queryKey: ['home'] });
      void qc.invalidateQueries({ queryKey: ['catalog'] });
      void qc.invalidateQueries({ queryKey: ['lists'] });
      toast(lang === 'zh' ? '已入库并加入想看' : 'Imported & added to watchlist');
      setSearchOpen(false);
      navigate(`/media/${res.mediaId}`);
    },
    onError: (err) => {
      toast(err instanceof Error ? err.message : '入库失败');
    },
  });

  const media = localQuery.data?.media ?? [];
  const people = localQuery.data?.people ?? [];

  return (
    <AnimatePresence>
      {searchOpen && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.18 }}
          className="fixed inset-0 z-[95] flex items-start justify-center bg-black/70 px-4 pt-[12vh] backdrop-blur-sm"
          onClick={() => setSearchOpen(false)}
        >
          <motion.div
            initial={{ opacity: 0, scale: 0.96, y: -14 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.97, y: -10 }}
            transition={MODAL_SPRING}
            className="glass-panel w-full max-w-2xl overflow-hidden rounded-2xl border border-white/15 shadow-[0_32px_90px_rgba(0,0,0,0.8)]"
            onClick={(e) => e.stopPropagation()}
          >
        <div className="flex items-center gap-3 border-b border-white/[0.08] px-4 py-3.5">
          <Search className="h-5 w-5 shrink-0 text-zinc-400" />
          <input
            ref={inputRef}
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setOnlineMode(false);
            }}
            placeholder={
              !canManageCatalog
                ? lang === 'zh' ? '搜片名或影人...' : 'Search titles or people...'
                : lang === 'zh'
                  ? '搜片名、影人，或粘贴 TMDB 链接 / IMDb ID (tt...)'
                  : 'Search titles, people, or paste TMDB URL / IMDb ID...'
            }
            className="w-full bg-transparent text-[15px] text-white placeholder-zinc-500 outline-none"
          />
          {query && (
            <button
              type="button"
              onClick={() => {
                setQuery('');
                setOnlineMode(false);
              }}
              className="rounded-full p-1 text-zinc-500 hover:bg-white/10 hover:text-white"
            >
              <X className="h-4 w-4" />
            </button>
          )}
          <kbd className="hidden rounded-md border border-white/15 bg-white/5 px-1.5 py-0.5 text-[10px] text-zinc-400 sm:inline-block">
            ESC
          </kbd>
        </div>

        <div className="max-h-[60vh] overflow-y-auto p-2">
          {!trimmed ? (
            <div className="px-4 py-10 text-center text-sm text-zinc-500">
              {!canManageCatalog
                ? lang === 'zh'
                  ? '输入关键词毫秒级搜索片库中的影片与影人。'
                  : 'Search titles and people in the library.'
                : lang === 'zh'
                  ? '输入关键词毫秒级搜索本地片库，也支持一键向 TMDB 联网入库。'
                  : 'Search your local library instantly, or query TMDB online to import.'}
            </div>
          ) : (
            <>
              {localQuery.isFetching && (
                <div className="flex items-center justify-center py-6 text-zinc-400">
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                  <span className="text-xs">{lang === 'zh' ? '搜索中...' : 'Searching...'}</span>
                </div>
              )}

              {media.length > 0 && (
                <div className="mb-2">
                  <div className="px-3 py-1.5 text-[11px] font-medium uppercase tracking-wider text-zinc-500">
                    {lang === 'zh' ? '本地片库' : 'Library'}
                  </div>
                  {media.map((m) => {
                    const { primary, secondary } = getDisplayTitles(m, lang);
                    const score = getPrimaryScore(m);
                    return (
                      <button
                        key={m.id}
                        type="button"
                        onClick={() => {
                          setSearchOpen(false);
                          navigate(`/media/${m.id}`);
                        }}
                        className="flex w-full items-center gap-3 rounded-xl px-3 py-2 text-left transition hover:bg-white/[0.08]"
                      >
                        <div className="h-14 w-9 shrink-0 overflow-hidden rounded-md bg-zinc-800">
                          {m.posterUrl && (
                            <CinemaImage
                              src={resolveMediaUrl(m.posterUrl, 320)}
                              alt={primary}
                              blurhash={m.blurhash}
                              dominantColor={m.dominantColor}
                              className="h-full w-full"
                              imgClassName="object-cover"
                            />
                          )}
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-2">
                            <span className="truncate text-sm font-medium text-white">{primary}</span>
                            {m.userState?.status && (
                              <span className="shrink-0 rounded-full border border-white/15 bg-white/5 px-2 py-0.5 text-[10px] text-zinc-300">
                                {m.userState.status === 'watched'
                                  ? '已看'
                                  : m.userState.status === 'watchlist'
                                    ? '想看'
                                    : m.userState.status === 'watching'
                                      ? '在追'
                                      : '跳过'}
                              </span>
                            )}
                          </div>
                          <div className="mt-0.5 truncate text-xs text-zinc-400 tabular-nums">
                            {secondary ? `${secondary} · ` : ''}
                            {m.releaseYear ?? ''} · {m.mediaType === 'tv' ? '剧集' : '电影'}
                            {score ? ` · ${score.label} ${score.value}` : ''}
                          </div>
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}

              {people.length > 0 && (
                <div className="mb-2">
                  <div className="px-3 py-1.5 text-[11px] font-medium uppercase tracking-wider text-zinc-500">
                    {lang === 'zh' ? '本地影人' : 'People'}
                  </div>
                  {people.map((p) => (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => {
                        setSearchOpen(false);
                        navigate(`/people/${p.id}`);
                      }}
                      className="flex w-full items-center gap-3 rounded-xl px-3 py-2 text-left transition hover:bg-white/[0.08]"
                    >
                      <div className="flex h-10 w-10 shrink-0 items-center justify-center overflow-hidden rounded-full bg-zinc-800">
                        {p.profileUrl ? (
                          <CinemaImage
                            src={resolveMediaUrl(p.profileUrl)}
                            alt={p.nameZh || p.nameOriginal}
                            className="h-full w-full"
                            imgClassName="object-cover object-top"
                          />
                        ) : (
                          <User className="h-4 w-4 text-zinc-500" />
                        )}
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="truncate text-sm font-medium text-white">{p.nameZh || p.nameOriginal}</div>
                        <div className="truncate text-xs text-zinc-400">
                          {p.nameOriginal} · {p.worksCount} {lang === 'zh' ? '部作品' : 'works'}
                        </div>
                      </div>
                    </button>
                  ))}
                </div>
              )}

              {!localQuery.isFetching && media.length === 0 && people.length === 0 && !onlineMode && (
                <div className="px-4 py-6 text-center text-sm text-zinc-400">
                  {lang === 'zh' ? `本地片库未找到 “${trimmed}”` : `No local matches for "${trimmed}"`}
                </div>
              )}

              {/* Online TMDB Search Trigger */}
              {canManageCatalog && (
              <div className="mt-1 border-t border-white/[0.08] pt-2">
                {!onlineMode ? (
                  <button
                    type="button"
                    onClick={() => setOnlineMode(true)}
                    className="flex w-full items-center justify-between rounded-xl bg-white/[0.05] px-3.5 py-2.5 text-sm text-zinc-100 transition hover:bg-white/[0.1]"
                  >
                    <span className="inline-flex items-center gap-2">
                      <Globe className="h-4 w-4 text-sky-300" />
                      {lang === 'zh' ? `在 TMDB 联网搜索 “${trimmed}”` : `Search TMDB online for "${trimmed}"`}
                    </span>
                    <ArrowRight className="h-4 w-4 text-zinc-400" />
                  </button>
                ) : (
                  <div className="space-y-1">
                    <div className="px-3 py-1 text-[11px] font-medium uppercase tracking-wider text-sky-300/90">
                      {lang === 'zh' ? 'TMDB 联网结果' : 'TMDB Online Results'}
                    </div>
                    {tmdbQuery.isFetching && (
                      <div className="flex items-center gap-2 px-3 py-4 text-xs text-zinc-400">
                        <Loader2 className="h-4 w-4 animate-spin" />
                        {lang === 'zh' ? '正在查询 TMDB...' : 'Querying TMDB...'}
                      </div>
                    )}
                    {tmdbQuery.isError && (
                      <div className="px-3 py-3 text-xs text-amber-300">
                        {tmdbQuery.error instanceof Error
                          ? tmdbQuery.error.message
                          : '请先在右上角设置中配置 TMDB API Key 与代理。'}
                      </div>
                    )}
                    {tmdbQuery.data?.results.map((r) => (
                      <div
                        key={`${r.mediaType}:${r.tmdbId}`}
                        className="flex items-center justify-between gap-3 rounded-xl px-3 py-2 hover:bg-white/[0.06]"
                      >
                        <div className="min-w-0 flex-1">
                          <div className="truncate text-sm font-medium text-white">
                            {r.titleZh || r.titleOriginal}
                          </div>
                          <div className="truncate text-xs text-zinc-400 tabular-nums">
                            {r.titleOriginal} · {r.releaseYear ?? ''} · {r.mediaType === 'tv' ? 'TV' : 'Movie'}
                            {r.ratingTmdb ? ` · TMDB ${r.ratingTmdb}` : ''}
                          </div>
                        </div>
                        {r.alreadyInLibraryId ? (
                          <button
                            type="button"
                            onClick={() => {
                              setSearchOpen(false);
                              navigate(`/media/${r.alreadyInLibraryId}`);
                            }}
                            className="shrink-0 rounded-full border border-white/20 px-3 py-1 text-xs text-zinc-200 hover:bg-white/10"
                          >
                            {lang === 'zh' ? '已在片库' : 'In Library'}
                          </button>
                        ) : (
                          <button
                            type="button"
                            disabled={importMutation.isPending}
                            onClick={() => importMutation.mutate(r)}
                            className="inline-flex shrink-0 items-center gap-1 rounded-full bg-white px-3 py-1 text-xs font-medium text-black transition hover:bg-zinc-200 disabled:opacity-50"
                          >
                            <Plus className="h-3.5 w-3.5" />
                            {lang === 'zh' ? '入库并想看' : 'Import'}
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>
              )}
            </>
          )}
        </div>

        <div className="flex items-center justify-between border-t border-white/[0.08] px-4 py-2 text-[11px] text-zinc-500">
          <span>
            {!canManageCatalog
              ? lang === 'zh' ? '支持中文名、原名与影人检索' : 'Search by title or person'
              : lang === 'zh' ? '支持 TMDB 链接与 tt IMDb ID 直接检索' : 'Supports TMDB URLs & IMDb tt IDs'}
          </span>
          <span>⌘K / Esc</span>
        </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
