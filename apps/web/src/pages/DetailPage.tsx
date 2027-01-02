import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient, type InfiniteData, type QueryClient } from '@tanstack/react-query';
import { LayoutGroup, motion } from 'motion/react';
import {
  ArrowLeft,
  Check,
  Copy,
  ExternalLink,
  EyeOff,
  FolderPlus,
  Play,
  Plus,
  RefreshCw,
  Sparkles,
  Star,
  Tv,
} from 'lucide-react';
import {
  formatCopyText,
  getGenreLabel,
  isUpcomingRelease,
  renderCustomLink,
  type CatalogResponse,
  type DiscoverCollectionDetail,
  type HomePayload,
  type ListsPayload,
  type MediaCard,
  type MediaDetail,
  type PersonDetail,
  type SearchResponse,
  type UserStatus,
} from '@cinebox/shared';
import { ApiError, api, resolveMediaUrl } from '../lib/api';
import { copyTextSafe, formatRuntime, getDisplayTitles } from '../lib/clipboard';
import { clampAmbientColor } from '../lib/color';
import { useApp } from '../context/AppContext';
import { useUpdateMediaState } from '../hooks/useUpdateMediaState';
import { DetailRatingsPanel } from '../components/RatingsRow';
import { MediaCardPoster } from '../components/MediaCardPoster';
import { CinemaImage } from '../components/CinemaImage';
import { CinemaLoader } from '../components/CinemaLoader';
import { getAwardBodyMeta } from '@cinebox/shared';
import { AwardBodyIcon } from '../components/awards/AwardBodyIcon';
import { ProviderBadge } from '../components/ProviderBadge';
import { CINEMA_EASE, fadeSlideUp, sectionRevealProps, staggerContainer, TAB_SPRING } from '../lib/motion';

function findCachedMediaCard(qc: QueryClient, targetId: number): MediaCard | undefined {
  if (!Number.isFinite(targetId)) return undefined;

  for (const [, home] of qc.getQueriesData<HomePayload>({ queryKey: ['home'] })) {
    if (!home) continue;
    const hit =
      home.hero.find((m) => m.id === targetId) ??
      home.watching.find((m) => m.id === targetId) ??
      home.trending.find((m) => m.id === targetId) ??
      (home.tonightInitial?.media.id === targetId ? home.tonightInitial.media : undefined) ??
      home.top10.find((m) => m.id === targetId) ??
      home.recommended?.items.find((m) => m.id === targetId) ??
      home.trailerLounge.find((t) => t.media.id === targetId)?.media ??
      home.archaeology.items.find((m) => m.id === targetId);
    if (hit) return hit;
  }

  for (const [, catalog] of qc.getQueriesData<CatalogResponse | InfiniteData<CatalogResponse>>({
    queryKey: ['catalog'],
  })) {
    if (!catalog) continue;
    if ('pages' in catalog && Array.isArray(catalog.pages)) {
      for (const page of catalog.pages) {
        const hit = page?.items?.find((m) => m.id === targetId);
        if (hit) return hit;
      }
    } else if ('items' in catalog && Array.isArray(catalog.items)) {
      const hit = catalog.items.find((m) => m.id === targetId);
      if (hit) return hit;
    }
  }

  for (const [, lists] of qc.getQueriesData<ListsPayload>({ queryKey: ['lists'] })) {
    if (!lists) continue;
    const hit =
      lists.watching.find((m) => m.id === targetId) ??
      lists.watchlist.find((m) => m.id === targetId) ??
      lists.watched.find((m) => m.id === targetId) ??
      lists.skipped.find((m) => m.id === targetId) ??
      lists.collections.flatMap((c) => c.items).find((m) => m.id === targetId);
    if (hit) return hit;
  }

  for (const [, person] of qc.getQueriesData<PersonDetail>({ queryKey: ['person'] })) {
    const hit = person?.works?.find((w) => w.id === targetId);
    if (hit) return hit;
  }

  for (const [, detail] of qc.getQueriesData<MediaDetail>({ queryKey: ['media'] })) {
    const hit = detail?.similar?.find((m) => m.id === targetId);
    if (hit) return hit;
  }

  for (const [, search] of qc.getQueriesData<SearchResponse>({ queryKey: ['search'] })) {
    const hit = search?.media?.find((m) => m.id === targetId);
    if (hit) return hit;
  }

  for (const [, collection] of qc.getQueriesData<DiscoverCollectionDetail>({
    queryKey: ['discover-collection'],
  })) {
    const hit = collection?.items?.find((m) => m.id === targetId);
    if (hit) return hit;
  }

  return undefined;
}

function seedDetailFromCard(card: MediaCard): MediaDetail {
  return {
    ...card,
    doubanId: null,
    originalLanguage: null,
    studios: [],
    llmModel: null,
    refinedAt: null,
    credits: [],
    videos: [],
    similar: [],
    seasons: [],
    collectionIds: [],
  };
}

