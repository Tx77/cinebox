import { Suspense, useEffect, useState } from 'react';
import { Link, NavLink, Outlet, useLocation } from 'react-router-dom';
import { LayoutGroup, motion } from 'motion/react';
import { useQueryClient, type QueryClient } from '@tanstack/react-query';
import { Bookmark, Compass, Grid2x2, Layers, Search } from 'lucide-react';
import { api, resolveMediaUrl } from '../lib/api';
import { getLocalDayString } from '../lib/color';
import { hasPreloadedRoute, markRoutePreloaded } from '../lib/routePreload';
import { useApp } from '../context/AppContext';
import { CINEMA_EASE, TAB_SPRING } from '../lib/motion';
import { CinemaLoader } from './CinemaLoader';
import { CommandSearch } from './CommandSearch';
import { TrailerModal } from './TrailerModal';
import { SettingsDrawer } from './SettingsDrawer';
import { AuthModal } from './AuthModal';

const PC_NAV = [
  { to: '/', labelZh: '首页', labelEn: 'Home', end: true },
  { to: '/catalog', labelZh: '片库', labelEn: 'Catalog' },
  { to: '/discover', labelZh: '专题', labelEn: 'Curated' },
  { to: '/lists', labelZh: '片单', labelEn: 'Lists' },
];

const MOBILE_TABS = [
  { to: '/', labelZh: '发现', labelEn: 'Discover', icon: Compass, end: true },
  { to: '/catalog', labelZh: '片库', labelEn: 'Catalog', icon: Grid2x2 },
  { to: '/discover', labelZh: '专题', labelEn: 'Curated', icon: Layers },
  { to: '/lists', labelZh: '片单', labelEn: 'Lists', icon: Bookmark },
];

function preloadRoute(path: string, qc: QueryClient, userScope: string, isLoggedIn: boolean) {
  const key = `${userScope}:${path}`;
  if (hasPreloadedRoute(key)) return;
  markRoutePreloaded(key);
  if (path === '/') {
    const day = getLocalDayString();
    void qc.prefetchQuery({
      queryKey: ['home', userScope, day, ''],
      queryFn: () => api.getHome({ day }),
      staleTime: 5 * 60_000,
    });
  } else if (path === '/catalog') {
    void import('../pages/CatalogPage');
    void qc.prefetchInfiniteQuery({
      queryKey: ['catalog', userScope, '', 'all', 'all', 'all', 'all', 'all', 'all', '', '', 'rating', 0, false],
      initialPageParam: 1,
      queryFn: ({ pageParam }) =>
        api.getCatalog({
          type: 'all',
          hideWatched: false,
          sort: 'rating',
          page: pageParam,
          limit: 36,
        }),
      getNextPageParam: (lastPage) =>
        lastPage.page < lastPage.totalPages ? lastPage.page + 1 : undefined,
      staleTime: 5 * 60_000,
    });
  } else if (path === '/discover') {
    const day = getLocalDayString();
    void import('../pages/DiscoverPage');
    void qc.prefetchQuery({
      queryKey: ['discover', userScope, day, ''],
      queryFn: () => api.getDiscover({ day }),
      staleTime: 5 * 60_000,
    });
  } else if (path === '/lists') {
    void import('../pages/ListsPage');
    if (isLoggedIn) {
      void qc.prefetchQuery({
        queryKey: ['lists', userScope],
        queryFn: api.getLists,
        staleTime: 5 * 60_000,
      });
    }
  }
}

