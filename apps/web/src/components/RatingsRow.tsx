import { useEffect, useState } from 'react';
import { AlertTriangle, Check, Pencil, Plus, Settings2, X } from 'lucide-react';
import { formatVoteCount, type RatingsBundle } from '@cinebox/shared';

interface RatingsRowProps {
  ratings: RatingsBundle;
  compact?: boolean;
  className?: string;
}

export function RatingsRow({ ratings, compact = false, className = '' }: RatingsRowProps) {
  const entries: { label: string; value: string }[] = [];
  if (ratings.imdb != null && ratings.imdb > 0) {
    entries.push({ label: 'IMDb', value: ratings.imdb.toFixed(1) });
  }
  if (ratings.douban != null && ratings.douban > 0) {
    entries.push({ label: '豆瓣', value: ratings.douban.toFixed(1) });
  }
  if (ratings.rt != null && ratings.rt > 0 && !compact) {
    entries.push({ label: 'RT', value: `${ratings.rt}%` });
  }
  if (ratings.rtAudience != null && ratings.rtAudience > 0 && !compact) {
    entries.push({ label: '观众', value: `${ratings.rtAudience}%` });
  }
  if (ratings.mc != null && ratings.mc > 0 && !compact) {
    entries.push({ label: 'MC', value: `${ratings.mc}` });
  }
  if (ratings.letterboxd != null && ratings.letterboxd > 0 && !compact) {
    entries.push({ label: 'LB', value: ratings.letterboxd.toFixed(1) });
  }
  if (entries.length === 0 && ratings.tmdb != null && ratings.tmdb > 0) {
    entries.push({ label: 'TMDB', value: ratings.tmdb.toFixed(1) });
  }

  if (entries.length === 0) return null;

  return (
    <div className={`flex flex-wrap items-center gap-x-3 gap-y-1 tabular-nums ${className}`}>
      {entries.map((entry, idx) => (
        <span key={entry.label} className="inline-flex items-center gap-1.5 text-zinc-200">
          {idx > 0 && <span className="text-zinc-600">·</span>}
          <span className="text-zinc-400">{entry.label}</span>
          <span className="font-medium text-white">{entry.value}</span>
        </span>
      ))}
    </div>
  );
}

interface DetailRatingsPanelProps {
  ratings: RatingsBundle;
  voteCount: number;
  doubanId: string | null;
  urls: {
    imdb: string;
    douban: string;
    tmdb: string;
    letterboxd: string;
  };
  lang: 'zh' | 'en';
  readOnly: boolean;
  hasMultiSourceKey: boolean;
  savingDouban?: boolean;
  onSaveDouban?: (payload: { doubanRating: number | null; doubanId?: string | null }) => Promise<void> | void;
  onOpenSettings?: () => void;
  actionsSlot?: React.ReactNode;
}

