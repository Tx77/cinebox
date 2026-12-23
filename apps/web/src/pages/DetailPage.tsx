import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { motion } from 'motion/react';
import {
  ArrowLeft,
  Check,
  Copy,
  ExternalLink,
  EyeOff,
  FolderPlus,
  Play,
  Plus,
  Sparkles,
  Tv,
} from 'lucide-react';
import {
  formatCopyText,
  getGenreLabel,
  renderCustomLink,
  type UserStatus,
} from '@cinebox/shared';
import { api, resolveMediaUrl } from '../lib/api';
import { copyTextSafe, formatRuntime, getDisplayTitles } from '../lib/clipboard';
import { useApp } from '../context/AppContext';
import { useUpdateMediaState } from '../hooks/useUpdateMediaState';
import { RatingsRow } from '../components/RatingsRow';
import { MediaCardPoster } from '../components/MediaCardPoster';
import { CinemaImage } from '../components/CinemaImage';
import { ProviderBadge } from '../components/ProviderBadge';
import { CINEMA_EASE, fadeSlideUp, sectionRevealProps, staggerContainer, TAB_SPRING } from '../lib/motion';

type DetailTab = 'overview' | 'videos' | 'cast' | 'similar' | 'seasons';

export function DetailPage() {
  const { id } = useParams();
  const mediaId = Number(id);
  const navigate = useNavigate();
  const qc = useQueryClient();
  const { lang, openTrailer, toast } = useApp();
  const updateState = useUpdateMediaState();

  const [tab, setTab] = useState<DetailTab>('overview');
  const [selectedSeason, setSelectedSeason] = useState<number>(1);
  const [noteDraft, setNoteDraft] = useState('');
  const [ratingDraft, setRatingDraft] = useState<number | null>(null);
  const [progressDraft, setProgressDraft] = useState('');
  const [colMenuOpen, setColMenuOpen] = useState(false);
  const [showRawOverview, setShowRawOverview] = useState(false);

  const refineMutation = useMutation({
    mutationFn: () => api.refineMedia(mediaId),
    onSuccess: () => {
      setShowRawOverview(false);
      void qc.invalidateQueries({ queryKey: ['media', mediaId] });
      toast(lang === 'zh' ? 'AI 精修完成' : 'AI refinement complete');
    },
    onError: (err) => toast(err instanceof Error ? err.message : '精修失败'),
  });

  const detailQuery = useQuery({
    queryKey: ['media', mediaId],
    queryFn: () => api.getMediaDetail(mediaId),
    enabled: Number.isFinite(mediaId),
  });

  const configQuery = useQuery({
    queryKey: ['config'],
    queryFn: api.getConfig,
    staleTime: 60_000,
  });

  const collectionsQuery = useQuery({
    queryKey: ['collections'],
    queryFn: async () => (await api.getLists()).collections,
    enabled: colMenuOpen,
  });

  const seasonQuery = useQuery({
    queryKey: ['tv-season', mediaId, selectedSeason],
    queryFn: () => api.getTvSeason(mediaId, selectedSeason),
    enabled: tab === 'seasons' && detailQuery.data?.mediaType === 'tv',
  });

  const toggleColMutation = useMutation({
    mutationFn: async (vars: { colId: number; inCol: boolean }) => {
      if (vars.inCol) return api.removeFromCollection(vars.colId, mediaId);
      return api.addToCollection(vars.colId, mediaId);
    },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['media', mediaId] });
      void qc.invalidateQueries({ queryKey: ['collections'] });
      void qc.invalidateQueries({ queryKey: ['lists'] });
      toast(lang === 'zh' ? '已更新合集' : 'Collection updated');
    },
  });

  const item = detailQuery.data;

  if (detailQuery.isLoading) {
    return (
      <div className="min-h-screen bg-[#0B0C10]">
        <section className="relative min-h-[520px] w-full overflow-hidden bg-[#10131A] md:min-h-[600px]">
          <div className="cinema-shimmer absolute inset-0" />
          <div className="absolute inset-0 bg-gradient-to-t from-[#0B0C10] via-[#0B0C10]/30 to-[#0B0C10]/55" />
          <div className="relative z-10 mx-auto flex max-w-[1600px] flex-col justify-end px-4 pb-10 pt-36 md:px-10 md:pb-12 md:pt-44">
            <div className="max-w-2xl space-y-4">
              <div className="h-3.5 w-48 rounded-full bg-white/10" />
              <div className="h-10 w-80 max-w-full rounded-xl bg-white/12 md:h-12" />
              <div className="h-4 w-56 rounded-lg bg-white/8" />
              <div className="space-y-2 pt-2">
                <div className="h-3.5 w-full max-w-lg rounded bg-white/8" />
                <div className="h-3.5 w-4/5 max-w-md rounded bg-white/8" />
              </div>
              <div className="flex gap-2.5 pt-3">
                <div className="h-10 w-28 rounded-full bg-white/15" />
                <div className="h-10 w-24 rounded-full bg-white/10" />
                <div className="h-10 w-24 rounded-full bg-white/10" />
              </div>
            </div>
          </div>
        </section>
        <div className="mx-auto max-w-[1600px] px-4 pt-6 md:px-10">
          <div className="flex gap-7 border-b border-white/[0.08] pb-3.5">
            <div className="h-4 w-12 rounded bg-white/10" />
            <div className="h-4 w-16 rounded bg-white/8" />
            <div className="h-4 w-14 rounded bg-white/8" />
          </div>
        </div>
      </div>
    );
  }
  if (!item) {
    return (
      <div className="flex min-h-[60vh] flex-col items-center justify-center pt-20 text-zinc-400">
        <p>{lang === 'zh' ? '未找到该作品' : 'Title not found'}</p>
        <Link to="/" className="mt-4 rounded-full bg-white px-5 py-2 text-xs font-semibold text-black">
          {lang === 'zh' ? '返回首页' : 'Back Home'}
        </Link>
      </div>
    );
  }

  const { primary, secondary } = getDisplayTitles(item, lang);
  const currentStatus = item.userState?.status ?? null;
  const overview =
    lang === 'en'
      ? item.overviewOriginal || item.overviewZh
      : showRawOverview
        ? item.overviewZh || item.overviewOriginal
        : item.overviewZhRefined || item.overviewZh || item.overviewOriginal;

  const metaParts = [
    item.releaseYear ? String(item.releaseYear) : null,
    formatRuntime(item.runtimeMinutes, lang),
    item.genres.slice(0, 2).map((g) => getGenreLabel(g, lang)).join(' · ') || null,
    item.episodeStatus || item.certification || null,
  ].filter(Boolean);

  const toggleStatus = (next: UserStatus) => {
    updateState.mutate({
      mediaId: item.id,
      status: currentStatus === next ? null : next,
    });
  };

  const doubanUrl = item.doubanId
    ? `https://movie.douban.com/subject/${item.doubanId}/`
    : `https://search.douban.com/movie/subject_search?search_text=${encodeURIComponent(
        `${item.titleZh || item.titleOriginal} ${item.releaseYear ?? ''}`.trim()
      )}`;
  const imdbUrl = item.imdbId
    ? `https://www.imdb.com/title/${item.imdbId}/`
    : `https://www.imdb.com/find/?q=${encodeURIComponent(item.titleOriginal)}`;
  const tmdbUrl = `https://www.themoviedb.org/${item.mediaType}/${item.tmdbId}`;
  const letterboxdUrl = `https://letterboxd.com/search/${encodeURIComponent(item.titleOriginal)}/`;

  const copyFormat = configQuery.data?.defaultCopyFormat ?? 'original_year';
  const customLinks = configQuery.data?.customLinks ?? [];

  const tabs: { key: DetailTab; labelZh: string; labelEn: string }[] = [
    { key: 'overview', labelZh: '概览', labelEn: 'Overview' },
    { key: 'videos', labelZh: '预告与花絮', labelEn: 'Trailers' },
    { key: 'cast', labelZh: '演职员', labelEn: 'Cast & Crew' },
    { key: 'similar', labelZh: '相似推荐', labelEn: 'Similar' },
    ...(item.mediaType === 'tv' && item.seasons.length > 0
      ? [{ key: 'seasons' as const, labelZh: '分季选集', labelEn: 'Seasons' }]
      : []),
  ];

  const ambientColor = item.dominantColor || '#1e293b';

  return (
    <div className="min-h-screen bg-[#0B0C10]">
      {/* Hero Banner matching 03-pc-detail.jpg */}
      <section className="relative min-h-[520px] w-full overflow-hidden md:min-h-[600px]">
        {item.backdropUrl && (
          <div className="absolute inset-0">
            <CinemaImage
              key={`bd-${item.id}`}
              src={resolveMediaUrl(item.backdropUrl)}
              alt={primary}
              blurhash={item.blurhash}
              dominantColor={item.dominantColor}
              priority
              kenBurns
              className="h-full w-full"
              imgClassName="object-cover"
            />
          </div>
        )}
        <div
          className="absolute inset-0 opacity-35"
          style={{
            background: `radial-gradient(circle at 20% 40%, ${ambientColor}, transparent 62%)`,
          }}
        />
        <div className="absolute inset-0 bg-gradient-to-r from-[#0B0C10]/95 via-[#0B0C10]/65 to-[#0B0C10]/15" />
        <div className="absolute inset-0 bg-gradient-to-t from-[#0B0C10] via-[#0B0C10]/30 to-[#0B0C10]/55" />

        {/* Mobile back button */}
        <button
          type="button"
          onClick={() => navigate(-1)}
          aria-label="Back"
          className="absolute left-4 top-18 z-20 flex h-9 w-9 items-center justify-center rounded-full border border-white/20 bg-black/50 text-white backdrop-blur-sm md:hidden"
        >
          <ArrowLeft className="h-4 w-4" />
        </button>

        <div className="relative z-10 mx-auto flex max-w-[1600px] flex-col justify-end px-4 pb-10 pt-36 md:px-10 md:pb-12 md:pt-44">
          <motion.div
            key={`hero-info-${item.id}`}
            variants={staggerContainer(0.055, 0.04)}
            initial="hidden"
            animate="show"
            className="max-w-2xl"
          >
            <motion.div
              variants={fadeSlideUp(18, 0.42)}
              className="mb-2.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-zinc-300 tabular-nums md:text-[13px]"
            >
              {metaParts.map((part, idx) => (
                <span key={`${part}-${idx}`} className="inline-flex items-center gap-2">
                  {idx > 0 && <span className="text-zinc-500">·</span>}
                  <span>{part}</span>
                </span>
              ))}
            </motion.div>

            {/* Dual-dimension origin studios & streaming availability badges */}
            {(item.studios.length > 0 || item.providers.length > 0) && (
              <motion.div
                variants={fadeSlideUp(16, 0.44)}
                className="mb-3 flex flex-wrap items-center gap-x-4 gap-y-2 text-[11px]"
              >
                {item.studios.length > 0 && (
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="text-zinc-400">
                      {lang === 'zh'
                        ? item.mediaType === 'tv' ? '出品 / 首播' : '出品方'
                        : item.mediaType === 'tv' ? 'Network / Studio' : 'Studio'}
                    </span>
                    {item.studios.slice(0, 3).map((studio) => (
                      <span
                        key={studio}
                        className="inline-flex items-center rounded-full bg-white/[0.06] px-2.5 py-0.5 text-[11px] font-medium text-zinc-200 ring-1 ring-white/[0.1]"
                      >
                        {studio}
                      </span>
                    ))}
                  </div>
                )}

                {item.providers.length > 0 && (
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="text-zinc-400">{lang === 'zh' ? '流媒体' : 'Streaming'}</span>
                    {item.providers.slice(0, 3).map((pk) => (
                      <ProviderBadge key={pk} providerKey={pk} variant="prominent" clickable />
                    ))}
                  </div>
                )}
              </motion.div>
            )}

            <motion.div variants={fadeSlideUp(26, 0.52)}>
              <h1 className="text-3xl font-bold tracking-tight text-white md:text-5xl">{primary}</h1>
              {secondary && (
                <p className="mt-1.5 text-sm font-medium uppercase tracking-[0.2em] text-zinc-200/80 md:text-lg">
                  {secondary}
                </p>
              )}
            </motion.div>

            <motion.div variants={fadeSlideUp(18, 0.45)}>
              <RatingsRow ratings={item.ratings} className="mt-3 text-xs md:text-[13px]" />
            </motion.div>

            <motion.div variants={fadeSlideUp(20, 0.48)}>
              {overview && (
                <p className="mt-4 max-w-xl text-sm leading-relaxed text-zinc-200/90 md:text-[15px]">
                  {overview}
                </p>
              )}

              {/* Subtle AI refinement status & trigger */}
              {lang === 'zh' && (item.overviewZhRefined || configQuery.data?.ai.enabled) && (
                <div className="mt-2.5 flex items-center gap-2.5 text-[11px] text-zinc-400">
                  {item.overviewZhRefined && (
                    <>
                      <span className="inline-flex items-center gap-1 rounded-full bg-white/[0.06] px-2.5 py-0.5 text-zinc-200">
                        <Sparkles className="h-3 w-3" />
                        AI 精修{item.llmModel ? ` · ${item.llmModel}` : ''}
                      </span>
                      {item.overviewZh && item.overviewZh !== item.overviewZhRefined && (
                        <button
                          type="button"
                          onClick={() => setShowRawOverview((v) => !v)}
                          className="underline decoration-white/25 underline-offset-4 transition hover:text-white"
                        >
                          {showRawOverview ? '看精修版' : '看原简介'}
                        </button>
                      )}
                    </>
                  )}
                  {configQuery.data?.ai.enabled && (
                    <button
                      type="button"
                      disabled={refineMutation.isPending}
                      onClick={() => refineMutation.mutate()}
                      className="inline-flex items-center gap-1 rounded-full bg-white/[0.06] px-2.5 py-0.5 text-zinc-200 transition hover:bg-white/[0.14] disabled:opacity-50"
                    >
                      <Sparkles className="h-3 w-3" />
                      {refineMutation.isPending ? '润色中...' : item.overviewZhRefined ? '重新润色' : 'AI 润色梗概'}
                    </button>
                  )}
                </div>
              )}

              {/* Clickable borderless vibe tags */}
              {item.vibeTags.length > 0 && (
                <div className="mt-4 flex flex-wrap gap-2">
                  {item.vibeTags.map((tag) => (
                    <Link
                      key={tag}
                      to={`/catalog?vibe=${encodeURIComponent(tag)}`}
                      className="rounded-full bg-white/[0.07] px-3 py-1 text-xs text-zinc-200 transition hover:bg-white/[0.15] hover:text-white"
                    >
                      #{tag}
                    </Link>
                  ))}
                </div>
              )}
            </motion.div>

            {/* Action Buttons Row */}
            <motion.div variants={fadeSlideUp(16, 0.46)} className="mt-6 flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                onClick={() => openTrailer(item)}
                className="inline-flex items-center gap-2 rounded-full bg-white px-5 py-2.5 text-sm font-semibold text-black transition hover:bg-zinc-200"
              >
                <Play className="h-4 w-4 fill-current" />
                {lang === 'zh' ? '播放预告' : 'Play Trailer'}
              </button>

              <button
                type="button"
                onClick={() => toggleStatus('watchlist')}
                className={`inline-flex items-center gap-1.5 rounded-full border px-4 py-2.5 text-sm font-medium transition ${
                  currentStatus === 'watchlist'
                    ? 'border-white/50 bg-white/20 text-white'
                    : 'border-white/20 bg-white/[0.07] text-zinc-100 hover:bg-white/15'
                }`}
              >
                {currentStatus === 'watchlist' ? <Check className="h-4 w-4" /> : <Plus className="h-4 w-4" />}
                {lang === 'zh' ? '想看' : 'Watchlist'}
              </button>

              {item.mediaType === 'tv' && (
                <button
                  type="button"
                  onClick={() => toggleStatus('watching')}
                  className={`inline-flex items-center gap-1.5 rounded-full border px-4 py-2.5 text-sm font-medium transition ${
                    currentStatus === 'watching'
                      ? 'border-sky-300/60 bg-sky-400/20 text-sky-100'
                      : 'border-white/20 bg-white/[0.07] text-zinc-100 hover:bg-white/15'
                  }`}
                >
                  <Tv className="h-4 w-4" />
                  {lang === 'zh' ? '在追' : 'Watching'}
                </button>
              )}

              <button
                type="button"
                onClick={() => toggleStatus('watched')}
                className={`inline-flex items-center gap-1.5 rounded-full border px-4 py-2.5 text-sm font-medium transition ${
                  currentStatus === 'watched'
                    ? 'border-emerald-300/60 bg-emerald-400/20 text-emerald-100'
                    : 'border-white/20 bg-white/[0.07] text-zinc-100 hover:bg-white/15'
                }`}
              >
                <Check className="h-4 w-4" />
                {lang === 'zh' ? '已看' : 'Watched'}
              </button>

              <button
                type="button"
                title={lang === 'zh' ? '跳过' : 'Skip'}
                onClick={() => toggleStatus('skipped')}
                className={`flex h-10 w-10 items-center justify-center rounded-full border transition ${
                  currentStatus === 'skipped'
                    ? 'border-zinc-400 bg-zinc-700 text-white'
                    : 'border-white/15 bg-white/[0.05] text-zinc-300 hover:bg-white/15 hover:text-white'
                }`}
              >
                <EyeOff className="h-4 w-4" />
              </button>

              <div className="relative">
                <button
                  type="button"
                  title={lang === 'zh' ? '加入合集' : 'Add to Collection'}
                  onClick={() => setColMenuOpen((v) => !v)}
                  className="flex h-10 w-10 items-center justify-center rounded-full border border-white/15 bg-white/[0.05] text-zinc-200 transition hover:bg-white/15 hover:text-white"
                >
                  <FolderPlus className="h-4 w-4" />
                </button>
                {colMenuOpen && (
                  <div className="glass-panel absolute left-0 top-12 z-30 w-52 rounded-2xl border border-white/15 p-2 shadow-2xl">
                    <div className="px-2.5 py-1 text-[11px] text-zinc-400">
                      {lang === 'zh' ? '加入自定义合集' : 'Collections'}
                    </div>
                    {collectionsQuery.data?.length === 0 && (
                      <div className="px-2.5 py-2 text-xs text-zinc-500">请先在「片单」创建合集</div>
                    )}
                    {collectionsQuery.data?.map((col) => {
                      const inCol = item.collectionIds.includes(col.id);
                      return (
                        <button
                          key={col.id}
                          type="button"
                          onClick={() => toggleColMutation.mutate({ colId: col.id, inCol })}
                          className="flex w-full items-center justify-between rounded-xl px-2.5 py-2 text-left text-xs text-zinc-100 hover:bg-white/10"
                        >
                          <span className="truncate">{col.name}</span>
                          {inCol && <Check className="h-3.5 w-3.5 text-emerald-400" />}
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>

              <button
                type="button"
                title={lang === 'zh' ? '复制搜索词' : 'Copy Search Term'}
                onClick={async () => {
                  const text = formatCopyText(item, copyFormat);
                  const ok = await copyTextSafe(text);
                  toast(ok ? `${lang === 'zh' ? '已复制' : 'Copied'}：${text}` : '复制失败');
                }}
                className="flex h-10 w-10 items-center justify-center rounded-full border border-white/15 bg-white/[0.05] text-zinc-200 transition hover:bg-white/15 hover:text-white"
              >
                <Copy className="h-4 w-4" />
              </button>

              {/* Restrained external links */}
              <div className="ml-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-zinc-300">
                <a href={doubanUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-0.5 hover:text-white">
                  豆瓣 <ExternalLink className="h-3 w-3" />
                </a>
                <a href={imdbUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-0.5 hover:text-white">
                  IMDb <ExternalLink className="h-3 w-3" />
                </a>
                <a href={tmdbUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-0.5 hover:text-white">
                  TMDB <ExternalLink className="h-3 w-3" />
                </a>
                <a href={letterboxdUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-0.5 hover:text-white">
                  Letterboxd <ExternalLink className="h-3 w-3" />
                </a>
                {customLinks.map((lk) => (
                  <a
                    key={lk.id}
                    href={renderCustomLink(lk.urlTemplate, item)}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-0.5 hover:text-white"
                  >
                    {lk.label} <ExternalLink className="h-3 w-3" />
                  </a>
                ))}
              </div>
            </motion.div>
          </motion.div>
        </div>
      </section>

      {/* Underline Tabs matching 03-pc-detail.jpg */}
      <div className="mx-auto max-w-[1600px] px-4 md:px-10">
        <div className="no-scrollbar flex gap-7 overflow-x-auto border-b border-white/[0.08]">
          {tabs.map((t) => {
            const active = tab === t.key;
            return (
              <button
                key={t.key}
                type="button"
                onClick={() => {
                  setTab(t.key);
                  if (t.key === 'seasons' && item.seasons[0]) {
                    setSelectedSeason(item.seasons[0].seasonNumber);
                  }
                }}
                className={`relative shrink-0 pb-3.5 text-sm font-medium transition ${
                  active ? 'text-white' : 'text-zinc-400 hover:text-zinc-200'
                }`}
              >
                {lang === 'zh' ? t.labelZh : t.labelEn}
                {active && (
                  <motion.span
                    layoutId="detail-tab-underline"
                    transition={TAB_SPRING}
                    className="absolute inset-x-0 bottom-0 h-[2px] rounded-full bg-white"
                  />
                )}
              </button>
            );
          })}
        </div>

        <motion.div
          key={tab}
          initial={{ opacity: 0, y: 14 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.26, ease: CINEMA_EASE }}
          className="space-y-12 py-8"
        >
          {/* Overview shows trailers + cast + similar + quick personal note */}
          {(tab === 'overview' || tab === 'videos') && item.videos.length > 0 && (
            <motion.section {...sectionRevealProps}>
              <h2 className="mb-4 text-lg font-semibold text-white">
                {lang === 'zh' ? '预告与特辑' : 'Trailers & Featurettes'}
              </h2>
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
                {item.videos.map((v) => (
                  <button
                    key={v.id}
                    type="button"
                    onClick={() => openTrailer(item, v.youtubeKey, v.title, v.videoType)}
                    className="group relative aspect-video overflow-hidden rounded-xl border border-white/[0.08] bg-[#13151B] text-left transition hover:border-white/30"
                  >
                    {item.backdropUrl && (
                      <CinemaImage
                        src={resolveMediaUrl(item.backdropUrl)}
                        alt={v.title}
                        blurhash={item.blurhash}
                        dominantColor={item.dominantColor}
                        className="h-full w-full"
                        imgClassName="object-cover opacity-80 transition duration-500 group-hover:scale-105"
                      />
                    )}
                    <div className="absolute inset-0 bg-gradient-to-t from-black/85 via-black/25 to-transparent" />
                    <span className="absolute inset-0 m-auto flex h-12 w-12 items-center justify-center rounded-full border border-white/25 bg-black/45 text-white backdrop-blur-sm transition group-hover:scale-110 group-hover:bg-white group-hover:text-black">
                      <Play className="ml-0.5 h-5 w-5 fill-current" />
                    </span>
                    <div className="absolute inset-x-0 bottom-0 flex items-center justify-between gap-2 p-3.5">
                      <span className="truncate text-sm font-medium text-white">{v.title}</span>
                      {v.videoType && (
                        <span className="shrink-0 rounded-md bg-black/60 px-2 py-0.5 text-[10px] text-zinc-300">
                          {v.videoType}
                        </span>
                      )}
                    </div>
                  </button>
                ))}
              </div>
            </motion.section>
          )}

          {(tab === 'overview' || tab === 'cast') && item.credits.length > 0 && (
            <motion.section {...sectionRevealProps}>
              <h2 className="mb-4 text-lg font-semibold text-white">
                {lang === 'zh' ? '演职人员' : 'Cast & Crew'}
              </h2>
              <div className="grid grid-cols-2 gap-3.5 sm:grid-cols-3 md:grid-cols-5 lg:grid-cols-6">
                {item.credits.map((p) => (
                  <Link
                    key={`${p.id}-${p.roleType}`}
                    to={`/people/${p.id}`}
                    className="group flex items-center gap-3 rounded-xl border border-white/[0.06] bg-[#13151B] p-2.5 transition hover:border-white/25"
                  >
                    <div className="h-14 w-11 shrink-0 overflow-hidden rounded-lg bg-zinc-800">
                      {p.profileUrl && (
                        <CinemaImage
                          src={resolveMediaUrl(p.profileUrl)}
                          alt={p.nameZh || p.nameOriginal}
                          className="h-full w-full"
                          imgClassName="object-cover object-top"
                        />
                      )}
                    </div>
                    <div className="min-w-0">
                      <div className="truncate text-xs font-semibold text-white group-hover:text-white">
                        {p.nameZh || p.nameOriginal}
                      </div>
                      <div className="mt-0.5 truncate text-[11px] text-zinc-400">
                        {p.characterName || p.roleType}
                      </div>
                    </div>
                  </Link>
                ))}
              </div>
            </motion.section>
          )}

          {/* Lightweight Personal Rating & Note Box */}
          {tab === 'overview' && (
            <motion.section {...sectionRevealProps} className="max-w-2xl rounded-2xl border border-white/[0.08] bg-[#13151B] p-5">
              <div className="mb-3 flex items-center justify-between">
                <h2 className="text-sm font-semibold text-white">
                  {lang === 'zh' ? '我的评分与短评' : 'Personal Rating & Note'}
                </h2>
                {item.userState?.personalRating && (
                  <span className="text-xs font-semibold text-amber-300 tabular-nums">
                    当前 {item.userState.personalRating} / 10
                  </span>
                )}
              </div>

              {item.mediaType === 'tv' && (
                <div className="mb-3">
                  <input
                    value={progressDraft}
                    onChange={(e) => setProgressDraft(e.target.value)}
                    placeholder={
                      item.userState?.progressText || (lang === 'zh' ? '追剧进度，如 看到 S02E04' : 'Progress, e.g. S02E04')
                    }
                    className="w-full rounded-xl border border-white/10 bg-black/40 px-3 py-2 text-xs text-white placeholder-zinc-500 outline-none focus:border-white/30"
                  />
                </div>
              )}

              <div className="mb-3 flex flex-wrap gap-1.5">
                {[1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((n) => {
                  const active = (ratingDraft ?? item.userState?.personalRating) === n;
                  return (
                    <button
                      key={n}
                      type="button"
                      onClick={() => setRatingDraft(n)}
                      className={`h-8 w-8 rounded-lg text-xs font-semibold tabular-nums transition ${
                        active ? 'bg-white text-black' : 'bg-white/[0.06] text-zinc-300 hover:bg-white/15'
                      }`}
                    >
                      {n}
                    </button>
                  );
                })}
              </div>

              <textarea
                rows={2}
                value={noteDraft}
                onChange={(e) => setNoteDraft(e.target.value)}
                placeholder={
                  item.userState?.note || (lang === 'zh' ? '记一两句观后感（可选）...' : 'Write a short note...')
                }
                className="w-full rounded-xl border border-white/10 bg-black/40 px-3 py-2 text-xs text-white placeholder-zinc-500 outline-none focus:border-white/30"
              />
              <button
                type="button"
                onClick={() => {
                  updateState.mutate({
                    mediaId: item.id,
                    status: currentStatus ?? (item.mediaType === 'tv' ? 'watching' : 'watched'),
                    personalRating: ratingDraft ?? item.userState?.personalRating ?? null,
                    note: noteDraft || item.userState?.note || null,
                    progressText: progressDraft || item.userState?.progressText || null,
                  });
                  setNoteDraft('');
                  setProgressDraft('');
                }}
                className="mt-3 rounded-full bg-white px-4 py-1.5 text-xs font-semibold text-black hover:bg-zinc-200"
              >
                {lang === 'zh' ? '保存记录' : 'Save Note'}
              </button>
            </motion.section>
          )}

          {tab === 'seasons' && item.mediaType === 'tv' && (
            <section>
              <div className="mb-4 flex flex-wrap gap-2">
                {item.seasons.map((s) => (
                  <button
                    key={s.seasonNumber}
                    type="button"
                    onClick={() => setSelectedSeason(s.seasonNumber)}
                    className={`rounded-full border px-4 py-1.5 text-xs font-medium transition ${
                      selectedSeason === s.seasonNumber
                        ? 'border-white/60 bg-white text-black'
                        : 'border-white/15 bg-white/[0.04] text-zinc-300 hover:bg-white/10'
                    }`}
                  >
                    {s.name} ({s.episodeCount})
                  </button>
                ))}
              </div>

              <div className="space-y-2.5">
                {seasonQuery.isLoading && <div className="text-xs text-zinc-400">加载分集信息...</div>}
                {seasonQuery.data?.episodes.map((ep) => (
                  <div
                    key={ep.episodeNumber}
                    className="flex flex-col gap-2 rounded-xl border border-white/[0.06] bg-[#13151B] p-4 sm:flex-row sm:items-center sm:justify-between"
                  >
                    <div>
                      <div className="text-sm font-medium text-white tabular-nums">
                        E{String(ep.episodeNumber).padStart(2, '0')} · {ep.name}
                      </div>
                      {ep.overview && <p className="mt-1 text-xs text-zinc-400">{ep.overview}</p>}
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        const tag = `看到 S${String(selectedSeason).padStart(2, '0')}E${String(
                          ep.episodeNumber
                        ).padStart(2, '0')}`;
                        updateState.mutate({
                          mediaId: item.id,
                          status: 'watching',
                          progressText: tag,
                        });
                      }}
                      className="shrink-0 rounded-full border border-white/15 bg-white/5 px-3 py-1 text-xs text-zinc-200 hover:bg-white/15"
                    >
                      标为已看到此集
                    </button>
                  </div>
                ))}
              </div>
            </section>
          )}

          {(tab === 'overview' || tab === 'similar') && item.similar.length > 0 && (
            <motion.section {...sectionRevealProps}>
              <h2 className="mb-4 text-lg font-semibold text-white">
                {lang === 'zh' ? '相似推荐' : 'Similar Titles'}
              </h2>
              <div className="grid grid-cols-3 gap-3 md:grid-cols-6 md:gap-4">
                {item.similar.map((sim) => (
                  <MediaCardPoster key={sim.id} item={sim} showStatusDot />
                ))}
              </div>
            </motion.section>
          )}
        </motion.div>
      </div>
    </div>
  );
}