export function Layout() {
  const { lang, toggleLang, setSearchOpen, user, userScope, canManageCatalog, openAuthModal } = useApp();
  const qc = useQueryClient();
  const [scrolled, setScrolled] = useState(false);
  const location = useLocation();

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 24);
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  useEffect(() => {
    window.scrollTo({ top: 0 });
  }, [location.pathname]);

  return (
    <div className="min-h-screen bg-[#0B0C10] text-zinc-100">
      {/* PC Top Sticky Navbar (strictly NO bottom dock on PC) */}
      <header className="fixed inset-x-0 top-0 z-50 [transform:translateZ(0)]">
        {/* Top gradient layer (visible at scroll top) */}
        <div
          aria-hidden="true"
          className={`pointer-events-none absolute inset-0 bg-gradient-to-b from-[#0B0C10]/92 via-[#0B0C10]/50 to-transparent transition-opacity duration-300 ${
            scrolled ? 'opacity-0' : 'opacity-100'
          }`}
        />
        {/* Scrolled frosted glass layer (fades completely to opacity-0 at top — zero hairline) */}
        <div
          aria-hidden="true"
          className={`pointer-events-none absolute inset-0 border-b border-white/[0.08] bg-[#0B0C10]/92 shadow-[0_8px_28px_rgba(0,0,0,0.55)] transition-opacity duration-300 ${
            scrolled ? 'opacity-100 backdrop-blur-xl' : 'opacity-0'
          }`}
        />
        <div className="relative mx-auto flex h-16 max-w-[1600px] items-center justify-between px-4 md:px-10">
          <div className="flex items-center gap-8">
            <Link to="/" className="flex items-center gap-2.5 text-white">
              <img
                src="/icons/icon-192.png?v=3"
                alt="Cinebox"
                className="h-7 w-7 rounded-lg object-cover ring-1 ring-white/12"
              />
              <span className="text-[15px] font-bold tracking-[0.14em]">CINEBOX</span>
            </Link>

            <LayoutGroup id="pc-nav">
              <nav className="hidden items-center gap-6 md:flex">
                {PC_NAV.map((item) => (
                  <NavLink
                    key={item.to}
                    to={item.to}
                    end={item.end}
                    onMouseEnter={() => preloadRoute(item.to, qc, userScope, Boolean(user))}
                    onFocus={() => preloadRoute(item.to, qc, userScope, Boolean(user))}
                    className={({ isActive }) =>
                      `relative py-1 text-[14px] transition ${
                        isActive ? 'font-semibold text-white' : 'text-zinc-300/80 hover:text-white'
                      }`
                    }
                  >
                    {({ isActive }) => (
                      <>
                        {lang === 'zh' ? item.labelZh : item.labelEn}
                        {isActive && (
                          <motion.span
                            layoutId="pc-nav-indicator"
                            transition={TAB_SPRING}
                            className="absolute -bottom-[1px] inset-x-0 h-[2px] rounded-full bg-white will-change-transform"
                          />
                        )}
                      </>
                    )}
                  </NavLink>
                ))}
              </nav>
            </LayoutGroup>
          </div>

          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={() => setSearchOpen(true)}
              aria-label="Search"
              className="flex h-9 items-center gap-2 rounded-full border border-transparent px-2.5 text-zinc-200 transition hover:border-white/15 hover:bg-white/10"
            >
              <Search className="h-4 w-4" />
              <span className="hidden text-xs text-zinc-400 lg:inline">⌘K</span>
            </button>

            <button
              type="button"
              onClick={toggleLang}
              className="rounded-full border border-white/15 bg-white/[0.06] px-3 py-1 text-xs font-medium text-zinc-100 transition hover:bg-white/15"
            >
              {lang === 'zh' ? '中 / EN' : 'EN / 中'}
            </button>

            {user ? (
              <Link
                to="/profile"
                aria-label={lang === 'zh' ? '我的记录' : 'My Log'}
                className="flex h-8 w-8 items-center justify-center overflow-hidden rounded-full bg-white/12 font-['Outfit',sans-serif] text-[13px] font-semibold text-white transition hover:bg-white/22"
              >
                {user.avatarUrl ? (
                  <img
                    src={resolveMediaUrl(user.avatarUrl, 320) ?? ''}
                    alt={user.displayName}
                    className="h-full w-full object-cover object-top"
                  />
                ) : (
                  <span>{(user.displayName || user.username).slice(0, 1).toUpperCase()}</span>
                )}
              </Link>
            ) : (
              <button
                type="button"
                onClick={() => openAuthModal()}
                className="rounded-full border border-white/15 bg-white/[0.06] px-3 py-1 text-xs font-medium text-zinc-100 transition hover:bg-white/15"
              >
                {lang === 'zh' ? '记录' : 'Log'}
              </button>
            )}
          </div>
        </div>
      </header>

      <main className="pb-20 md:pb-12">
        <motion.div
          key={location.pathname}
          initial={{ opacity: 0, y: 14 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.34, ease: CINEMA_EASE }}
        >
          <Suspense fallback={<CinemaLoader fullPage />}>
            <Outlet />
          </Suspense>
        </motion.div>

        <footer className="mx-auto mt-10 flex max-w-[1600px] flex-col gap-1 border-t border-white/[0.05] px-4 pt-5 pb-2 text-[11px] text-zinc-600 sm:flex-row sm:items-center sm:justify-between md:px-10">
          <span>Cinebox · 私人影视资料聚合</span>
          <span>This product uses the TMDB API but is not endorsed or certified by TMDB.</span>
        </footer>
      </main>

      {/* Mobile Bottom 4-Tab Bar (strictly hidden on PC) */}
      <nav className="glass-panel fixed inset-x-0 bottom-0 z-50 border-t border-white/[0.08] pb-[env(safe-area-inset-bottom)] md:hidden">
        <div className="grid h-16 grid-cols-4">
          {MOBILE_TABS.map((tab) => {
            const Icon = tab.icon;
            return (
              <NavLink
                key={tab.to}
                to={tab.to}
                end={tab.end}
                className={({ isActive }) =>
                  `flex flex-col items-center justify-center gap-1 text-[10px] transition ${
                    isActive ? 'text-white' : 'text-zinc-500'
                  }`
                }
              >
                <Icon className="h-5 w-5" />
                <span>{lang === 'zh' ? tab.labelZh : tab.labelEn}</span>
              </NavLink>
            );
          })}
        </div>
      </nav>

      <CommandSearch />
      <TrailerModal />
      <AuthModal />
      {canManageCatalog && <SettingsDrawer />}
    </div>
  );
}
