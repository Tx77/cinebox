import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { AuthMeResponse, AuthUser, MediaCard, RegistrationMode } from '@cinebox/shared';
import { api } from '../lib/api';
import { clearPreloadedRoutes } from '../lib/routePreload';

export type AppLang = 'zh' | 'en';
export type AuthModalMode = 'login' | 'register' | 'setup';

interface ToastMessage {
  id: number;
  text: string;
}

interface AppContextValue {
  lang: AppLang;
  setLang: (l: AppLang) => void;
  toggleLang: () => void;
  searchOpen: boolean;
  setSearchOpen: (open: boolean) => void;
  settingsOpen: boolean;
  setSettingsOpen: (open: boolean) => void;
  user: AuthUser | null;
  userScope: string;
  authLoading: boolean;
  catalogReadOnly: boolean;
  canManageCatalog: boolean;
  /** @deprecated Prefer catalogReadOnly or canManageCatalog */
  readOnly: boolean;
  registrationMode: RegistrationMode;
  needsSetup: boolean;
  canSetup: boolean;
  authModalOpen: boolean;
  authModalMode: AuthModalMode;
  setAuthModalMode: (mode: AuthModalMode) => void;
  openAuthModal: (mode?: AuthModalMode) => void;
  closeAuthModal: () => void;
  requireAuth: (action: () => void) => void;
  applyAuthUser: (nextUser: AuthUser | null, opts?: { runPending?: boolean; needsSetup?: boolean }) => Promise<void>;
  trailerItem: {
    item: MediaCard;
    videoKey?: string;
    videoTitle?: string;
    videoType?: string | null;
  } | null;
  openTrailer: (item: MediaCard, videoKey?: string, videoTitle?: string, videoType?: string | null) => void;
  closeTrailer: () => void;
  toast: (text: string) => void;
}

const AppContext = createContext<AppContextValue | null>(null);

