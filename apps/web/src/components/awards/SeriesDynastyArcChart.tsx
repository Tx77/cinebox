import { formatCeremonyOrdinal, type AwardFilmDossier } from '@cinebox/shared';

interface SeriesDynastyArcChartProps {
  seriesArc: NonNullable<AwardFilmDossier['seriesArc']>;
  cumulativeTotals?: AwardFilmDossier['cumulativeTotals'];
  activeYear: number;
  lang: 'zh' | 'en';
  onJumpToYear: (year: number) => void;
}

/**
 * Cold-platinum Series Dynasty Arc for multi-edition Emmy series (ref 04 right column).
 * Displays cumulative series totals in the header while keeping the left column strictly scoped
 * to the currently selected ceremony edition.
 * Honesty rule: only renders S1/S2/... labels when database seasonNumber != null.
 */
export function SeriesDynastyArcChart({
  seriesArc,
  cumulativeTotals,
  activeYear,
  lang,
  onJumpToYear,
}: SeriesDynastyArcChartProps) {
  if (seriesArc.length < 2) return null;

  const nodes = seriesArc.slice(-8);
  const count = nodes.length;
  const maxNoms = Math.max(1, ...nodes.map((n) => n.nominationsCount));
  const minWins = Math.min(...nodes.map((n) => n.winsCount));

  const padL = 28;
  const padR = 28;
  const plotW = 300 - padL - padR;
  const topY = 24;
  const baseY = 74;

  const points = nodes.map((node, i) => {
    const x = count === 1 ? 150 : padL + (i / (count - 1)) * plotW;
    // Scale Y primarily by nominations with a slight boost for wins so dynasty peaks read clearly
    const strength =
      node.nominationsCount * 0.72 + Math.max(0, node.winsCount - minWins * 0.2) * 0.55;
    const maxStrength = Math.max(1, maxNoms * 0.72 + Math.max(...nodes.map((n) => n.winsCount)) * 0.55);
    const ratio = Math.max(0.08, Math.min(1, strength / maxStrength));
    const y = baseY - ratio * (baseY - topY);
    return { x, y, node };
  });

  const linePath = points
    .map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`)
    .join(' ');
  const areaPath = `${linePath} L ${points[points.length - 1].x.toFixed(1)} ${baseY} L ${points[0].x.toFixed(1)} ${baseY} Z`;

  const totalWins = cumulativeTotals?.winsCount ?? nodes.reduce((s, n) => s + n.winsCount, 0);
  const totalNoms =
    cumulativeTotals?.nominationsCount ?? nodes.reduce((s, n) => s + n.nominationsCount, 0);
  const editions = cumulativeTotals?.editionsCount ?? seriesArc.length;

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h4 className="text-xs xl:text-[13px] font-medium uppercase tracking-[0.16em] text-zinc-300">
          {lang === 'zh' ? '历届艾美奖表现' : 'Multi-Edition History'}
        </h4>
        <span className="rounded-full border border-[var(--award-accent-border)] bg-[var(--award-accent-glow)] px-2.5 py-0.5 text-[11px] font-medium tabular-nums text-[var(--award-accent-bright)]">
          {lang === 'zh'
            ? `全剧累计 ${totalWins} 奖 / ${totalNoms} 提 · 共 ${editions} 届`
            : `Total ${totalWins}W / ${totalNoms}N · ${editions} editions`}
        </span>
      </div>

      {/* Minimal architectural SVG curve */}
      <div className="overflow-hidden rounded-2xl border border-white/[0.06] bg-white/[0.02] px-2 pt-3 pb-2">
        <svg viewBox="0 0 300 96" className="h-[116px] w-full">
          <defs>
            <linearGradient id="emmy-dynasty-fill" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="var(--award-accent-bright)" stopOpacity="0.24" />
              <stop offset="100%" stopColor="var(--award-accent-bright)" stopOpacity="0.01" />
            </linearGradient>
          </defs>

          {/* Subtle horizontal baseline */}
          <line x1={padL - 8} y1={baseY} x2={300 - padR + 8} y2={baseY} stroke="rgba(255,255,255,0.1)" strokeWidth="1" />

          {/* Area & crisp platinum line */}
          <path d={areaPath} fill="url(#emmy-dynasty-fill)" />
          <path
            d={linePath}
            fill="none"
            stroke="var(--award-accent-bright)"
            strokeWidth="1.6"
            strokeLinejoin="round"
            strokeLinecap="round"
          />

          {/* Nodes */}
          {points.map(({ x, y, node }) => {
            const isCurrent = node.ceremonyYear === activeYear;
            const hasWin = node.winsCount > 0;
            const topLabel =
              node.seasonNumber != null
                ? `S${node.seasonNumber}`
                : formatCeremonyOrdinal(node.ceremonyNumber);
            return (
              <g
                key={node.ceremonyYear}
                className="cursor-pointer"
                onClick={() => onJumpToYear(node.ceremonyYear)}
              >
                {isCurrent && (
                  <>
                    <line
                      x1={x}
                      y1={y}
                      x2={x}
                      y2={baseY}
                      stroke="var(--award-accent-border)"
                      strokeWidth="1"
                      strokeDasharray="2 2"
                    />
                    <circle cx={x} cy={y} r={8.5} fill="var(--award-accent-glow)" />
                  </>
                )}
                <circle
                  cx={x}
                  cy={y}
                  r={isCurrent ? 4.4 : hasWin ? 3.8 : 3}
                  fill={isCurrent || hasWin ? 'var(--award-accent-bright)' : '#0E1015'}
                  stroke="var(--award-accent-bright)"
                  strokeWidth={1.4}
                />
                <text
                  x={x}
                  y={Math.max(11, y - 9)}
                  textAnchor="middle"
                  fill={isCurrent ? 'var(--award-accent-bright)' : '#d4d4d8'}
                  fontSize="9.5"
                  fontWeight={isCurrent ? '600' : '400'}
                >
                  {topLabel}
                </text>
                <text
                  x={x}
                  y={89}
                  textAnchor="middle"
                  fill={isCurrent ? 'var(--award-accent-bright)' : '#a1a1aa'}
                  fontSize="9.5"
                >
                  {node.ceremonyYear}
                </text>
              </g>
            );
          })}
        </svg>
      </div>

      {/* Interactive edition breakdown pills */}
      <div className="flex flex-wrap gap-1.5">
        {[...seriesArc].sort((a, b) => b.ceremonyYear - a.ceremonyYear).map((node) => {
          const isCurrent = node.ceremonyYear === activeYear;
          const prefix =
            node.seasonNumber != null
              ? `S${node.seasonNumber} · ${node.ceremonyYear}`
              : `${formatCeremonyOrdinal(node.ceremonyNumber)} · ${node.ceremonyYear}`;
          return (
            <button
              key={`pill-${node.ceremonyYear}`}
              type="button"
              onClick={() => onJumpToYear(node.ceremonyYear)}
              className={`rounded-lg border px-2.5 py-1 text-left text-xs tabular-nums transition ${
                isCurrent
                  ? 'border-[var(--award-accent-border)] bg-[var(--award-accent-glow)] text-[var(--award-accent-bright)]'
                  : 'border-white/[0.06] bg-white/[0.02] text-zinc-300 hover:border-white/20'
              }`}
            >
              <span className="font-medium">{prefix}</span>
              <span className="ml-1.5 text-[11px] text-zinc-400">
                {lang === 'zh'
                  ? `${node.winsCount}奖/${node.nominationsCount}提`
                  : `${node.winsCount}W/${node.nominationsCount}N`}
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
