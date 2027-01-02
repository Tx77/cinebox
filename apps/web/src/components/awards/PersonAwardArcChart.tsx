import { Link } from 'react-router-dom';
import { User } from 'lucide-react';
import type { AwardPersonArc } from '@cinebox/shared';
import { resolveMediaUrl } from '../../lib/api';
import { CinemaImage } from '../CinemaImage';

interface PersonAwardArcChartProps {
  arcs: AwardPersonArc[];
  activeYear: number;
  lang: 'zh' | 'en';
  variant?: 'card' | 'editorial';
  maxItems?: number;
  onJumpToCeremonyFilm: (year: number, tmdbId: number | null, filmTitle?: string | null) => void;
}

/**
 * Career award trajectory arc connecting a creator's wins and nominations across ceremonies.
 * Prioritizes all wins + current ceremony + first/latest career nodes so iconic early wins
 * (e.g., De Niro's 1975/1981 Oscars) are never truncated by later nominations.
 */
function selectRepresentativeNodes<T extends { ceremonyYear: number; isWinner: boolean }>(
  nodes: T[],
  activeYear: number,
  maxCount = 8
): T[] {
  if (nodes.length <= maxCount) return nodes;
  const keep = new Set<number>();
  // Always keep first and last
  keep.add(0);
  keep.add(nodes.length - 1);
  // Keep current ceremony year
  nodes.forEach((n, i) => {
    if (n.ceremonyYear === activeYear) keep.add(i);
  });
  // Keep all wins (most recent first if somehow > maxCount)
  for (let i = nodes.length - 1; i >= 0 && keep.size < maxCount; i--) {
    if (nodes[i].isWinner) keep.add(i);
  }
  // Fill remaining slots with most recent nominations
  for (let i = nodes.length - 1; i >= 0 && keep.size < maxCount; i--) {
    keep.add(i);
  }
  return [...keep].sort((a, b) => a - b).map((i) => nodes[i]);
}