type DetailTab = 'overview' | 'videos' | 'cast' | 'similar' | 'seasons';

function formatVideoTypeLabel(type: string | null, lang: 'zh' | 'en'): string {
  const t = (type ?? '').toLowerCase();
  if (lang === 'zh') {
    if (t === 'trailer') return '官方预告';
    if (t === 'teaser') return '先导预告';
    if (t === 'clip') return '正片片段';
    if (t === 'featurette') return '幕后特辑';
    if (t === 'behind the scenes') return '花絮';
    return type || '视频';
  }
  if (t === 'behind the scenes') return 'BTS';
  return type || 'Video';
}

interface VideoThumbCardProps {
  title: string;
  videoType: string | null;
  language: string | null;
  youtubeKey: string;
  isDemo: boolean;
  fallbackBackdrop: string | null;
  blurhash: string | null;
  dominantColor: string | null;
  lang: 'zh' | 'en';
  onClick: () => void;
}

function VideoThumbCard({
  title,
  videoType,
  language,
  youtubeKey,
  isDemo,
  fallbackBackdrop,
  blurhash,
  dominantColor,
  lang,
  onClick,
}: VideoThumbCardProps) {
  const [thumbFailed, setThumbFailed] = useState(false);
  const ytThumbUrl = !isDemo && !thumbFailed ? resolveMediaUrl(`/media/yt/${youtubeKey}.webp`) : null;

  return (
    <button
      type="button"
      onClick={onClick}
      className="cinema-card-motion group relative aspect-video overflow-hidden rounded-xl bg-[#13151B] text-left hover:-translate-y-0.5 hover:scale-[1.022] hover:shadow-[0_18px_40px_rgba(0,0,0,0.68)]"
    >
      {ytThumbUrl ? (
        <img
          src={ytThumbUrl}
          alt={title}
          loading="lazy"
          onError={() => setThumbFailed(true)}
          className="cinema-img-motion h-full w-full object-cover opacity-85 group-hover:scale-[1.05] group-hover:opacity-100"
        />
      ) : (
        fallbackBackdrop && (
          <CinemaImage
            src={resolveMediaUrl(fallbackBackdrop, 680)}
            alt={title}
            blurhash={blurhash}
            dominantColor={dominantColor}
            className="h-full w-full"
            imgClassName="object-cover opacity-80 group-hover:scale-[1.05]"
          />
        )
      )}
      <div className="absolute inset-0 bg-gradient-to-t from-black/85 via-black/25 to-transparent" />
      <span className="cinema-card-motion absolute inset-0 m-auto flex h-12 w-12 items-center justify-center rounded-full bg-[#0B0C10]/72 text-white group-hover:scale-[1.08] group-hover:bg-white group-hover:text-black">
        <Play className="ml-0.5 h-5 w-5 fill-current" />
      </span>
      <div className="absolute inset-x-0 bottom-0 flex items-center justify-between gap-2 p-3.5">
        <span className="truncate text-sm font-medium text-white">{title}</span>
        <div className="flex shrink-0 items-center gap-1">
          {language && (
            <span className="rounded-md bg-black/60 px-1.5 py-0.5 text-[10px] uppercase text-zinc-300">
              {language}
            </span>
          )}
          {videoType && (
            <span className="rounded-md bg-black/60 px-2 py-0.5 text-[10px] text-zinc-200">
              {formatVideoTypeLabel(videoType, lang)}
            </span>
          )}
        </div>
      </div>
    </button>
  );
}

