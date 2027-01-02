import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { AnimatePresence, LayoutGroup, motion } from 'motion/react';
import { Check, Info, Play, Plus, Shuffle } from 'lucide-react';
import { getGenreLabel, type TonightMoodKey, type TonightPickItem } from '@cinebox/shared';
import { api, resolveMediaUrl } from '../../lib/api';
import { formatRuntime, getDisplayTitles } from '../../lib/clipboard';
import { clampAmbientColor } from '../../lib/color';
import { CINEMA_EASE, TAB_SPRING, sectionRevealProps } from '../../lib/motion';
import { useApp } from '../../context/AppContext';
import { useUpdateMediaState } from '../../hooks/useUpdateMediaState';
import { CinemaImage } from '../CinemaImage';
import { ProviderBadge } from '../ProviderBadge';
import { RatingsRow } from '../RatingsRow';

interface TonightStageProps {
  initial: TonightPickItem | null;
  curatedDay: string;
  watchlistCount: number;
}

const MOOD_META: Record<TonightMoodKey, { zh: string; en: string }> = {
  all: { zh: '今日首推', en: "Editor's Pick" },
  quick: { zh: '轻松短片', en: 'Quick Watch' },
  masterpiece: { zh: '8.0+ 闭眼看', en: 'Acclaimed 8.0+' },
  hidden_gem: { zh: '冷门遗珠', en: 'Hidden Gems' },
  recent: { zh: '近期新片', en: 'Recent Picks' },
  watchlist: { zh: '从我想看抽', en: 'From Watchlist' },
};

const BASE_MOODS: TonightMoodKey[] = ['all', 'quick', 'masterpiece', 'hidden_gem', 'recent'];

