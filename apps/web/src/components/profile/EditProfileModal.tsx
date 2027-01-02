import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, LayoutGroup, motion } from 'motion/react';
import { Check, Loader2, Search, X } from 'lucide-react';
import type { AuthUser, CopyFormat, MediaCard, MediaType } from '@cinebox/shared';
import { api, resolveMediaUrl } from '../../lib/api';
import { getDisplayTitles } from '../../lib/clipboard';
import { MODAL_SPRING, TAB_SPRING } from '../../lib/motion';
import { CinemaSelect } from '../CinemaSelect';

type EditTab = 'profile' | 'favorites' | 'visual';

interface EditProfileModalProps {
  open: boolean;
  initialTab?: EditTab;
  user: AuthUser;
  initialFavorites: MediaCard[];
  initialBannerTitle?: string | null;
  initialBannerUrl?: string | null;
  lang: 'zh' | 'en';
  saving?: boolean;
  onClose: () => void;
  onSave: (payload: {
    displayName: string;
    bio: string | null;
    avatarUrl: string | null;
    bannerTmdbId: number | null;
    bannerMediaType: MediaType | null;
    favoriteMedia: { tmdbId: number; mediaType: MediaType }[];
    defaultCopyFormat: CopyFormat;
  }) => void;
}

export function EditProfileModal({
  open,
  initialTab = 'profile',
  user,
  initialFavorites,
  initialBannerTitle,
  initialBannerUrl,
  lang,
  saving = false,
  onClose,
  onSave,
}: EditProfileModalProps) {
  const [tab, setTab] = useState<EditTab>(initialTab);
  const [displayName, setDisplayName] = useState(user.displayName);
  const [bio, setBio] = useState(user.bio ?? '');
  const [avatarUrl, setAvatarUrl] = useState<string | null>(user.avatarUrl);
  const [bannerRef, setBannerRef] = useState<{ tmdbId: number; mediaType: MediaType; label: string; url: string | null } | null>(null);
  const [favorites, setFavorites] = useState<MediaCard[]>(initialFavorites);
  const [copyFormat, setCopyFormat] = useState<CopyFormat>(user.defaultCopyFormat);

  const [query, setQuery] = useState('');
  const [searching, setSearching] = useState(false);
  const [results, setResults] = useState<MediaCard[]>([]);

  useEffect(() => {
    if (!open) return;
    setTab(initialTab);
    setDisplayName(user.displayName);
    setBio(user.bio ?? '');
    setAvatarUrl(user.avatarUrl);
    setCopyFormat(user.defaultCopyFormat);
    setFavorites(initialFavorites);
    setBannerRef(
      user.bannerTmdbId && user.bannerMediaType
        ? {
            tmdbId: user.bannerTmdbId,
            mediaType: user.bannerMediaType,
            label: initialBannerTitle || `#${user.bannerTmdbId}`,
            url: initialBannerUrl ?? null,
          }
        : null
    );
    setQuery('');
    setResults([]);
  }, [open, initialTab, user, initialFavorites, initialBannerTitle, initialBannerUrl]);

  useEffect(() => {
    if (!open) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !saving) onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [open, saving, onClose]);

  useEffect(() => {
    if (!open || tab === 'profile') return;
    const q = query.trim();
    if (!q) {
      setResults([]);
      return;
    }
    const timer = window.setTimeout(async () => {
      setSearching(true);
      try {
        const res = await api.searchLocal(q);
        setResults(res.media.slice(0, 12));
      } catch {
        setResults([]);
      } finally {
        setSearching(false);
      }
    }, 260);
    return () => window.clearTimeout(timer);
  }, [open, tab, query]);

  if (typeof document === 'undefined') return null;

  const toggleFavorite = (item: MediaCard) => {
    setFavorites((prev) => {
      const exists = prev.some((f) => f.tmdbId === item.tmdbId && f.mediaType === item.mediaType);
      if (exists) return prev.filter((f) => !(f.tmdbId === item.tmdbId && f.mediaType === item.mediaType));
      if (prev.length >= 4) return [...prev.slice(0, 3), item];
      return [...prev, item];
    });
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!displayName.trim()) return;
    onSave({
      displayName: displayName.trim(),
      bio: bio.trim() || null,
      avatarUrl,
      bannerTmdbId: bannerRef ? bannerRef.tmdbId : null,
      bannerMediaType: bannerRef ? bannerRef.mediaType : null,
      favoriteMedia: favorites.map((f) => ({ tmdbId: f.tmdbId, mediaType: f.mediaType })),
      defaultCopyFormat: copyFormat,
    });
  };

  return createPortal(
    <AnimatePresence>
      {open && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.18 }}
          className="pointer-events-auto fixed inset-0 z-[128] flex items-center justify-center overflow-y-auto bg-black/82 p-4"
          onClick={onClose}
        >
          <motion.div
            initial={{ opacity: 0, scale: 0.94, y: 14 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.96, y: 8 }}
            transition={MODAL_SPRING}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-xl rounded-3xl bg-[#141720] p-6 shadow-[0_28px_84px_rgba(0,0,0,0.9),0_0_0_1px_rgba(255,255,255,0.06)]"
          >
            <div className="flex items-center justify-between">
              <h2 className="text-[19px] font-semibold text-white">
                {lang === 'zh' ? '编辑影迷档案' : 'Edit Profile'}
              </h2>
              <button
                type="button"
                aria-label="Close"
                onClick={onClose}
                className="flex h-8 w-8 items-center justify-center rounded-full bg-white/[0.06] text-zinc-400 transition hover:bg-white/[0.12] hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <LayoutGroup id="edit-profile-tabs">
              <div className="mt-4 flex gap-5 border-b border-white/[0.07]">
                {([
                  { key: 'profile', zh: '基础资料', en: 'Profile' },
                  { key: 'favorites', zh: '四部挚爱', en: 'Favorites' },
                  { key: 'visual', zh: '头像与背景', en: 'Avatar & Banner' },
                ] as const).map((t) => (
                  <button
                    key={t.key}
                    type="button"
                    onClick={() => setTab(t.key)}
                    className={`relative pb-2.5 text-[13px] font-medium transition ${
                      tab === t.key ? 'text-white' : 'text-zinc-400 hover:text-zinc-200'
                    }`}
                  >
                    {lang === 'zh' ? t.zh : t.en}
                    {tab === t.key && (
                      <motion.span
                        layoutId="edit-profile-underline"
                        transition={TAB_SPRING}
                        className="absolute inset-x-0 bottom-0 h-[2px] rounded-full bg-white"
                      />
                    )}
                  </button>
                ))}
              </div>
            </LayoutGroup>

            <form onSubmit={handleSubmit} className="mt-5 space-y-4">
              {tab === 'profile' && (
                <>
                  <div>
                    <label className="mb-1.5 block text-[13px] text-zinc-400">
                      {lang === 'zh' ? '显示昵称' : 'Display Name'}
                    </label>
                    <input
                      required
                      maxLength={40}
                      value={displayName}
                      onChange={(e) => setDisplayName(e.target.value)}
                      className="w-full rounded-xl bg-[#0B0C10] px-3.5 py-2.5 text-base text-white outline-none focus:shadow-[inset_0_0_0_1px_rgba(255,255,255,0.22)] md:text-[14px]"
                    />
                  </div>
                  <div>
                    <label className="mb-1.5 block text-[13px] text-zinc-400">
                      {lang === 'zh' ? '个人简介（可选）' : 'Bio (optional)'}
                    </label>
                    <textarea
                      rows={3}
                      maxLength={240}
                      value={bio}
                      onChange={(e) => setBio(e.target.value)}
                      placeholder={lang === 'zh' ? '写下你的观影偏好或片单宣言' : 'Your film taste in a line'}
                      className="w-full resize-none rounded-xl bg-[#0B0C10] px-3.5 py-2.5 text-base text-white placeholder-zinc-500 outline-none focus:shadow-[inset_0_0_0_1px_rgba(255,255,255,0.22)] md:text-[13px]"
                    />
                  </div>
                  <div className="flex items-center justify-between gap-4 pt-1">
                    <div>
                      <div className="text-[13px] font-medium text-zinc-200">
                        {lang === 'zh' ? '默认复制格式' : 'Default copy format'}
                      </div>
                      <div className="text-[12px] text-zinc-500">
                        {lang === 'zh' ? '在海报或详情页一键复制搜索词时使用' : 'Used when copying search keywords'}
                      </div>
                    </div>
                    <CinemaSelect
                      value={copyFormat}
                      onValueChange={(v) => setCopyFormat(v as CopyFormat)}
                      size="md"
                      className="border-0 ring-0"
                      options={[
                        { value: 'original_year', label: lang === 'zh' ? '原名 + 年份' : 'Original + Year' },
                        { value: 'zh', label: lang === 'zh' ? '中文名 + 年份' : 'Chinese + Year' },
                        { value: 'imdb_id', label: 'IMDb ID' },
                      ]}
                    />
                  </div>
                </>
              )}

              {tab === 'favorites' && (
                <div className="space-y-4">
                  <div className="grid grid-cols-4 gap-3">
                    {[0, 1, 2, 3].map((idx) => {
                      const fav = favorites[idx];
                      return (
                        <div key={idx} className="relative aspect-[2/3] overflow-hidden rounded-xl bg-[#0B0C10]">
                          {fav ? (
                            <>
                              {fav.posterUrl && (
                                <img
                                  src={resolveMediaUrl(fav.posterUrl, 320) ?? ''}
                                  alt={fav.titleOriginal}
                                  className="h-full w-full object-cover"
                                />
                              )}
                              <button
                                type="button"
                                onClick={() => toggleFavorite(fav)}
                                className="absolute right-1.5 top-1.5 flex h-6 w-6 items-center justify-center rounded-full bg-black/80 text-white hover:bg-red-500/90"
                                aria-label="Remove favorite"
                              >
                                <X className="h-3 w-3" />
                              </button>
                            </>
                          ) : (
                            <div className="flex h-full items-center justify-center font-['Outfit',sans-serif] text-[13px] text-zinc-600 tabular-nums">
                              0{idx + 1}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>

                  <div className="relative">
                    <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-500" />
                    <input
                      value={query}
                      onChange={(e) => setQuery(e.target.value)}
                      placeholder={lang === 'zh' ? '搜索片库添加银幕挚爱（最多 4 部）' : 'Search library to pick favorites...'}
                      className="w-full rounded-xl bg-[#0B0C10] py-2.5 pl-9 pr-4 text-base text-white placeholder-zinc-500 outline-none md:text-[13px]"
                    />
                  </div>

                  <div className="max-h-48 space-y-1 overflow-y-auto pr-1">
                    {searching ? (
                      <div className="flex justify-center py-6 text-zinc-400">
                        <Loader2 className="h-4 w-4 animate-spin" />
                      </div>
                    ) : results.length > 0 ? (
                      results.map((item) => {
                        const selected = favorites.some(
                          (f) => f.tmdbId === item.tmdbId && f.mediaType === item.mediaType
                        );
                        const titles = getDisplayTitles(item, lang);
                        return (
                          <button
                            key={item.id}
                            type="button"
                            onClick={() => toggleFavorite(item)}
                            className="flex w-full items-center gap-3 rounded-xl px-2.5 py-2 text-left transition hover:bg-white/[0.06]"
                          >
                            <div className="h-10 w-7 shrink-0 overflow-hidden rounded bg-[#0B0C10]">
                              {item.posterUrl && (
                                <img
                                  src={resolveMediaUrl(item.posterUrl, 320) ?? ''}
                                  alt=""
                                  className="h-full w-full object-cover"
                                />
                              )}
                            </div>
                            <div className="min-w-0 flex-1">
                              <div className="truncate text-[13px] font-medium text-white">
                                {titles.primary}
                              </div>
                              <div className="font-['Outfit',sans-serif] text-[12px] text-zinc-500 tabular-nums">
                                {item.releaseYear ?? ''} · {item.mediaType === 'tv' ? 'TV' : 'Movie'}
                              </div>
                            </div>
                            <span
                              className={`flex h-5 w-5 items-center justify-center rounded-full ${
                                selected ? 'bg-[#E8CF9C] text-[#0B0C10]' : 'bg-white/[0.08] text-transparent'
                              }`}
                            >
                              <Check className="h-3 w-3 stroke-[3]" />
                            </span>
                          </button>
                        );
                      })
                    ) : query.trim() ? (
                      <p className="py-4 text-center text-[13px] text-zinc-500">
                        {lang === 'zh' ? '片库中未找到匹配影片' : 'No matching titles'}
                      </p>
                    ) : null}
                  </div>
                </div>
              )}

              {tab === 'visual' && (
                <div className="space-y-4">
                  <div className="flex items-center gap-4">
                    <div className="flex h-14 w-14 shrink-0 items-center justify-center overflow-hidden rounded-full bg-white/[0.08] font-['Outfit',sans-serif] text-[20px] font-semibold text-white">
                      {avatarUrl ? (
                        <img
                          src={resolveMediaUrl(avatarUrl, 320) ?? ''}
                          alt=""
                          className="h-full w-full object-cover object-top"
                        />
                      ) : (
                        (displayName || user.username).slice(0, 1).toUpperCase()
                      )}
                    </div>
                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        onClick={() => setAvatarUrl(null)}
                        className={`rounded-full px-3.5 py-1.5 text-[13px] transition ${
                          !avatarUrl ? 'bg-white text-[#0B0C10] font-medium' : 'bg-white/[0.06] text-zinc-300 hover:bg-white/[0.12]'
                        }`}
                      >
                        {lang === 'zh' ? '使用首字母徽标' : 'Use Monogram'}
                      </button>
                      {bannerRef && (
                        <button
                          type="button"
                          onClick={() => setBannerRef(null)}
                          className="rounded-full bg-white/[0.06] px-3.5 py-1.5 text-[13px] text-zinc-300 transition hover:bg-white/[0.12]"
                        >
                          {lang === 'zh' ? '恢复自动氛围背景' : 'Auto Banner'}
                        </button>
                      )}
                    </div>
                  </div>

                  <div className="relative">
                    <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-500" />
                    <input
                      value={query}
                      onChange={(e) => setQuery(e.target.value)}
                      placeholder={lang === 'zh' ? '搜索影片，将其海报设为头像或剧照设为顶部背景' : 'Search titles for avatar or banner...'}
                      className="w-full rounded-xl bg-[#0B0C10] py-2.5 pl-9 pr-4 text-base text-white placeholder-zinc-500 outline-none md:text-[13px]"
                    />
                  </div>

                  <div className="max-h-52 space-y-1.5 overflow-y-auto pr-1">
                    {searching ? (
                      <div className="flex justify-center py-6 text-zinc-400">
                        <Loader2 className="h-4 w-4 animate-spin" />
                      </div>
                    ) : results.length > 0 ? (
                      results.map((item) => {
                        const rawPosterPath = item.posterUrl ? item.posterUrl.split('?')[0] : null;
                        const titles = getDisplayTitles(item, lang);
                        return (
                          <div
                            key={item.id}
                            className="flex items-center gap-3 rounded-xl bg-white/[0.03] px-2.5 py-2"
                          >
                            <div className="h-10 w-16 shrink-0 overflow-hidden rounded bg-[#0B0C10]">
                              {(item.backdropUrl || item.posterUrl) && (
                                <img
                                  src={resolveMediaUrl(item.backdropUrl || item.posterUrl, 320) ?? ''}
                                  alt=""
                                  className="h-full w-full object-cover"
                                />
                              )}
                            </div>
                            <span className="min-w-0 flex-1 truncate text-[13px] text-white">
                              {titles.primary}
                            </span>
                            {rawPosterPath && (
                              <button
                                type="button"
                                onClick={() => setAvatarUrl(rawPosterPath)}
                                className={`shrink-0 rounded-full px-2.5 py-1 text-[12px] transition ${
                                  avatarUrl === rawPosterPath
                                    ? 'bg-[#E8CF9C] font-semibold text-[#0B0C10]'
                                    : 'bg-white/[0.08] text-zinc-200 hover:bg-white/[0.16]'
                                }`}
                              >
                                {lang === 'zh' ? '设为头像' : 'Avatar'}
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() =>
                                setBannerRef({
                                  tmdbId: item.tmdbId,
                                  mediaType: item.mediaType,
                                  label: titles.primary,
                                  url: item.backdropUrl || item.posterUrl,
                                })
                              }
                              className={`shrink-0 rounded-full px-2.5 py-1 text-[12px] transition ${
                                bannerRef?.tmdbId === item.tmdbId && bannerRef?.mediaType === item.mediaType
                                  ? 'bg-[#E8CF9C] font-semibold text-[#0B0C10]'
                                  : 'bg-white/[0.08] text-zinc-200 hover:bg-white/[0.16]'
                              }`}
                            >
                              {lang === 'zh' ? '设为背景' : 'Banner'}
                            </button>
                          </div>
                        );
                      })
                    ) : (
                      <p className="py-4 text-center text-[13px] text-zinc-500">
                        {lang === 'zh' ? '输入片名即可从本地片库挑选头像或背景剧照' : 'Type a title to browse local artwork'}
                      </p>
                    )}
                  </div>
                </div>
              )}

              <div className="flex items-center justify-end gap-2.5 border-t border-white/[0.06] pt-4">
                <button
                  type="button"
                  onClick={onClose}
                  className="rounded-full bg-white/[0.06] px-4 py-2 text-[13px] font-medium text-zinc-300 transition hover:bg-white/[0.12] hover:text-white"
                >
                  {lang === 'zh' ? '取消' : 'Cancel'}
                </button>
                <button
                  type="submit"
                  disabled={!displayName.trim() || saving}
                  className="inline-flex items-center gap-1.5 rounded-full bg-white px-5 py-2 text-[13px] font-semibold text-[#0B0C10] transition hover:bg-zinc-200 disabled:opacity-40"
                >
                  {saving && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                  {lang === 'zh' ? '保存资料' : 'Save Changes'}
                </button>
              </div>
            </form>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>,
    document.body
  );
}