export function PersonAwardArcChart({
  arcs,
  activeYear,
  lang,
  variant = 'card',
  maxItems = 3,
  onJumpToCeremonyFilm,
}: PersonAwardArcChartProps) {
  if (arcs.length === 0) return null;

  const isEditorial = variant === 'editorial';

  return (
    <div className={isEditorial ? 'divide-y divide-white/[0.07]' : 'space-y-3'}>
      {arcs.slice(0, maxItems).map((arc) => {
        const displayNodes = selectRepresentativeNodes(arc.nodes, activeYear, 8);
        const count = displayNodes.length;
        // Build clean SVG parabola connecting first to last node
        const xs = displayNodes.map((_, i) => (count === 1 ? 140 : 28 + (i / (count - 1)) * 224));
        const pathD =
          count >= 2
            ? `M ${xs[0]} 44 Q 140 6 ${xs[count - 1]} 44`
            : `M 28 44 L 252 44`;

        return (
          <div
            key={arc.personTmdbId}
            className={
              isEditorial
                ? 'py-5 first:pt-1 last:pb-0'
                : 'rounded-2xl border border-white/[0.07] bg-white/[0.02] p-4'
            }
          >
            <div className="flex items-center gap-3">
              <div className="aspect-[3/4] w-11 shrink-0 overflow-hidden rounded-lg border border-white/12 bg-zinc-900">
                {arc.profileUrl ? (
                  <CinemaImage
                    src={resolveMediaUrl(arc.profileUrl)}
                    alt={arc.name}
                    className="h-full w-full"
                    imgClassName="object-cover object-top"
                  />
                ) : (
                  <div className="flex h-full w-full items-center justify-center text-zinc-500">
                    <User className="h-4 w-4" />
                  </div>
                )}
              </div>

              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  {arc.personId ? (
                    <Link
                      to={`/people/${arc.personId}`}
                      className="truncate text-sm xl:text-[15px] font-semibold text-white transition hover:text-[var(--award-accent-bright)]"
                    >
                      {arc.name}
                    </Link>
                  ) : (
                    <span className="truncate text-sm xl:text-[15px] font-semibold text-white">{arc.name}</span>
                  )}
                  {arc.spanYears > 0 && (
                    <span className="rounded-full border border-[var(--award-accent-border)] bg-[var(--award-accent-glow)] px-2.5 py-0.5 text-[11px] tabular-nums text-[var(--award-accent-bright)]">
                      {lang === 'zh' ? `跨度 ${arc.spanYears} 年` : `${arc.spanYears}yr span`}
                    </span>
                  )}
                </div>
                <div className="mt-0.5 text-xs tabular-nums text-zinc-400">
                  {lang === 'zh'
                    ? `${arc.totalWins} 次获奖 / ${arc.totalNominations} 次提名（${arc.firstYear}–${arc.latestYear}）`
                    : `${arc.totalWins} wins / ${arc.totalNominations} noms (${arc.firstYear}–${arc.latestYear})`}
                </div>
              </div>
            </div>

            {/* Minimal accent arc curve */}
            <div className="mt-3 overflow-hidden">
              <svg viewBox="0 0 280 64" className="h-16 w-full">
                <path
                  d={pathD}
                  fill="none"
                  stroke="var(--award-accent-tick)"
                  strokeWidth="1.25"
                  strokeDasharray="3 3"
                />
                {displayNodes.map((node, i) => {
                  const x = xs[i];
                  const t = count === 1 ? 0.5 : i / (count - 1);
                  // Point along quadratic bezier M (xs[0],44) Q (140,6) (xs[last],44)
                  const x0 = xs[0];
                  const x2 = xs[count - 1];
                  const cx = (1 - t) * (1 - t) * x0 + 2 * (1 - t) * t * 140 + t * t * x2;
                  const cy = (1 - t) * (1 - t) * 44 + 2 * (1 - t) * t * 6 + t * t * 44;
                  const isCurrent = node.ceremonyYear === activeYear;
                  return (
                    <g
                      key={`${node.ceremonyYear}-${node.categoryKey}-${i}`}
                      className="cursor-pointer"
                      onClick={() => onJumpToCeremonyFilm(node.ceremonyYear, node.tmdbId, node.filmTitleEn || node.filmTitleZh)}
                    >
                      {isCurrent && (
                        <circle cx={cx} cy={cy} r={8} fill="var(--award-accent-glow)" />
                      )}
                      <circle
                        cx={cx}
                        cy={cy}
                        r={node.isWinner ? 4.2 : 3.4}
                        fill={node.isWinner ? 'var(--award-accent-bright)' : '#0E1015'}
                        stroke={node.isWinner ? 'var(--award-accent-bright)' : 'var(--award-accent-muted)'}
                        strokeWidth={1.4}
                      />
                    </g>
                  );
                })}
                {/* Baseline year anchors */}
                <text x={xs[0]} y={61} textAnchor="middle" fill="#a1a1aa" fontSize="10">
                  {displayNodes[0].ceremonyYear}
                </text>
                {count >= 2 && (
                  <text x={xs[count - 1]} y={61} textAnchor="middle" fill="var(--award-accent-bright)" fontSize="10">
                    {displayNodes[count - 1].ceremonyYear}
                  </text>
                )}
              </svg>
            </div>

            {/* Interactive timeline pills (wrapped cleanly — zero right-edge clipping) */}
            <div className="mt-1.5 flex flex-wrap gap-1.5">
              {displayNodes.map((node, i) => {
                const isCurrent = node.ceremonyYear === activeYear;
                const sameYearDup =
                  displayNodes.filter((n) => n.ceremonyYear === node.ceremonyYear).length > 1;
                const subLabel = sameYearDup
                  ? lang === 'zh'
                    ? node.categoryNameZh
                    : node.categoryNameEn
                  : node.filmTitleZh || node.filmTitleEn || node.categoryNameZh;
                return (
                  <button
                    key={`${node.ceremonyYear}-${node.categoryKey}-pill-${i}`}
                    type="button"
                    onClick={() => onJumpToCeremonyFilm(node.ceremonyYear, node.tmdbId)}
                    className={`rounded-lg border px-2 py-1 text-left transition ${
                      isCurrent
                        ? 'border-[var(--award-accent-border)] bg-[var(--award-accent-glow)]'
                        : 'border-white/[0.06] bg-white/[0.02] hover:border-white/20'
                    }`}
                  >
                    <div className="flex items-center gap-1.5 text-xs tabular-nums">
                      <span
                        className={
                          node.isWinner ? 'font-semibold text-[var(--award-accent-bright)]' : 'text-zinc-300'
                        }
                      >
                        {node.ceremonyYear}
                      </span>
                      <span className="text-[10px] text-zinc-500">
                        {node.isWinner ? 'WON' : 'NOM'}
                      </span>
                    </div>
                    <div className="max-w-[140px] truncate text-[11px] text-zinc-400">
                      {subLabel}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        );
      })}
    </div>
  );
}
