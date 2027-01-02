import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { Search, User } from 'lucide-react';
import { api, resolveMediaUrl } from '../lib/api';
import { useApp } from '../context/AppContext';
import { CinemaImage } from '../components/CinemaImage';

export function PeoplePage() {
  const { lang, user, userScope } = useApp();
  const [q, setQ] = useState('');

  const peopleQuery = useQuery({
    queryKey: ['people', userScope, q],
    queryFn: () => api.getPeople(q),
  });

  const items = peopleQuery.data?.items ?? [];

  return (
    <div className="mx-auto max-w-[1600px] px-4 pt-20 md:px-10 md:pt-24">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <h1 className="text-2xl font-bold tracking-tight text-white md:text-3xl">
          {lang === 'zh' ? '影人' : 'People'}
        </h1>
        <div className="flex items-center gap-2 rounded-full border border-white/15 bg-[#13151B] px-3.5 py-2">
          <Search className="h-4 w-4 text-zinc-400" />
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder={lang === 'zh' ? '搜索导演 / 演员' : 'Search filmmakers...'}
            className="w-44 bg-transparent text-xs text-white placeholder-zinc-500 outline-none"
          />
        </div>
      </div>

      <div className="mt-6 grid grid-cols-2 gap-3.5 sm:grid-cols-3 md:grid-cols-5 lg:grid-cols-6">
        {items.map((p) => (
          <Link
            key={p.id}
            to={`/people/${p.id}`}
            className="group overflow-hidden rounded-2xl border border-white/[0.08] bg-[#13151B] p-3 transition hover:border-white/30"
          >
            <div className="aspect-[3/4] w-full overflow-hidden rounded-xl bg-zinc-900">
              {p.profileUrl ? (
                <CinemaImage
                  src={resolveMediaUrl(p.profileUrl)}
                  alt={p.nameZh || p.nameOriginal}
                  className="h-full w-full"
                  imgClassName="object-cover object-top transition duration-500 group-hover:scale-105"
                />
              ) : (
                <div className="flex h-full w-full items-center justify-center text-zinc-600">
                  <User className="h-10 w-10" />
                </div>
              )}
            </div>
            <div className="mt-3">
              <div className="truncate text-sm font-semibold text-white">{p.nameZh || p.nameOriginal}</div>
              <div className="truncate text-[11px] text-zinc-400">{p.nameOriginal}</div>
              <div className="mt-1.5 text-[11px] text-zinc-500 tabular-nums">
                {!user
                  ? lang === 'zh' ? `收录 ${p.worksCount} 部` : `${p.worksCount} works`
                  : lang === 'zh'
                    ? `已看 ${p.watchedCount} / ${p.worksCount} 部`
                    : `${p.watchedCount}/${p.worksCount} watched`}
              </div>
            </div>
          </Link>
        ))}
      </div>
    </div>
  );
}
