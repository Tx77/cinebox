import { useState } from 'react';
import { useParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { RefreshCw, User } from 'lucide-react';
import { api, resolveMediaUrl } from '../lib/api';
import { useApp } from '../context/AppContext';
import { MediaCardPoster } from '../components/MediaCardPoster';

export function PersonDetailPage() {
  const { id } = useParams();
  const personId = Number(id);
  const { lang, toast } = useApp();
  const qc = useQueryClient();
  const [onlyUnwatched, setOnlyUnwatched] = useState(false);

  const personQuery = useQuery({
    queryKey: ['person', personId],
    queryFn: () => api.getPersonDetail(personId),
    enabled: Number.isFinite(personId),
  });

  const syncMutation = useMutation({
    mutationFn: () => api.syncPerson(personId),
    onSuccess: (res) => {
      void qc.invalidateQueries({ queryKey: ['person', personId] });
      void qc.invalidateQueries({ queryKey: ['catalog'] });
      toast(`已同步 ${res.synced} 部代表作`);
    },
    onError: (err) => toast(err instanceof Error ? err.message : '同步失败'),
  });

  const person = personQuery.data;
  if (personQuery.isLoading) {
    return <div className="min-h-screen bg-[#0B0C10]" />;
  }
  if (!person) {
    return <div className="pt-28 text-center text-sm text-zinc-400">未找到该影人</div>;
  }

  const works = onlyUnwatched
    ? person.works.filter((w) => w.userState?.status !== 'watched')
    : person.works;
  const pct =
    person.stats.totalWorks > 0
      ? Math.round((person.stats.watchedWorks / person.stats.totalWorks) * 100)
      : 0;

  return (
    <div className="mx-auto max-w-[1600px] px-4 pt-20 md:px-10 md:pt-24">
      <section className="flex flex-col gap-6 rounded-3xl border border-white/[0.08] bg-[#13151B]/70 p-6 md:flex-row md:items-center md:justify-between">
        <div className="flex flex-col gap-5 sm:flex-row sm:items-center">
          <div className="aspect-[3/4] w-28 shrink-0 overflow-hidden rounded-2xl border border-white/10 bg-zinc-900 md:w-36">
            {person.profileUrl ? (
              <img
                src={resolveMediaUrl(person.profileUrl) ?? ''}
                alt={person.nameZh || person.nameOriginal}
                className="h-full w-full object-cover object-top"
              />
            ) : (
              <div className="flex h-full w-full items-center justify-center text-zinc-600">
                <User className="h-10 w-10" />
              </div>
            )}
          </div>
          <div className="max-w-xl">
            <h1 className="text-2xl font-bold text-white md:text-3xl">
              {person.nameZh || person.nameOriginal}
            </h1>
            <p className="mt-1 text-sm text-zinc-400">
              {person.nameOriginal}
              {person.knownForRole ? ` · ${person.knownForRole}` : ''}
              {person.placeOfBirth ? ` · ${person.placeOfBirth}` : ''}
            </p>
            {person.biography && (
              <p className="mt-3 line-clamp-3 text-xs leading-relaxed text-zinc-300">
                {person.biography}
              </p>
            )}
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
          </div>
        </div>

        <button
          type="button"
          disabled={syncMutation.isPending}
          onClick={() => syncMutation.mutate()}
          className="inline-flex shrink-0 items-center justify-center gap-2 rounded-full border border-white/20 bg-white/10 px-5 py-2.5 text-xs font-semibold text-white transition hover:bg-white hover:text-black disabled:opacity-50"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${syncMutation.isPending ? 'animate-spin' : ''}`} />
          {lang === 'zh' ? '一键同步代表作' : 'Sync Filmography'}
        </button>
      </section>

      <div className="mt-7 flex items-center justify-between">
        <h2 className="text-lg font-semibold text-white">
          {lang === 'zh' ? '本地收录作品' : 'Library Works'}
        </h2>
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
      </div>

      <div className="mt-5 grid grid-cols-3 gap-3 md:grid-cols-6 md:gap-4">
        {works.map((w) => (
          <MediaCardPoster key={w.id} item={w} showStatusDot />
        ))}
      </div>
    </div>
  );
}
