import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AnimatePresence, motion } from 'motion/react';
import {
  CheckCircle2,
  Copy,
  Database,
  Loader2,
  Plus,
  RefreshCw,
  Shield,
  Sparkles,
  Trash2,
  Wifi,
  X,
} from 'lucide-react';
import type { AiPreset, CopyFormat, CustomLinkTemplate } from '@cinebox/shared';
import { api } from '../lib/api';
import { copyTextSafe } from '../lib/clipboard';
import { useApp } from '../context/AppContext';
import { DRAWER_SPRING } from '../lib/motion';
import { CinemaSelect } from './CinemaSelect';

export function SettingsDrawer() {
  const { settingsOpen, setSettingsOpen, toast, lang } = useApp();
  const qc = useQueryClient();

  const configQuery = useQuery({
    queryKey: ['config'],
    queryFn: api.getConfig,
    enabled: settingsOpen,
  });

  const statusQuery = useQuery({
    queryKey: ['admin-status'],
    queryFn: api.getAdminStatus,
    enabled: settingsOpen,
    refetchInterval: (q) => (q.state.data?.task.running ? 1500 : false),
  });

  const lanQuery = useQuery({
    queryKey: ['lan-info'],
    queryFn: api.getLanInfo,
    enabled: settingsOpen,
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
  const [testResult, setTestResult] = useState<{ ok: boolean; message: string } | null>(null);
  const [aiTestResult, setAiTestResult] = useState<{ ok: boolean; message: string } | null>(null);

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
  }, [configQuery.data]);

  const invalidateLibrary = () => {
    void qc.invalidateQueries({ queryKey: ['home'] });
    void qc.invalidateQueries({ queryKey: ['catalog'] });
    void qc.invalidateQueries({ queryKey: ['lists'] });
    void qc.invalidateQueries({ queryKey: ['people'] });
    void qc.invalidateQueries({ queryKey: ['admin-status'] });
  };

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
      }),
    onSuccess: () => {
      setTmdbKey('');
      setAiApiKey('');
      setAuthPassword('');
      void qc.invalidateQueries({ queryKey: ['config'] });
      toast(lang === 'zh' ? '设置已保存' : 'Settings saved');
    },
    onError: (err) => toast(err instanceof Error ? err.message : '保存失败'),
  });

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
    mutationFn: api.syncNow,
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
                {status ? `${status.stats.totalMedia} 部影视` : '加载中'}
              </span>
            </div>

            {status && (
              <div className="mb-3 space-y-1.5 text-xs text-zinc-400 tabular-nums">
                <div className="flex flex-wrap gap-x-3 gap-y-1">
                  <span>电影 {status.stats.movies}</span>
                  <span>剧集 {status.stats.tv}</span>
                  <span>影人 {status.stats.people}</span>
                  <span>已精修 {status.stats.refinedCount}</span>
                  {status.stats.demoItems > 0 && <span className="text-amber-300/90">含演示 {status.stats.demoItems}</span>}
                </div>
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
                disabled={task?.running || syncMutation.isPending}
                onClick={() => syncMutation.mutate()}
                className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-white px-3 py-2 text-xs font-semibold text-black transition hover:bg-zinc-200 disabled:opacity-50"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${task?.running ? 'animate-spin' : ''}`} />
                立即增量同步
              </button>
              <button
                type="button"
                disabled={task?.running || initMutation.isPending}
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
          </section>

          {/* 2. LAN Mobile Connect */}
          <section className="rounded-2xl border border-white/[0.08] bg-white/[0.03] p-4">
            <div className="mb-3 flex items-center gap-2 font-medium text-white">
              <Wifi className="h-4 w-4 text-zinc-300" />
              局域网手机连接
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
