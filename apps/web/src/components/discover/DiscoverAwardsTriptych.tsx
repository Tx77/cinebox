import { memo } from 'react';
import { Link } from 'react-router-dom';
import useEmblaCarousel from 'embla-carousel-react';
import '@fontsource/outfit/200.css';
import '@fontsource/outfit/500.css';
import { ArrowRight } from 'lucide-react';
import { formatCeremonyOrdinal, type AwardBody, type AwardShowcaseEntry } from '@cinebox/shared';
import { resolveMediaUrl } from '../../lib/api';
import { CinemaImage } from '../CinemaImage';
import { AwardBodyIcon } from '../awards/AwardBodyIcon';

interface Palette {
  bright: string;
  primary: string;
  radialBg: string;
  hoverShadow: string;
  arrowBg: string;
  titleZh: string;
  titleEn: string;
}

const PALETTES: Record<AwardBody, Palette> = {
  oscars: {
    bright: '#E8CF9C',
    primary: '#D4B475',
    radialBg: 'radial-gradient(ellipse 68% 68% at 14% 22%, rgba(212,180,117,0.18), transparent 72%)',
    hoverShadow:
      'hover:shadow-[0_18px_38px_-10px_rgba(0,0,0,0.82),0_0_22px_-2px_rgba(212,180,117,0.34)]',
    arrowBg: 'bg-white/[0.12] text-[#E8CF9C] group-hover:bg-[#E8CF9C] group-hover:text-[#0B0C10]',
    titleZh: '奥斯卡金像奖',
    titleEn: 'Academy Awards',
  },
  golden_globes: {
    bright: '#E5B39B',
    primary: '#C4836B',
    radialBg: 'radial-gradient(ellipse 68% 68% at 14% 22%, rgba(196,131,107,0.20), transparent 72%)',
    hoverShadow:
      'hover:shadow-[0_18px_38px_-10px_rgba(0,0,0,0.82),0_0_22px_-2px_rgba(196,131,107,0.38)]',
    arrowBg: 'bg-white/[0.12] text-[#E5B39B] group-hover:bg-[#E5B39B] group-hover:text-[#0B0C10]',
    titleZh: '金球奖典藏',
    titleEn: 'Golden Globes',
  },
  emmys: {
    bright: '#F4F0E8',
    primary: '#DBD6CB',
    radialBg: 'radial-gradient(ellipse 68% 68% at 14% 22%, rgba(244,240,232,0.15), transparent 72%)',
    hoverShadow:
      'hover:shadow-[0_18px_38px_-10px_rgba(0,0,0,0.82),0_0_22px_-2px_rgba(244,240,232,0.28)]',
    arrowBg: 'bg-white/[0.12] text-[#F4F0E8] group-hover:bg-[#F4F0E8] group-hover:text-[#0B0C10]',
    titleZh: '黄金时段艾美奖',
    titleEn: 'Primetime Emmys',
  },
};

function buildSubtitle(entry: AwardShowcaseEntry, lang: 'zh' | 'en'): string {
  const countLabel =
    lang === 'zh'
      ? `${entry.totalRecords.toLocaleString('en-US')} 条档案`
      : `${entry.totalRecords.toLocaleString('en-US')} records`;
  const watchedSuffix =
    typeof entry.watchedCount === 'number' && entry.watchedCount > 0
      ? lang === 'zh'
        ? ` · 已看 ${entry.watchedCount} 部获奖作`
        : ` · ${entry.watchedCount} watched`
      : '';

  if (entry.body === 'oscars') {
    const top = lang === 'zh' ? entry.topWinnerTitleZh || entry.topWinnerTitleEn : entry.topWinnerTitleEn || entry.topWinnerTitleZh;
    return top
      ? lang === 'zh'
        ? `最新最佳影片 · 《${top}》 · ${countLabel}${watchedSuffix}`
        : `Best Picture · ${top} · ${countLabel}${watchedSuffix}`
      : `${countLabel}${watchedSuffix}`;
  }

  if (entry.body === 'golden_globes') {
    const film = lang === 'zh' ? entry.topWinnerTitleZh || entry.topWinnerTitleEn : entry.topWinnerTitleEn || entry.topWinnerTitleZh;
    const tv = lang === 'zh' ? entry.secondaryTopTitleZh || entry.secondaryTopTitleEn : entry.secondaryTopTitleEn || entry.secondaryTopTitleZh;
    if (film && tv) {
      return lang === 'zh'
        ? `《${film}》 · 《${tv}》${watchedSuffix || ' · 奥斯卡前哨'}`
        : `${film} · ${tv}${watchedSuffix || ' · Bellwether'}`;
    }
    return lang === 'zh' ? `影剧双线荣誉 · ${countLabel}${watchedSuffix}` : `Film & TV honors · ${countLabel}${watchedSuffix}`;
  }

  return lang === 'zh'
    ? `剧情 / 喜剧 / 限定剧 · ${countLabel}${watchedSuffix}`
    : `Drama / Comedy / Limited · ${countLabel}${watchedSuffix}`;
}