export function DetailPage() {
  const { id } = useParams();
  const [searchParams] = useSearchParams();
  const mediaId = Number(id);
  const fallbackTmdbId = Number(searchParams.get('tmdbId'));
  const fallbackMediaType = searchParams.get('mediaType');
  const fallbackAwardBody = searchParams.get('awardBody');
  const fallbackAwardYear = searchParams.get('awardYear');
  const hasFallbackRef =
    Number.isInteger(fallbackTmdbId) &&
    fallbackTmdbId > 0 &&
    (fallbackMediaType === 'movie' || fallbackMediaType === 'tv');
  const navigate = useNavigate();
  const qc = useQueryClient();
  const { lang, openTrailer, toast, user, userScope, canManageCatalog, requireAuth, setSettingsOpen } = useApp();
  const updateState = useUpdateMediaState();

  const [tab, setTab] = useState<DetailTab>('overview');
  const [selectedSeason, setSelectedSeason] = useState<number>(1);
  const [noteDraft, setNoteDraft] = useState('');
  const [ratingDraft, setRatingDraft] = useState<number | null>(null);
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

  const refreshRatingsMutation = useMutation({
    mutationFn: () => api.refreshMediaRatings(mediaId),
    onSuccess: (res) => {
      void qc.invalidateQueries({ queryKey: ['media', mediaId] });
      void qc.invalidateQueries({ queryKey: ['home'] });
      void qc.invalidateQueries({ queryKey: ['catalog'] });
      const r = res.result;
      if (r) {
        const parts = [
          r.imdb != null ? `IMDb ${r.imdb.toFixed(1)}` : null,
          r.rt != null ? `RT ${r.rt}%` : null,
          r.rtAudience != null ? `RT观众 ${r.rtAudience}%` : null,
          r.mc != null ? `MC ${r.mc}` : null,
          r.letterboxd != null ? `LB ${r.letterboxd.toFixed(1)}` : null,
        ].filter(Boolean);
        toast(parts.length > 0 ? `评分已更新：${parts.join(' · ')}` : '已刷新，暂无新评分');
      } else {
        toast('评分已刷新');
      }
    },
    onError: (err) => toast(err instanceof Error ? err.message : '评分刷新失败'),
  });

  const doubanMutation = useMutation({
    mutationFn: (payload: { doubanRating: number | null; doubanId?: string | null }) =>
      api.updateMediaDouban(mediaId, payload),
    onSuccess: (res) => {
      void qc.invalidateQueries({ queryKey: ['media', mediaId] });
      void qc.invalidateQueries({ queryKey: ['home'] });
      void qc.invalidateQueries({ queryKey: ['catalog'] });
      toast(
        res.ratings.douban != null
          ? lang === 'zh'
            ? `已保存豆瓣评分 ${res.ratings.douban.toFixed(1)}`
            : `Saved Douban ${res.ratings.douban.toFixed(1)}`
          : lang === 'zh'
            ? '已清除豆瓣评分'
            : 'Cleared Douban rating'
      );
    },
    onError: (err) => toast(err instanceof Error ? err.message : lang === 'zh' ? '保存失败' : 'Save failed'),
  });

  const refreshMetadataMutation = useMutation({
    mutationFn: () => api.refreshMediaMetadata(mediaId),
    onSuccess: (res) => {
      void qc.invalidateQueries({ queryKey: ['media', mediaId] });
      void qc.invalidateQueries({ queryKey: ['tv-season', mediaId] });
      void qc.invalidateQueries({ queryKey: ['home'] });
      void qc.invalidateQueries({ queryKey: ['catalog'] });
      void qc.invalidateQueries({ queryKey: ['lists'] });
      const info = res.episodeStatus || res.releaseDate || '';
      toast(
        lang === 'zh'
          ? `已同步最新资料${info ? `：${info}` : ''}`
          : `Metadata synced${info ? `: ${info}` : ''}`
      );
    },
    onError: (err) => toast(err instanceof Error ? err.message : lang === 'zh' ? '同步失败' : 'Sync failed'),
  });

  const detailQuery = useQuery({
    queryKey: ['media', mediaId, userScope],
    queryFn: () => api.getMediaDetail(mediaId),
    enabled: Number.isFinite(mediaId),
    placeholderData: () => {
      const cached = findCachedMediaCard(qc, mediaId);
      return cached ? seedDetailFromCard(cached) : undefined;
    },
  });

  const isDetail404 =
    detailQuery.isError &&
    detailQuery.error instanceof ApiError &&
    detailQuery.error.status === 404;

  const resolveQuery = useQuery({
    queryKey: ['media-resolve', fallbackMediaType, fallbackTmdbId],
    queryFn: () => api.resolveMediaByTmdb(fallbackTmdbId, fallbackMediaType as 'movie' | 'tv'),
    enabled: isDetail404 && hasFallbackRef,
    retry: false,
  });

  useEffect(() => {
    const resolvedId = resolveQuery.data?.id;
    if (resolvedId && resolvedId !== mediaId) {
      navigate(`/media/${resolvedId}`, { replace: true });
    }
  }, [resolveQuery.data?.id, mediaId, navigate]);

  const configQuery = useQuery({
    queryKey: ['config', userScope],
    queryFn: api.getConfig,
    staleTime: 60_000,
  });

  const collectionsQuery = useQuery({
    queryKey: ['collections', userScope],
    queryFn: async () => (await api.getLists()).collections,
    enabled: colMenuOpen && Boolean(user),
  });

  const seasonQuery = useQuery({
    queryKey: ['tv-season', mediaId, selectedSeason],
    queryFn: () => api.getTvSeason(mediaId, selectedSeason),
    enabled:
      (tab === 'seasons' || tab === 'overview') &&
      detailQuery.data?.mediaType === 'tv' &&
      (detailQuery.data?.seasons.length ?? 0) > 0,
    placeholderData: (prev, prevQuery) =>
      prevQuery?.queryKey?.[1] === mediaId ? prev : undefined,
  });

  const refreshSeasonMutation = useMutation({
    mutationFn: () => api.getTvSeason(mediaId, selectedSeason, true),
    onSuccess: (data) => {
      qc.setQueryData(['tv-season', mediaId, selectedSeason], data);
      toast(lang === 'zh' ? '已刷新本季分集信息' : 'Season refreshed');
    },
    onError: (err) => toast(err instanceof Error ? err.message : '刷新失败'),
  });

  useEffect(() => {
    const seasons = detailQuery.data?.seasons;
    if (!seasons || seasons.length === 0) return;
    if (!seasons.some((s) => s.seasonNumber === selectedSeason)) {
      const preferred = seasons.find((s) => s.seasonNumber > 0) ?? seasons[0];
      setSelectedSeason(preferred.seasonNumber);
    }
  }, [detailQuery.data?.id, detailQuery.data?.seasons, selectedSeason]);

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

  if (
    detailQuery.isLoading ||
    (detailQuery.isPending && !detailQuery.isError && Number.isFinite(mediaId)) ||
    resolveQuery.isLoading
  ) {
    return <CinemaLoader fullPage />;
  }
  if (!item) {
    const isNotFound =
      !detailQuery.isError ||
      (detailQuery.error instanceof ApiError && detailQuery.error.status === 404);
    const awardsFallbackUrl =
      fallbackAwardBody && fallbackTmdbId > 0
        ? `/discover/awards?body=${encodeURIComponent(fallbackAwardBody)}${
            fallbackAwardYear ? `&year=${encodeURIComponent(fallbackAwardYear)}` : ''
          }&film=${fallbackTmdbId}&mediaType=${fallbackMediaType || 'movie'}`
        : null;
    return (
      <div className="flex min-h-[60vh] flex-col items-center justify-center px-6 pt-20 text-center text-zinc-400">
        <p className="text-[15px]">
          {isNotFound
            ? lang === 'zh'
              ? '未找到该作品'
              : 'Title not found'
            : detailQuery.error instanceof Error
              ? detailQuery.error.message
              : lang === 'zh'
                ? '加载作品详情失败'
                : 'Failed to load title'}
        </p>
        <div className="mt-5 flex flex-wrap items-center justify-center gap-2.5">
          {!isNotFound && (
            <button
              type="button"
              onClick={() => void detailQuery.refetch()}
              className="rounded-full bg-white/[0.1] px-5 py-2 text-xs font-semibold text-white transition hover:bg-white/[0.18]"
            >
              {lang === 'zh' ? '重新加载' : 'Retry'}
            </button>
          )}
          {isNotFound && awardsFallbackUrl && (
            <Link
              to={awardsFallbackUrl}
              className="rounded-full bg-white/[0.1] px-5 py-2 text-xs font-semibold text-white transition hover:bg-white/[0.18]"
            >
              {lang === 'zh' ? '查看颁奖季档案' : 'View Awards Archive'}
            </Link>
          )}
          <Link to="/" className="rounded-full bg-white px-5 py-2 text-xs font-semibold text-black">
            {lang === 'zh' ? '返回首页' : 'Back Home'}
          </Link>
        </div>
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

  const upcoming = isUpcomingRelease(item.releaseDate);
  const metaParts = [
    !upcoming && item.releaseYear ? String(item.releaseYear) : null,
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

  const copyFormat = user?.defaultCopyFormat ?? configQuery.data?.defaultCopyFormat ?? 'original_year';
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

  const ambientGlow = clampAmbientColor(item.dominantColor, 0.36);

  return (
    <div className="min-h-screen bg-[#0B0C10]">
      {/* Hero Banner matching 03-pc-detail.jpg (immersive mobile stature matching awards) */}
      <section className="relative flex min-h-[calc(100dvh-116px)] w-full flex-col justify-end overflow-hidden bg-[#0B0C10] md:min-h-[580px]">
        {item.backdropUrl && (
          <div
            className="pointer-events-none absolute inset-x-0 top-0 bottom-2 overflow-hidden"
            style={{
              maskImage: 'linear-gradient(to bottom, #000 0%, #000 66%, transparent 95%, transparent 100%)',
              WebkitMaskImage:
                'linear-gradient(to bottom, #000 0%, #000 66%, transparent 95%, transparent 100%)',
            }}
          >
            <CinemaImage
              key={`bd-${item.id}`}
              src={resolveMediaUrl(item.backdropUrl, 1600)}
              alt={primary}
              blurhash={item.blurhash}
              dominantColor={item.dominantColor}
              priority
              kenBurns
              className="absolute inset-0 h-full w-full"
              imgClassName="object-cover object-[center_22%] md:object-center"
            />
          </div>
        )}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0"
          style={{
            background: `radial-gradient(60% 70% at 20% 42%, ${ambientGlow}, transparent 68%)`,
          }}
        />
        <div className="pointer-events-none absolute inset-0 hidden bg-gradient-to-r from-[#0B0C10]/95 via-[#0B0C10]/65 to-[#0B0C10]/15 md:block" />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 hidden md:block"
          style={{
            background:
              'linear-gradient(to top, #0B0C10 0%, #0B0C10 10%, rgba(11, 12, 16, 0.88) 24%, rgba(11, 12, 16, 0.34) 52%, rgba(11, 12, 16, 0.12) 76%, rgba(11, 12, 16, 0.56) 100%)',
          }}
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 md:hidden"
          style={{
            background:
              'linear-gradient(to bottom, rgba(11,12,16,0.56) 0%, rgba(11,12,16,0.10) 18%, rgba(11,12,16,0.14) 34%, rgba(11,12,16,0.74) 52%, rgba(11,12,16,0.95) 74%, #0B0C10 100%)',
          }}
        />

        {/* Mobile back button */}
        <button
          type="button"
          onClick={() => navigate(-1)}
          aria-label="Back"
          className="absolute left-4 top-20 z-20 flex h-9 w-9 items-center justify-center rounded-full bg-[#0B0C10]/55 text-white backdrop-blur-md md:hidden"
        >
          <ArrowLeft className="h-4 w-4" />
        </button>

        <div className="relative z-10 mx-auto w-full max-w-[1600px] px-4 pb-6 pt-[240px] sm:pt-[280px] md:px-10 md:pb-10 md:pt-36">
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
              {upcoming && item.releaseDate && (
                <span className="inline-flex items-center rounded-full border border-white/15 bg-white/[0.08] px-2.5 py-0.5 text-[11px] font-medium text-zinc-100 tabular-nums">
                  {lang === 'zh' ? `即将上映 · ${item.releaseDate}` : `Upcoming · ${item.releaseDate}`}
                </span>
              )}
              {metaParts.map((part, idx) => (
                <span key={`${part}-${idx}`} className="inline-flex items-center gap-2">
                  {(idx > 0 || (upcoming && item.releaseDate)) && <span className="text-zinc-500">·</span>}
                  <span>{part}</span>
                </span>
              ))}
            </motion.div>

            {/* Phase 5.8+: Multi-award badge linking back to corresponding archive dossier */}
            {item.awards && item.awards.length > 0 && (
              <motion.div
                variants={fadeSlideUp(16, 0.43)}
                className="mb-3 flex flex-wrap items-center gap-2"
              >
                {item.awards.map((badge) => {
                  const meta = getAwardBodyMeta(badge.awardBody);
                  const isTop = badge.isTopWinner ?? badge.isBestPictureWinner;
                  return (
                    <Link
                      key={`${badge.awardBody}-${badge.ceremonyYear}`}
                      data-award-theme={badge.awardBody}
                      to={`/discover/awards?body=${badge.awardBody}&view=stage&year=${badge.ceremonyYear}&film=${badge.tmdbId ?? ''}`}
                      className="inline-flex items-center gap-1.5 rounded-full border border-[var(--award-accent-border)] bg-[var(--award-accent-glow)] px-3 py-1 text-[11px] font-medium tabular-nums text-[var(--award-accent-bright)] transition hover:bg-[var(--award-accent-glow-strong)]"
                    >
                      <AwardBodyIcon body={badge.awardBody} size={13} className="text-[var(--award-accent-primary)]" />
                      <span>
                        {lang === 'zh'
                          ? badge.winsCount > 0
                            ? `第 ${badge.ceremonyNumber} 届${meta.nameZh} · ${badge.winsCount} 奖 / ${badge.nominationsCount} 提`
                            : `第 ${badge.ceremonyNumber} 届${meta.nameZh} · ${badge.nominationsCount} 项提名`
                          : `${badge.ceremonyNumber}th ${meta.nameEn} · ${badge.winsCount}W / ${badge.nominationsCount}N`}
                      </span>
                      {isTop && (
                        <span className="rounded bg-[var(--award-accent-glow-strong)] px-1.5 py-0.5 text-[9px] font-semibold">
                          {badge.awardBody === 'emmys'
                            ? lang === 'zh'
                              ? '最佳剧集'
                              : 'TOP'
                            : lang === 'zh'
                              ? '最佳影片'
                              : 'BP'}
                        </span>
                      )}
                    </Link>
                  );
                })}
              </motion.div>
            )}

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

            <motion.div variants={fadeSlideUp(18, 0.45)} className="mt-3.5">
              <DetailRatingsPanel
                ratings={item.ratings}
                voteCount={item.voteCount}
                doubanId={item.doubanId}
                urls={{
                  imdb: imdbUrl,
                  douban: doubanUrl,
                  tmdb: tmdbUrl,
                  letterboxd: letterboxdUrl,
                }}
                lang={lang}
                readOnly={!canManageCatalog}
                hasMultiSourceKey={Boolean(
                  configQuery.data?.ratings?.hasOmdbApiKey ||
                    configQuery.data?.ratings?.hasMdblistApiKey
                )}
                savingDouban={doubanMutation.isPending}
                onSaveDouban={
                  !canManageCatalog ? undefined : (payload) => doubanMutation.mutateAsync(payload).then(() => undefined)
                }
                onOpenSettings={!canManageCatalog ? undefined : () => setSettingsOpen(true)}
                actionsSlot={
                  <>
                    {canManageCatalog &&
                      !(item.tmdbId >= 910001 && item.tmdbId <= 910099) &&
                      configQuery.data?.hasTmdbApiKey && (
                        <button
                          type="button"
                          disabled={refreshMetadataMutation.isPending}
                          onClick={() => refreshMetadataMutation.mutate()}
                          className="inline-flex items-center gap-1 rounded-xl bg-white/[0.05] px-2.5 py-1.5 text-[11px] text-zinc-300 ring-1 ring-white/[0.08] transition hover:bg-white/[0.12] hover:text-white disabled:opacity-50"
                        >
                          <RefreshCw className={`h-3 w-3 ${refreshMetadataMutation.isPending ? 'animate-spin' : ''}`} />
                          {refreshMetadataMutation.isPending
                            ? lang === 'zh' ? '同步中...' : 'Syncing...'
                            : lang === 'zh' ? '同步最新资料' : 'Sync Metadata'}
                        </button>
                      )}
                    {canManageCatalog &&
                      !(item.tmdbId >= 910001 && item.tmdbId <= 910099) &&
                      (configQuery.data?.ratings?.hasOmdbApiKey || configQuery.data?.ratings?.hasMdblistApiKey) && (
                        <button
                          type="button"
                          disabled={refreshRatingsMutation.isPending}
                          onClick={() => refreshRatingsMutation.mutate()}
                          className="inline-flex items-center gap-1 rounded-xl bg-white/[0.05] px-2.5 py-1.5 text-[11px] text-zinc-300 ring-1 ring-white/[0.08] transition hover:bg-white/[0.12] hover:text-white disabled:opacity-50"
                        >
                          <RefreshCw className={`h-3 w-3 ${refreshRatingsMutation.isPending ? 'animate-spin' : ''}`} />
                          {refreshRatingsMutation.isPending
                            ? lang === 'zh' ? '刷新中...' : 'Refreshing...'
                            : lang === 'zh' ? '刷新评分' : 'Refresh Ratings'}
                        </button>
                      )}
                  </>
                }
              />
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
                  {canManageCatalog && configQuery.data?.ai.enabled && (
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
                onClick={() => requireAuth(() => toggleStatus('watchlist'))}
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
                  onClick={() => requireAuth(() => toggleStatus('watching'))}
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
                onClick={() => requireAuth(() => toggleStatus('watched'))}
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
                onClick={() => requireAuth(() => toggleStatus('skipped'))}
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
                  onClick={() => requireAuth(() => setColMenuOpen((v) => !v))}
                  className="flex h-10 w-10 items-center justify-center rounded-full border border-white/15 bg-white/[0.05] text-zinc-200 transition hover:bg-white/15 hover:text-white"
                >
                  <FolderPlus className="h-4 w-4" />
                </button>
                {colMenuOpen && user && (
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
      <div className="relative z-10 -mt-1 bg-[#0B0C10]">
        <div className="mx-auto max-w-[1600px] px-4 md:px-10">
        <LayoutGroup id="detail-tabs-group">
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
        </LayoutGroup>

        <motion.div
          key={tab}
          initial={{ opacity: 0, y: 14 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.26, ease: CINEMA_EASE }}
          className="space-y-12 py-8"
        >
          {detailQuery.isPlaceholderData && tab !== 'overview' && (
            <CinemaLoader
              label={lang === 'zh' ? '正在载入详细资料…' : 'Loading details…'}
              className="py-10"
            />
          )}

          {/* TV Episodes (shown at top of overview for TV shows, and full list in seasons tab) */}
          {(tab === 'overview' || tab === 'seasons') && item.mediaType === 'tv' && item.seasons.length > 0 && (() => {
            const allEpisodes = seasonQuery.data?.episodes ?? [];
            const visibleEpisodes = tab === 'overview' ? allEpisodes.slice(0, 6) : allEpisodes;
            return (
              <motion.section {...(tab === 'overview' ? sectionRevealProps : {})}>
                <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
                  <div className="flex flex-wrap items-center gap-3">
                    <h2 className="text-lg font-semibold text-white">
                      {lang === 'zh' ? '分季选集' : 'Episodes'}
                    </h2>
                    <div className="flex flex-wrap gap-1.5">
                      {item.seasons.map((s) => (
                        <button
                          key={s.seasonNumber}
                          type="button"
                          onClick={() => setSelectedSeason(s.seasonNumber)}
                          className={`rounded-full border px-3 py-1 text-xs font-medium transition ${
                            selectedSeason === s.seasonNumber
                              ? 'border-white/60 bg-white text-black'
                              : 'border-white/12 bg-white/[0.04] text-zinc-300 hover:bg-white/10'
                          }`}
                        >
                          {s.name} ({s.episodeCount})
                        </button>
                      ))}
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    {canManageCatalog && (
                      <button
                        type="button"
                        disabled={refreshSeasonMutation.isPending}
                        onClick={() => refreshSeasonMutation.mutate()}
                        className="inline-flex items-center gap-1 rounded-full bg-white/[0.06] px-3 py-1 text-xs text-zinc-200 transition hover:bg-white/[0.14] disabled:opacity-50"
                      >
                        <RefreshCw className={`h-3 w-3 ${refreshSeasonMutation.isPending ? 'animate-spin' : ''}`} />
                        {refreshSeasonMutation.isPending ? '刷新中...' : '刷新本季'}
                      </button>
                    )}
                    {tab === 'overview' && allEpisodes.length > 6 && (
                      <button
                        type="button"
                        onClick={() => setTab('seasons')}
                        className="text-xs text-zinc-400 transition hover:text-white"
                      >
                        {lang === 'zh' ? `查看全部 ${allEpisodes.length} 集 →` : `All ${allEpisodes.length} →`}
                      </button>
                    )}
                  </div>
                </div>

                {seasonQuery.isLoading ? (
                  <div className="flex items-center justify-center rounded-2xl bg-[#13151B]/65 py-14">
                    <CinemaLoader
                      label={
                        lang === 'zh'
                          ? `正在载入第 ${selectedSeason} 季分集…`
                          : `Loading Season ${selectedSeason} episodes…`
                      }
                    />
                  </div>
                ) : (
                  <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                    {visibleEpisodes.map((ep) => {
                      const epCode = `E${String(ep.episodeNumber).padStart(2, '0')}`;
                      const stillSrc = resolveMediaUrl(ep.stillUrl || item.backdropUrl, 420);
                      return (
                        <div
                          key={ep.episodeNumber}
                          className="cinema-card-motion group flex flex-col gap-3 rounded-xl bg-[#13151B] p-3 hover:-translate-y-0.5 hover:bg-[#181C26] sm:flex-row"
                        >
                          <div className="relative aspect-video w-full shrink-0 overflow-hidden rounded-lg bg-zinc-900 sm:w-48">
                            {stillSrc && (
                              <CinemaImage
                                src={stillSrc}
                                alt={`${epCode} ${ep.name}`}
                                blurhash={item.blurhash}
                                dominantColor={item.dominantColor}
                                className="h-full w-full"
                                imgClassName="object-cover transition duration-500 group-hover:scale-105"
                              />
                            )}
                            <div className="absolute inset-0 bg-gradient-to-t from-black/70 via-transparent to-transparent" />
                            <span className="absolute bottom-1.5 left-1.5 rounded bg-black/70 px-1.5 py-0.5 text-[10px] font-semibold text-white tabular-nums">
                              {epCode}
                            </span>
                            {ep.runtime && (
                              <span className="absolute bottom-1.5 right-1.5 rounded bg-black/70 px-1.5 py-0.5 text-[10px] text-zinc-200 tabular-nums">
                                {ep.runtime} 分钟
                              </span>
                            )}
                          </div>

                          <div className="flex min-w-0 flex-1 flex-col justify-between gap-2">
                            <div className="min-w-0">
                              <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                                <span className="truncate text-sm font-medium text-white tabular-nums">
                                  {epCode} · {ep.name}
                                </span>
                                {ep.voteAverage != null && ep.voteAverage > 0 && (
                                  <span className="inline-flex shrink-0 items-center gap-0.5 text-[11px] text-amber-300 tabular-nums">
                                    <Star className="h-3 w-3 fill-current" />
                                    {ep.voteAverage.toFixed(1)}
                                  </span>
                                )}
                              </div>
                              {ep.airDate && (
                                <div className="mt-0.5 text-[11px] text-zinc-500 tabular-nums">{ep.airDate}</div>
                              )}
                              <p className="mt-1.5 line-clamp-2 text-xs leading-relaxed text-zinc-400 sm:line-clamp-3">
                                {ep.overview || (lang === 'zh' ? '暂无单集简介' : 'No episode overview available')}
                              </p>
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </motion.section>
            );
          })()}

          {/* Overview shows up to 3 curated trailers; Trailers tab shows all */}
          {(tab === 'overview' || tab === 'videos') && item.videos.length > 0 && (
            <motion.section {...(tab === 'overview' ? sectionRevealProps : {})}>
              <div className="mb-4 flex items-center justify-between gap-2">
                <h2 className="text-lg font-semibold text-white">
                  {lang === 'zh' ? '预告与特辑' : 'Trailers & Featurettes'}
                </h2>
                {tab === 'overview' && item.videos.length > 3 && (
                  <button
                    type="button"
                    onClick={() => setTab('videos')}
                    className="text-xs text-zinc-400 transition hover:text-white"
                  >
                    {lang === 'zh' ? `全部 ${item.videos.length} 个 →` : `All ${item.videos.length} →`}
                  </button>
                )}
              </div>
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
                {(tab === 'overview' ? item.videos.slice(0, 3) : item.videos).map((v) => (
                  <VideoThumbCard
                    key={v.id}
                    title={v.title}
                    videoType={v.videoType}
                    language={v.language}
                    youtubeKey={v.youtubeKey}
                    isDemo={item.tmdbId >= 910001 && item.tmdbId <= 910099}
                    fallbackBackdrop={item.backdropUrl}
                    blurhash={item.blurhash}
                    dominantColor={item.dominantColor}
                    lang={lang}
                    onClick={() => openTrailer(item, v.youtubeKey, v.title, v.videoType)}
                  />
                ))}
              </div>
            </motion.section>
          )}

          {(tab === 'overview' || tab === 'cast') && item.credits.length > 0 && (
            <motion.section {...(tab === 'overview' ? sectionRevealProps : {})}>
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
          {tab === 'overview' && (user ? (
            <motion.section {...sectionRevealProps} className="max-w-2xl rounded-2xl bg-[#13151B] p-5">
              <div className="mb-3 flex items-center justify-between">
                <h2 className="text-sm font-semibold text-white">
                  {lang === 'zh' ? '我的评分与短评' : 'Personal Rating & Note'}
                </h2>
                {item.userState?.personalRating && (
                  <span className="font-['Outfit',sans-serif] text-[13px] font-semibold text-[#E8CF9C] tabular-nums">
                    {item.userState.personalRating} / 10
                  </span>
                )}
              </div>

              <div className="mb-3 flex flex-wrap gap-1.5">
                {[1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((n) => {
                  const active = (ratingDraft ?? item.userState?.personalRating) === n;
                  return (
                    <button
                      key={n}
                      type="button"
                      onClick={() => setRatingDraft(n)}
                      className={`h-8 w-8 rounded-lg font-['Outfit',sans-serif] text-[13px] font-semibold tabular-nums transition ${
                        active ? 'bg-[#E8CF9C] text-[#0B0C10]' : 'bg-white/[0.06] text-zinc-300 hover:bg-white/15'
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
                className="w-full rounded-xl bg-black/40 px-3 py-2 text-base text-white placeholder-zinc-500 outline-none focus:bg-black/60 md:text-[13px]"
              />
              <button
                type="button"
                onClick={() => {
                  updateState.mutate({
                    mediaId: item.id,
                    status: currentStatus ?? (item.mediaType === 'tv' ? 'watching' : 'watched'),
                    personalRating: ratingDraft ?? item.userState?.personalRating ?? null,
                    note: noteDraft || item.userState?.note || null,
                  });
                  setNoteDraft('');
                }}
                className="mt-3 rounded-full bg-white px-4 py-1.5 text-[13px] font-semibold text-[#0B0C10] hover:bg-zinc-200"
              >
                {lang === 'zh' ? '保存记录' : 'Save Note'}
              </button>
            </motion.section>
          ) : (
            <motion.section {...sectionRevealProps} className="max-w-2xl rounded-2xl bg-[#13151B] p-5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="text-sm font-semibold text-white">
                    {lang === 'zh' ? '记一笔评分或短评' : 'Leave a Rating or Note'}
                  </h2>
                  <p className="mt-1 text-[13px] text-zinc-400">
                    {lang === 'zh'
                      ? '想为这部作品留个分数、观影日期或一两句话时，打开记录即可保存。'
                      : 'Open your film log anytime to save a rating, watch date, or a brief thought.'}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => requireAuth(() => {})}
                  className="rounded-full bg-white px-4 py-2 text-[13px] font-semibold text-[#0B0C10] transition hover:bg-zinc-200"
                >
                  {lang === 'zh' ? '去记录' : 'Log This'}
                </button>
              </div>
            </motion.section>
          ))}

          {(tab === 'overview' || tab === 'similar') && item.similar.length > 0 && (
            <motion.section {...(tab === 'overview' ? sectionRevealProps : {})}>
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
    </div>
  );
}