export function DetailRatingsPanel({
  ratings,
  voteCount,
  doubanId,
  urls,
  lang,
  readOnly,
  hasMultiSourceKey,
  savingDouban = false,
  onSaveDouban,
  onOpenSettings,
  actionsSlot,
}: DetailRatingsPanelProps) {
  const [editingDouban, setEditingDouban] = useState(false);
  const [ratingInput, setRatingInput] = useState(ratings.douban != null ? String(ratings.douban) : '');
  const [idInput, setIdInput] = useState(doubanId ?? '');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!editingDouban) {
      setRatingInput(ratings.douban != null ? String(ratings.douban) : '');
      setIdInput(doubanId ?? '');
      setErrorMsg(null);
    }
  }, [ratings.douban, doubanId, editingDouban]);

  const hasImdb = ratings.imdb != null && ratings.imdb > 0;
  const hasDouban = ratings.douban != null && ratings.douban > 0;
  const hasRt = ratings.rt != null && ratings.rt > 0;
  const hasRtAudience = ratings.rtAudience != null && ratings.rtAudience > 0;
  const hasMc = ratings.mc != null && ratings.mc > 0;
  const hasLb = ratings.letterboxd != null && ratings.letterboxd > 0;
  const hasTmdb = ratings.tmdb != null && ratings.tmdb > 0;

  const imdbVotesLabel = formatVoteCount(ratings.imdbVotes, lang);
  const tmdbVotesLabel = formatVoteCount(voteCount, lang);

  const showSmallSampleWarning =
    (voteCount > 0 && voteCount < 200 && !hasImdb && !hasDouban) ||
    (ratings.imdbVotes != null && ratings.imdbVotes > 0 && ratings.imdbVotes < 500 && voteCount < 200);

  const showConnectHint =
    !readOnly && !hasMultiSourceKey && !hasImdb && !hasRt && !hasMc && !hasLb;

  const handleSubmitDouban = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!onSaveDouban) return;
    const raw = ratingInput.trim();
    if (!raw) {
      setErrorMsg(lang === 'zh' ? '请输入 1.0–10.0 的评分，或点击清除' : 'Enter 1.0–10.0 or click Clear');
      return;
    }
    const num = Number(raw);
    if (!Number.isFinite(num) || num < 1 || num > 10) {
      setErrorMsg(lang === 'zh' ? '评分须在 1.0–10.0 之间' : 'Score must be between 1.0 and 10.0');
      return;
    }
    setErrorMsg(null);
    try {
      await onSaveDouban({
        doubanRating: Number(num.toFixed(1)),
        doubanId: idInput.trim() ? idInput.trim() : null,
      });
      setEditingDouban(false);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : lang === 'zh' ? '保存失败' : 'Save failed');
    }
  };

  const handleClearDouban = async () => {
    if (!onSaveDouban) return;
    setErrorMsg(null);
    try {
      await onSaveDouban({ doubanRating: null });
      setEditingDouban(false);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : lang === 'zh' ? '清除失败' : 'Clear failed');
    }
  };

  const chipClass =
    'inline-flex items-baseline gap-1.5 rounded-xl bg-white/[0.06] px-2.5 py-1.5 text-xs ring-1 ring-white/[0.09] transition hover:bg-white/[0.12] hover:ring-white/[0.18] tabular-nums';

  return (
    <div className="space-y-2.5">
      <div className="flex flex-wrap items-center gap-2">
        {hasImdb && (
          <a href={urls.imdb} target="_blank" rel="noreferrer" className={chipClass}>
            <span className="text-[11px] font-medium text-zinc-400">IMDb</span>
            <span className="text-sm font-semibold text-white">{ratings.imdb!.toFixed(1)}</span>
            {imdbVotesLabel && (
              <span className="text-[10px] text-zinc-500">
                {imdbVotesLabel}{lang === 'zh' ? '人' : ''}
              </span>
            )}
          </a>
        )}

        {hasDouban ? (
          <div className="inline-flex items-center gap-1 rounded-xl bg-white/[0.06] pl-2.5 pr-1.5 py-1 text-xs ring-1 ring-white/[0.09] tabular-nums">
            <a
              href={urls.douban}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-baseline gap-1.5 py-0.5 hover:opacity-90"
            >
              <span className="text-[11px] font-medium text-zinc-400">
                {lang === 'zh' ? '豆瓣' : 'Douban'}
              </span>
              <span className="text-sm font-semibold text-white">{ratings.douban!.toFixed(1)}</span>
            </a>
            {!readOnly && onSaveDouban && (
              <button
                type="button"
                aria-label={lang === 'zh' ? '编辑豆瓣评分' : 'Edit Douban rating'}
                onClick={() => setEditingDouban((v) => !v)}
                className="ml-0.5 flex h-5 w-5 items-center justify-center rounded-md text-zinc-400 transition hover:bg-white/10 hover:text-white"
              >
                <Pencil className="h-3 w-3" />
              </button>
            )}
          </div>
        ) : !readOnly && onSaveDouban ? (
          <button
            type="button"
            onClick={() => setEditingDouban((v) => !v)}
            className="inline-flex items-center gap-1 rounded-xl bg-white/[0.04] px-2.5 py-1.5 text-[11px] text-zinc-300 ring-1 ring-white/[0.08] transition hover:bg-white/[0.11] hover:text-white"
          >
            <Plus className="h-3 w-3" />
            {lang === 'zh' ? '补录豆瓣' : 'Add Douban'}
          </button>
        ) : null}

        {(hasRt || hasRtAudience) && (
          <span className={chipClass}>
            <span className="text-[11px] font-medium text-zinc-400">
              {lang === 'zh' ? '烂番茄' : 'RT'}
            </span>
            {hasRt && (
              <span className="inline-flex items-baseline gap-0.5">
                <span className="text-[10px] text-zinc-500">{lang === 'zh' ? '影评' : 'Critics'}</span>
                <span className="text-sm font-semibold text-white">{ratings.rt}%</span>
              </span>
            )}
            {hasRt && hasRtAudience && <span className="text-zinc-600">·</span>}
            {hasRtAudience && (
              <span className="inline-flex items-baseline gap-0.5">
                <span className="text-[10px] text-zinc-500">{lang === 'zh' ? '观众' : 'Aud.'}</span>
                <span className="text-sm font-semibold text-white">{ratings.rtAudience}%</span>
              </span>
            )}
          </span>
        )}

        {hasMc && (
          <span className={chipClass}>
            <span className="text-[11px] font-medium text-zinc-400">MC</span>
            <span className="text-sm font-semibold text-white">{ratings.mc}</span>
            <span className="text-[10px] text-zinc-500">/100</span>
          </span>
        )}

        {hasLb && (
          <a href={urls.letterboxd} target="_blank" rel="noreferrer" className={chipClass}>
            <span className="text-[11px] font-medium text-zinc-400">Letterboxd</span>
            <span className="text-sm font-semibold text-white">{ratings.letterboxd!.toFixed(1)}</span>
            <span className="text-[10px] text-zinc-500">/5</span>
          </a>
        )}

        {hasTmdb && (
          <a href={urls.tmdb} target="_blank" rel="noreferrer" className={chipClass}>
            <span className="text-[11px] font-medium text-zinc-400">TMDB</span>
            <span className="text-sm font-semibold text-white">{ratings.tmdb!.toFixed(1)}</span>
            {tmdbVotesLabel && (
              <span className="text-[10px] text-zinc-500">
                {tmdbVotesLabel}{lang === 'zh' ? '人' : ''}
              </span>
            )}
          </a>
        )}

        {showConnectHint && onOpenSettings && (
          <button
            type="button"
            onClick={onOpenSettings}
            className="inline-flex items-center gap-1 rounded-xl bg-white/[0.04] px-2.5 py-1.5 text-[11px] text-zinc-300 ring-1 ring-white/[0.08] transition hover:bg-white/[0.11] hover:text-white"
          >
            <Settings2 className="h-3 w-3" />
            {lang === 'zh' ? '接入多源评分' : 'Connect Ratings'}
          </button>
        )}

        {actionsSlot}
      </div>

      {showSmallSampleWarning && (
        <div className="inline-flex items-center gap-1.5 rounded-full bg-amber-500/10 px-2.5 py-1 text-[11px] text-amber-200/90 ring-1 ring-amber-400/20 tabular-nums">
          <AlertTriangle className="h-3 w-3 shrink-0" />
          <span>
            {lang === 'zh'
              ? `仅 ${voteCount} 人评分 · 样本偏少，建议结合外部口碑判断`
              : `${voteCount} votes · Small sample size`}
          </span>
        </div>
      )}

      {editingDouban && !readOnly && onSaveDouban && (
        <form
          onSubmit={handleSubmitDouban}
          className="glass-panel flex max-w-lg flex-wrap items-center gap-2 rounded-2xl border border-white/12 p-3 text-xs shadow-xl"
        >
          <input
            type="number"
            min="1"
            max="10"
            step="0.1"
            value={ratingInput}
            onChange={(e) => setRatingInput(e.target.value)}
            placeholder={lang === 'zh' ? '评分 1.0–10.0' : 'Score 1.0–10.0'}
            className="w-28 rounded-xl border border-white/12 bg-black/40 px-2.5 py-1.5 text-xs text-white placeholder-zinc-500 outline-none focus:border-white/35 tabular-nums"
          />
          <input
            type="text"
            value={idInput}
            onChange={(e) => setIdInput(e.target.value)}
            placeholder={lang === 'zh' ? '可选：豆瓣链接或数字 ID' : 'Optional: Douban URL or ID'}
            className="min-w-[170px] flex-1 rounded-xl border border-white/12 bg-black/40 px-2.5 py-1.5 text-xs text-white placeholder-zinc-500 outline-none focus:border-white/35"
          />
          <div className="flex items-center gap-1.5">
            <button
              type="submit"
              disabled={savingDouban}
              className="inline-flex items-center gap-1 rounded-full bg-white px-3 py-1.5 text-[11px] font-semibold text-black transition hover:bg-zinc-200 disabled:opacity-50"
            >
              <Check className="h-3 w-3" />
              {lang === 'zh' ? '保存' : 'Save'}
            </button>
            {hasDouban && (
              <button
                type="button"
                disabled={savingDouban}
                onClick={() => void handleClearDouban()}
                className="rounded-full bg-white/[0.06] px-2.5 py-1.5 text-[11px] text-zinc-300 ring-1 ring-white/10 transition hover:bg-white/[0.12] hover:text-white disabled:opacity-50"
              >
                {lang === 'zh' ? '清除' : 'Clear'}
              </button>
            )}
            <button
              type="button"
              onClick={() => setEditingDouban(false)}
              aria-label={lang === 'zh' ? '取消' : 'Cancel'}
              className="flex h-7 w-7 items-center justify-center rounded-full text-zinc-400 transition hover:bg-white/10 hover:text-white"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
          {errorMsg && <p className="w-full text-[11px] text-amber-300">{errorMsg}</p>}
        </form>
      )}
    </div>
  );
}