interface DiscoverAwardsTriptychProps {
  entries: AwardShowcaseEntry[];
  lang: 'zh' | 'en';
}

/**
 * Plan A: /discover three-panel full-bleed awards showcase gallery.
 * Zero outer wrapper frame, zero card borders (box-shadow glow + lift only),
 * zero backdrop-blur on cards.
 */
export const DiscoverAwardsTriptych = memo(function DiscoverAwardsTriptych({
  entries,
  lang,
}: DiscoverAwardsTriptychProps) {
  const [emblaRef] = useEmblaCarousel({ align: 'start', dragFree: true });

  if (entries.length === 0) return null;

  const minYear = Math.min(...entries.map((e) => e.minYear));
  const maxYear = Math.max(...entries.map((e) => e.maxYear));
  const maxCeremonies = Math.max(...entries.map((e) => e.ceremonyCount));

  const renderCard = (entry: AwardShowcaseEntry) => {
    const palette = PALETTES[entry.body];
    const miniPosters = entry.featuredWinners.filter((w) => Boolean(w.posterUrl)).slice(0, 2);
    const subtitle = buildSubtitle(entry, lang);

    return (
      <Link
        key={entry.body}
        to={`/discover/awards?body=${entry.body}`}
        className={`cinema-card-motion group relative flex min-h-[296px] flex-col justify-between overflow-hidden rounded-3xl bg-[#0B0C10] p-6 shadow-[0_14px_34px_-10px_rgba(0,0,0,0.78)] hover:-translate-y-1 lg:min-h-[324px] ${palette.hoverShadow}`}
      >
        {/* Full-bleed backdrop image (alpha-masked above bottom border-radius curve) */}
        {entry.heroBackdropUrl && (
          <div className="cinema-scrim-mask pointer-events-none absolute inset-x-0 top-0 bottom-[2px] overflow-hidden rounded-[inherit]">
            <CinemaImage
              src={resolveMediaUrl(entry.heroBackdropUrl, 680)}
              alt={lang === 'zh' ? palette.titleZh : palette.titleEn}
              blurhash={entry.heroBlurhash}
              dominantColor={entry.heroDominantColor}
              className="h-full w-full"
              imgClassName="cinema-img-motion object-cover object-center opacity-78 group-hover:scale-[1.04] group-hover:opacity-90"
            />
          </div>
        )}

        {/* Body-tinted ambient radial glow + solid #0B0C10 bottom scrim */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0"
          style={{ background: palette.radialBg }}
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0"
          style={{
            background:
              'linear-gradient(to top, #0B0C10 0%, #0B0C10 6%, rgba(11,12,16,0.84) 40%, rgba(11,12,16,0.32) 70%, rgba(11,12,16,0.56) 100%)',
          }}
        />

        {/* Top-left emblem + range label */}
        <div
          className="relative z-10 flex items-center gap-2.5 text-[13px] font-medium tabular-nums"
          style={{ color: palette.bright }}
        >
          <AwardBodyIcon body={entry.body} size={20} />
          <span>{lang === 'zh' ? entry.ceremonyRangeLabelZh : entry.ceremonyRangeLabelEn}</span>
        </div>

        {/* Bottom row: Left ordinal + title / Right stacked posters + circular arrow */}
        <div className="relative z-10 mt-10 flex items-end justify-between gap-3">
          <div className="min-w-0 flex-1">
            <div
              className="font-['Outfit',sans-serif] text-[clamp(3rem,4.1vw,4.25rem)] font-extralight leading-none tracking-[-0.03em] tabular-nums"
              style={{ color: palette.bright }}
            >
              {formatCeremonyOrdinal(entry.latestCeremonyNumber)}
            </div>
            <h3 className="mt-2 truncate text-xl font-bold tracking-tight text-white xl:text-[23px]">
              {lang === 'zh' ? palette.titleZh : palette.titleEn}
            </h3>
            <p className="mt-1 truncate text-[13px] text-zinc-300/90">{subtitle}</p>
          </div>

          <div className="flex shrink-0 flex-col items-end gap-3">
            {miniPosters.length > 0 && (
              <div className="flex items-end">
                {miniPosters.map((w, idx) => (
                  <div
                    key={`${entry.body}-${w.tmdbId ?? w.titleOriginal}-${idx}`}
                    className={`cinema-card-motion aspect-[2/3] w-[50px] overflow-hidden rounded-lg bg-[#13151B] shadow-[0_10px_22px_rgba(0,0,0,0.82)] [outline:1px_solid_transparent] xl:w-[58px] ${
                      idx === 0
                        ? '-rotate-3 group-hover:-translate-x-1 group-hover:-rotate-6'
                        : 'z-10 -ml-4 rotate-3 group-hover:translate-x-1 group-hover:rotate-6'
                    }`}
                  >
                    <img
                      src={resolveMediaUrl(w.posterUrl, 320) || undefined}
                      alt={lang === 'zh' ? w.titleZh || w.titleOriginal : w.titleOriginal}
                      loading="lazy"
                      decoding="async"
                      className="h-full w-full object-cover"
                    />
                  </div>
                ))}
              </div>
            )}

            <span
              className={`inline-flex h-10 w-10 items-center justify-center rounded-full transition-colors duration-300 ${palette.arrowBg}`}
            >
              <ArrowRight className="h-4 w-4 transition-transform duration-300 group-hover:translate-x-0.5" />
            </span>
          </div>
        </div>
      </Link>
    );
  };

  return (
    <section className="mx-auto max-w-[1600px] px-4 md:px-10">
      {/* Section Header */}
      <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
        <div>
          <div className="flex items-center gap-2 text-xs font-medium uppercase tracking-[0.18em] tabular-nums text-[#D4B475]">
            <span aria-hidden="true" className="h-[1.5px] w-4 rounded-full bg-[#D4B475]" />
            <span>
              {lang === 'zh'
                ? `三大奖项典藏馆 · ${minYear} – ${maxYear}`
                : `AWARDS ARCHIVE · ${minYear} – ${maxYear}`}
            </span>
          </div>
          <h2 className="mt-1.5 text-2xl font-bold tracking-tight text-white md:text-[30px]">
            {lang === 'zh' ? '颁奖季殿堂' : 'Awards Season Hall'}
          </h2>
        </div>

        <Link
          to="/discover/awards?body=oscars"
          className="inline-flex items-center gap-1.5 text-[13px] text-zinc-400 tabular-nums transition hover:text-white"
        >
          <span>
            {lang === 'zh'
              ? `${maxCeremonies} 届影史年鉴 · 跨奖联动`
              : `${maxCeremonies} Years · Cross-Award Links`}
          </span>
          <ArrowRight className="h-3.5 w-3.5" />
        </Link>
      </div>

      {/* Desktop & Tablet (md+): 3 Equal Borderless Showcase Cards */}
      <div className="hidden grid-cols-3 gap-5 md:grid">
        {entries.map(renderCard)}
      </div>

      {/* Mobile (< md): Embla Horizontal Swipe */}
      <div ref={emblaRef} className="-my-3 overflow-hidden py-3 md:hidden">
        <div className="flex gap-3.5">
          {entries.map((entry) => (
            <div key={entry.body} className="min-w-0 flex-[0_0_84%] sm:flex-[0_0_64%]">
              {renderCard(entry)}
            </div>
          ))}
        </div>
      </div>
    </section>
  );
});
