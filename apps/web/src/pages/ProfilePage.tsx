import { useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import '@fontsource/outfit/200.css';
import '@fontsource/outfit/300.css';
import '@fontsource/outfit/400.css';
import '@fontsource/outfit/500.css';
import '@fontsource/outfit/600.css';
import {
  ChevronRight,
  Download,
  Laptop,
  LogOut,
  Pencil,
  Plus,
  Settings,
  Smartphone,
  Upload,
  User,
} from 'lucide-react';
import type { BackupPayload, CopyFormat, MediaType } from '@cinebox/shared';
import { api, resolveMediaUrl } from '../lib/api';
import { getDisplayTitles } from '../lib/clipboard';
import { useApp } from '../context/AppContext';
import { CinemaImage } from '../components/CinemaImage';
import { CinemaLoader } from '../components/CinemaLoader';
import { EditProfileModal } from '../components/profile/EditProfileModal';
import { AdminInvitesCard } from '../components/profile/AdminInvitesCard';

const MAX_IMPORT_BYTES = 2 * 1024 * 1024;

function formatShortDate(iso: string | null | undefined): string {
  if (!iso) return '--.--';
  const m = iso.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!m) return iso.slice(0, 10);
  return `${m[2]}.${m[3]}`;
}

export function ProfilePage() {
  const {
    lang,
    user,
    userScope,
    authLoading,
    catalogReadOnly,
    canManageCatalog,
    openAuthModal,
    applyAuthUser,
    setSettingsOpen,
    toast,
  } = useApp();
  const qc = useQueryClient();
  const navigate = useNavigate();
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [editState, setEditState] = useState<{ open: boolean; tab: 'profile' | 'favorites' | 'visual' }>({
    open: false,
    tab: 'profile',
  });

  const profileQuery = useQuery({
    queryKey: ['profile', userScope],
    queryFn: api.getProfile,
    enabled: Boolean(user),
    staleTime: 30_000,
  });

  const sessionsQuery = useQuery({
    queryKey: ['profile-sessions', userScope],
    queryFn: api.getProfileSessions,
    enabled: Boolean(user),
    staleTime: 30_000,
  });

  const updateProfileMutation = useMutation({
    mutationFn: (payload: {
      displayName: string;
      bio: string | null;
      avatarUrl: string | null;
      bannerTmdbId: number | null;
      bannerMediaType: MediaType | null;
      favoriteMedia: { tmdbId: number; mediaType: MediaType }[];
      defaultCopyFormat: CopyFormat;
    }) => api.updateProfile(payload),
    onSuccess: (res) => {
      setEditState({ open: false, tab: 'profile' });
      qc.setQueryData(['auth-me'], (prev: any) => (prev ? { ...prev, user: res.user } : prev));
      void qc.invalidateQueries({ queryKey: ['profile'] });
      toast(lang === 'zh' ? '档案已保存' : 'Profile updated');
    },
    onError: (err) => toast(err instanceof Error ? err.message : '保存失败'),
  });

  const revokeSessionMutation = useMutation({
    mutationFn: (id: number | 'others') => api.revokeProfileSession(id),
    onSuccess: async (res, target) => {
      if (res.revokedCurrent) {
        await applyAuthUser(null);
        navigate('/', { replace: true });
        return;
      }
      void qc.invalidateQueries({ queryKey: ['profile-sessions'] });
      void qc.invalidateQueries({ queryKey: ['profile'] });
      toast(
        target === 'others'
          ? lang === 'zh'
            ? `已退出其他 ${res.removedCount} 台设备`
            : `Signed out ${res.removedCount} other device(s)`
          : lang === 'zh'
            ? '已踢出该设备会话'
            : 'Session revoked'
      );
    },
    onError: (err) => toast(err instanceof Error ? err.message : '操作失败'),
  });

  const importMutation = useMutation({
    mutationFn: (payload: BackupPayload) => api.importProfile(payload),
    onSuccess: (res) => {
      void qc.invalidateQueries({ queryKey: ['profile'] });
      void qc.invalidateQueries({ queryKey: ['lists'] });
      void qc.invalidateQueries({ queryKey: ['home'] });
      void qc.invalidateQueries({ queryKey: ['catalog'] });
      toast(
        lang === 'zh'
          ? `导入完成：${res.restoredStates} 条状态，${res.restoredCollections} 个新合集`
          : `Imported ${res.restoredStates} states, ${res.restoredCollections} collections`
      );
    },
    onError: (err) => toast(err instanceof Error ? err.message : '导入失败'),
  });

  const handleLogout = async () => {
    try {
      await api.logout();
    } catch {
      // still clear local cache
    }
    await applyAuthUser(null);
    toast(lang === 'zh' ? '已合上记录' : 'Signed out');
    navigate('/', { replace: true });
  };

  const handleImportFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (file.size > MAX_IMPORT_BYTES) {
      toast(lang === 'zh' ? '文件不能超过 2MB' : 'File must be under 2MB');
      return;
    }
    try {
      const text = await file.text();
      const parsed = JSON.parse(text) as BackupPayload;
      importMutation.mutate(parsed);
    } catch {
      toast(lang === 'zh' ? '无法解析该 JSON 文件' : 'Invalid JSON file');
    }
  };

  if (!authLoading && !user) {
    return (
      <div className="relative flex min-h-[78vh] items-center justify-center overflow-hidden px-5 pt-24">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0"
          style={{
            background:
              'radial-gradient(56% 42% at 50% 34%, rgba(232,207,156,0.08) 0%, rgba(255,255,255,0.02) 40%, rgba(11,12,16,0) 75%)',
          }}
        />
        <div className="relative z-10 max-w-md text-center">
          <div className="mx-auto mb-6 flex h-14 w-14 items-center justify-center rounded-2xl bg-white/[0.06] text-[#E8CF9C]">
            <User className="h-6 w-6" strokeWidth={1.6} />
          </div>
          <h1 className="text-[28px] font-bold tracking-tight text-white">
            {lang === 'zh' ? '一页观影手记' : 'Your Film Journal'}
          </h1>
          <p className="mt-3 text-[14px] leading-relaxed text-zinc-400">
            {lang === 'zh'
              ? '记下四部银幕挚爱，慢慢攒出自己的偏好与常看导演——当然，只来找片也完全够用。'
              : 'Keep your four favorites and let your taste spectrum grow naturally — or simply use Cinebox to discover films.'}
          </p>
          <div className="mt-7 flex flex-wrap items-center justify-center gap-3">
            <button
              type="button"
              onClick={() => openAuthModal('login')}
              className="rounded-full bg-white px-7 py-2.5 text-[14px] font-semibold text-[#0B0C10] transition hover:bg-zinc-200"
            >
              {lang === 'zh' ? '打开记录' : 'Open Film Log'}
            </button>
            <Link
              to="/catalog"
              className="rounded-full bg-white/[0.08] px-6 py-2.5 text-[14px] font-medium text-zinc-200 transition hover:bg-white/[0.14] hover:text-white"
            >
              {lang === 'zh' ? '去逛片库' : 'Browse Catalog'}
            </Link>
          </div>
        </div>
      </div>
    );
  }

  if (authLoading || (profileQuery.isLoading && !profileQuery.data)) {
    return <CinemaLoader fullPage />;
  }

  const data = profileQuery.data;
  if (!data) {
    return (
      <div className="flex min-h-[70vh] items-center justify-center pt-24 text-[14px] text-zinc-400">
        {lang === 'zh' ? '暂时无法加载档案信息' : 'Unable to load profile'}
      </div>
    );
  }

  const { stats, favorites, recentDiary, genreSpectrum, topDirectors } = data;
  const sessions = sessionsQuery.data?.items ?? [];
  const otherSessionsCount = sessions.filter((s) => !s.isCurrent).length;
  const maxGenrePct = genreSpectrum.reduce((m, g) => Math.max(m, g.percent), 1);

  return (
    <div className="min-h-screen bg-[#0B0C10] pb-16">
      {/* Full-bleed ambient hero header (.cinema-scrim-mask) */}
      <section className="relative overflow-hidden pt-24 pb-10 md:pt-28 md:pb-12">
        {data.bannerUrl ? (
          <div className="cinema-scrim-mask pointer-events-none absolute inset-x-0 top-0 bottom-0 overflow-hidden">
            <CinemaImage
              src={resolveMediaUrl(data.bannerUrl, 1600)}
              alt={data.bannerMediaTitle || data.user.displayName}
              priority
              className="h-full w-full"
              imgClassName="object-cover object-center opacity-44"
            />
          </div>
        ) : (
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0"
            style={{
              background:
                'radial-gradient(64% 60% at 24% 18%, rgba(232,207,156,0.11) 0%, rgba(255,255,255,0.03) 38%, rgba(11,12,16,0) 76%)',
            }}
          />
        )}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0"
          style={{
            background:
              'linear-gradient(to top, #0B0C10 0%, rgba(11,12,16,0.72) 52%, rgba(11,12,16,0.48) 100%)',
          }}
        />

        <div className="relative z-10 mx-auto max-w-[1600px] px-4 md:px-10">
          <div className="flex flex-col gap-6 lg:flex-row lg:items-end lg:justify-between">
            {/* Avatar + Name + Bio */}
            <div className="flex flex-col gap-5 sm:flex-row sm:items-center">
              <div className="flex h-20 w-20 shrink-0 items-center justify-center overflow-hidden rounded-full bg-[#181B24] font-['Outfit',sans-serif] text-[30px] font-semibold text-white shadow-[0_18px_46px_rgba(0,0,0,0.78)] md:h-24 md:w-24 md:text-[34px]">
                {data.user.avatarUrl ? (
                  <img
                    src={resolveMediaUrl(data.user.avatarUrl, 320) ?? ''}
                    alt={data.user.displayName}
                    className="h-full w-full object-cover object-top"
                  />
                ) : (
                  <span>{(data.user.displayName || data.user.username).slice(0, 1).toUpperCase()}</span>
                )}
              </div>

              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2.5">
                  <h1 className="text-[28px] font-bold tracking-tight text-white md:text-[36px]">
                    {data.user.displayName}
                  </h1>
                  {data.user.role === 'admin' && (
                    <span className="rounded-full bg-[#E8CF9C]/16 px-2.5 py-0.5 text-[12px] font-medium text-[#E8CF9C]">
                      {lang === 'zh' ? '站长' : 'Admin'}
                    </span>
                  )}
                </div>
                <p className="mt-0.5 font-['Outfit',sans-serif] text-[14px] text-zinc-400">
                  @{data.user.username}
                </p>
                {data.user.bio && (
                  <p className="mt-2 max-w-xl text-[14px] leading-relaxed text-zinc-300">
                    {data.user.bio}
                  </p>
                )}
              </div>
            </div>

            {/* Action Buttons */}
            <div className="flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                onClick={() => setEditState({ open: true, tab: 'profile' })}
                className="inline-flex items-center gap-1.5 rounded-full bg-white px-5 py-2 text-[13px] font-semibold text-[#0B0C10] transition hover:bg-zinc-200"
              >
                <Pencil className="h-3.5 w-3.5" />
                {lang === 'zh' ? '编辑资料' : 'Edit Profile'}
              </button>
              {canManageCatalog && (
                <button
                  type="button"
                  onClick={() => setSettingsOpen(true)}
                  className="inline-flex items-center gap-1.5 rounded-full bg-white/[0.09] px-4 py-2 text-[13px] font-medium text-white transition hover:bg-white/[0.16]"
                >
                  <Settings className="h-3.5 w-3.5" />
                  {lang === 'zh' ? '管理控制台' : 'Console'}
                </button>
              )}
              <button
                type="button"
                onClick={() => void handleLogout()}
                className="inline-flex items-center gap-1.5 rounded-full bg-white/[0.07] px-4 py-2 text-[13px] font-medium text-zinc-300 transition hover:bg-white/[0.14] hover:text-white"
              >
                <LogOut className="h-3.5 w-3.5" />
                {lang === 'zh' ? '退出记录' : 'Sign Out'}
              </button>
            </div>
          </div>

          {/* 4 Borderless Tabular-nums Milestones (2x2 on H5, single hairline row on >=sm) */}
          <div className="mt-9 grid grid-cols-2 gap-x-6 gap-y-6 sm:flex sm:items-center sm:gap-x-0 sm:gap-y-0">
            <div className="sm:pr-7 md:pr-10">
              <div className="font-['Outfit',sans-serif] text-[30px] font-light leading-none text-white tabular-nums md:text-[38px]">
                {stats.watchedCount}
              </div>
              <div className="mt-2 text-[13px] text-zinc-400">
                {lang === 'zh' ? '已看影片' : 'Watched'}
              </div>
            </div>
            <div className="hidden h-9 w-px bg-white/[0.1] sm:block" aria-hidden="true" />
            <div className="sm:px-7 md:px-10">
              <div className="font-['Outfit',sans-serif] text-[30px] font-light leading-none text-white tabular-nums md:text-[38px]">
                {stats.totalHours}
                <span className="ml-1 text-[16px] text-zinc-400">h</span>
              </div>
              <div className="mt-2 text-[13px] text-zinc-400">
                {lang === 'zh' ? '银幕时长' : 'Screen Time'}
              </div>
            </div>
            <div className="hidden h-9 w-px bg-white/[0.1] sm:block" aria-hidden="true" />
            <div className="sm:px-7 md:px-10">
              <div className="font-['Outfit',sans-serif] text-[30px] font-light leading-none text-[#E8CF9C] tabular-nums md:text-[38px]">
                {stats.avgPersonalRating != null ? stats.avgPersonalRating.toFixed(1) : '—'}
              </div>
              <div className="mt-2 text-[13px] text-zinc-400">
                {lang === 'zh' ? '个人均分' : 'Avg Rating'}
              </div>
            </div>
            <div className="hidden h-9 w-px bg-white/[0.1] sm:block" aria-hidden="true" />
            <div className="sm:pl-7 md:pl-10">
              <div className="font-['Outfit',sans-serif] text-[30px] font-light leading-none text-white tabular-nums md:text-[38px]">
                {stats.watchedThisYearCount}
              </div>
              <div className="mt-2 text-[13px] text-zinc-400 tabular-nums">
                {lang === 'zh' ? `${stats.currentYear} 已看` : `In ${stats.currentYear}`}
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Main Content: 2/3 Left + 1/3 Right */}
      <div className="mx-auto max-w-[1600px] space-y-12 px-4 md:px-10">
        <div className="grid grid-cols-1 gap-10 lg:grid-cols-12">
          {/* Left 2/3 */}
          <div className="space-y-12 lg:col-span-8">
            {/* Four Favorites */}
            <section>
              <div className="mb-5 flex items-baseline justify-between">
                <h2 className="text-[22px] font-semibold tracking-tight text-white md:text-[26px]">
                  {lang === 'zh' ? '四部银幕挚爱' : 'Four Favorites'}
                </h2>
                <button
                  type="button"
                  onClick={() => setEditState({ open: true, tab: 'favorites' })}
                  className="text-[13px] text-zinc-400 transition hover:text-white"
                >
                  {lang === 'zh' ? '挑选 / 调整' : 'Edit'}
                </button>
              </div>
              <div className="grid grid-cols-2 gap-3.5 sm:grid-cols-4 md:gap-4">
                {[0, 1, 2, 3].map((slot) => {
                  const item = favorites[slot];
                  if (!item) {
                    return (
                      <button
                        key={slot}
                        type="button"
                        onClick={() => setEditState({ open: true, tab: 'favorites' })}
                        className="group flex aspect-[2/3] flex-col items-center justify-center gap-2 rounded-2xl bg-[#13151B]/65 text-zinc-500 transition hover:-translate-y-1 hover:bg-[#181B24] hover:text-zinc-200"
                      >
                        <Plus className="h-6 w-6" strokeWidth={1.5} />
                        <span className="text-[13px]">
                          {lang === 'zh' ? '添加挚爱' : 'Add film'}
                        </span>
                      </button>
                    );
                  }
                  const titles = getDisplayTitles(item, lang);
                  return (
                    <Link
                      key={item.id}
                      to={`/media/${item.id}`}
                      className="cinema-card-motion group relative aspect-[2/3] overflow-hidden rounded-2xl bg-[#13151B] shadow-[0_14px_38px_rgba(0,0,0,0.52)] hover:-translate-y-1 hover:shadow-[0_22px_52px_rgba(0,0,0,0.78),0_0_0_1px_rgba(255,255,255,0.08)]"
                    >
                      <div className="cinema-scrim-mask-tall pointer-events-none absolute inset-0 overflow-hidden bg-[#13151B]">
                        {item.posterUrl && (
                          <CinemaImage
                            src={resolveMediaUrl(item.posterUrl, 420)}
                            alt={titles.primary}
                            blurhash={item.blurhash}
                            dominantColor={item.dominantColor}
                            className="h-full w-full"
                            imgClassName="cinema-img-motion object-cover group-hover:scale-[1.03]"
                          />
                        )}
                      </div>
                      <div
                        aria-hidden="true"
                        className="pointer-events-none absolute inset-0 bg-gradient-to-t from-[#0B0C10]/94 via-[#0B0C10]/20 to-transparent"
                      />
                      <div className="absolute inset-x-0 bottom-0 p-3.5">
                        <div className="truncate text-[14px] font-semibold text-white">
                          {titles.primary}
                        </div>
                        {item.releaseYear && (
                          <div className="font-['Outfit',sans-serif] text-[12px] text-zinc-400 tabular-nums">
                            {item.releaseYear}
                          </div>
                        )}
                      </div>
                    </Link>
                  );
                })}
              </div>
            </section>

            {/* Recent Diary */}
            <section>
              <div className="mb-4 flex items-baseline justify-between border-b border-white/[0.08] pb-3">
                <h2 className="text-[22px] font-semibold tracking-tight text-white md:text-[26px]">
                  {lang === 'zh' ? '近期观影日记' : 'Recent Diary'}
                </h2>
                <Link
                  to="/lists?tab=watched"
                  className="inline-flex items-center gap-0.5 text-[13px] text-zinc-400 transition hover:text-white"
                >
                  {lang === 'zh' ? '全部记录' : 'View all'}
                  <ChevronRight className="h-4 w-4" />
                </Link>
              </div>
              {recentDiary.length === 0 ? (
                <div className="py-12 text-center text-[14px] text-zinc-500">
                  {lang === 'zh'
                    ? '暂无已看记录，去片库标记一部看过的影片吧。'
                    : 'No watched entries yet.'}
                </div>
              ) : (
                <div className="divide-y divide-white/[0.06]">
                  {recentDiary.map((item) => {
                    const titles = getDisplayTitles(item, lang);
                    const mmdd = formatShortDate(item.userState?.watchedAt || item.userState?.updatedAt);
                    const pRating = item.userState?.personalRating;
                    return (
                      <Link
                        key={item.id}
                        to={`/media/${item.id}`}
                        className="group flex items-center gap-4 py-3.5 transition-colors hover:bg-white/[0.02]"
                      >
                        <span className="w-12 shrink-0 font-['Outfit',sans-serif] text-[13px] text-zinc-400 tabular-nums">
                          {mmdd}
                        </span>
                        <div className="aspect-[2/3] w-10 shrink-0 overflow-hidden rounded bg-[#13151B]">
                          {item.posterUrl && (
                            <img
                              src={resolveMediaUrl(item.posterUrl, 320) ?? ''}
                              alt=""
                              loading="lazy"
                              className="h-full w-full object-cover"
                            />
                          )}
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="truncate text-[15px] font-medium text-white transition group-hover:text-[#E8CF9C]">
                            {titles.primary}
                          </div>
                          {item.userState?.note && (
                            <p className="mt-0.5 line-clamp-1 text-[13px] text-zinc-400">
                              {item.userState.note}
                            </p>
                          )}
                        </div>
                        {pRating != null && (
                          <span className="shrink-0 font-['Outfit',sans-serif] text-[14px] font-semibold text-[#E8CF9C] tabular-nums">
                            {pRating}/10
                          </span>
                        )}
                      </Link>
                    );
                  })}
                </div>
              )}
            </section>
          </div>

          {/* Right 1/3 */}
          <div className="space-y-12 lg:col-span-4">
            {/* Taste Spectrum */}
            <section>
              <h2 className="mb-5 text-[20px] font-semibold tracking-tight text-white md:text-[22px]">
                {lang === 'zh' ? '品味光谱' : 'Taste Spectrum'}
              </h2>
              {genreSpectrum.length === 0 ? (
                <p className="text-[13px] text-zinc-500">
                  {lang === 'zh' ? '积累已看影片后自动绘制你的类型光谱。' : 'Watch a few titles to reveal your genre spectrum.'}
                </p>
              ) : (
                <div className="space-y-4">
                  {genreSpectrum.map((g) => {
                    const widthPct = Math.max(8, Math.round((g.percent / maxGenrePct) * 100));
                    return (
                      <div key={g.genreKey} className="space-y-1.5">
                        <div className="flex items-baseline justify-between text-[13px]">
                          <span className="font-medium text-zinc-200">
                            {lang === 'zh' ? g.labelZh : g.labelEn}
                          </span>
                          <span className="font-['Outfit',sans-serif] text-zinc-400 tabular-nums">
                            {g.count} {lang === 'zh' ? '部' : ''} · {g.percent}%
                          </span>
                        </div>
                        <div className="h-[3px] w-full overflow-hidden rounded-full bg-white/[0.07]">
                          <div
                            className="h-full rounded-full bg-[#E8CF9C]/85 transition-all duration-500"
                            style={{ width: `${widthPct}%` }}
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </section>

            {/* Top Directors */}
            <section>
              <h2 className="mb-5 text-[20px] font-semibold tracking-tight text-white md:text-[22px]">
                {lang === 'zh' ? '常看导演' : 'Top Directors'}
              </h2>
              {topDirectors.length === 0 ? (
                <p className="text-[13px] text-zinc-500">
                  {lang === 'zh' ? '暂无常看导演统计。' : 'No director stats yet.'}
                </p>
              ) : (
                <div className="space-y-3">
                  {topDirectors.map((d) => (
                    <Link
                      key={d.id}
                      to={`/people/${d.id}`}
                      className="group flex items-center gap-3.5 rounded-2xl py-1.5 transition hover:bg-white/[0.03]"
                    >
                      <div className="h-12 w-12 shrink-0 overflow-hidden rounded-full bg-[#181B24]">
                        {d.profileUrl ? (
                          <img
                            src={resolveMediaUrl(d.profileUrl, 320) ?? ''}
                            alt={d.nameZh || d.nameOriginal}
                            loading="lazy"
                            className="h-full w-full object-cover object-top"
                          />
                        ) : (
                          <div className="flex h-full w-full items-center justify-center font-['Outfit',sans-serif] text-[16px] text-zinc-500">
                            {(d.nameZh || d.nameOriginal).slice(0, 1)}
                          </div>
                        )}
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="truncate text-[14px] font-medium text-white transition group-hover:text-[#E8CF9C]">
                          {lang === 'zh' ? d.nameZh || d.nameOriginal : d.nameOriginal}
                        </div>
                        <div className="font-['Outfit',sans-serif] text-[13px] text-zinc-400 tabular-nums">
                          {lang === 'zh' ? `已看 ${d.watchedCount} 部` : `${d.watchedCount} watched`}
                        </div>
                      </div>
                      <ChevronRight className="h-4 w-4 shrink-0 text-zinc-600 transition group-hover:text-zinc-300" />
                    </Link>
                  ))}
                </div>
              )}
            </section>
          </div>
        </div>

        {/* Lower Practical Modules */}
        <div className="grid grid-cols-1 gap-6 border-t border-white/[0.07] pt-10 lg:grid-cols-12">
          {/* Device Sessions */}
          <section className="rounded-3xl bg-[#13151B]/72 p-6 shadow-[0_14px_40px_rgba(0,0,0,0.42)] lg:col-span-7">
            <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-[18px] font-semibold text-white">
                {lang === 'zh' ? '登录设备会话' : 'Active Sessions'}
              </h2>
              {otherSessionsCount > 0 && (
                <button
                  type="button"
                  disabled={revokeSessionMutation.isPending}
                  onClick={() => revokeSessionMutation.mutate('others')}
                  className="text-[13px] text-[#E8CF9C] transition hover:text-[#F4E3BF]"
                >
                  {lang === 'zh' ? '退出其他设备' : 'Sign out others'}
                </button>
              )}
            </div>
            <div className="divide-y divide-white/[0.06]">
              {sessions.map((s) => {
                const isMobileDevice = /iOS|iPadOS|Android/i.test(s.deviceLabel || '');
                const Icon = isMobileDevice ? Smartphone : Laptop;
                return (
                  <div key={s.id} className="flex items-center justify-between gap-3 py-3">
                    <div className="flex min-w-0 items-center gap-3">
                      <Icon className="h-4 w-4 shrink-0 text-zinc-400" />
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 text-[14px] text-white">
                          <span className="truncate">{s.deviceLabel || (lang === 'zh' ? '未知设备' : 'Unknown device')}</span>
                          {s.isCurrent && (
                            <span className="shrink-0 rounded-full bg-white/[0.1] px-2 py-0.5 text-[12px] text-zinc-200">
                              {lang === 'zh' ? '当前设备' : 'This device'}
                            </span>
                          )}
                        </div>
                        <div className="font-['Outfit',sans-serif] text-[12px] text-zinc-500 tabular-nums">
                          {s.ipHint ? `${s.ipHint} · ` : ''}
                          {lang === 'zh' ? '最近活跃 ' : 'Active '}
                          {s.lastSeenAt.slice(0, 16)}
                        </div>
                      </div>
                    </div>
                    {!s.isCurrent && (
                      <button
                        type="button"
                        disabled={revokeSessionMutation.isPending}
                        onClick={() => revokeSessionMutation.mutate(s.id)}
                        className="shrink-0 rounded-full bg-white/[0.06] px-3 py-1 text-[12px] text-zinc-300 transition hover:bg-red-500/20 hover:text-red-200"
                      >
                        {lang === 'zh' ? '踢出' : 'Revoke'}
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          </section>

          {/* Personal JSON Export / Import */}
          <section className="flex flex-col justify-between rounded-3xl bg-[#13151B]/72 p-6 shadow-[0_14px_40px_rgba(0,0,0,0.42)] lg:col-span-5">
            <div>
              <h2 className="text-[18px] font-semibold text-white">
                {lang === 'zh' ? '个人片单备份' : 'Personal Backup'}
              </h2>
              <p className="mt-2 text-[13px] leading-relaxed text-zinc-400">
                {lang === 'zh'
                  ? '随时导出你的观影状态、评分、短评与合集为 JSON 文件，或导入备份恢复（单文件上限 2MB）。'
                  : 'Export your watch states, ratings, notes, and collections as JSON, or restore from a file (max 2MB).'}
              </p>
            </div>
            <div className="mt-6 flex flex-wrap gap-2.5">
              <a
                href={api.getProfileExportUrl()}
                download
                className="inline-flex items-center gap-2 rounded-full bg-white px-5 py-2 text-[13px] font-semibold text-[#0B0C10] transition hover:bg-zinc-200"
              >
                <Download className="h-4 w-4" />
                {lang === 'zh' ? '导出 JSON' : 'Export JSON'}
              </a>
              <button
                type="button"
                disabled={importMutation.isPending}
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex items-center gap-2 rounded-full bg-white/[0.08] px-5 py-2 text-[13px] font-medium text-white transition hover:bg-white/[0.15] disabled:opacity-50"
              >
                <Upload className="h-4 w-4" />
                {importMutation.isPending
                  ? lang === 'zh'
                    ? '导入中...'
                    : 'Importing...'
                  : lang === 'zh'
                    ? '导入 JSON'
                    : 'Import JSON'}
              </button>
              <input
                ref={fileInputRef}
                type="file"
                accept="application/json,.json"
                className="hidden"
                onChange={handleImportFile}
              />
            </div>
          </section>
        </div>

        {/* Admin Invites & Registration Policy Card (works in READ_ONLY_MODE too!) */}
        {data.user.role === 'admin' && (
          <AdminInvitesCard lang={lang} catalogReadOnly={catalogReadOnly} toast={toast} />
        )}
      </div>

      <EditProfileModal
        open={editState.open}
        initialTab={editState.tab}
        user={data.user}
        initialFavorites={favorites}
        initialBannerTitle={data.bannerMediaTitle}
        initialBannerUrl={data.bannerUrl}
        lang={lang}
        saving={updateProfileMutation.isPending}
        onClose={() => setEditState((prev) => ({ ...prev, open: false }))}
        onSave={(payload) => updateProfileMutation.mutate(payload)}
      />
    </div>
  );
}