export function TonightStage({ initial, curatedDay, watchlistCount }: TonightStageProps) {
  const { lang, openTrailer, user, requireAuth, toast } = useApp();
  const updateState = useUpdateMediaState();
  const hasUser = Boolean(user);

  const defaultMoods = useMemo<TonightMoodKey[]>(
    () => (hasUser && watchlistCount > 0 ? [...BASE_MOODS, 'watchlist'] : [...BASE_MOODS]),
    [hasUser, watchlistCount]
  );

  const [activeMood, setActiveMood] = useState<TonightMoodKey>('all');
  const [availableMoods, setAvailableMoods] = useState<TonightMoodKey[]>(defaultMoods);
  const [currentPick, setCurrentPick] = useState<TonightPickItem | null>(initial);
  const [loading, setLoading] = useState(false);

  const excludeByMoodRef = useRef<Partial<Record<TonightMoodKey, number[]>>>({});
  const reqSeqRef = useRef(0);

  // Sync with fresh initial pick when curatedDay or Home batch seed changes
  useEffect(() => {
    setCurrentPick(initial);
    setActiveMood('all');
    excludeByMoodRef.current = initial ? { all: [initial.media.id] } : {};
  }, [initial?.media.id, curatedDay]);

  useEffect(() => {
    setAvailableMoods((prev) => {
      if (!hasUser) return prev.filter((m) => m !== 'watchlist');
      if (watchlistCount > 0 && !prev.includes('watchlist')) return [...prev, 'watchlist'];
      return prev;
    });
  }, [hasUser, watchlistCount]);

  const drawNext = useCallback(
    async (mood: TonightMoodKey, isMoodSwitch = false) => {
      const seq = ++reqSeqRef.current;
      setLoading(true);
      try {
        const prevExclude = excludeByMoodRef.current[mood] ?? [];
        const res = await api.getTonight({
          mood,
          exclude: prevExclude,
          day: curatedDay,
        });
        if (seq !== reqSeqRef.current) return;

        if (res.availableMoods.length > 0) {
          setAvailableMoods(
            !hasUser ? res.availableMoods.filter((m) => m !== 'watchlist') : res.availableMoods
          );
        }

        if (res.item) {
          const pickedId = res.item.media.id;
          if (prevExclude.includes(pickedId)) {
            // Backend exhausted and reset the pool
            excludeByMoodRef.current[mood] = [pickedId];
          } else {
            excludeByMoodRef.current[mood] = [...prevExclude, pickedId];
          }
          setCurrentPick(res.item);
          setActiveMood(mood);
        } else if (isMoodSwitch) {
          toast(
            lang === 'zh'
              ? '当前场景暂无可选影片'
              : 'No titles match this mood yet'
          );
        }
      } catch (err) {
        if (seq !== reqSeqRef.current) return;
        toast(err instanceof Error ? err.message : lang === 'zh' ? '抽片失败' : 'Failed to pick');
      } finally {
        if (seq === reqSeqRef.current) setLoading(false);
      }
    },
    [curatedDay, lang, hasUser, toast]
  );

  const visibleMoods = useMemo(
    () => (!hasUser ? availableMoods.filter((m) => m !== 'watchlist') : availableMoods),
    [availableMoods, hasUser]
  );

  if (!initial || !currentPick) return null;

  const { media } = currentPick;
  const titles = getDisplayTitles(media, lang);
  const inList =
    media.userState?.status === 'watchlist' || media.userState?.status === 'watching';
  const ambientGlow = clampAmbientColor(media.dominantColor, 0.24);
  const reason = lang === 'zh' ? currentPick.reasonZh : currentPick.reasonEn;
  const kicker = lang === 'zh' ? currentPick.kickerZh : currentPick.kickerEn;
  const metaParts = [
    formatRuntime(media.runtimeMinutes, lang),
    media.genres.slice(0, 2).map((g) => getGenreLabel(g, lang)).join(' · ') || null,
  ].filter(Boolean);
  const hook =
    lang === 'en'
      ? media.taglineOriginal || media.overviewOriginal || media.overviewZh
      : media.taglineZh || media.overviewZhRefined || media.overviewZh || media.overviewOriginal;

  const handleToggleWatchlist = () => {
    requireAuth(() => {
      const nextStatus = inList ? null : 'watchlist';
      // Optimistically reflect state inside TonightStage so the button flips immediately
      setCurrentPick((prev) =>
        prev && prev.media.id === media.id
          ? {
              ...prev,
              media: {
                ...prev.media,
                userState: nextStatus
                  ? {
                      status: nextStatus,
                      personalRating: prev.media.userState?.personalRating ?? null,
                      note: prev.media.userState?.note ?? null,
                      watchedAt: null,
                      updatedAt: new Date().toISOString(),
                    }
                  : null,
              },
            }
          : prev
      );
      updateState.mutate({
        mediaId: media.id,
        status: nextStatus,
      });
    });
  };

  return (
    <motion.section {...sectionRevealProps} className="mx-auto max-w-[1600px] px-4 md:px-10">
      {/* Header + Mood Capsules */}
      <div className="mb-4 flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex items-baseline gap-2.5">
          <h2 className="text-[18px] font-semibold tracking-tight text-white md:text-[20px]">
            {lang === 'zh' ? '今晚看什么 · 影院选片台' : "Tonight's Screening Desk"}
          </h2>
          <span className="hidden text-xs text-zinc-500 sm:inline">
            {lang === 'zh' ? '每日首推与场景随机放映' : 'Daily pick & mood selector'}
          </span>
        </div>

        <LayoutGroup id="tonight-moods-group">
        <div className="no-scrollbar flex items-center gap-1 overflow-x-auto rounded-full border border-white/[0.06] bg-[#13151B] p-1">
          {visibleMoods.map((mood) => {
            const active = activeMood === mood;
            return (
              <button
                key={mood}
                type="button"
                disabled={loading}
                onClick={() => {
                  if (mood === activeMood) return;
                  void drawNext(mood, true);
                }}
                className={`relative shrink-0 rounded-full px-3 py-1.5 text-xs font-medium transition-colors ${
                  active ? 'text-black' : 'text-zinc-400 hover:text-white'
                }`}
              >
                {active && (
                  <motion.span
                    layoutId="tonight-mood-pill"
                    transition={TAB_SPRING}
                    className="absolute inset-0 rounded-full bg-white"
                  />
                )}
                <span className="relative z-10">
                  {lang === 'zh' ? MOOD_META[mood].zh : MOOD_META[mood].en}
                </span>
              </button>
            );
          })}
        </div>
        </LayoutGroup>
      </div>

      {/* Main Screening Stage Card (Solid dark surface, no backdrop-filter) */}
      <div className="relative overflow-hidden rounded-2xl bg-[#13151B]">
        {/* Clamped ambient radial glow */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 transition-opacity duration-500"
          style={{
            background: `radial-gradient(65% 85% at 22% 18%, ${ambientGlow} 0%, rgba(19, 21, 27, 0) 70%)`,
          }}
        />

        <AnimatePresence mode="wait" initial={false}>
          <motion.div
            key={`${activeMood}-${media.id}`}
            initial={{ opacity: 0, scale: 0.985 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={{ opacity: 0, scale: 0.985 }}
            transition={{ duration: 0.18, ease: CINEMA_EASE }}
            className="relative grid grid-cols-1 lg:grid-cols-12"
          >
            {/* 16:9 Still Stage */}
            <Link
              to={`/media/${media.id}`}
              className="group relative order-1 aspect-video overflow-hidden bg-zinc-900 lg:order-2 lg:col-span-7 lg:aspect-auto lg:min-h-[360px]"
            >
              <CinemaImage
                src={resolveMediaUrl(media.backdropUrl || media.posterUrl, 1280)}
                alt={titles.primary}
                blurhash={media.blurhash}
                dominantColor={media.dominantColor}
                className="absolute inset-0 h-full w-full"
                imgClassName="object-cover group-hover:scale-[1.035]"
              />
              {/* Soft edge blend into solid #13151B info panel */}
              <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-[#13151B] via-transparent to-transparent lg:bg-gradient-to-r lg:from-[#13151B] lg:via-[#13151B]/20 lg:to-transparent" />
            </Link>

            {/* Info & Controls Desk */}
            <div className="relative order-2 flex flex-col justify-between overflow-hidden p-5 md:p-7 lg:order-1 lg:col-span-5">
              {/* Faint editorial year watermark */}
              {media.releaseYear && (
                <span
                  aria-hidden="true"
                  className="pointer-events-none absolute -right-2 -top-4 select-none text-[88px] font-black leading-none tracking-tighter text-white/[0.035] tabular-nums md:text-[108px]"
                >
                  {media.releaseYear}
                </span>
              )}

              <div className="relative z-10">
                <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] font-medium tracking-[0.14em] text-zinc-400 uppercase tabular-nums">
                  <span className="text-zinc-200">{kicker}</span>
                  {reason && (
                    <>
                      <span className="text-zinc-600">·</span>
                      <span className="tracking-normal normal-case text-zinc-400">{reason}</span>
                    </>
                  )}
                </div>

                <Link to={`/media/${media.id}`} className="group mt-3 block">
                  <h3 className="line-clamp-2 text-2xl font-bold tracking-tight text-white transition-colors group-hover:text-zinc-200 md:text-[28px]">
                    {titles.primary}
                  </h3>
                  {titles.secondary && (
                    <p className="mt-1 truncate text-xs font-medium uppercase tracking-[0.16em] text-zinc-400">
                      {titles.secondary}
                    </p>
                  )}
                </Link>

                <RatingsRow ratings={media.ratings} className="mt-3 text-xs md:text-[13px]" />

                {(metaParts.length > 0 || media.providers[0]) && (
                  <div className="mt-2.5 flex flex-wrap items-center gap-2 text-xs text-zinc-400 tabular-nums">
                    {metaParts.map((p, idx) => (
                      <span key={`${p}-${idx}`} className="inline-flex items-center gap-2">
                        {idx > 0 && <span className="text-zinc-600">·</span>}
                        <span>{p}</span>
                      </span>
                    ))}
                    {media.providers[0] && (
                      <ProviderBadge providerKey={media.providers[0]} variant="card" />
                    )}
                  </div>
                )}

                {hook && (
                  <p className="mt-3.5 line-clamp-3 text-sm leading-relaxed text-zinc-300/90">
                    {hook}
                  </p>
                )}

                {/* Featured Credits (up to 3 circular avatars, object-cover object-top) */}
                {currentPick.credits.length > 0 && (
                  <div className="mt-4 flex flex-wrap items-center gap-3">
                    {currentPick.credits.map((credit) => {
                      const displayName =
                        lang === 'zh'
                          ? credit.nameZh || credit.nameOriginal
                          : credit.nameOriginal || credit.nameZh || '';
                      const initialChar = displayName.slice(0, 1).toUpperCase();
                      return (
                        <Link
                          key={`${credit.roleType}-${credit.id}`}
                          to={`/people/${credit.id}`}
                          className="group/credit inline-flex items-center gap-2 rounded-full pr-2 text-xs text-zinc-300 transition hover:text-white"
                        >
                          <span className="relative flex h-8 w-8 shrink-0 items-center justify-center overflow-hidden rounded-full bg-zinc-900 ring-1 ring-white/15">
                            {credit.profileUrl ? (
                              <img
                                src={resolveMediaUrl(credit.profileUrl) ?? undefined}
                                alt={displayName}
                                loading="lazy"
                                className="h-full w-full object-cover object-top"
                              />
                            ) : (
                              <span className="text-[11px] font-semibold text-zinc-400">
                                {initialChar}
                              </span>
                            )}
                          </span>
                          <span className="max-w-[96px] truncate transition-colors group-hover/credit:text-white">
                            {displayName}
                          </span>
                        </Link>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Action Controls */}
              <div className="relative z-10 mt-6 flex flex-wrap items-center gap-2.5">
                <button
                  type="button"
                  disabled={loading}
                  onClick={() => void drawNext(activeMood, false)}
                  className="inline-flex items-center gap-2 rounded-full bg-white px-5 py-2.5 text-sm font-semibold text-black transition hover:bg-zinc-200 disabled:opacity-65"
                >
                  <Shuffle className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
                  {lang === 'zh' ? '换一部' : 'Another'}
                </button>

                {media.primaryTrailerKey && (
                  <button
                    type="button"
                    onClick={() => openTrailer(media)}
                    className="inline-flex items-center gap-1.5 rounded-full border border-white/18 bg-white/[0.06] px-4 py-2.5 text-sm font-medium text-white transition hover:bg-white/[0.14]"
                  >
                    <Play className="h-3.5 w-3.5 fill-current" />
                    {lang === 'zh' ? '预告' : 'Trailer'}
                  </button>
                )}

                <Link
                  to={`/media/${media.id}`}
                  className="inline-flex items-center gap-1.5 rounded-full border border-white/18 bg-white/[0.06] px-4 py-2.5 text-sm font-medium text-white transition hover:bg-white/[0.14]"
                >
                  <Info className="h-3.5 w-3.5" />
                  {lang === 'zh' ? '详情' : 'Details'}
                </Link>

                <button
                  type="button"
                  aria-label={inList ? '移出片单' : '加入想看'}
                  onClick={handleToggleWatchlist}
                  className={`flex h-10 w-10 items-center justify-center rounded-full border transition ${
                    inList
                      ? 'border-white/45 bg-white/20 text-white'
                      : 'border-white/18 bg-white/[0.06] text-white hover:bg-white/[0.14]'
                  }`}
                >
                  {inList ? <Check className="h-4 w-4" /> : <Plus className="h-4 w-4" />}
                </button>
              </div>
            </div>
          </motion.div>
        </AnimatePresence>
      </div>
    </motion.section>
  );
}
