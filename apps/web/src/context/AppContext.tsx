import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import type { MediaCard } from '@cinebox/shared';
import { api } from '../lib/api';

export type AppLang = 'zh' | 'en';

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
  readOnly: boolean;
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
  const [lang, setLangState] = useState<AppLang>(() => {
    const saved = window.localStorage.getItem('cinebox_lang');
    return saved === 'en' ? 'en' : 'zh';
  });
  const [searchOpen, setSearchOpen] = useState(false);
  const [settingsOpen, setSettingsOpenState] = useState(false);
  const [trailerItem, setTrailerItem] = useState<AppContextValue['trailerItem']>(null);
  const [toasts, setToasts] = useState<ToastMessage[]>([]);

  const authQuery = useQuery({
    queryKey: ['auth-me'],
    queryFn: api.authMe,
    retry: false,
  });
  const readOnly = Boolean(authQuery.data?.readOnly);

  const setSettingsOpen = useCallback(
    (open: boolean) => {
      if (readOnly && open) {
        setSettingsOpenState(false);
        return;
      }
      setSettingsOpenState(open);
    },
    [readOnly]
  );

  useEffect(() => {
    if (readOnly && settingsOpen) {
      setSettingsOpenState(false);
    }
  }, [readOnly, settingsOpen]);

  const setLang = (next: AppLang) => {
    setLangState(next);
    window.localStorage.setItem('cinebox_lang', next);
  };

  const toggleLang = () => setLang(lang === 'zh' ? 'en' : 'zh');

  const toast = (text: string) => {
    const id = Date.now() + Math.random();
    setToasts((prev) => [...prev.slice(-2), { id, text }]);
    window.setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 2400);
  };

  // Global keyboard shortcuts: Cmd/Ctrl+K search, Esc close overlays
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setSearchOpen((prev) => !prev);
      } else if (e.key === 'Escape') {
        if (trailerItem) setTrailerItem(null);
        else if (searchOpen) setSearchOpen(false);
        else if (settingsOpen) setSettingsOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [trailerItem, searchOpen, settingsOpen]);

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
        readOnly,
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
      <div className="pointer-events-none fixed bottom-20 left-1/2 z-[120] flex -translate-x-1/2 flex-col items-center gap-2 md:bottom-8">
        {toasts.map((t) => (
          <div
            key={t.id}
            className="glass-panel rounded-full border border-white/15 px-4 py-2 text-xs font-medium text-white shadow-2xl"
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
