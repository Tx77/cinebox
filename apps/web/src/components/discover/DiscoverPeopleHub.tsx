import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import useEmblaCarousel from 'embla-carousel-react';
import { AnimatePresence, LayoutGroup, motion } from 'motion/react';
import { Drawer } from 'vaul';
import { ArrowRight, ChevronLeft, ChevronRight, Star, User } from 'lucide-react';
import type { DiscoverActorCard, DiscoverDirectorCard, DiscoverDuoCard } from '@cinebox/shared';
import { resolveMediaUrl } from '../../lib/api';
import { CINEMA_EASE, TAB_SPRING } from '../../lib/motion';
import { CinemaImage } from '../CinemaImage';

type PeopleTab = 'directors' | 'duos' | 'actors';

function useIsMobile() {
  const [isMobile, setIsMobile] = useState(
    typeof window !== 'undefined' ? window.innerWidth < 768 : false
  );
  useEffect(() => {
    const mq = window.matchMedia('(max-width: 767px)');
    const onChange = () => setIsMobile(mq.matches);
    onChange();
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);
  return isMobile;
}

interface DiscoverPeopleHubProps {
  directors: DiscoverDirectorCard[];
  duos: DiscoverDuoCard[];
  actors: DiscoverActorCard[];
  lang: 'zh' | 'en';
  initialTab?: PeopleTab;
  resolveDuoUrl?: (duo: DiscoverDuoCard) => string;
  duoCtaLabel?: { zh: string; en: string };
}

export function DiscoverPeopleHub({
  directors,
  duos,
  actors,
  lang,
  initialTab = 'directors',
  resolveDuoUrl = (duo) => `/people/${duo.director.id}`,
  duoCtaLabel = { zh: '查看导演全部作品', en: 'View Director Profile' },
}: DiscoverPeopleHubProps) {
  const isMobile = useIsMobile();
  const tabs: { key: PeopleTab; zh: string; en: string }[] = [
    ...(directors.length > 0 ? [{ key: 'directors' as const, zh: '大师导演', en: 'Directors' }] : []),
    ...(duos.length > 0 ? [{ key: 'duos' as const, zh: '黄金搭档', en: 'Frequent Duos' }] : []),
    ...(actors.length > 0 ? [{ key: 'actors' as const, zh: '银幕常客', en: 'Cast' }] : []),
  ];

  const [activeTab, setActiveTab] = useState<PeopleTab>(() =>
    tabs.some((t) => t.key === initialTab) ? initialTab : (tabs[0]?.key ?? 'directors')
  );
  const [selectedDuo, setSelectedDuo] = useState<DiscoverDuoCard | null>(null);
  const [castRef, castApi] = useEmblaCarousel({ align: 'start', dragFree: true });

  useEffect(() => {
    if (tabs.length > 0 && !tabs.some((t) => t.key === activeTab)) {
      setActiveTab(tabs[0].key);
    }
  }, [tabs.length, activeTab]);

  if (tabs.length === 0) return null;

  const duoTitle = (duo: DiscoverDuoCard) => {
    const dir = lang === 'zh' ? duo.director.nameZh || duo.director.nameOriginal : duo.director.nameOriginal;
    const act = lang === 'zh' ? duo.actor.nameZh || duo.actor.nameOriginal : duo.actor.nameOriginal;
    return `${dir} × ${act}`;
  };

  return (
    <section id="discover-masters" className="mx-auto max-w-[1600px] scroll-mt-24 px-4 md:px-10">
      <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
        <div>
          <div className="flex items-center gap-2 text-xs font-medium uppercase tracking-[0.18em] text-zinc-400">
            <span aria-hidden="true" className="h-[1.5px] w-4 rounded-full bg-zinc-400" />
            <span>SCREEN DREAMMAKERS</span>
          </div>
          <h2 className="mt-1.5 text-2xl font-bold tracking-tight text-white md:text-[28px] xl:text-[32px]">
            {lang === 'zh' ? '银幕造梦者' : 'Screen Dreammakers'}
          </h2>
        </div>

        <div className="flex items-center gap-3">
          <LayoutGroup id="discover-people-tabs-group">
            <div className="flex items-center gap-1 rounded-full bg-white/[0.06] p-1">
              {tabs.map((tab) => {
                const active = activeTab === tab.key;
                return (
                  <button
                    key={tab.key}
                    type="button"
                    onClick={() => setActiveTab(tab.key)}
                    className={`relative h-9 shrink-0 rounded-full px-4 text-[13px] font-medium transition ${
                      active ? 'text-[#0B0C10]' : 'text-zinc-300 hover:text-white'
                    }`}
                  >
                    {active && (
                      <motion.span
                        layoutId="discover-people-pill"
                        transition={TAB_SPRING}
                        className="absolute inset-0 rounded-full bg-white shadow-[0_6px_18px_rgba(255,255,255,0.16)]"
                      />
                    )}
                    <span className="relative z-10 whitespace-nowrap">{lang === 'zh' ? tab.zh : tab.en}</span>
                  </button>
                );
              })}
            </div>
          </LayoutGroup>

          {activeTab === 'actors' && (
            <div className="hidden items-center gap-1 md:flex">
              <button
                type="button"
                aria-label="Previous"
                onClick={() => castApi?.scrollPrev()}
                className="flex h-8 w-8 items-center justify-center rounded-full bg-white/[0.07] text-zinc-300 transition hover:bg-white/[0.15] hover:text-white"
              >
                <ChevronLeft className="h-4 w-4" />
              </button>
              <button
                type="button"
                aria-label="Next"
                onClick={() => castApi?.scrollNext()}
                className="flex h-8 w-8 items-center justify-center rounded-full bg-white/[0.07] text-zinc-300 transition hover:bg-white/[0.15] hover:text-white"
              >
                <ChevronRight className="h-4 w-4" />
              </button>
            </div>
          )}
        </div>
      </div>

      <AnimatePresence mode="wait" initial={false}>
        {/* Tab 1: Directors */}
        {activeTab === 'directors' && (
          <motion.div
            key="directors"
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -8 }}
            transition={{ duration: 0.28, ease: CINEMA_EASE }}
            className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3"
          >
            {directors.slice(0, 6).map((dir) => {
              const name = lang === 'zh' ? dir.nameZh || dir.nameOriginal : dir.nameOriginal;
              const workItems = dir.topWorks && dir.topWorks.length > 0 ? dir.topWorks : [];
              return (
                <article
                  key={dir.id}
                  className="cinema-card-motion group relative flex min-h-[176px] overflow-hidden rounded-2xl bg-[#13151B] shadow-[0_14px_32px_-12px_rgba(0,0,0,0.82)] hover:z-10 hover:-translate-y-1 hover:shadow-[0_22px_48px_-10px_rgba(0,0,0,0.88),0_0_20px_-4px_rgba(255,255,255,0.14)]"
                >
                  {dir.backdropUrl && (
                    <div className="pointer-events-none absolute inset-0 overflow-hidden rounded-[inherit]">
                      <CinemaImage
                        src={resolveMediaUrl(dir.backdropUrl, 680)}
                        alt={name}
                        blurhash={dir.blurhash}
                        dominantColor={dir.dominantColor}
                        className="h-full w-full"
                        imgClassName="cinema-img-motion object-cover opacity-26 group-hover:opacity-40"
                      />
                    </div>
                  )}
                  <div
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-0 bg-gradient-to-r from-[#101218]/97 via-[#101218]/88 to-[#101218]/68"
                  />

                  <div className="relative z-10 flex flex-1 items-center gap-4 p-4">
                    <Link
                      to={`/people/${dir.id}`}
                      className="aspect-[3/4] w-[88px] shrink-0 overflow-hidden rounded-xl bg-zinc-900 shadow-lg"
                    >
                      {dir.profileUrl ? (
                        <CinemaImage
                          src={resolveMediaUrl(dir.profileUrl)}
                          alt={name}
                          className="h-full w-full"
                          imgClassName="cinema-img-motion object-cover object-top"
                        />
                      ) : (
                        <div className="flex h-full w-full items-center justify-center text-zinc-600">
                          <User className="h-8 w-8" />
                        </div>
                      )}
                    </Link>

                    <div className="flex min-w-0 flex-1 flex-col justify-between self-stretch py-0.5">
                      <div>
                        <Link
                          to={`/people/${dir.id}`}
                          className="block truncate text-[17px] font-bold text-white transition group-hover:text-zinc-100 xl:text-[18px]"
                        >
                          {name}
                        </Link>
                        <div className="mt-1 flex items-center gap-2 text-[13px] text-zinc-300 tabular-nums">
                          <span>
                            {dir.worksCount} {lang === 'zh' ? '部收录' : 'works'}
                          </span>
                          {dir.avgRating != null && (
                            <>
                              <span className="text-zinc-600">·</span>
                              <span className="inline-flex items-center gap-1 text-zinc-100">
                                <Star className="h-3 w-3 fill-amber-200/90 text-amber-200/90" />
                                {dir.avgRating.toFixed(1)}
                              </span>
                            </>
                          )}
                        </div>
                        {workItems.length > 0 ? (
                          <div className="mt-2.5 flex flex-wrap gap-x-2 gap-y-1 text-[13px] text-zinc-400">
                            {workItems.slice(0, 3).map((w) => (
                              <Link
                                key={w.id}
                                to={`/media/${w.id}`}
                                className="max-w-full truncate text-zinc-300/90 transition hover:text-white hover:underline"
                              >
                                《{w.title}》
                              </Link>
                            ))}
                          </div>
                        ) : (
                          dir.biography && (
                            <p className="mt-2 line-clamp-2 text-[13px] leading-relaxed text-zinc-400">
                              {dir.biography}
                            </p>
                          )
                        )}
                      </div>

                      <div className="mt-3 flex items-center justify-between gap-2">
                        <div className="flex items-center gap-1.5">
                          {dir.previewPosters.slice(0, 3).map((pUrl) => (
                            <div key={pUrl} className="aspect-[2/3] w-7 overflow-hidden rounded bg-zinc-900">
                              <img
                                src={resolveMediaUrl(pUrl, 320) || undefined}
                                alt=""
                                loading="lazy"
                                decoding="async"
                                className="h-full w-full object-cover"
                              />
                            </div>
                          ))}
                        </div>
                        <Link
                          to={`/people/${dir.id}`}
                          className="inline-flex items-center gap-1 text-[13px] text-zinc-400 transition hover:text-white"
                        >
                          <span>{lang === 'zh' ? '档案' : 'Profile'}</span>
                          <ArrowRight className="h-3.5 w-3.5" />
                        </Link>
                      </div>
                    </div>
                  </div>
                </article>
              );
            })}
          </motion.div>
        )}

        {/* Tab 2: Golden Duos */}
        {activeTab === 'duos' && (
          <motion.div
            key="duos"
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -8 }}
            transition={{ duration: 0.28, ease: CINEMA_EASE }}
            className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3"
          >
            {duos.slice(0, 6).map((duo) => {
              const titlesSummary = duo.works
                .slice(0, 3)
                .map((w) => `《${lang === 'zh' ? w.titleZh || w.titleOriginal : w.titleOriginal}》`)
                .join(' ');
              const cardBody = (
                <>
                  <div className="flex items-start justify-between gap-4">
                    <div className="min-w-0">
                      <div className="font-['Outfit',sans-serif] text-[44px] font-extralight leading-none tracking-[-0.03em] text-white tabular-nums xl:text-[52px]">
                        {String(duo.worksCount).padStart(2, '0')}
                      </div>
                      <div className="mt-1.5 text-[13px] text-zinc-400">
                        {lang === 'zh' ? '合作作品' : 'Collaborations'}
                      </div>
                    </div>

                    <div className="flex shrink-0 items-center gap-2">
                      {[duo.director, duo.actor].map((person) => (
                        <div
                          key={person.id}
                          className="aspect-[3/4] w-[62px] overflow-hidden rounded-xl bg-zinc-900 shadow-lg sm:w-[68px]"
                        >
                          {person.profileUrl ? (
                            <CinemaImage
                              src={resolveMediaUrl(person.profileUrl)}
                              alt={person.nameZh || person.nameOriginal}
                              className="h-full w-full"
                              imgClassName="object-cover object-top"
                            />
                          ) : (
                            <div className="flex h-full w-full items-center justify-center text-zinc-600">
                              <User className="h-6 w-6" />
                            </div>
                          )}
                        </div>
                      ))}
                    </div>
                  </div>

                  <div className="mt-5">
                    <div className="flex items-center justify-between gap-2">
                      <h3 className="min-w-0 truncate text-[16px] font-semibold tracking-tight text-white xl:text-[18px]">
                        {duoTitle(duo)}
                      </h3>
                      {duo.avgRating != null && (
                        <span className="inline-flex shrink-0 items-center gap-1 text-[13px] text-zinc-200 tabular-nums">
                          <Star className="h-3.5 w-3.5 fill-amber-200/90 text-amber-200/90" />
                          {duo.avgRating.toFixed(1)}
                        </span>
                      )}
                    </div>
                    {titlesSummary && (
                      <p className="mt-1 truncate text-[13px] text-zinc-400">{titlesSummary}</p>
                    )}
                  </div>
                </>
              );

              if (isMobile) {
                return (
                  <button
                    key={duo.id}
                    type="button"
                    onClick={() => setSelectedDuo(duo)}
                    className="cinema-card-motion w-full rounded-2xl bg-[#13151B] p-5 text-left shadow-[0_14px_32px_-12px_rgba(0,0,0,0.82)] active:scale-[0.99]"
                  >
                    {cardBody}
                  </button>
                );
              }

              return (
                <Link
                  key={duo.id}
                  to={resolveDuoUrl(duo)}
                  className="cinema-card-motion block rounded-2xl bg-[#13151B] p-5 shadow-[0_14px_32px_-12px_rgba(0,0,0,0.82)] hover:z-10 hover:-translate-y-1 hover:shadow-[0_22px_48px_-10px_rgba(0,0,0,0.88),0_0_20px_-4px_rgba(255,255,255,0.14)]"
                >
                  {cardBody}
                </Link>
              );
            })}
          </motion.div>
        )}

        {/* Tab 3: Frequent Cast Filmstrip */}
        {activeTab === 'actors' && (
          <motion.div
            key="actors"
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -8 }}
            transition={{ duration: 0.28, ease: CINEMA_EASE }}
          >
            <div ref={castRef} className="-my-2 overflow-hidden py-2">
              <div className="flex gap-3.5">
                {actors.map((actor) => {
                  const name = lang === 'zh' ? actor.nameZh || actor.nameOriginal : actor.nameOriginal;
                  return (
                    <Link
                      key={actor.id}
                      to={`/people/${actor.id}`}
                      className="group min-w-0 flex-[0_0_40%] sm:flex-[0_0_23%] lg:flex-[0_0_15%]"
                    >
                      <div className="cinema-card-motion relative aspect-[3/4] overflow-hidden rounded-2xl bg-[#0B0C10] shadow-[0_14px_30px_-10px_rgba(0,0,0,0.82)] group-hover:-translate-y-1 group-hover:shadow-[0_20px_42px_-10px_rgba(0,0,0,0.88),0_0_18px_-4px_rgba(255,255,255,0.14)]">
                        {actor.profileUrl ? (
                          <div className="cinema-scrim-mask-tall pointer-events-none absolute inset-x-0 top-0 bottom-[1px] overflow-hidden rounded-[inherit]">
                            <CinemaImage
                              src={resolveMediaUrl(actor.profileUrl)}
                              alt={name}
                              className="h-full w-full"
                              imgClassName="cinema-img-motion object-cover object-top"
                            />
                          </div>
                        ) : (
                          <div className="flex h-full w-full items-center justify-center text-zinc-600">
                            <User className="h-8 w-8" />
                          </div>
                        )}
                        <div
                          aria-hidden="true"
                          className="pointer-events-none absolute inset-0 bg-gradient-to-t from-[#0B0C10] via-[#0B0C10]/20 to-transparent"
                        />
                        <div className="absolute inset-x-3 bottom-3 z-10">
                          <div className="truncate text-[14px] font-semibold text-white">{name}</div>
                          <div className="mt-0.5 truncate text-[13px] text-zinc-400 tabular-nums">
                            {actor.worksCount} {lang === 'zh' ? '部' : 'works'}
                            {actor.topTitles[0] ? ` · ${actor.topTitles[0]}` : ''}
                          </div>
                        </div>
                      </div>
                    </Link>
                  );
                })}
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Mobile H5 Borderless Full-Bleed vaul Drawer for Golden Duos */}
      <Drawer.Root
        open={Boolean(selectedDuo)}
        onOpenChange={(next) => {
          if (!next) setSelectedDuo(null);
        }}
      >
        <Drawer.Portal>
          <Drawer.Overlay className="fixed inset-0 z-[90] bg-black/78 backdrop-blur-sm" />
          <Drawer.Content
            aria-label={selectedDuo ? duoTitle(selectedDuo) : 'Duo Preview'}
            className="fixed inset-x-0 bottom-0 z-[91] flex max-h-[90dvh] flex-col isolate overflow-hidden rounded-t-3xl bg-[#0E1015] shadow-[0_-18px_52px_rgba(0,0,0,0.86)] outline-none [transform:translateZ(0)]"
          >
            {/* Floating drag handle over full-bleed top hero */}
            <div className="pointer-events-none absolute inset-x-0 top-2.5 z-30 flex justify-center">
              <div className="h-1 w-10 rounded-full bg-white/40 shadow-sm" />
            </div>
            <Drawer.Title className="sr-only">
              {selectedDuo ? duoTitle(selectedDuo) : 'Duo Preview'}
            </Drawer.Title>

            {selectedDuo && (
              <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain pb-8">
                {/* Full-bleed hero image flush against rounded-t-3xl top edge */}
                <div className="relative h-52 w-full shrink-0 overflow-hidden bg-[#0E1015]">
                  {selectedDuo.backdropUrl && (
                    <div
                      className="pointer-events-none absolute inset-x-0 top-0 bottom-1 overflow-hidden"
                      style={{
                        maskImage:
                          'linear-gradient(to bottom, #000 0%, #000 58%, transparent 94%, transparent 100%)',
                        WebkitMaskImage:
                          'linear-gradient(to bottom, #000 0%, #000 58%, transparent 94%, transparent 100%)',
                      }}
                    >
                      <CinemaImage
                        src={resolveMediaUrl(selectedDuo.backdropUrl, 680)}
                        alt={duoTitle(selectedDuo)}
                        blurhash={selectedDuo.blurhash}
                        dominantColor={selectedDuo.dominantColor}
                        priority
                        className="h-full w-full"
                        imgClassName="object-cover"
                      />
                    </div>
                  )}
                  <div
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-0"
                    style={{
                      background:
                        'linear-gradient(to top, #0E1015 0%, #0E1015 8%, rgba(14,16,21,0.74) 36%, rgba(14,16,21,0.22) 72%, rgba(14,16,21,0.52) 100%)',
                    }}
                  />
                </div>

                <div className="-mt-8 relative z-10 px-5">
                  <span className="inline-flex rounded-full bg-white/[0.10] px-3 py-1 text-xs font-medium text-zinc-200">
                    {lang === 'zh' ? '黄金搭档' : 'Frequent Duo'}
                  </span>

                  <div className="mt-3 flex items-center gap-3.5">
                    <div className="flex shrink-0 -space-x-2">
                      {[selectedDuo.director, selectedDuo.actor].map((p) => (
                        <div
                          key={p.id}
                          className="h-12 w-12 overflow-hidden rounded-full bg-zinc-900 shadow-lg"
                        >
                          {p.profileUrl ? (
                            <img
                              src={resolveMediaUrl(p.profileUrl) || undefined}
                              alt={p.nameZh || p.nameOriginal}
                              className="h-full w-full object-cover object-top"
                            />
                          ) : (
                            <div className="flex h-full w-full items-center justify-center text-zinc-600">
                              <User className="h-5 w-5" />
                            </div>
                          )}
                        </div>
                      ))}
                    </div>
                    <div className="min-w-0">
                      <h3 className="truncate text-lg font-bold text-white">{duoTitle(selectedDuo)}</h3>
                      <div className="mt-0.5 flex items-center gap-2 text-[13px] text-zinc-400 tabular-nums">
                        <span>
                          {selectedDuo.worksCount} {lang === 'zh' ? '部合作' : 'collaborations'}
                        </span>
                        {selectedDuo.avgRating != null && (
                          <>
                            <span className="text-zinc-600">·</span>
                            <span className="inline-flex items-center gap-1 text-zinc-200">
                              <Star className="h-3 w-3 fill-amber-200/90 text-amber-200/90" />
                              {selectedDuo.avgRating.toFixed(1)}
                            </span>
                          </>
                        )}
                      </div>
                    </div>
                  </div>

                  {/* Collaboration works list */}
                  <div className="mt-6 space-y-2.5">
                    {selectedDuo.works.map((work) => {
                      const workTitle =
                        lang === 'zh' ? work.titleZh || work.titleOriginal : work.titleOriginal;
                      return (
                        <Link
                          key={work.id}
                          to={`/media/${work.id}`}
                          onClick={() => setSelectedDuo(null)}
                          className="flex items-center gap-3.5 rounded-2xl bg-white/[0.04] p-2.5 transition active:bg-white/[0.10]"
                        >
                          <div className="aspect-video w-24 shrink-0 overflow-hidden rounded-xl bg-zinc-900">
                            {(work.backdropUrl || work.posterUrl) && (
                              <img
                                src={resolveMediaUrl(work.backdropUrl || work.posterUrl, 320) || undefined}
                                alt={workTitle}
                                loading="lazy"
                                className="h-full w-full object-cover"
                              />
                            )}
                          </div>
                          <div className="min-w-0 flex-1">
                            <div className="truncate text-[14px] font-medium text-white">{workTitle}</div>
                            <div className="mt-1 flex items-center gap-2 text-[13px] text-zinc-400 tabular-nums">
                              {work.releaseYear && <span>{work.releaseYear}</span>}
                              {work.rating != null && work.rating > 0 && (
                                <>
                                  <span className="text-zinc-600">·</span>
                                  <span className="inline-flex items-center gap-1 text-amber-200/95">
                                    <Star className="h-3 w-3 fill-current" />
                                    {work.rating.toFixed(1)}
                                  </span>
                                </>
                              )}
                            </div>
                          </div>
                        </Link>
                      );
                    })}
                  </div>

                  <Link
                    to={resolveDuoUrl(selectedDuo)}
                    onClick={() => setSelectedDuo(null)}
                    className="mt-6 flex h-12 w-full items-center justify-center gap-2 rounded-full bg-white text-[14px] font-semibold text-[#0B0C10] transition hover:bg-zinc-200"
                  >
                    <span>{lang === 'zh' ? duoCtaLabel.zh : duoCtaLabel.en}</span>
                    <ArrowRight className="h-4 w-4" />
                  </Link>
                </div>
              </div>
            )}
          </Drawer.Content>
        </Drawer.Portal>
      </Drawer.Root>
    </section>
  );
}