export function AppProvider({ children }: { children: React.ReactNode }) {
  const qc = useQueryClient();
  const [lang, setLangState] = useState<AppLang>(() => {
    const saved = window.localStorage.getItem('cinebox_lang');
    return saved === 'en' ? 'en' : 'zh';
  });
  const [searchOpen, setSearchOpen] = useState(false);
  const [settingsOpen, setSettingsOpenState] = useState(false);
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [authModalMode, setAuthModalMode] = useState<AuthModalMode>('login');
  const [trailerItem, setTrailerItem] = useState<AppContextValue['trailerItem']>(null);
  const [toasts, setToasts] = useState<ToastMessage[]>([]);
  const pendingActionRef = useRef<(() => void) | null>(null);

  const authQuery = useQuery({
    queryKey: ['auth-me'],
    queryFn: api.authMe,
    staleTime: 60_000,
    retry: false,
  });

  const user = authQuery.data?.user ?? null;
  const userScope = user ? String(user.id) : 'guest';
  const catalogReadOnly = Boolean(authQuery.data?.catalogReadOnly ?? authQuery.data?.readOnly);
  const canManageCatalog = !catalogReadOnly && user?.role === 'admin';
  const registrationMode: RegistrationMode = authQuery.data?.registrationMode ?? 'invite_only';
  const needsSetup = Boolean(authQuery.data?.needsSetup);
  const canSetup = Boolean(authQuery.data?.canSetup);

  const setSettingsOpen = useCallback(
    (open: boolean) => {
      if (!canManageCatalog && open) {
        setSettingsOpenState(false);
        return;
      }
      setSettingsOpenState(open);
    },
    [canManageCatalog]
  );

  useEffect(() => {
    if (!canManageCatalog && settingsOpen) {
      setSettingsOpenState(false);
    }
  }, [canManageCatalog, settingsOpen]);

  const setLang = (next: AppLang) => {
    setLangState(next);
    window.localStorage.setItem('cinebox_lang', next);
  };

  const toggleLang = () => setLang(lang === 'zh' ? 'en' : 'zh');

  const toast = useCallback((text: string) => {
    const id = Date.now() + Math.random();
    setToasts((prev) => [...prev.slice(-2), { id, text }]);
    window.setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 2400);
  }, []);

  const openAuthModal = useCallback(
    (mode?: AuthModalMode) => {
      if (mode) {
        setAuthModalMode(mode);
      } else if (canSetup) {
        setAuthModalMode('setup');
      } else {
        setAuthModalMode('login');
      }
      setAuthModalOpen(true);
    },
    [canSetup]
  );

  const closeAuthModal = useCallback(() => {
    pendingActionRef.current = null;
    setAuthModalOpen(false);
  }, []);

  const requireAuth = useCallback(
    (action: () => void) => {
      if (user) {
        action();
        return;
      }
      pendingActionRef.current = action;
      openAuthModal(canSetup ? 'setup' : 'login');
    },
    [user, openAuthModal, canSetup]
  );

  const applyAuthUser = useCallback(
    async (nextUser: AuthUser | null, opts?: { runPending?: boolean; needsSetup?: boolean }) => {
      // Three-layer cache isolation: cancel in-flight -> purge non-auth queries -> update auth-me -> clear preload set
      await qc.cancelQueries();
      qc.removeQueries({ predicate: (q) => q.queryKey[0] !== 'auth-me' });
      qc.setQueryData<AuthMeResponse>(['auth-me'], (prev) => ({
        user: nextUser,
        authenticated: Boolean(nextUser),
        catalogReadOnly: prev?.catalogReadOnly ?? false,
        readOnly: prev?.readOnly ?? false,
        registrationMode: prev?.registrationMode ?? 'invite_only',
        needsSetup: opts?.needsSetup ?? false,
        canSetup: opts?.needsSetup ? !(prev?.catalogReadOnly ?? false) : false,
      }));
      clearPreloadedRoutes();
      setAuthModalOpen(false);

      if (!nextUser) {
        setSettingsOpenState(false);
        pendingActionRef.current = null;
        return;
      }

      if (opts?.runPending !== false && pendingActionRef.current) {
        const fn = pendingActionRef.current;
        pendingActionRef.current = null;
        window.setTimeout(fn, 0);
      } else {
        pendingActionRef.current = null;
      }
    },
    [qc]
  );

  // Global keyboard shortcuts: Cmd/Ctrl+K search, Esc close overlays
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setSearchOpen((prev) => !prev);
      } else if (e.key === 'Escape') {
        if (authModalOpen) closeAuthModal();
        else if (trailerItem) setTrailerItem(null);
        else if (searchOpen) setSearchOpen(false);
        else if (settingsOpen) setSettingsOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [authModalOpen, closeAuthModal, trailerItem, searchOpen, settingsOpen]);

  return (
    <AppContext.Provider
      value={{
        lang,
        setLang,
        toggleLang,
        searchOpen,
        setSearchOpen,
        settingsOpen,
        setSettingsOpen,
        user,
        userScope,
        authLoading: authQuery.isLoading,
        catalogReadOnly,
        canManageCatalog,
        readOnly: !canManageCatalog,
        registrationMode,
        needsSetup,
        canSetup,
        authModalOpen,
        authModalMode,
        setAuthModalMode,
        openAuthModal,
        closeAuthModal,
        requireAuth,
        applyAuthUser,
        trailerItem,
        openTrailer: (item, videoKey, videoTitle, videoType) =>
          setTrailerItem({
            item,
            videoKey: videoKey ?? item.primaryTrailerKey ?? undefined,
            videoTitle,
            videoType,
          }),
        closeTrailer: () => setTrailerItem(null),
        toast,
      }}
    >
      {children}
      {/* Floating minimal toast stack */}
      <div className="pointer-events-none fixed bottom-20 left-1/2 z-[140] flex -translate-x-1/2 flex-col items-center gap-2 md:bottom-8">
        {toasts.map((t) => (
          <div
            key={t.id}
            className="rounded-full bg-[#181B24]/95 px-4 py-2 text-[13px] font-medium text-white shadow-[0_14px_38px_rgba(0,0,0,0.75)]"
          >
            {t.text}
          </div>
        ))}
      </div>
    </AppContext.Provider>
  );
}

export function useApp() {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error('useApp must be used inside AppProvider');
  return ctx;
}
