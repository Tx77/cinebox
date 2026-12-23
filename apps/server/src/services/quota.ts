import type { ProviderQuotaSnapshot } from '@cinebox/shared';
import type { ConfigManager } from '../config.js';
import type { CineboxDb } from '../db/index.js';

export type QuotaProvider = 'tmdb' | 'omdb' | 'mdblist' | 'snowball_items';

const PROVIDER_LIST: QuotaProvider[] = ['tmdb', 'omdb', 'mdblist', 'snowball_items'];

const MIN_INTERVAL_MS: Record<QuotaProvider, number> = {
  tmdb: 260,
  omdb: 550,
  mdblist: 550,
  snowball_items: 0,
};

const TMDB_INTERACTIVE_RESERVE = 30;

export class QuotaLimitError extends Error {
  constructor(
    public readonly provider: QuotaProvider,
    public readonly code: 'DAILY_LIMIT' | 'COOLDOWN',
    message: string
  ) {
    super(message);
    this.name = 'QuotaLimitError';
  }
}

interface UsageRow {
  request_count: number;
  blocked_until: string | null;
  last_error: string | null;
}

export function getTodayUtc(): string {
  return new Date().toISOString().slice(0, 10);
}

function getNextUtcMidnightIso(): string {
  const now = new Date();
  const next = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1, 0, 0, 0, 0));
  return next.toISOString();
}

const PROVIDER_LABELS: Record<QuotaProvider, string> = {
  tmdb: 'TMDB',
  omdb: 'OMDb',
  mdblist: 'MDBList',
  snowball_items: '雪球扩充',
};

/**
 * Persistent daily quota ledger, per-provider serial request pacer, and cooldown circuit breaker.
 */
export class QuotaGuard {
  private paceChain = new Map<QuotaProvider, Promise<void>>();
  private lastRequestAt = new Map<QuotaProvider, number>();

  constructor(
    private db: CineboxDb,
    private configManager: ConfigManager
  ) {}

  getLimit(provider: QuotaProvider): number {
    const limits = this.configManager.get().limits;
    switch (provider) {
      case 'tmdb':
        return limits.tmdbDailyLimit;
      case 'omdb':
        return limits.omdbDailyLimit;
      case 'mdblist':
        return limits.mdblistDailyLimit;
      case 'snowball_items':
        return limits.snowballDailyMaxItems;
    }
  }

  clearExpiredCooldowns(): void {
    const dayUtc = getTodayUtc();
    const rows = this.db
      .prepare(`SELECT provider, blocked_until FROM api_usage WHERE day_utc = ? AND blocked_until IS NOT NULL`)
      .all(dayUtc) as { provider: string; blocked_until: string }[];
    const nowMs = Date.now();
    const clearStmt = this.db.prepare(
      `UPDATE api_usage SET blocked_until = NULL, updated_at = datetime('now') WHERE provider = ? AND day_utc = ?`
    );
    for (const r of rows) {
      const ts = new Date(r.blocked_until).getTime();
      if (!Number.isFinite(ts) || ts <= nowMs) {
        clearStmt.run(r.provider, dayUtc);
      }
    }
  }

  getSnapshot(provider: QuotaProvider): ProviderQuotaSnapshot {
    const dayUtc = getTodayUtc();
    const limit = this.getLimit(provider);
    const row = this.db
      .prepare(`SELECT request_count, blocked_until, last_error FROM api_usage WHERE provider = ? AND day_utc = ?`)
      .get(provider, dayUtc) as UsageRow | undefined;

    let blockedUntil = row?.blocked_until ?? null;
    if (blockedUntil) {
      const ts = new Date(blockedUntil).getTime();
      if (!Number.isFinite(ts) || ts <= Date.now()) {
        this.db
          .prepare(`UPDATE api_usage SET blocked_until = NULL, updated_at = datetime('now') WHERE provider = ? AND day_utc = ?`)
          .run(provider, dayUtc);
        blockedUntil = null;
      }
    }

    const used = Number(row?.request_count ?? 0);
    const remaining = blockedUntil ? 0 : Math.max(0, limit - used);

    return {
      provider,
      dayUtc,
      used,
      limit,
      remaining,
      blockedUntil,
      lastError: row?.last_error ?? null,
    };
  }

  getAllSnapshots(): ProviderQuotaSnapshot[] {
    return PROVIDER_LIST.map((p) => this.getSnapshot(p));
  }

  isAvailable(provider: QuotaProvider, cost = 1): boolean {
    const snap = this.getSnapshot(provider);
    if (snap.blockedUntil) return false;
    return snap.used + cost <= snap.limit;
  }

  consume(provider: QuotaProvider, opts: { cost?: number; interactive?: boolean } = {}): void {
    const cost = Math.max(1, Math.round(opts.cost ?? 1));
    const snap = this.getSnapshot(provider);
    const label = PROVIDER_LABELS[provider];

    if (snap.blockedUntil) {
      throw new QuotaLimitError(
        provider,
        'COOLDOWN',
        `${label} 处于限流冷静期（至 ${snap.blockedUntil.slice(11, 16)} UTC）：${snap.lastError || '触发限流保护'}`
      );
    }

    const effectiveLimit =
      provider === 'tmdb' && opts.interactive ? snap.limit + TMDB_INTERACTIVE_RESERVE : snap.limit;

    if (snap.used + cost > effectiveLimit) {
      throw new QuotaLimitError(
        provider,
        'DAILY_LIMIT',
        `已达今日 ${label} 安全配额上限（${snap.used}/${snap.limit}）`
      );
    }

    this.db
      .prepare(
        `INSERT INTO api_usage (provider, day_utc, request_count, updated_at)
         VALUES (?, ?, ?, datetime('now'))
         ON CONFLICT(provider, day_utc) DO UPDATE SET
           request_count = api_usage.request_count + excluded.request_count,
           updated_at = datetime('now')`
      )
      .run(provider, snap.dayUtc, cost);
  }

  markBlocked(
    provider: QuotaProvider,
    durationMsOrEndOfDay: number | 'end_of_day',
    reason: string
  ): void {
    const dayUtc = getTodayUtc();
    const blockedUntil =
      durationMsOrEndOfDay === 'end_of_day'
        ? getNextUtcMidnightIso()
        : new Date(Date.now() + Math.max(1000, durationMsOrEndOfDay)).toISOString();

    this.db
      .prepare(
        `INSERT INTO api_usage (provider, day_utc, request_count, blocked_until, last_error, updated_at)
         VALUES (?, ?, 0, ?, ?, datetime('now'))
         ON CONFLICT(provider, day_utc) DO UPDATE SET
           blocked_until = excluded.blocked_until,
           last_error = excluded.last_error,
           updated_at = datetime('now')`
      )
      .run(provider, dayUtc, blockedUntil, reason.slice(0, 200));
  }

  /**
   * Serializes requests per provider with a polite minimum spacing to avoid burst rate limits.
   */
  async pace(provider: QuotaProvider): Promise<void> {
    const minInterval = MIN_INTERVAL_MS[provider];
    if (minInterval <= 0) return;

    const prev = this.paceChain.get(provider) ?? Promise.resolve();
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    this.paceChain.set(provider, prev.then(() => gate));

    await prev;
    try {
      const last = this.lastRequestAt.get(provider) ?? 0;
      const waitMs = minInterval - (Date.now() - last);
      if (waitMs > 0) {
        await new Promise((resolve) => setTimeout(resolve, waitMs));
      }
      this.lastRequestAt.set(provider, Date.now());
    } finally {
      release();
    }
  }
}
