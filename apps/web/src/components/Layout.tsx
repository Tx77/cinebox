import { useEffect, useState } from 'react';
import { Link, NavLink, Outlet, useLocation } from 'react-router-dom';
import { motion } from 'motion/react';
import { Bookmark, Compass, Grid2x2, Layers, Search, Settings2, User } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { CINEMA_EASE, TAB_SPRING } from '../lib/motion';
import { CommandSearch } from './CommandSearch';
import { TrailerModal } from './TrailerModal';
import { SettingsDrawer } from './SettingsDrawer';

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

export function Layout() {
  const { lang, toggleLang, setSearchOpen, setSettingsOpen, readOnly } = useApp();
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
      <header className="fixed inset-x-0 top-0 z-50">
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
          className={`pointer-events-none absolute inset-0 border-b border-white/[0.08] bg-[#0B0C10]/92 shadow-[0_8px_28px_rgba(0,0,0,0.55)] backdrop-blur-xl transition-opacity duration-300 ${
            scrolled ? 'opacity-100' : 'opacity-0'
          }`}
        />
        <div className="relative mx-auto flex h-16 max-w-[1600px] items-center justify-between px-4 md:px-10">
          <div className="flex items-center gap-8">
            <Link to="/" className="flex items-center gap-2.5 text-white">
              <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-white text-[#0B0C10]">
                <svg viewBox="0 0 24 24" className="h-4 w-4 fill-current">
                  <path d="M12 2 4 6.6v10.8L12 22l8-4.6V6.6L12 2zm0 3.2 4.8 2.8L12 10.8 7.2 8 12 5.2zm-1 7.6v5.4l-4.5-2.6v-5.4L11 12.8zm2 0 4.5-2.6v5.4L13 18.2v-5.4z" />
                </svg>
              </span>
              <span className="text-[15px] font-bold tracking-[0.14em]">CINEBOX</span>
            </Link>

            <nav className="hidden items-center gap-6 md:flex">
              {PC_NAV.map((item) => (
                <NavLink
                  key={item.to}
                  to={item.to}
                  end={item.end}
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
                          className="absolute -bottom-[1px] inset-x-0 h-[2px] rounded-full bg-white"
                        />
                      )}
                    </>
                  )}
                </NavLink>
              ))}
            </nav>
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

            {!readOnly && (
              <button
                type="button"
                aria-label={lang === 'zh' ? '打开控制台' : 'Open Console'}
                onClick={() => setSettingsOpen(true)}
                className="flex h-8 w-8 items-center justify-center rounded-full border border-white/20 bg-white/10 text-zinc-100 transition hover:bg-white/20"
              >
                <Settings2 className="h-4 w-4 md:hidden" />
                <User className="hidden h-4 w-4 md:block" />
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
          <Outlet />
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
      {!readOnly && <SettingsDrawer />}
    </div>
  );
}
