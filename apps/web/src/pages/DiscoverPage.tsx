import { useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import '@fontsource/outfit/200.css';
import '@fontsource/outfit/300.css';
import '@fontsource/outfit/500.css';
import { RefreshCw, WifiOff } from 'lucide-react';
import { api } from '../lib/api';
import { getLocalDayString } from '../lib/color';
import { useApp } from '../context/AppContext';
import { CinemaLoader } from '../components/CinemaLoader';
import { DiscoverDailyHero } from '../components/discover/DiscoverDailyHero';
import { DiscoverAwardsTriptych } from '../components/discover/DiscoverAwardsTriptych';
import { DiscoverBentoGrid } from '../components/discover/DiscoverBentoGrid';
import { DiscoverStudioStage } from '../components/discover/DiscoverStudioStage';
import { DiscoverEraRail } from '../components/discover/DiscoverEraRail';
import { DiscoverPeopleHub } from '../components/discover/DiscoverPeopleHub';

function makeSeed(): string {
  return `i${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
}

export function DiscoverPage() {
  const { lang, userScope } = useApp();
  const [searchParams] = useSearchParams();
  const focusParam = searchParams.get('focus');

  const localDay = useMemo(() => getLocalDayString(), []);
  const [shuffleState, setShuffleState] = useState<{ seed: string; exclude: string[] } | null>(null);

  const discoverQuery = useQuery({
    queryKey: ['discover', userScope, localDay, shuffleState?.seed ?? ''],
    queryFn: () =>
      api.getDiscover({
        day: localDay,
        seed: shuffleState?.seed,
        exclude: shuffleState?.exclude,
      }),
    placeholderData: keepPreviousData,
  });

  useEffect(() => {
    if (focusParam === 'masters') {
      const timer = window.setTimeout(() => {
        document.getElementById('discover-masters')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }, 220);
      return () => window.clearTimeout(timer);
    }
  }, [focusParam, discoverQuery.data?.curatedDay]);

  if (discoverQuery.isLoading && !discoverQuery.data) {
    return <CinemaLoader fullPage />;
  }

  if (discoverQuery.isError && !discoverQuery.data) {
    return (
      <div className="flex min-h-[76vh] items-center justify-center px-6 pt-24">
        <div className="max-w-md rounded-3xl bg-[#13151B] p-8 text-center shadow-[0_24px_60px_rgba(0,0,0,0.8)]">
          <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-2xl bg-red-500/15 text-red-300">
            <WifiOff className="h-5 w-5" />
          </div>
          <h1 className="text-xl font-bold text-white">
            {lang === 'zh' ? '专题接口加载失败' : 'Failed to Load Curated Hub'}
          </h1>
          <p className="mt-2 text-[13px] leading-relaxed text-zinc-400">
            {lang === 'zh'
              ? '请确认后端服务运行正常，然后点击重试。'
              : 'Ensure the backend server is reachable, then retry.'}
          </p>
          <p className="mt-1.5 text-xs text-zinc-500">
            {discoverQuery.error instanceof Error ? discoverQuery.error.message : ''}
          </p>
          <button
            type="button"
            onClick={() => void discoverQuery.refetch()}
            className="mt-5 inline-flex items-center gap-2 rounded-full bg-white px-5 py-2 text-[13px] font-semibold text-[#0B0C10] hover:bg-zinc-200"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${discoverQuery.isFetching ? 'animate-spin' : ''}`} />
            {lang === 'zh' ? '重试' : 'Retry'}
          </button>
        </div>
      </div>
    );
  }

  const data = discoverQuery.data;
  if (!data || data.stats.totalItems === 0) {
    return (
      <div className="flex min-h-[70vh] flex-col items-center justify-center px-6 pt-24 text-center text-zinc-400">
        <p className="text-[14px]">{lang === 'zh' ? '片库暂无可用于策展的数据' : 'No curated titles yet'}</p>
        <Link
          to="/"
          className="mt-4 rounded-full bg-white px-5 py-2 text-[13px] font-semibold text-[#0B0C10] hover:bg-zinc-200"
        >
          {lang === 'zh' ? '返回首页' : 'Back Home'}
        </Link>
      </div>
    );
  }

  return (
    <div className="min-h-screen space-y-12 pb-10 md:space-y-16">
      {/* 1. Daily Editorial Hero */}
      <DiscoverDailyHero
        spotlights={data.spotlights}
        curatedDay={data.curatedDay}
        seed={data.seed}
        isCustomSeed={data.isCustomSeed}
        isFetching={discoverQuery.isFetching}
        lang={lang}
        onShuffle={() =>
          setShuffleState({
            seed: makeSeed(),
            exclude: data.spotlights.map((s) => s.id),
          })
        }
        onResetDay={() => setShuffleState(null)}
        resolveTargetUrl={(spot) => spot.targetUrl}
      />

      {/* 2. Awards Season Hall Triptych (kept between Hero & Bento) */}
      {data.awardsShowcase && data.awardsShowcase.length > 0 && (
        <DiscoverAwardsTriptych entries={data.awardsShowcase} lang={lang} />
      )}

      {/* 3. Today's Curated Lists (1 Featured + 4 Secondary Bento) */}
      <DiscoverBentoGrid
        collections={data.collections}
        curatedDay={data.curatedDay}
        lang={lang}
        resolveTargetUrl={(col) => col.targetUrl}
      />

      {/* 4. Studio Screening Stage + All Studios Drawer */}
      <DiscoverStudioStage
        studios={data.studios}
        allStudios={data.allStudios}
        totalStudios={data.stats.totalStudios}
        lang={lang}
      />

      {/* 5. Cinematic Timeline Rail */}
      <DiscoverEraRail
        eras={data.eras}
        lang={lang}
        resolveEraUrl={(era) => `/discover/collection/era-${encodeURIComponent(era.key)}`}
      />

      {/* 6. Screen Dreammakers (Directors / Frequent Duos / Cast) */}
      <DiscoverPeopleHub
        directors={data.directors}
        duos={data.duos}
        actors={data.actors}
        lang={lang}
        initialTab="directors"
        resolveDuoUrl={(duo) => `/discover/collection/${encodeURIComponent(duo.id)}`}
        duoCtaLabel={{ zh: '进入合作编年史', en: 'Open Collaboration Chronicle' }}
      />
    </div>
  );
}
