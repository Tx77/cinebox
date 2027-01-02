import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion } from 'motion/react';
import { Eye, EyeOff, Loader2, X } from 'lucide-react';
import { api } from '../lib/api';
import { useApp } from '../context/AppContext';
import { CINEMA_EASE } from '../lib/motion';

export function AuthModal() {
  const {
    lang,
    authModalOpen,
    authModalMode,
    setAuthModalMode,
    closeAuthModal,
    applyAuthUser,
    registrationMode,
    catalogReadOnly,
    needsSetup,
    canSetup,
    toast,
  } = useApp();

  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [inviteCode, setInviteCode] = useState('');
  const [setupToken, setSetupToken] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (authModalOpen) {
      setError('');
      setPassword('');
      setSetupToken('');
    }
  }, [authModalOpen, authModalMode]);

  useEffect(() => {
    if (!authModalOpen) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prevOverflow;
    };
  }, [authModalOpen]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setSubmitting(true);
    try {
      if (authModalMode === 'setup') {
        const res = await api.authSetup({
          username: username.trim(),
          password,
          displayName: displayName.trim() || undefined,
          setupToken: setupToken.trim() || undefined,
        });
        await applyAuthUser(res.user, { runPending: true, needsSetup: false });
        toast(lang === 'zh' ? '主记录已启用' : 'Primary log ready');
      } else if (authModalMode === 'register') {
        const res = await api.authRegister({
          username: username.trim(),
          password,
          displayName: displayName.trim() || undefined,
          inviteCode: inviteCode.trim() || undefined,
        });
        await applyAuthUser(res.user, { runPending: true, needsSetup: false });
        toast(lang === 'zh' ? '记录本已开启' : 'Your log is ready');
      } else {
        const res = await api.login(username.trim(), password);
        await applyAuthUser(res.user, { runPending: true });
        toast(lang === 'zh' ? `已打开，${res.user.displayName}` : `Welcome back, ${res.user.displayName}`);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : lang === 'zh' ? '操作失败，请重试' : 'Request failed');
    } finally {
      setSubmitting(false);
    }
  };

  const title =
    authModalMode === 'setup'
      ? lang === 'zh'
        ? '启用放映室主记录'
        : 'Initialize Primary Log'
      : authModalMode === 'register'
        ? lang === 'zh'
          ? '留一份自己的记录'
          : 'Start a Film Log'
        : lang === 'zh'
          ? '打开观影记录'
          : 'Open Your Film Log';

  const subtitle =
    authModalMode === 'setup'
      ? lang === 'zh'
        ? '建立你的首份主记录，本地原有的片单与标记将自动无损归入其中。'
        : 'Create the primary log; existing local lists and ratings will migrate automatically.'
      : authModalMode === 'register'
        ? registrationMode === 'invite_only'
          ? lang === 'zh'
            ? '目前仅凭邀请码开启个人记录，不建档也能照常逛遍整座片库。'
            : 'Invite-only for personal logs right now — browsing the catalog needs no account.'
          : lang === 'zh'
            ? '给想看、已看和几句观后感留个去处；只想安静找片时，随时可以合上。'
            : 'A quiet corner for your watchlist and brief notes. Close it anytime you just want to browse.'
        : lang === 'zh'
          ? '不留名也完全可以，这里随时只当找片的地方；想把看过、想看与几句短评存下来时，再打开记录就好。'
          : 'Browse freely anytime. Open your log whenever you want to keep titles and notes.';

  if (typeof document === 'undefined') return null;

  return createPortal(
    <AnimatePresence>
      {authModalOpen && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.24, ease: CINEMA_EASE }}
          className="pointer-events-auto fixed inset-0 z-[135] flex items-center justify-center overflow-y-auto bg-[#0B0C10]/96 px-5 py-10"
          onClick={closeAuthModal}
        >
          {/* Ambient dim cinema screen glow (borderless, no outer card frame) */}
          <div
            aria-hidden="true"
            className="pointer-events-none fixed inset-0"
            style={{
              background:
                'radial-gradient(62% 48% at 50% 24%, rgba(232,207,156,0.09) 0%, rgba(255,255,255,0.03) 34%, rgba(11,12,16,0) 72%)',
            }}
          />

          <button
            type="button"
            aria-label={lang === 'zh' ? '关闭浮层' : 'Close'}
            onClick={closeAuthModal}
            className="fixed right-5 top-5 z-10 flex h-10 w-10 items-center justify-center rounded-full bg-white/[0.06] text-zinc-300 transition hover:bg-white/[0.12] hover:text-white"
          >
            <X className="h-5 w-5" />
          </button>

          <motion.div
            initial={{ opacity: 0, y: 16 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 10 }}
            transition={{ duration: 0.28, ease: CINEMA_EASE }}
            className="relative z-10 w-full max-w-[380px] text-center"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mx-auto mb-7 flex flex-col items-center gap-3">
              <img
                src="/icons/icon-192.png?v=3"
                alt="Cinebox"
                className="h-12 w-12 rounded-2xl object-cover shadow-[0_18px_42px_rgba(0,0,0,0.75)]"
              />
              <span className="font-['Outfit',sans-serif] text-[13px] font-semibold tracking-[0.26em] text-zinc-300">
                CINEBOX
              </span>
            </div>

            <h1 className="text-[28px] font-bold tracking-tight text-white">{title}</h1>
            <p className="mt-2 text-[13px] leading-relaxed text-zinc-400">{subtitle}</p>

            <form onSubmit={handleSubmit} className="mt-7 space-y-3 text-left">
              <div>
                <input
                  type="text"
                  name="username"
                  autoComplete="username"
                  autoCapitalize="none"
                  spellCheck={false}
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  placeholder={lang === 'zh' ? '用户名' : 'Username'}
                  required
                  minLength={authModalMode === 'login' ? 1 : 3}
                  maxLength={32}
                  className="w-full rounded-xl bg-[#141720] px-4 py-3 text-base text-white placeholder-zinc-500 shadow-[inset_0_0_0_1px_rgba(255,255,255,0.08)] outline-none transition focus:bg-[#181C26] focus:shadow-[inset_0_0_0_1px_rgba(255,255,255,0.28)] md:text-sm"
                />
              </div>

              {(authModalMode === 'register' || authModalMode === 'setup') && (
                <div>
                  <input
                    type="text"
                    name="displayName"
                    value={displayName}
                    onChange={(e) => setDisplayName(e.target.value)}
                    placeholder={lang === 'zh' ? '称呼（可选）' : 'Display name (optional)'}
                    maxLength={40}
                    className="w-full rounded-xl bg-[#141720] px-4 py-3 text-base text-white placeholder-zinc-500 shadow-[inset_0_0_0_1px_rgba(255,255,255,0.08)] outline-none transition focus:bg-[#181C26] focus:shadow-[inset_0_0_0_1px_rgba(255,255,255,0.28)] md:text-sm"
                  />
                </div>
              )}

              <div className="relative">
                <input
                  type={showPassword ? 'text' : 'password'}
                  name="password"
                  autoComplete={authModalMode === 'login' ? 'current-password' : 'new-password'}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder={
                    authModalMode === 'login'
                      ? lang === 'zh'
                        ? '密码'
                        : 'Password'
                      : lang === 'zh'
                        ? '密码（至少 8 位）'
                        : 'Password (min 8 chars)'
                  }
                  required
                  minLength={authModalMode === 'login' ? 1 : 8}
                  maxLength={128}
                  className="w-full rounded-xl bg-[#141720] px-4 py-3 pr-11 text-base text-white placeholder-zinc-500 shadow-[inset_0_0_0_1px_rgba(255,255,255,0.08)] outline-none transition focus:bg-[#181C26] focus:shadow-[inset_0_0_0_1px_rgba(255,255,255,0.28)] md:text-sm"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((v) => !v)}
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-zinc-400 transition hover:text-white"
                >
                  {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>

              {authModalMode === 'setup' && catalogReadOnly && (
                <div>
                  <input
                    type="password"
                    name="setupToken"
                    autoComplete="off"
                    value={setupToken}
                    onChange={(e) => setSetupToken(e.target.value)}
                    placeholder={
                      lang === 'zh'
                        ? '主记录初始化令牌（ADMIN_SETUP_TOKEN）'
                        : 'Setup token'
                    }
                    required
                    className="w-full rounded-xl bg-[#141720] px-4 py-3 text-base text-white placeholder-zinc-500 shadow-[inset_0_0_0_1px_rgba(255,255,255,0.08)] outline-none transition focus:bg-[#181C26] focus:shadow-[inset_0_0_0_1px_rgba(255,255,255,0.28)] md:text-sm"
                  />
                </div>
              )}

              {authModalMode === 'register' && registrationMode === 'invite_only' && (
                <div>
                  <input
                    type="text"
                    name="inviteCode"
                    value={inviteCode}
                    onChange={(e) => setInviteCode(e.target.value.toUpperCase())}
                    placeholder={lang === 'zh' ? '邀请码（例如 CBX-XXXX-XXXX）' : 'Invite code'}
                    required
                    className="w-full rounded-xl bg-[#141720] px-4 py-3 font-['Outfit',sans-serif] text-base tracking-wider text-white uppercase placeholder-zinc-500 shadow-[inset_0_0_0_1px_rgba(255,255,255,0.08)] outline-none transition focus:bg-[#181C26] focus:shadow-[inset_0_0_0_1px_rgba(255,255,255,0.28)] md:text-sm"
                  />
                </div>
              )}

              {error && (
                <p className="px-1 pt-0.5 text-[13px] text-[#E8CF9C]" role="alert">
                  {error}
                </p>
              )}

              <button
                type="submit"
                disabled={submitting}
                className="mt-2 flex w-full items-center justify-center gap-2 rounded-full bg-white py-3 text-sm font-semibold text-[#0B0C10] transition hover:bg-zinc-200 disabled:opacity-50"
              >
                {submitting && <Loader2 className="h-4 w-4 animate-spin" />}
                {authModalMode === 'setup'
                  ? lang === 'zh'
                    ? '创建并进入'
                    : 'Create & Enter'
                  : authModalMode === 'register'
                    ? lang === 'zh'
                      ? '开启记录'
                      : 'Start Logging'
                    : lang === 'zh'
                      ? '继续记录'
                      : 'Continue'}
              </button>
            </form>

            <div className="mt-6 flex flex-wrap items-center justify-center gap-x-2.5 gap-y-2 text-[13px] text-zinc-400">
              {authModalMode !== 'login' ? (
                <button
                  type="button"
                  onClick={() => setAuthModalMode('login')}
                  className="transition hover:text-white"
                >
                  {lang === 'zh' ? '已有记录？直接打开' : 'Already have a log? Open it'}
                </button>
              ) : (
                <>
                  {!needsSetup && registrationMode !== 'closed' && (
                    <button
                      type="button"
                      onClick={() => setAuthModalMode('register')}
                      className="transition hover:text-white"
                    >
                      {lang === 'zh' ? '新建记录' : 'Start a log'}
                    </button>
                  )}
                  {canSetup && (
                    <button
                      type="button"
                      onClick={() => setAuthModalMode('setup')}
                      className="text-[#E8CF9C] transition hover:text-[#F4E3BF]"
                    >
                      {lang === 'zh' ? '启用主记录' : 'Initialize primary log'}
                    </button>
                  )}
                </>
              )}
              {((authModalMode !== 'login') || (!needsSetup && registrationMode !== 'closed') || canSetup) && (
                <span aria-hidden="true" className="text-zinc-600">
                  ·
                </span>
              )}
              <button
                type="button"
                onClick={closeAuthModal}
                className="transition hover:text-white"
              >
                {lang === 'zh' ? '先随便逛逛' : 'Just browsing'}
              </button>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>,
    document.body
  );
}
