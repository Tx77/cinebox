import { useState } from 'react';
import { useNavigate, useParams, Link } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { LayoutGroup, motion } from 'motion/react';
import { ArrowLeft, Calendar, MapPin, RefreshCw, Star, User } from 'lucide-react';
import { getPrimaryScore } from '@cinebox/shared';
import { api, resolveMediaUrl } from '../lib/api';
import { useApp } from '../context/AppContext';
import { MediaCardPoster } from '../components/MediaCardPoster';
import { CinemaImage } from '../components/CinemaImage';
import { CinemaLoader } from '../components/CinemaLoader';
import { getAwardBodyMeta } from '@cinebox/shared';
import { AwardBodyIcon } from '../components/awards/AwardBodyIcon';
import { CINEMA_EASE, TAB_SPRING } from '../lib/motion';

const ROLE_LABELS: Record<string, { zh: string; en: string }> = {
  all: { zh: '全部作品', en: 'All' },
  director: { zh: '执导', en: 'Directed' },
  writer: { zh: '编剧', en: 'Written' },
  cast: { zh: '参演', en: 'Acted' },
  cinematography: { zh: '摄影', en: 'Cinematography' },
};

export function PersonDetailPage() {
  const { id } = useParams();
  const personId = Number(id);
  const navigate = useNavigate();
  const { lang, toast, user, userScope, canManageCatalog } = useApp();
  const hasUser = Boolean(user);
  const qc = useQueryClient();
  const [onlyUnwatched, setOnlyUnwatched] = useState(false);
  const [roleFilter, setRoleFilter] = useState<string>('all');
  const [bioExpanded, setBioExpanded] = useState(false);

  const personQuery = useQuery({
    queryKey: ['person', userScope, personId],
    queryFn: () => api.getPersonDetail(personId),
    enabled: Number.isFinite(personId),
  });

  const syncMutation = useMutation({
    mutationFn: () => api.syncPerson(personId),
    onSuccess: (res) => {
      void qc.invalidateQueries({ queryKey: ['person', userScope, personId] });
      void qc.invalidateQueries({ queryKey: ['catalog'] });
      void qc.invalidateQueries({ queryKey: ['home'] });
      toast(`已同步 ${res.synced} 部代表作`);
    },
    onError: (err) => toast(err instanceof Error ? err.message : '同步失败'),
  });

  const person = personQuery.data;
  if (personQuery.isLoading) {
    return <CinemaLoader fullPage />;
  }
  if (!person) {
    return <div className="pt-28 text-center text-sm text-zinc-400">未找到该影人</div>;
  }

  const heroWork = person.works.find((w) => Boolean(w.backdropUrl)) ?? person.works[0] ?? null;
  const scores = person.works
    .map((w) => Number(getPrimaryScore(w)?.value))
    .filter((n) => Number.isFinite(n) && n > 0);
  const avgRating = scores.length > 0 ? (scores.reduce((a, b) => a + b, 0) / scores.length).toFixed(1) : null;

  const availableRoles = [...new Set(person.works.flatMap((w) => w.roles))];
  const filteredWorks = person.works.filter((w) => {
    if (roleFilter !== 'all' && !w.roles.includes(roleFilter)) return false;
    if (hasUser && onlyUnwatched && w.userState?.status === 'watched') return false;
    return true;
  });

  const pct =
    person.stats.totalWorks > 0
      ? Math.round((person.stats.watchedWorks / person.stats.totalWorks) * 100)
      : 0;

  const bio = person.biography?.trim() || '';
  const showBioToggle = bio.length > 180;

  return (
    <div className="min-h-screen bg-[#0B0C10]">
      {/* Full-bleed immersive backdrop hero (immersive mobile stature matching awards) */}
      <section className="relative flex min-h-[calc(100dvh-116px)] w-full flex-col justify-end overflow-hidden md:block md:min-h-[480px]">
        {heroWork?.backdropUrl && (
          <div
            className="pointer-events-none absolute inset-x-0 top-0 bottom-2 overflow-hidden"
            style={{
              maskImage: 'linear-gradient(to bottom, #000 0%, #000 66%, transparent 95%, transparent 100%)',
              WebkitMaskImage:
                'linear-gradient(to bottom, #000 0%, #000 66%, transparent 95%, transparent 100%)',
            }}
          >
            <CinemaImage
              src={resolveMediaUrl(heroWork.backdropUrl, 1600)}
              alt={person.nameZh || person.nameOriginal}
              blurhash={heroWork.blurhash}
              dominantColor={heroWork.dominantColor}
              priority
              kenBurns
              className="h-full w-full"
              imgClassName="object-cover object-[center_22%] opacity-86 md:object-center md:opacity-70"
            />
          </div>
        )}
        <div
          className="pointer-events-none absolute inset-0 opacity-40"
          style={{
            background: `radial-gradient(circle at 20% 45%, ${heroWork?.dominantColor || '#1e293b'}, transparent 62%)`,
          }}
        />
        <div className="pointer-events-none absolute inset-0 hidden bg-gradient-to-r from-[#0B0C10]/96 via-[#0B0C10]/78 to-[#0B0C10]/30 md:block" />
        <div className="pointer-events-none absolute inset-0 hidden bg-gradient-to-t from-[#0B0C10] via-[#0B0C10]/30 to-[#0B0C10]/55 md:block" />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 md:hidden"
          style={{
            background:
              'linear-gradient(to bottom, rgba(11,12,16,0.56) 0%, rgba(11,12,16,0.10) 20%, rgba(11,12,16,0.10) 42%, rgba(11,12,16,0.74) 64%, rgba(11,12,16,0.95) 84%, #0B0C10 100%)',
          }}
        />

        <button
          type="button"
          onClick={() => navigate(-1)}
          aria-label="Back"
          className="absolute left-4 top-20 z-20 flex h-9 w-9 items-center justify-center rounded-full bg-[#0B0C10]/55 text-white backdrop-blur-md md:hidden"
        >
          <ArrowLeft className="h-4 w-4" />
        </button>

        <div className="relative z-10 mx-auto flex w-full max-w-[1600px] flex-col gap-6 px-4 pb-6 pt-[210px] md:flex-row md:items-end md:justify-between md:px-10 md:pb-12 md:pt-36">
          <div className="flex flex-col gap-6 sm:flex-row sm:items-end">
            <div className="aspect-[3/4] w-28 shrink-0 overflow-hidden rounded-2xl bg-zinc-900 shadow-2xl md:w-40">
              {person.profileUrl ? (
                <CinemaImage
                  src={resolveMediaUrl(person.profileUrl)}
                  alt={person.nameZh || person.nameOriginal}
                  className="h-full w-full"
                  imgClassName="object-cover object-top"
                />
              ) : (
                <div className="flex h-full w-full items-center justify-center text-zinc-600">
                  <User className="h-10 w-10" />
                </div>
              )}
            </div>

            <div className="max-w-2xl">
              <div className="mb-2 flex flex-wrap items-center gap-2 text-[11px]">
                {person.knownForRole && (
                  <span className="rounded-full bg-white/12 px-3 py-0.5 font-medium text-white ring-1 ring-white/20">
                    {ROLE_LABELS[person.knownForRole]?.[lang] ?? person.knownForRole}
                  </span>
                )}
                {person.birthday && (
                  <span className="inline-flex items-center gap-1 text-zinc-300 tabular-nums">
                    <Calendar className="h-3 w-3 text-zinc-400" />
                    {person.birthday}
                  </span>
                )}
                {person.placeOfBirth && (
                  <span className="inline-flex items-center gap-1 text-zinc-300">
                    <MapPin className="h-3 w-3 text-zinc-400" />
                    {person.placeOfBirth}
                  </span>
                )}
              </div>

              <h1 className="text-3xl font-bold tracking-tight text-white md:text-5xl">
                {person.nameZh || person.nameOriginal}
              </h1>
              {person.nameZh && person.nameOriginal && person.nameZh !== person.nameOriginal && (
                <p className="mt-1 text-sm uppercase tracking-[0.16em] text-zinc-300/80 md:text-base">
                  {person.nameOriginal}
                </p>
              )}

              <div className="mt-3 flex flex-wrap items-center gap-3 text-xs text-zinc-300 tabular-nums">
                <span>
                  {lang === 'zh'
                    ? `收录 ${person.stats.totalWorks} 部作品`
                    : `${person.stats.totalWorks} titles`}
                </span>
                {avgRating && (
                  <>
                    <span className="text-zinc-500">·</span>
                    <span className="inline-flex items-center gap-1 text-zinc-100">
                      <Star className="h-3.5 w-3.5 fill-amber-300 text-amber-300" />
                      {lang === 'zh' ? `均分 ${avgRating}` : `Avg ${avgRating}`}
                    </span>
                  </>
                )}
              </div>

              {/* Phase 5.8+: Multi-award career badges linking back to ceremony archives */}
              {(() => {
                const summaries =
                  person.awardsByBody && person.awardsByBody.length > 0
                    ? person.awardsByBody
                    : person.awards
                      ? [person.awards]
                      : [];
                if (summaries.length === 0) return null;
                return (
                  <div className="mt-2.5 flex flex-wrap items-center gap-2">
                    {summaries.map((summary) => {
                      const meta = getAwardBodyMeta(summary.awardBody);
                      const top = summary.highlights[0];
                      const targetHref = top
                        ? `/discover/awards?body=${summary.awardBody}&view=stage&year=${top.ceremonyYear}${top.tmdbId ? `&film=${top.tmdbId}` : ''}`
                        : `/discover/awards?body=${summary.awardBody}`;
                      return (
                        <Link
                          key={summary.awardBody}
                          data-award-theme={summary.awardBody}
                          to={targetHref}
                          className="inline-flex items-center gap-1.5 rounded-full border border-[var(--award-accent-border)] bg-[var(--award-accent-glow)] px-3 py-1 text-[11px] font-medium tabular-nums text-[var(--award-accent-bright)] transition hover:bg-[var(--award-accent-glow-strong)]"
                        >
                          <AwardBodyIcon body={summary.awardBody} size={13} className="text-[var(--award-accent-primary)]" />
                          <span>
                            {lang === 'zh'
                              ? `${meta.nameZh} ${summary.totalWins} 奖 / ${summary.totalNominations} 提`
                              : `${meta.nameEn} ${summary.totalWins}W / ${summary.totalNominations}N`}
                          </span>
                        </Link>
                      );
                    })}
                  </div>
                );
              })()}

              {bio && (
                <div className="mt-3.5 max-w-2xl">
                  <p
                    className={`text-xs leading-relaxed text-zinc-200/90 md:text-sm ${
                      !bioExpanded ? 'line-clamp-3' : ''
                    }`}
                  >
                    {bio}
                  </p>
                  {showBioToggle && (
                    <button
                      type="button"
                      onClick={() => setBioExpanded((v) => !v)}
                      className="mt-1 text-xs text-zinc-400 underline decoration-white/25 underline-offset-4 transition hover:text-white"
                    >
                      {bioExpanded ? (lang === 'zh' ? '收起简介' : 'Show less') : (lang === 'zh' ? '展开完整简介' : 'Read more')}
                    </button>
                  )}
                </div>
              )}

              {hasUser && (
                <div className="mt-4 max-w-xs">
                  <div className="mb-1 flex items-center justify-between text-xs text-zinc-300 tabular-nums">
                    <span>
                      已看 {person.stats.watchedWorks} / {person.stats.totalWorks} 部作品
                    </span>
                    <span>{pct}%</span>
                  </div>
                  <div className="h-1.5 overflow-hidden rounded-full bg-white/10">
                    <div className="h-full bg-white transition-all" style={{ width: `${pct}%` }} />
                  </div>
                </div>
              )}
            </div>
          </div>

          {canManageCatalog && (
            <button
              type="button"
              disabled={syncMutation.isPending}
              onClick={() => syncMutation.mutate()}
              className="inline-flex shrink-0 items-center justify-center gap-2 rounded-full bg-white px-5 py-2.5 text-xs font-semibold text-black transition hover:bg-zinc-200 disabled:opacity-50"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${syncMutation.isPending ? 'animate-spin' : ''}`} />
              {lang === 'zh' ? '一键同步代表作' : 'Sync Filmography'}
            </button>
          )}
        </div>
      </section>

      {/* Filmography */}
      <div className="mx-auto max-w-[1600px] px-4 pt-6 md:px-10">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <LayoutGroup id="person-role-tabs">
          <div className="flex flex-wrap items-center gap-1.5">
            {availableRoles.length > 1 ? (
              ['all', ...availableRoles].map((r) => {
                const active = roleFilter === r;
                return (
                  <button
                    key={r}
                    type="button"
                    onClick={() => setRoleFilter(r)}
                    className={`relative rounded-full px-3.5 py-1.5 text-xs font-medium transition ${
                      active ? 'text-black' : 'bg-white/[0.05] text-zinc-300 hover:bg-white/[0.1] hover:text-white'
                    }`}
                  >
                    {active && (
                      <motion.span
                        layoutId="person-role-pill"
                        transition={TAB_SPRING}
                        className="absolute inset-0 rounded-full bg-white"
                      />
                    )}
                    <span className="relative z-10">{ROLE_LABELS[r]?.[lang] ?? r}</span>
                  </button>
                );
              })
            ) : (
              <h2 className="text-lg font-semibold text-white">
                {lang === 'zh' ? '本地收录作品' : 'Library Works'}
              </h2>
            )}
          </div>
          </LayoutGroup>

          {hasUser && (
            <button
              type="button"
              onClick={() => setOnlyUnwatched((v) => !v)}
              className={`rounded-full border px-3.5 py-1.5 text-xs transition ${
                onlyUnwatched
                  ? 'border-white/50 bg-white/15 text-white'
                  : 'border-white/12 bg-white/[0.04] text-zinc-300'
              }`}
            >
              {lang === 'zh' ? '仅看未看' : 'Unwatched Only'}
            </button>
          )}
        </div>

        <motion.div
          key={roleFilter}
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.28, ease: CINEMA_EASE }}
          className="mt-5 grid grid-cols-3 gap-3 md:grid-cols-6 md:gap-4"
        >
          {filteredWorks.map((w) => (
            <MediaCardPoster key={w.id} item={w} showStatusDot />
          ))}
        </motion.div>
      </div>
    </div>
  );
}
