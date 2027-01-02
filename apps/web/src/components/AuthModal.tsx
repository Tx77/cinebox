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
    needsSetup,
    canSetup,
    toast,
  } = useApp();

  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [inviteCode, setInviteCode] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (authModalOpen) {
      setError('');
      setPassword('');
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
        });
        await applyAuthUser(res.user, { runPending: true, needsSetup: false });
        toast(lang === 'zh' ? '站长账号已创建并登录' : 'Admin account created');
      } else if (authModalMode === 'register') {
        const res = await api.authRegister({
          username: username.trim(),
          password,
          displayName: displayName.trim() || undefined,
          inviteCode: inviteCode.trim() || undefined,
        });
        await applyAuthUser(res.user, { runPending: true, needsSetup: false });
        toast(lang === 'zh' ? '账号创建成功' : 'Account created');
      } else {
        const res = await api.login(username.trim(), password);
        await applyAuthUser(res.user, { runPending: true });
        toast(lang === 'zh' ? `欢迎回来，${res.user.displayName}` : `Welcome back, ${res.user.displayName}`);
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
        ? '初始化站长账号'
        : 'Initialize Admin'
      : authModalMode === 'register'
        ? lang === 'zh'
          ? '创建个人账号'
          : 'Create Account'
        : lang === 'zh'
          ? '欢迎回来'
          : 'Welcome Back';

  const subtitle =
    authModalMode === 'setup'
      ? lang === 'zh'
        ? '创建首个站长账号，历史片单将自动无损归档至该账号'
        : 'Create the first admin account; legacy lists will migrate automatically'
      : authModalMode === 'register'
        ? registrationMode === 'invite_only'
          ? lang === 'zh'
            ? '当前仅限受邀注册，输入邀请码开启多端私人片单'
            : 'Invite-only registration for personal synced lists'
          : lang === 'zh'
            ? '创建账号以在多端同步片单与个人评分'
            : 'Sync your lists and ratings across devices'
        : lang === 'zh'
          ? '登录以在多端同步你的片单与影迷档案'
          : 'Sign in to sync your lists and film dossier';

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
            aria-label={lang === 'zh' ? '关闭登录浮层' : 'Close sign in'}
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
                  placeholder={lang === 'zh' ? '账号（字母 / 数字 / 下划线）' : 'Username'}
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
                    placeholder={lang === 'zh' ? '显示昵称（可选）' : 'Display name (optional)'}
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
                    ? '创建站长账号'
                    : 'Create Admin'
                  : authModalMode === 'register'
                    ? lang === 'zh'
                      ? '创建账号'
                      : 'Create Account'
                    : lang === 'zh'
                      ? '登录'
                      : 'Sign In'}
              </button>
            </form>

            <div className="mt-6 flex flex-wrap items-center justify-center gap-x-2.5 gap-y-2 text-[13px] text-zinc-400">
              {authModalMode !== 'login' ? (
                <button
                  type="button"
                  onClick={() => setAuthModalMode('login')}
                  className="transition hover:text-white"
                >
                  {lang === 'zh' ? '已有账号？登录' : 'Sign in instead'}
                </button>
              ) : (
                <>
                  {!needsSetup && registrationMode !== 'closed' && (
                    <button
                      type="button"
                      onClick={() => setAuthModalMode('register')}
                      className="transition hover:text-white"
                    >
                      {lang === 'zh' ? '创建账号' : 'Create account'}
                    </button>
                  )}
                  {canSetup && (
                    <button
                      type="button"
                      onClick={() => setAuthModalMode('setup')}
                      className="text-[#E8CF9C] transition hover:text-[#F4E3BF]"
                    >
                      {lang === 'zh' ? '初始化站长账号' : 'Initialize admin'}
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
                {lang === 'zh' ? '暂不登录，仅浏览片库' : 'Continue browsing'}
              </button>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>,
    document.body
  );
}
