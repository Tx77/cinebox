import { useEffect, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AnimatePresence, motion } from 'motion/react';
import {
  CheckCircle2,
  Copy,
  Database,
  Download,
  HardDrive,
  Loader2,
  Plus,
  RefreshCw,
  Shield,
  Sparkles,
  Star,
  Trash2,
  Upload,
  Wifi,
  X,
} from 'lucide-react';
import type {
  AiPreset,
  BackupPayload,
  CopyFormat,
  CustomLinkTemplate,
  ExpandStrategy,
  RatingsProviderPreference,
} from '@cinebox/shared';
import { api } from '../lib/api';
import { copyTextSafe } from '../lib/clipboard';
import { useApp } from '../context/AppContext';
import { usePwaInstall } from '../hooks/usePwaInstall';
import { DRAWER_SPRING } from '../lib/motion';
import { CinemaSelect } from './CinemaSelect';

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

const QUOTA_LABEL: Record<string, string> = {
  tmdb: 'TMDB',
  snowball_items: '雪球',
  omdb: 'OMDb',
  mdblist: 'MDBList',
};

export function SettingsDrawer() {
  const { settingsOpen, setSettingsOpen, toast, lang, canManageCatalog, userScope } = useApp();
  const { canInstall, isStandalone, promptInstall } = usePwaInstall();
  const qc = useQueryClient();

  const configQuery = useQuery({
    queryKey: ['config', userScope],
    queryFn: api.getConfig,
    enabled: settingsOpen && canManageCatalog,
    retry: 1,
  });

  const statusQuery = useQuery({
    queryKey: ['admin-status'],
    queryFn: api.getAdminStatus,
    enabled: settingsOpen && canManageCatalog,
    retry: 1,
    refetchInterval: (q) => {
      const data = q.state.data;
      if (!data) return false;
      return data.task.running || data.jobs.pending > 0 || data.jobs.running > 0 ? 2000 : false;
    },
  });

  const lanQuery = useQuery({
    queryKey: ['lan-info'],
    queryFn: api.getLanInfo,
    enabled: settingsOpen && canManageCatalog,
    retry: 1,
  });

  const [tmdbKey, setTmdbKey] = useState('');
  const [proxyUrl, setProxyUrl] = useState('');
  const [authPassword, setAuthPassword] = useState('');
  const [copyFormat, setCopyFormat] = useState<CopyFormat>('original_year');
  const [customLinks, setCustomLinks] = useState<CustomLinkTemplate[]>([]);
  const [aiEnabled, setAiEnabled] = useState(false);
  const [aiPreset, setAiPreset] = useState<AiPreset>('deepseek');
  const [aiBaseUrl, setAiBaseUrl] = useState('https://api.deepseek.com/v1');
  const [aiApiKey, setAiApiKey] = useState('');
  const [aiModel, setAiModel] = useState('deepseek-chat');
  const [ratingsEnabled, setRatingsEnabled] = useState(false);
  const [ratingsProvider, setRatingsProvider] = useState<RatingsProviderPreference>('auto');
  const [omdbApiKey, setOmdbApiKey] = useState('');
  const [mdblistApiKey, setMdblistApiKey] = useState('');
  const [tmdbDailyLimit, setTmdbDailyLimit] = useState(1200);
  const [snowballDailyMaxItems, setSnowballDailyMaxItems] = useState(15);
  const [syncMinIntervalMinutes, setSyncMinIntervalMinutes] = useState(30);
  const [ratingsDailyLimit, setRatingsDailyLimit] = useState(800);
  const [expandBatchSize, setExpandBatchSize] = useState(180);
  const [maxLibraryItems, setMaxLibraryItems] = useState(3000);
  const [expandStrategy, setExpandStrategy] = useState<ExpandStrategy>('balanced');
  const [autoExpandDaily, setAutoExpandDaily] = useState(true);
  const [mediaCacheMaxMb, setMediaCacheMaxMb] = useState(1536);
  const [testResult, setTestResult] = useState<{ ok: boolean; message: string } | null>(null);
  const [aiTestResult, setAiTestResult] = useState<{ ok: boolean; message: string } | null>(null);
  const [ratingsTestResult, setRatingsTestResult] = useState<{ ok: boolean; message: string } | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    const c = configQuery.data;
    if (!c) return;
    setProxyUrl(c.proxyUrl);
    setCopyFormat(c.defaultCopyFormat);
    setCustomLinks(c.customLinks);
    setAiEnabled(c.ai.enabled);
    setAiPreset(c.ai.preset);
    setAiBaseUrl(c.ai.baseUrl);
    setAiModel(c.ai.model);
    if (c.ratings) {
      setRatingsEnabled(c.ratings.enabled);
      setRatingsProvider(c.ratings.provider);
    }
    if (c.limits) {
      setTmdbDailyLimit(c.limits.tmdbDailyLimit);
      setSnowballDailyMaxItems(c.limits.snowballDailyMaxItems);
      setSyncMinIntervalMinutes(c.limits.syncMinIntervalMinutes);
      setRatingsDailyLimit(c.limits.omdbDailyLimit);
      setExpandBatchSize(c.limits.expandBatchSize ?? 180);
      setMaxLibraryItems(c.limits.maxLibraryItems ?? 3000);
      setExpandStrategy(c.limits.expandStrategy ?? 'balanced');
      setAutoExpandDaily(c.limits.autoExpandDaily ?? true);
      setMediaCacheMaxMb(c.limits.mediaCacheMaxMb ?? 1536);
    }
  }, [configQuery.data]);

  const invalidateLibrary = () => {
    void qc.invalidateQueries({ queryKey: ['home'] });
    void qc.invalidateQueries({ queryKey: ['catalog'] });
    void qc.invalidateQueries({ queryKey: ['lists'] });
    void qc.invalidateQueries({ queryKey: ['people'] });
    void qc.invalidateQueries({ queryKey: ['admin-status'] });
  };

  // Auto-refresh home and library caches when a background init/sync/expand job finishes or library grows
  const prevRunningRef = useRef<boolean>(false);
  const prevTotalMediaRef = useRef<number | null>(null);
  const currentRunning = Boolean(statusQuery.data?.task.running);
  const currentTotalMedia = statusQuery.data?.stats.totalMedia ?? null;
  useEffect(() => {
    const finishedTask = prevRunningRef.current && !currentRunning;
    const grew =
      prevTotalMediaRef.current !== null &&
      currentTotalMedia !== null &&
      currentTotalMedia > prevTotalMediaRef.current;

    if (finishedTask || grew) {
      void qc.invalidateQueries({ queryKey: ['home'] });
      void qc.invalidateQueries({ queryKey: ['catalog'] });
      void qc.invalidateQueries({ queryKey: ['lists'] });
      void qc.invalidateQueries({ queryKey: ['people'] });
    }
    prevRunningRef.current = currentRunning;
    prevTotalMediaRef.current = currentTotalMedia;
  }, [currentRunning, currentTotalMedia, qc]);

  const saveConfigMutation = useMutation({
    mutationFn: () =>
      api.updateConfig({
        ...(tmdbKey.trim() ? { tmdbApiKey: tmdbKey.trim() } : {}),
        proxyUrl: proxyUrl.trim(),
        ...(authPassword ? { authPassword } : {}),
        defaultCopyFormat: copyFormat,
        customLinks,
        ai: {
          enabled: aiEnabled,
          preset: aiPreset,
          baseUrl: aiBaseUrl.trim(),
          ...(aiApiKey.trim() ? { apiKey: aiApiKey.trim() } : {}),
          model: aiModel.trim(),
        },
        ratings: {
          enabled: ratingsEnabled,
          provider: ratingsProvider,
          ...(omdbApiKey.trim() ? { omdbApiKey: omdbApiKey.trim() } : {}),
          ...(mdblistApiKey.trim() ? { mdblistApiKey: mdblistApiKey.trim() } : {}),
        },
        limits: {
          tmdbDailyLimit: Number(tmdbDailyLimit) || 1200,
          omdbDailyLimit: Number(ratingsDailyLimit) || 800,
          mdblistDailyLimit: Number(ratingsDailyLimit) || 800,
          snowballDailyMaxItems: Number(snowballDailyMaxItems) || 0,
          syncMinIntervalMinutes: Number(syncMinIntervalMinutes) || 0,
          expandBatchSize: Number(expandBatchSize) || 180,
          maxLibraryItems: Number(maxLibraryItems) || 3000,
          expandStrategy,
          autoExpandDaily,
          mediaCacheMaxMb: Number(mediaCacheMaxMb) || 1536,
        },
      }),
    onSuccess: () => {
      setTmdbKey('');
      setAiApiKey('');
      setOmdbApiKey('');
      setMdblistApiKey('');
      setAuthPassword('');
      void qc.invalidateQueries({ queryKey: ['config'] });
      void qc.invalidateQueries({ queryKey: ['admin-status'] });
      toast(lang === 'zh' ? '设置已保存' : 'Settings saved');
    },
    onError: (err) => toast(err instanceof Error ? err.message : '保存失败'),
  });

  const testRatingsMutation = useMutation({
    mutationFn: (provider: 'omdb' | 'mdblist') =>
      api.testRatings({
        provider,
        apiKey: provider === 'omdb' ? omdbApiKey.trim() || undefined : mdblistApiKey.trim() || undefined,
        proxyUrl,
      }),
    onSuccess: (res) => setRatingsTestResult(res),
    onError: (err) => setRatingsTestResult({ ok: false, message: err instanceof Error ? err.message : '测试失败' }),
  });

  const ratingsBatchMutation = useMutation({
    mutationFn: () => api.ratingsBatch(100, false),
    onSuccess: (res) => {
      void qc.invalidateQueries({ queryKey: ['admin-status'] });
      toast(res.enqueued > 0 ? `已入队 ${res.enqueued} 部待补全评分` : '当前没有待补全评分的真实条目');
    },
    onError: (err) => toast(err instanceof Error ? err.message : '入队失败'),
  });

  const importBackupMutation = useMutation({
    mutationFn: (payload: BackupPayload) => api.importBackup(payload),
    onSuccess: (res) => {
      invalidateLibrary();
      toast(
        `导入完成：恢复 ${res.restoredStates} 条状态` +
          (res.skippedStates > 0 ? `（未匹配 ${res.skippedStates}）` : '') +
          (res.restoredCollections > 0 || res.restoredCollectionItems > 0
            ? `，合集 +${res.restoredCollections} / 条目 +${res.restoredCollectionItems}`
            : '')
      );
    },
    onError: (err) => toast(err instanceof Error ? err.message : '导入失败'),
  });

  const pruneCacheMutation = useMutation({
    mutationFn: api.pruneCache,
    onSuccess: (res) => {
      void qc.invalidateQueries({ queryKey: ['admin-status'] });
      toast(
        res.removedFiles > 0
          ? `已清理 ${res.removedFiles} 个孤立文件，释放 ${formatBytes(res.freedBytes)}`
          : '当前没有可清理的孤立缓存'
      );
    },
    onError: (err) => toast(err instanceof Error ? err.message : '清理失败'),
  });

  const clearAllCacheMutation = useMutation({
    mutationFn: api.clearAllCache,
    onSuccess: (res) => {
      void qc.invalidateQueries({ queryKey: ['admin-status'] });
      toast(
        res.removedFiles > 0
          ? `已清空 ${res.removedFiles} 个缓存图片，释放 ${formatBytes(res.freedBytes)}（浏览时自动按需重下）`
          : '当前没有可清空的图片缓存'
      );
    },
    onError: (err) => toast(err instanceof Error ? err.message : '清空失败'),
  });

  const expandMutation = useMutation({
    mutationFn: () => api.expandLibrary(Number(expandBatchSize) || 40),
    onSuccess: (res) => {
      toast(res.trackLabel ? `已启动安全扩库：${res.trackLabel}` : '已启动安全扩库任务');
      void qc.invalidateQueries({ queryKey: ['admin-status'] });
    },
    onError: (err) => toast(err instanceof Error ? err.message : '扩库启动失败'),
  });

  const handleImportFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const text = await file.text();
      const json = JSON.parse(text) as BackupPayload;
      importBackupMutation.mutate(json);
    } catch {
      toast('JSON 文件解析失败');
    }
  };

  const testMutation = useMutation({
    mutationFn: () => api.testTmdb(tmdbKey || undefined, proxyUrl),
    onSuccess: (res) => setTestResult(res),
    onError: (err) => setTestResult({ ok: false, message: err instanceof Error ? err.message : '测试失败' }),
  });

  const testAiMutation = useMutation({
    mutationFn: () =>
      api.testAi({
        baseUrl: aiBaseUrl.trim(),
        apiKey: aiApiKey.trim() || undefined,
        model: aiModel.trim(),
      }),
    onSuccess: (res) => setAiTestResult(res),
    onError: (err) => setAiTestResult({ ok: false, message: err instanceof Error ? err.message : '测试失败' }),
  });

  const refineBatchMutation = useMutation({
    mutationFn: () => api.refineBatch(30, false),
    onSuccess: (res) => {
      void qc.invalidateQueries({ queryKey: ['admin-status'] });
      toast(res.enqueued > 0 ? `已入队 ${res.enqueued} 部待精修影视` : '当前没有待精修条目');
    },
    onError: (err) => toast(err instanceof Error ? err.message : '入队失败'),
  });

  const initMutation = useMutation({
    mutationFn: api.initLibrary,
    onSuccess: () => {
      toast('已启动片库初始化任务');
      void qc.invalidateQueries({ queryKey: ['admin-status'] });
    },
    onError: (err) => toast(err instanceof Error ? err.message : '启动失败'),
  });

  const syncMutation = useMutation({
    mutationFn: () => api.syncNow(false),
    onSuccess: () => {
      toast('已启动增量同步');
      void qc.invalidateQueries({ queryKey: ['admin-status'] });
    },
    onError: (err) => toast(err instanceof Error ? err.message : '启动失败'),
  });

  const seedDemoMutation = useMutation({
    mutationFn: api.seedDemo,
    onSuccess: (res) => {
      invalidateLibrary();
      toast(`已载入 ${res.count} 部演示片库`);
    },
  });

  const clearDemoMutation = useMutation({
    mutationFn: api.clearDemo,
    onSuccess: (res) => {
      invalidateLibrary();
      toast(`已清除 ${res.removed} 条演示数据`);
    },
  });

  const status = statusQuery.data;
  const task = status?.task;
  const pct = task && task.total > 0 ? Math.min(100, Math.round((task.current / task.total) * 100)) : 0;

  if (!canManageCatalog) return null;

  return (
    <AnimatePresence>
      {settingsOpen && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.2 }}
          className="fixed inset-0 z-[98] flex justify-end bg-black/65 backdrop-blur-xs"
          onClick={() => setSettingsOpen(false)}
        >
          <motion.aside
            initial={{ x: '100%' }}
            animate={{ x: 0 }}
            exit={{ x: '100%' }}
            transition={DRAWER_SPRING}
            className="glass-panel flex h-full w-full max-w-[460px] flex-col border-l border-white/10 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
        <div className="flex items-center justify-between border-b border-white/[0.08] px-5 py-4">
          <div>
            <h2 className="text-base font-semibold text-white">
              {lang === 'zh' ? '控制台与设置' : 'Console & Settings'}
            </h2>
            <p className="text-xs text-zinc-400">
              {lang === 'zh' ? '同步状态 · 代理 · AI 精修 · 局域网连接' : 'Sync · Proxy · AI · LAN'}
            </p>
          </div>
          <button
            type="button"
            onClick={() => setSettingsOpen(false)}
            className="flex h-8 w-8 items-center justify-center rounded-full text-zinc-400 hover:bg-white/10 hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex-1 space-y-4 overflow-y-auto px-5 py-4 text-sm">
          {/* 1. Library Sync */}
          <section className="rounded-2xl border border-white/[0.08] bg-white/[0.03] p-4">
            <div className="mb-3 flex items-center justify-between">
              <div className="flex items-center gap-2 font-medium text-white">
                <Database className="h-4 w-4 text-zinc-300" />
                片库同步
              </div>
              <span className="text-xs text-zinc-400 tabular-nums">
                {status ? (
                  `${status.stats.totalMedia} 部影视`
                ) : statusQuery.isError ? (
                  <span className="text-amber-300">未连接</span>
                ) : (
                  '加载中...'
                )}
              </span>
            </div>

            {!status && statusQuery.isError && (
              <div className="mb-3 space-y-2 rounded-xl border border-amber-400/20 bg-amber-500/10 p-3 text-xs text-amber-100/90">
                <p className="leading-relaxed">
                  无法连接本地后端服务，请确认已双击桌面 Cinebox 图标启动后再重试。
                </p>
                {statusQuery.error instanceof Error && statusQuery.error.message && (
                  <p className="break-all text-[11px] text-amber-200/70">
                    {statusQuery.error.message}
                  </p>
                )}
                <button
                  type="button"
                  disabled={statusQuery.isFetching}
                  onClick={() => {
                    void statusQuery.refetch();
                    void configQuery.refetch();
                    void lanQuery.refetch();
                  }}
                  className="inline-flex items-center gap-1.5 rounded-full bg-white px-3 py-1 text-[11px] font-semibold text-black transition hover:bg-zinc-200 disabled:opacity-60"
                >
                  <RefreshCw className={`h-3 w-3 ${statusQuery.isFetching ? 'animate-spin' : ''}`} />
                  重新连接
                </button>
              </div>
            )}

            {status && (
              <div className="mb-3 space-y-1.5 text-xs text-zinc-400 tabular-nums">
                <div className="flex flex-wrap gap-x-3 gap-y-1">
                  <span>电影 {status.stats.movies}</span>
                  <span>剧集 {status.stats.tv}</span>
                  <span>影人 {status.stats.people}</span>
                  <span>已精修 {status.stats.refinedCount}</span>
                  <span>IMDb 已补全 {status.stats.ratedImdbCount}</span>
                  {status.stats.demoItems > 0 && <span className="text-amber-300/90">含演示 {status.stats.demoItems}</span>}
                </div>
                {status.quotas && status.quotas.length > 0 && (
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-xl bg-black/30 px-2.5 py-1.5 text-[11px]">
                    <span className="text-zinc-500">今日配额</span>
                    {status.quotas
                      .filter((q) => {
                        if (q.provider === 'tmdb' || q.provider === 'snowball_items') return true;
                        if (q.provider === 'omdb') return Boolean(configQuery.data?.ratings?.hasOmdbApiKey);
                        if (q.provider === 'mdblist') return Boolean(configQuery.data?.ratings?.hasMdblistApiKey);
                        return false;
                      })
                      .map((q) => {
                        const low = Boolean(q.blockedUntil) || (q.limit > 0 && q.remaining <= Math.ceil(q.limit * 0.1));
                        return (
                          <span
                            key={q.provider}
                            title={q.lastError ?? undefined}
                            className={low ? 'text-amber-300' : 'text-zinc-300'}
                          >
                            {QUOTA_LABEL[q.provider] ?? q.provider} {q.used}/{q.limit}
                            {q.blockedUntil ? ' (冷静)' : ''}
                          </span>
                        );
                      })}
                  </div>
                )}
                {status.jobs && (status.jobs.pending > 0 || status.jobs.running > 0 || status.jobs.failed > 0) && (
                  <div className="flex flex-wrap gap-x-3 text-[11px] text-sky-300/90">
                    <span>后台队列：待处理 {status.jobs.pending}</span>
                    {status.jobs.running > 0 && <span>执行中 {status.jobs.running}</span>}
                    {status.jobs.failed > 0 && <span className="text-amber-300">失败 {status.jobs.failed}</span>}
                  </div>
                )}
              </div>
            )}

            {task?.running && (
              <div className="mb-3">
                <div className="mb-1 flex items-center justify-between text-[11px] text-zinc-300">
                  <span>{task.stage}</span>
                  <span className="tabular-nums">{pct}%</span>
                </div>
                <div className="h-1.5 overflow-hidden rounded-full bg-white/10">
                  <div className="h-full bg-white transition-all duration-300" style={{ width: `${pct}%` }} />
                </div>
              </div>
            )}

            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                disabled={!status || task?.running || expandMutation.isPending}
                onClick={() => expandMutation.mutate()}
                className="col-span-2 inline-flex items-center justify-center gap-1.5 rounded-xl bg-white px-3 py-2 text-xs font-semibold text-black transition hover:bg-zinc-200 disabled:opacity-50"
              >
                <Plus className="h-3.5 w-3.5" />
                安全扩充片库 (+{expandBatchSize})
              </button>
              <button
                type="button"
                disabled={!status || task?.running || syncMutation.isPending}
                onClick={() => syncMutation.mutate()}
                className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-white/15 bg-white/5 px-3 py-2 text-xs font-medium text-white transition hover:bg-white/10 disabled:opacity-50"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${task?.running ? 'animate-spin' : ''}`} />
                立即增量同步
              </button>
              <button
                type="button"
                disabled={!status || task?.running || initMutation.isPending}
                onClick={() => initMutation.mutate()}
                className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-white/15 bg-white/5 px-3 py-2 text-xs font-medium text-white transition hover:bg-white/10 disabled:opacity-50"
              >
                初始化真实片库
              </button>
              <button
                type="button"
                disabled={seedDemoMutation.isPending}
                onClick={() => seedDemoMutation.mutate()}
                className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-white/10 bg-white/[0.03] px-3 py-2 text-xs text-zinc-200 hover:bg-white/10"
              >
                加载演示片库
              </button>
              <button
                type="button"
                disabled={clearDemoMutation.isPending || (status?.stats.demoItems ?? 0) === 0}
                onClick={() => clearDemoMutation.mutate()}
                className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-white/10 bg-white/[0.03] px-3 py-2 text-xs text-zinc-300 hover:bg-red-500/15 hover:text-red-200 disabled:opacity-40"
              >
                <Trash2 className="h-3.5 w-3.5" />
                清除演示数据
              </button>
            </div>
            {status?.expand && (
              <p className="mt-2.5 text-[11px] text-zinc-500">
                下一轮巡：<span className="text-zinc-300">{status.expand.nextTrackLabel}</span>（共 {status.expand.totalTracks} 个精选维度；常规维度完成后，当日剩余 TMDB 额度将自动补齐三大奖缺失影片）
              </p>
            )}
          </section>

          {/* 2. Desktop App & LAN Mobile Connect */}
          <section className="rounded-2xl border border-white/[0.08] bg-white/[0.03] p-4 space-y-3">
            <div className="flex items-center gap-2 font-medium text-white">
              <Wifi className="h-4 w-4 text-zinc-300" />
              桌面应用与局域网连接
            </div>
            {lanQuery.data && (
              <div className="flex items-center gap-4">
                <div
                  className="h-24 w-24 shrink-0 overflow-hidden rounded-xl bg-white p-1.5 [&>svg]:h-full [&>svg]:w-full"
                  dangerouslySetInnerHTML={{ __html: lanQuery.data.qrSvg }}
                />
                <div className="min-w-0 flex-1 space-y-2">
                  <p className="text-xs text-zinc-400">手机连同一 Wi-Fi 后扫码打开，即可添加到主屏幕。</p>
                  <div className="flex items-center gap-2 rounded-lg border border-white/10 bg-black/40 px-2.5 py-1.5">
                    <span className="truncate text-xs text-zinc-200 tabular-nums">{lanQuery.data.primaryUrl}</span>
                    <button
                      type="button"
                      onClick={async () => {
                        const ok = await copyTextSafe(lanQuery.data!.primaryUrl);
                        toast(ok ? '已复制局域网地址' : '复制失败');
                      }}
                      className="shrink-0 text-zinc-400 hover:text-white"
                    >
                      <Copy className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              </div>
            )}
            <div className="border-t border-white/[0.06] pt-2.5">
              {isStandalone ? (
                <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-400/10 px-2.5 py-1 text-[11px] text-emerald-300 ring-1 ring-emerald-400/20">
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  当前已以独立应用窗口运行
                </span>
              ) : canInstall ? (
                <button
                  type="button"
                  onClick={async () => {
                    const outcome = await promptInstall();
                    if (outcome === 'accepted') toast('已安装为桌面应用');
                  }}
                  className="inline-flex w-full items-center justify-center gap-1.5 rounded-xl bg-white/[0.08] px-3 py-2 text-xs font-medium text-white ring-1 ring-white/[0.12] transition hover:bg-white/[0.14]"
                >
                  <Download className="h-3.5 w-3.5" />
                  安装为桌面应用（独立窗口）
                </button>
              ) : (
                <p className="text-[11px] leading-relaxed text-zinc-500">
                  PC 端可在 Chrome / Edge 地址栏点击「安装」以独立窗口运行；iOS Safari 点「分享 → 添加到主屏幕」。
                </p>
              )}
            </div>
          </section>

          {/* 3. TMDB & Proxy */}
          <section className="rounded-2xl border border-white/[0.08] bg-white/[0.03] p-4 space-y-3">
            <div className="flex items-center justify-between">
              <span className="font-medium text-white">TMDB 与分流代理</span>
              {configQuery.data?.hasTmdbApiKey && (
                <span className="text-[11px] text-emerald-400">已配置 {configQuery.data.tmdbApiKeyMasked}</span>
              )}
            </div>
            <div>
              <label className="mb-1 block text-xs text-zinc-400">TMDB API Key / Bearer Token</label>
              <input
                type="password"
                value={tmdbKey}
                onChange={(e) => setTmdbKey(e.target.value)}
                placeholder={configQuery.data?.hasTmdbApiKey ? '留空保持不变' : '粘贴 v3 Key 或 Read Access Token'}
                className="w-full rounded-xl border border-white/10 bg-black/40 px-3 py-2 text-xs text-white placeholder-zinc-500 outline-none focus:border-white/30"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs text-zinc-400">海外代理地址（仅 TMDB / 图片走代理）</label>
              <input
                type="text"
                value={proxyUrl}
                onChange={(e) => setProxyUrl(e.target.value)}
                placeholder="例如 http://127.0.0.1:7890 或 socks5://127.0.0.1:7891"
                className="w-full rounded-xl border border-white/10 bg-black/40 px-3 py-2 text-xs text-white placeholder-zinc-500 outline-none focus:border-white/30"
              />
            </div>
            <div className="flex items-center justify-between gap-2">
              <button
                type="button"
                disabled={testMutation.isPending}
                onClick={() => testMutation.mutate()}
                className="inline-flex items-center gap-1.5 rounded-xl border border-white/15 bg-white/5 px-3 py-1.5 text-xs text-zinc-200 hover:bg-white/10"
              >
                {testMutation.isPending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <CheckCircle2 className="h-3.5 w-3.5" />}
                测试 TMDB 连通性
              </button>
              {testResult && (
                <span className={`truncate text-xs ${testResult.ok ? 'text-emerald-400' : 'text-amber-300'}`}>
                  {testResult.message}
                </span>
              )}
            </div>

            <div className="border-t border-white/[0.06] pt-3">
              <div className="mb-2 flex items-center justify-between">
                <span className="text-xs font-medium text-zinc-200">防封限流上限</span>
                <span className="text-[10px] text-zinc-500">自动串行节流 · 429 退避熔断</span>
              </div>
              <div className="grid grid-cols-2 gap-2 tabular-nums">
                <div>
                  <label className="mb-1 block text-[11px] text-zinc-400">TMDB 日上限</label>
                  <input
                    type="number"
                    min={100}
                    max={3000}
                    value={tmdbDailyLimit}
                    onChange={(e) => setTmdbDailyLimit(Number(e.target.value))}
                    className="w-full rounded-xl border border-white/10 bg-black/40 px-2.5 py-1.5 text-xs text-white outline-none focus:border-white/30"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[11px] text-zinc-400">雪球日上限（部）</label>
                  <input
                    type="number"
                    min={0}
                    max={50}
                    value={snowballDailyMaxItems}
                    onChange={(e) => setSnowballDailyMaxItems(Number(e.target.value))}
                    className="w-full rounded-xl border border-white/10 bg-black/40 px-2.5 py-1.5 text-xs text-white outline-none focus:border-white/30"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[11px] text-zinc-400">同步最小间隔（分）</label>
                  <input
                    type="number"
                    min={0}
                    max={720}
                    value={syncMinIntervalMinutes}
                    onChange={(e) => setSyncMinIntervalMinutes(Number(e.target.value))}
                    className="w-full rounded-xl border border-white/10 bg-black/40 px-2.5 py-1.5 text-xs text-white outline-none focus:border-white/30"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[11px] text-zinc-400">评分日上限（OMDb/MDB）</label>
                  <input
                    type="number"
                    min={50}
                    max={950}
                    value={ratingsDailyLimit}
                    onChange={(e) => setRatingsDailyLimit(Number(e.target.value))}
                    className="w-full rounded-xl border border-white/10 bg-black/40 px-2.5 py-1.5 text-xs text-white outline-none focus:border-white/30"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[11px] text-zinc-400">单次扩库数（部）</label>
                  <input
                    type="number"
                    min={10}
                    max={300}
                    value={expandBatchSize}
                    onChange={(e) => setExpandBatchSize(Number(e.target.value))}
                    className="w-full rounded-xl border border-white/10 bg-black/40 px-2.5 py-1.5 text-xs text-white outline-none focus:border-white/30"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[11px] text-zinc-400">目标总库容上限（部）</label>
                  <input
                    type="number"
                    min={200}
                    max={20000}
                    value={maxLibraryItems}
                    onChange={(e) => setMaxLibraryItems(Number(e.target.value))}
                    className="w-full rounded-xl border border-white/10 bg-black/40 px-2.5 py-1.5 text-xs text-white outline-none focus:border-white/30"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[11px] text-zinc-400">图片缓存上限（MB）</label>
                  <input
                    type="number"
                    min={200}
                    max={20480}
                    value={mediaCacheMaxMb}
                    onChange={(e) => setMediaCacheMaxMb(Number(e.target.value))}
                    className="w-full rounded-xl border border-white/10 bg-black/40 px-2.5 py-1.5 text-xs text-white outline-none focus:border-white/30"
                  />
                </div>
              </div>
              <div className="mt-2.5">
                <label className="mb-1 block text-[11px] text-zinc-400">每日扩库拉取策略</label>
                <CinemaSelect
                  value={expandStrategy}
                  onValueChange={(v) => setExpandStrategy(v as ExpandStrategy)}
                  size="md"
                  className="w-full"
                  ariaLabel="每日扩库拉取策略"
                  options={[
                    { value: 'balanced', label: '均衡混拉（新片 45% + 经典 35% + 各国 20%）' },
                    { value: 'latest_first', label: '追新优先（新片 75% + 经典 15% + 各国 10%）' },
                    { value: 'classics_first', label: '经典优先（经典 50% + 各国 25% + 新片 25%）' },
                  ]}
                />
              </div>
              <label className="mt-2.5 flex cursor-pointer items-center justify-between text-[11px] text-zinc-300">
                <span>开机当日自动安全扩库</span>
                <input
                  type="checkbox"
                  checked={autoExpandDaily}
                  onChange={(e) => setAutoExpandDaily(e.target.checked)}
                  className="dark-toggle"
                />
              </label>
              <p className="mt-1.5 text-[10px] text-zinc-500">近期已同步条目自动跳过；手动搜索预留少量交互额度。</p>
            </div>
          </section>

          {/* 3.5 Multi-source Ratings (OMDb / MDBList) */}
          <section className="rounded-2xl border border-white/[0.08] bg-white/[0.03] p-4 space-y-3">
            <div className="flex items-center justify-between">
              <span className="inline-flex items-center gap-2 font-medium text-white">
                <Star className="h-4 w-4 text-zinc-300" />
                多源评分增强（MDBList / OMDb）
              </span>
              <input
                type="checkbox"
                checked={ratingsEnabled}
                onChange={(e) => setRatingsEnabled(e.target.checked)}
                className="dark-toggle"
              />
            </div>
            <p className="text-[11px] leading-relaxed text-zinc-400">
              推荐填写免费 MDBList API Key（1000 次/天）：单次请求可拉齐 IMDb + 烂番茄影评/爆米花观众分 + Metacritic + Letterboxd + 票数，并按评分高低优先补全百强榜。
            </p>
            <div className="flex gap-2">
              {([
                { key: 'auto', label: '自动优先' },
                { key: 'mdblist', label: 'MDBList' },
                { key: 'omdb', label: 'OMDb' },
              ] as const).map((p) => (
                <button
                  key={p.key}
                  type="button"
                  onClick={() => setRatingsProvider(p.key)}
                  className={`rounded-full border px-3 py-1 text-xs transition ${
                    ratingsProvider === p.key
                      ? 'border-white/50 bg-white text-black font-medium'
                      : 'border-white/10 bg-white/[0.03] text-zinc-300 hover:bg-white/10'
                  }`}
                >
                  {p.label}
                </button>
              ))}
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="mb-1 block text-[11px] text-zinc-400">
                  OMDb API Key
                  {configQuery.data?.ratings?.hasOmdbApiKey && (
                    <span className="ml-1 text-emerald-400">已配</span>
                  )}
                </label>
                <input
                  type="password"
                  value={omdbApiKey}
                  onChange={(e) => setOmdbApiKey(e.target.value)}
                  placeholder={configQuery.data?.ratings?.omdbApiKeyMasked || '免费 1000/天'}
                  className="w-full rounded-xl border border-white/10 bg-black/40 px-2.5 py-2 text-xs text-white placeholder-zinc-500 outline-none focus:border-white/30"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] text-zinc-400">
                  MDBList API Key
                  {configQuery.data?.ratings?.hasMdblistApiKey && (
                    <span className="ml-1 text-emerald-400">已配</span>
                  )}
                </label>
                <input
                  type="password"
                  value={mdblistApiKey}
                  onChange={(e) => setMdblistApiKey(e.target.value)}
                  placeholder={configQuery.data?.ratings?.mdblistApiKeyMasked || '免费 1000/天'}
                  className="w-full rounded-xl border border-white/10 bg-black/40 px-2.5 py-2 text-xs text-white placeholder-zinc-500 outline-none focus:border-white/30"
                />
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2 pt-0.5">
              <button
                type="button"
                disabled={testRatingsMutation.isPending}
                onClick={() => testRatingsMutation.mutate('omdb')}
                className="inline-flex items-center gap-1.5 rounded-xl bg-white/[0.06] px-2.5 py-1.5 text-xs text-zinc-200 ring-1 ring-white/[0.08] hover:bg-white/[0.12]"
              >
                测试 OMDb
              </button>
              <button
                type="button"
                disabled={testRatingsMutation.isPending}
                onClick={() => testRatingsMutation.mutate('mdblist')}
                className="inline-flex items-center gap-1.5 rounded-xl bg-white/[0.06] px-2.5 py-1.5 text-xs text-zinc-200 ring-1 ring-white/[0.08] hover:bg-white/[0.12]"
              >
                测试 MDBList
              </button>
              <button
                type="button"
                disabled={ratingsBatchMutation.isPending}
                onClick={() => ratingsBatchMutation.mutate()}
                className="inline-flex items-center gap-1.5 rounded-xl bg-white/[0.06] px-2.5 py-1.5 text-xs text-zinc-200 ring-1 ring-white/[0.08] hover:bg-white/[0.12]"
              >
                补全前 100 部
              </button>
            </div>
            {ratingsTestResult && (
              <p className={`text-xs ${ratingsTestResult.ok ? 'text-emerald-400' : 'text-amber-300'}`}>
                {ratingsTestResult.message}
              </p>
            )}
          </section>

          {/* 4. AI OpenAI-compatible Config */}
          <section className="rounded-2xl border border-white/[0.08] bg-white/[0.03] p-4 space-y-3">
            <div className="flex items-center justify-between">
              <span className="inline-flex items-center gap-2 font-medium text-white">
                <Sparkles className="h-4 w-4 text-zinc-300" />
                AI 文案精修（OpenAI 兼容）
              </span>
              <input
                type="checkbox"
                checked={aiEnabled}
                onChange={(e) => setAiEnabled(e.target.checked)}
                className="dark-toggle"
              />
            </div>
            <div className="flex gap-2">
              {([
                { key: 'deepseek', label: 'DeepSeek', url: 'https://api.deepseek.com/v1', model: 'deepseek-chat' },
                { key: 'ollama', label: '本地 Ollama', url: 'http://127.0.0.1:11434/v1', model: 'qwen2.5:7b' },
                { key: 'custom', label: '自定义', url: aiBaseUrl, model: aiModel },
              ] as const).map((p) => (
                <button
                  key={p.key}
                  type="button"
                  onClick={() => {
                    setAiPreset(p.key);
                    if (p.key !== 'custom') {
                      setAiBaseUrl(p.url);
                      setAiModel(p.model);
                    }
                  }}
                  className={`rounded-full border px-3 py-1 text-xs transition ${
                    aiPreset === p.key
                      ? 'border-white/50 bg-white text-black font-medium'
                      : 'border-white/10 bg-white/[0.03] text-zinc-300 hover:bg-white/10'
                  }`}
                >
                  {p.label}
                </button>
              ))}
            </div>
            <input
              type="text"
              value={aiBaseUrl}
              onChange={(e) => setAiBaseUrl(e.target.value)}
              placeholder="Base URL"
              className="w-full rounded-xl border border-white/10 bg-black/40 px-3 py-2 text-xs text-white outline-none focus:border-white/30"
            />
            <div className="grid grid-cols-2 gap-2">
              <input
                type="text"
                value={aiModel}
                onChange={(e) => setAiModel(e.target.value)}
                placeholder="Model name"
                className="w-full rounded-xl border border-white/10 bg-black/40 px-3 py-2 text-xs text-white outline-none focus:border-white/30"
              />
              <input
                type="password"
                value={aiApiKey}
                onChange={(e) => setAiApiKey(e.target.value)}
                placeholder={configQuery.data?.ai.hasApiKey ? '已保存 Key' : 'API Key（Ollama 可留空）'}
                className="w-full rounded-xl border border-white/10 bg-black/40 px-3 py-2 text-xs text-white placeholder-zinc-500 outline-none focus:border-white/30"
              />
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={testAiMutation.isPending}
                  onClick={() => testAiMutation.mutate()}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-white/[0.06] px-3 py-1.5 text-xs text-zinc-200 ring-1 ring-white/[0.08] hover:bg-white/[0.12]"
                >
                  {testAiMutation.isPending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <CheckCircle2 className="h-3.5 w-3.5" />}
                  测试 AI 连通
                </button>
                <button
                  type="button"
                  disabled={refineBatchMutation.isPending}
                  onClick={() => refineBatchMutation.mutate()}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-white/[0.06] px-3 py-1.5 text-xs text-zinc-200 ring-1 ring-white/[0.08] hover:bg-white/[0.12]"
                >
                  <Sparkles className="h-3.5 w-3.5" />
                  批量精修
                </button>
              </div>
              {aiTestResult && (
                <span className={`truncate text-xs ${aiTestResult.ok ? 'text-emerald-400' : 'text-amber-300'}`}>
                  {aiTestResult.message}
                </span>
              )}
            </div>
          </section>

          {/* 5. Copy Format, Custom Links & Auth */}
          <section className="rounded-2xl border border-white/[0.08] bg-white/[0.03] p-4 space-y-3">
            <div className="flex items-center gap-2 font-medium text-white">
              <Shield className="h-4 w-4 text-zinc-300" />
              偏好、自定义外链与访问保护
            </div>

            <div>
              <label className="mb-1.5 block text-xs text-zinc-400">默认复制格式</label>
              <CinemaSelect
                value={copyFormat}
                onValueChange={(v) => setCopyFormat(v as CopyFormat)}
                size="md"
                className="w-full"
                ariaLabel="默认复制格式"
                options={[
                  { value: 'original_year', label: '原文片名 + 年份' },
                  { value: 'zh', label: '中文片名 + 年份' },
                  { value: 'imdb_id', label: 'IMDb ID (tt...)' },
                ]}
              />
            </div>

            <div>
              <div className="mb-1.5 flex items-center justify-between">
                <label className="text-xs text-zinc-400">自定义外部快捷跳转</label>
                <button
                  type="button"
                  onClick={() =>
                    setCustomLinks((prev) => [
                      ...prev,
                      { id: String(Date.now()), label: '自定义搜索', urlTemplate: 'https://example.com/search?q={title_original}' },
                    ])
                  }
                  className="inline-flex items-center gap-1 text-[11px] text-zinc-200 hover:text-white"
                >
                  <Plus className="h-3 w-3" /> 添加
                </button>
              </div>
              <div className="space-y-2">
                {customLinks.map((lk, idx) => (
                  <div key={lk.id} className="flex items-center gap-1.5">
                    <input
                      value={lk.label}
                      onChange={(e) => {
                        const next = [...customLinks];
                        next[idx] = { ...lk, label: e.target.value };
                        setCustomLinks(next);
                      }}
                      className="w-24 rounded-lg border border-white/10 bg-black/40 px-2 py-1.5 text-xs text-white outline-none"
                    />
                    <input
                      value={lk.urlTemplate}
                      onChange={(e) => {
                        const next = [...customLinks];
                        next[idx] = { ...lk, urlTemplate: e.target.value };
                        setCustomLinks(next);
                      }}
                      className="min-w-0 flex-1 rounded-lg border border-white/10 bg-black/40 px-2 py-1.5 text-xs text-white outline-none"
                    />
                    <button
                      type="button"
                      onClick={() => setCustomLinks((prev) => prev.filter((x) => x.id !== lk.id))}
                      className="text-zinc-500 hover:text-red-300"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </div>
                ))}
              </div>
              <p className="mt-1 text-[10px] text-zinc-500">可用占位符：{'{title_original}'} {'{title_zh}'} {'{year}'} {'{imdb_id}'}</p>
            </div>

            <div>
              <label className="mb-1 block text-xs text-zinc-400">
                访问口令（上云推荐；当前：{configQuery.data?.authEnabled ? '已开启' : '免登'}）
              </label>
              <input
                type="password"
                value={authPassword}
                onChange={(e) => setAuthPassword(e.target.value)}
                placeholder="输入新口令（留空保持不变）"
                className="w-full rounded-xl border border-white/10 bg-black/40 px-3 py-2 text-xs text-white placeholder-zinc-500 outline-none"
              />
            </div>
          </section>

          {/* 6. Backup & Media Cache Governance */}
          <section className="rounded-2xl border border-white/[0.08] bg-white/[0.03] p-4 space-y-3">
            <div className="flex items-center justify-between">
              <span className="inline-flex items-center gap-2 font-medium text-white">
                <HardDrive className="h-4 w-4 text-zinc-300" />
                数据备份与媒体缓存
              </span>
              {status?.cache && (
                <span className="text-[11px] text-zinc-400 tabular-nums">
                  {status.cache.totalFiles} 个文件 · {formatBytes(status.cache.totalBytes)}
                </span>
              )}
            </div>
            {status?.cache && status.cache.orphanFiles > 0 && (
              <p className="text-[11px] text-amber-300/90 tabular-nums">
                检测到 {status.cache.orphanFiles} 个无引用孤立缓存文件（{formatBytes(status.cache.orphanBytes)}）
              </p>
            )}
            <input
              ref={fileInputRef}
              type="file"
              accept="application/json,.json"
              className="hidden"
              onChange={handleImportFileChange}
            />
            <div className="grid grid-cols-2 gap-2">
              <a
                href={api.getExportListsUrl()}
                download
                className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-white/[0.06] px-3 py-2 text-xs text-zinc-200 ring-1 ring-white/[0.08] transition hover:bg-white/[0.12]"
              >
                <Download className="h-3.5 w-3.5" />
                导出片单 JSON
              </a>
              <button
                type="button"
                disabled={importBackupMutation.isPending}
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-white/[0.06] px-3 py-2 text-xs text-zinc-200 ring-1 ring-white/[0.08] transition hover:bg-white/[0.12] disabled:opacity-50"
              >
                <Upload className="h-3.5 w-3.5" />
                导入片单 JSON
              </button>
              <a
                href={api.getBackupDbUrl()}
                download
                className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-white/10 bg-white/[0.03] px-3 py-2 text-xs text-zinc-200 transition hover:bg-white/10"
              >
                <Database className="h-3.5 w-3.5" />
                下载数据库 (.db)
              </a>
              <button
                type="button"
                disabled={pruneCacheMutation.isPending || (status?.cache?.orphanFiles ?? 0) === 0}
                onClick={() => pruneCacheMutation.mutate()}
                className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-white/10 bg-white/[0.03] px-3 py-2 text-xs text-zinc-300 transition hover:bg-white/10 disabled:opacity-40"
              >
                <Trash2 className="h-3.5 w-3.5" />
                清理孤立缓存
              </button>
              <button
                type="button"
                disabled={clearAllCacheMutation.isPending || (status?.cache?.totalFiles ?? 0) === 0}
                onClick={() => clearAllCacheMutation.mutate()}
                className="col-span-2 inline-flex items-center justify-center gap-1.5 rounded-xl border border-white/10 bg-white/[0.03] px-3 py-2 text-xs text-zinc-300 transition hover:bg-red-500/15 hover:text-red-200 disabled:opacity-40"
              >
                <Trash2 className="h-3.5 w-3.5" />
                清空图片缓存（数据库保留，浏览时重下）
              </button>
            </div>
          </section>

          {/* TMDB Compliance Attribution */}
          <p className="px-1 pb-1 text-[11px] leading-relaxed text-zinc-500">
            数据声明：本产品使用 TMDB API，但未获得 TMDB 的认可或认证（This product uses the TMDB API but is not endorsed or certified by TMDB）。仅用于个人片单与资料聚合，不提供播放或下载。
          </p>
        </div>

        <div className="border-t border-white/[0.08] px-5 py-3.5">
          <button
            type="button"
            disabled={saveConfigMutation.isPending}
            onClick={() => saveConfigMutation.mutate()}
            className="flex w-full items-center justify-center gap-2 rounded-full bg-white py-2.5 text-sm font-semibold text-black transition hover:bg-zinc-200 disabled:opacity-50"
          >
            {saveConfigMutation.isPending && <Loader2 className="h-4 w-4 animate-spin" />}
            保存设置
          </button>
        </div>
          </motion.aside>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
