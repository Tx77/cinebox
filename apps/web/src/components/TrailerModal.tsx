import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useLocation } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { AnimatePresence, motion } from 'motion/react';
import { Copy, ExternalLink, Play, X } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { api, resolveMediaUrl } from '../lib/api';
import { copyTextSafe, getDisplayTitles } from '../lib/clipboard';
import { CinemaImage } from './CinemaImage';
import { MODAL_SPRING } from '../lib/motion';

function formatVideoType(type: string | null, lang: 'zh' | 'en'): string {
  const t = (type ?? '').toLowerCase();
  if (lang === 'zh') {
    if (t === 'trailer') return '预告';
    if (t === 'teaser') return '先导';
    if (t === 'clip') return '片段';
    if (t === 'featurette') return '特辑';
    if (t === 'behind the scenes') return '花絮';
    return type || '视频';
  }
  if (t === 'behind the scenes') return 'BTS';
  return type || 'Video';
}

export function TrailerModal() {
  const { trailerItem, closeTrailer, lang, toast, userScope } = useApp();
  const location = useLocation();
  const [playing, setPlaying] = useState(false);
  const [selectedKey, setSelectedKey] = useState<string | undefined>(undefined);
  const openedLocationKeyRef = useRef<string | null>(null);

  const itemId = trailerItem?.item.id;
  const detailQuery = useQuery({
    queryKey: ['media', itemId, userScope],
    queryFn: () => api.getMediaDetail(itemId!),
    enabled: Boolean(itemId),
    staleTime: 60_000,
  });

  useEffect(() => {
    setPlaying(false);
    setSelectedKey(trailerItem?.videoKey);
  }, [trailerItem?.videoKey, trailerItem?.item.id]);

  // Close trailer if browser/hardware Back triggers a route change while open
  useEffect(() => {
    if (!trailerItem) {
      openedLocationKeyRef.current = null;
      return;
    }
    if (openedLocationKeyRef.current === null) {
      openedLocationKeyRef.current = location.key;
      return;
    }
    if (location.key !== openedLocationKeyRef.current) {
      closeTrailer();
    }
  }, [trailerItem, location.key, closeTrailer]);

  const item = trailerItem?.item;
  const videoTitle = trailerItem?.videoTitle;
  const videoType = trailerItem?.videoType;
  const videos = detailQuery.data?.videos ?? [];
  const activeVideo =
    videos.find((v) => v.youtubeKey === selectedKey) ??
    (selectedKey
      ? {
          id: -1,
          youtubeKey: selectedKey,
          title: videoTitle || (lang === 'zh' ? '预告片' : 'Trailer'),
          videoType: videoType ?? null,
          language: null,
          publishedAt: null,
        }
      : videos[0]);

  const activeKey = activeVideo?.youtubeKey ?? selectedKey ?? undefined;
  const activeLabel = activeVideo?.title || videoTitle || videoType;
  const primary = item ? getDisplayTitles(item, lang).primary : '';
  const backdropUrl = item ? resolveMediaUrl(item.backdropUrl || item.posterUrl, 1280) : null;
  const youtubeWatchUrl = activeKey
    ? `https://www.youtube.com/watch?v=${activeKey}`
    : item
      ? `https://www.youtube.com/results?search_query=${encodeURIComponent(`${item.titleOriginal} trailer`)}`
      : '#';
  const embedUrl = activeKey
    ? `https://www.youtube-nocookie.com/embed/${activeKey}?autoplay=1&rel=0&modestbranding=1`
    : null;

  if (typeof document === 'undefined') return null;

  return createPortal(
    <AnimatePresence>
      {trailerItem && item && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.2 }}
          className="pointer-events-auto fixed inset-0 z-[130] flex items-center justify-center bg-black/85 p-4 backdrop-blur-md"
          onClick={(e) => {
            e.stopPropagation();
            closeTrailer();
          }}
        >
          <motion.div
            role="dialog"
            aria-modal="true"
            aria-label={primary}
            initial={{ opacity: 0, scale: 0.93, y: 18 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.95, y: 10 }}
            transition={MODAL_SPRING}
            className="w-full max-w-4xl overflow-hidden rounded-2xl border border-white/15 bg-[#0E1016] shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
        <div className="flex items-center justify-between border-b border-white/[0.08] px-5 py-3.5">
          <div className="flex min-w-0 items-center gap-2.5">
            <span className="truncate text-sm font-semibold text-white">{primary}</span>
            {activeLabel && (
              <span className="shrink-0 rounded-full border border-white/15 bg-white/5 px-2.5 py-0.5 text-[11px] text-zinc-300">
                {activeLabel}
              </span>
            )}
          </div>
          <button
            type="button"
            aria-label="Close trailer"
            onClick={(e) => {
              e.stopPropagation();
              closeTrailer();
            }}
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-zinc-400 transition hover:bg-white/10 hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="relative aspect-video w-full bg-black">
          {playing && embedUrl ? (
            <iframe
              key={activeKey}
              src={embedUrl}
              title={primary}
              className="h-full w-full"
              referrerPolicy="strict-origin-when-cross-origin"
              allow="autoplay; fullscreen; encrypted-media; picture-in-picture; accelerometer; gyroscope; clipboard-write; web-share"
              allowFullScreen
            />
          ) : (
            <button
              type="button"
              onClick={() => {
                if (embedUrl) setPlaying(true);
              }}
              className="group relative block h-full w-full overflow-hidden"
            >
              {backdropUrl && (
                <CinemaImage
                  src={backdropUrl}
                  alt={primary}
                  blurhash={item.blurhash}
                  dominantColor={item.dominantColor}
                  priority
                  kenBurns
                  className="absolute inset-0 h-full w-full"
                  imgClassName="object-cover opacity-80"
                />
              )}
              <div className="absolute inset-0 bg-black/35 transition group-hover:bg-black/20" />
              <span className="absolute left-1/2 top-1/2 z-10 flex h-16 w-16 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full bg-white text-black shadow-2xl transition group-hover:scale-105">
                <Play className="ml-1 h-7 w-7 fill-current" />
              </span>
              {!embedUrl && (
                <span className="absolute bottom-4 left-1/2 z-10 -translate-x-1/2 rounded-full bg-black/75 px-3 py-1 text-xs text-zinc-300">
                  {lang === 'zh' ? '暂无内置预告 Key，请点击下方在外部搜索' : 'No trailer key found; open external search below'}
                </span>
              )}
            </button>
          )}
        </div>

        {/* Multi-source switcher to work around YouTube regional restrictions */}
        {videos.length > 1 && (
          <div className="no-scrollbar flex items-center gap-2 overflow-x-auto border-b border-white/[0.06] px-5 py-2.5">
            <span className="shrink-0 text-[11px] text-zinc-500">
              {lang === 'zh' ? '切换预告源' : 'Sources'}
            </span>
            {videos.map((v) => {
              const isSelected = v.youtubeKey === activeKey;
              const typeLabel = formatVideoType(v.videoType, lang);
              return (
                <button
                  key={v.id}
                  type="button"
                  title={v.title}
                  onClick={() => {
                    setSelectedKey(v.youtubeKey);
                    setPlaying(true);
                  }}
                  className={`inline-flex shrink-0 items-center gap-1.5 rounded-full border px-3 py-1 text-[11px] transition ${
                    isSelected
                      ? 'border-white/50 bg-white text-black font-medium'
                      : 'border-white/12 bg-white/[0.04] text-zinc-300 hover:bg-white/12 hover:text-white'
                  }`}
                >
                  {v.language && (
                    <span className={`uppercase ${isSelected ? 'text-black/70' : 'text-zinc-500'}`}>
                      {v.language}
                    </span>
                  )}
                  <span className={isSelected ? 'text-black/75' : 'text-zinc-400'}>{typeLabel}</span>
                  <span className="max-w-[180px] truncate">{v.title}</span>
                </button>
              );
            })}
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-3 text-xs text-zinc-400">
          <span>
            {lang === 'zh'
              ? '若提示当前国家/地区不可用，可点击上方切换其他官方预告源，或切换代理节点 / 在 YouTube 打开。'
              : 'If unavailable in your region, switch to another official source above or open in YouTube.'}
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={async () => {
                const ok = await copyTextSafe(`${item.titleOriginal} ${item.releaseYear ?? ''} trailer`.trim());
                toast(ok ? (lang === 'zh' ? '已复制预告搜索词' : 'Copied trailer query') : '复制失败');
              }}
              className="inline-flex items-center gap-1.5 rounded-full border border-white/15 bg-white/5 px-3 py-1.5 text-zinc-200 transition hover:bg-white/10"
            >
              <Copy className="h-3.5 w-3.5" />
              {lang === 'zh' ? '复制片名' : 'Copy'}
            </button>
            <a
              href={youtubeWatchUrl}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1.5 rounded-full border border-white/15 bg-white/10 px-3 py-1.5 font-medium text-white transition hover:bg-white/20"
            >
              <ExternalLink className="h-3.5 w-3.5" />
              {lang === 'zh' ? '在 YouTube 打开' : 'Open in YouTube'}
            </a>
          </div>
        </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>,
    document.body
  );
}
