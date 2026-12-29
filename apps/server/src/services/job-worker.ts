import { parseAwardBody, type AwardBody, type JobQueueStats, type MediaType } from '@cinebox/shared';
import type { ConfigManager } from '../config.js';
import type { CineboxDb } from '../db/index.js';
import type { AiService } from './ai.js';
import type { TmdbService } from './tmdb.js';
import type { RatingsService } from './ratings.js';
import { QuotaLimitError, type QuotaGuard } from './quota.js';

export type JobType =
  | 'ai_refine'
  | 'snowball_recommend'
  | 'ratings_fetch'
  | 'awards_media_sync'
  | 'awards_ai_curate';

const AWARDS_TMDB_QUOTA_RESERVE = 80;

interface JobRow {
  id: number;
  job_type: JobType;
  priority: number;
  payload_json: string;
  attempts: number;
}

/**
 * Single-concurrency persistent priority queue backed by SQLite `jobs` table.
 * Prevents overwhelming local Ollama VRAM or triggering TMDB burst rate limits.
 */
export class JobWorker {
  private timer: NodeJS.Timeout | null = null;
  private processing = false;
  private currentType: string | null = null;

  constructor(
    private db: CineboxDb,
    private configManager: ConfigManager,
    private tmdb: TmdbService,
    private ai: AiService,
    private ratings: RatingsService,
    private quota: QuotaGuard
  ) {
    // Recover any jobs interrupted during a previous shutdown
    this.db
      .prepare(
        `UPDATE jobs SET status = 'pending', updated_at = datetime('now') WHERE status = 'running'`
      )
      .run();
  }

  start(intervalMs = 2000): void {
    if (this.timer) return;
    this.timer = setInterval(() => {
      void this.tick();
    }, intervalMs);
  }

  stop(): void {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  enqueue(jobType: JobType, payload: Record<string, unknown>, priority = 10): boolean {
    const payloadJson = JSON.stringify(payload);
    // Deduplicate against pending or running jobs with the exact same type + payload
    const existing = this.db
      .prepare(
        `SELECT id FROM jobs WHERE job_type = ? AND payload_json = ? AND status IN ('pending', 'running') LIMIT 1`
      )
      .get(jobType, payloadJson);
    if (existing) return false;

    this.db
      .prepare(
        `INSERT INTO jobs (job_type, priority, payload_json, status) VALUES (?, ?, ?, 'pending')`
      )
      .run(jobType, priority, payloadJson);

    // Kick off soon without blocking caller
    queueMicrotask(() => {
      void this.tick();
    });
    return true;
  }

  enqueueRefineBatch(limit = 30, includeRefined = false): number {
    const sql = includeRefined
      ? `SELECT id FROM media_items ORDER BY popularity DESC LIMIT ?`
      : `SELECT id FROM media_items
         WHERE refined_at IS NULL
           AND (LENGTH(COALESCE(overview_zh, '')) >= 15 OR LENGTH(COALESCE(overview_original, '')) >= 15)
         ORDER BY popularity DESC
         LIMIT ?`;
    const rows = this.db.prepare(sql).all(limit) as { id: number }[];
    let added = 0;
    for (const r of rows) {
      if (this.enqueue('ai_refine', { mediaId: r.id }, 20)) added++;
    }
    return added;
  }

  enqueueRatingsBatch(limit = 30, includeUpdated = false): number {
    const safeLimit = Math.max(1, Math.min(200, Math.round(limit)));
    const sql = includeUpdated
      ? `SELECT id FROM media_items
         WHERE NOT (tmdb_id BETWEEN 910001 AND 910099)
         ORDER BY effective_rating DESC, vote_count DESC, popularity DESC LIMIT ?`
      : `SELECT id FROM media_items
         WHERE NOT (tmdb_id BETWEEN 910001 AND 910099)
           AND (ratings_updated_at IS NULL OR rating_imdb IS NULL)
         ORDER BY effective_rating DESC, vote_count DESC, popularity DESC LIMIT ?`;
    const rows = this.db.prepare(sql).all(safeLimit) as { id: number }[];
    let added = 0;
    for (const r of rows) {
      if (this.enqueue('ratings_fetch', { mediaId: r.id }, 30)) added++;
    }
    return added;
  }

  enqueueAwardsCurateBatch(
    limit = 20,
    includeExisting = false,
    awardBody: AwardBody = 'oscars'
  ): number {
    if (!this.ai.isConfigured()) return 0;
    const safeLimit = Math.max(1, Math.min(100, Math.round(limit)));
    let added = 0;

    // 1. Ceremony editorial taglines first
    const cerSql = includeExisting
      ? `SELECT ceremony_year FROM award_ceremonies WHERE award_body = ? ORDER BY ceremony_year DESC LIMIT ?`
      : `SELECT ceremony_year FROM award_ceremonies WHERE award_body = ? AND (editorial_tagline IS NULL OR TRIM(editorial_tagline) = '') ORDER BY ceremony_year DESC LIMIT ?`;
    const cerRows = this.db.prepare(cerSql).all(awardBody, safeLimit) as { ceremony_year: number }[];
    for (const r of cerRows) {
      if (this.enqueue('awards_ai_curate', { awardBody, ceremonyYear: r.ceremony_year, force: includeExisting }, 25)) {
        added++;
      }
    }

    // 2. Winners' citations
    const filmSql = includeExisting
      ? `SELECT DISTINCT ma.ceremony_year, ma.tmdb_id, ma.media_type
         FROM media_awards ma
         WHERE ma.award_body = ? AND ma.is_winner = 1 AND ma.tmdb_id IS NOT NULL
         ORDER BY ma.ceremony_year DESC LIMIT ?`
      : `SELECT DISTINCT ma.ceremony_year, ma.tmdb_id, ma.media_type
         FROM media_awards ma
         LEFT JOIN award_film_notes n
           ON n.award_body = ma.award_body AND n.ceremony_year = ma.ceremony_year AND n.tmdb_id = ma.tmdb_id AND n.media_type = ma.media_type
         WHERE ma.award_body = ? AND ma.is_winner = 1 AND ma.tmdb_id IS NOT NULL
           AND (n.citation_zh IS NULL OR TRIM(n.citation_zh) = '')
         ORDER BY ma.ceremony_year DESC LIMIT ?`;
    const filmRows = this.db.prepare(filmSql).all(awardBody, safeLimit) as {
      ceremony_year: number;
      tmdb_id: number;
      media_type: MediaType;
    }[];
    for (const f of filmRows) {
      if (
        this.enqueue(
          'awards_ai_curate',
          {
            awardBody,
            ceremonyYear: f.ceremony_year,
            tmdbId: f.tmdb_id,
            mediaType: f.media_type,
            force: includeExisting,
          },
          26
        )
      ) {
        added++;
      }
    }

    return added;
  }

  getStats(): JobQueueStats {
    const rows = this.db
      .prepare(`SELECT status, COUNT(*) AS cnt FROM jobs GROUP BY status`)
      .all() as { status: string; cnt: number }[];
    const map = new Map(rows.map((r) => [r.status, Number(r.cnt || 0)]));
    return {
      pending: map.get('pending') ?? 0,
      running: map.get('running') ?? 0,
      done: map.get('done') ?? 0,
      failed: map.get('failed') ?? 0,
      currentType: this.currentType,
    };
  }

  async tick(): Promise<void> {
    if (this.processing) return;

    const blockedTypes: JobType[] = [];
    if (!this.quota.isAvailable('tmdb', 2) || !this.quota.isAvailable('snowball_items', 1)) {
      blockedTypes.push('snowball_recommend');
    }
    if (this.ratings.getCandidateProviders().length === 0) {
      blockedTypes.push('ratings_fetch');
    }
    // Protect TMDB reserve quota (>= 80 remaining) for awards_media_sync; does NOT deduct snowball_items
    if (!this.configManager.get().tmdbApiKey || this.quota.getSnapshot('tmdb').remaining < AWARDS_TMDB_QUOTA_RESERVE) {
      blockedTypes.push('awards_media_sync');
    }
    if (!this.ai.isConfigured()) {
      blockedTypes.push('awards_ai_curate');
    }

    let next: JobRow | undefined;
    if (blockedTypes.length === 0) {
      next = this.db
        .prepare(
          `SELECT id, job_type, priority, payload_json, attempts
           FROM jobs
           WHERE status = 'pending'
           ORDER BY priority ASC, id ASC
           LIMIT 1`
        )
        .get() as JobRow | undefined;
    } else {
      const ph = blockedTypes.map(() => '?').join(',');
      next = this.db
        .prepare(
          `SELECT id, job_type, priority, payload_json, attempts
           FROM jobs
           WHERE status = 'pending' AND job_type NOT IN (${ph})
           ORDER BY priority ASC, id ASC
           LIMIT 1`
        )
        .get(...blockedTypes) as JobRow | undefined;
    }

    if (!next) return;

    this.processing = true;
    this.currentType = next.job_type;
    this.db
      .prepare(
        `UPDATE jobs SET status = 'running', attempts = attempts + 1, updated_at = datetime('now') WHERE id = ?`
      )
      .run(next.id);

    try {
      const payload = JSON.parse(next.payload_json) as Record<string, any>;
      if (next.job_type === 'ai_refine') {
        await this.ai.refineMediaItem(Number(payload.mediaId), {
          force: Boolean(payload.force),
        });
      } else if (next.job_type === 'snowball_recommend') {
        await this.handleSnowball(Number(payload.mediaId));
      } else if (next.job_type === 'ratings_fetch') {
        await this.ratings.fetchRatingsForMedia(Number(payload.mediaId), {
          force: Boolean(payload.force),
        });
      } else if (next.job_type === 'awards_media_sync') {
        const tmdbId = Number(payload.tmdbId);
        const mediaType: MediaType = payload.mediaType === 'tv' ? 'tv' : 'movie';
        const sourceTag = parseAwardBody(payload.awardBody);
        if (Number.isFinite(tmdbId) && this.quota.getSnapshot('tmdb').remaining >= AWARDS_TMDB_QUOTA_RESERVE) {
          const newId = await this.tmdb.syncMediaDetail(tmdbId, mediaType, sourceTag, { cacheImages: false });
          if (this.configManager.get().ai.enabled) {
            this.enqueue('ai_refine', { mediaId: newId }, 20);
          }
          if (this.configManager.get().ratings.enabled && this.ratings.hasAnyConfiguredKey()) {
            this.enqueue('ratings_fetch', { mediaId: newId }, 30);
          }
        }
      } else if (next.job_type === 'awards_ai_curate') {
        await this.ai.curateAwardEntry({
          awardBody: parseAwardBody(payload.awardBody),
          ceremonyYear: Number(payload.ceremonyYear),
          tmdbId: payload.tmdbId ? Number(payload.tmdbId) : undefined,
          mediaType: payload.mediaType === 'tv' ? 'tv' : payload.mediaType === 'movie' ? 'movie' : undefined,
          force: Boolean(payload.force),
        });
      }

      this.db
        .prepare(`UPDATE jobs SET status = 'done', error = NULL, updated_at = datetime('now') WHERE id = ?`)
        .run(next.id);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (err instanceof QuotaLimitError) {
        // Keep job pending without burning an attempt so it resumes automatically after reset/cooldown
        this.db
          .prepare(
            `UPDATE jobs SET status = 'pending', attempts = MAX(0, attempts - 1), error = ?, updated_at = datetime('now') WHERE id = ?`
          )
          .run(msg.slice(0, 300), next.id);
      } else {
        const nextStatus = next.attempts + 1 >= 3 ? 'failed' : 'pending';
        this.db
          .prepare(
            `UPDATE jobs SET status = ?, error = ?, updated_at = datetime('now') WHERE id = ?`
          )
          .run(nextStatus, msg.slice(0, 300), next.id);
      }
    } finally {
      this.processing = false;
      this.currentType = null;
    }
  }

  private async handleSnowball(sourceMediaId: number): Promise<void> {
    const cfg = this.configManager.get();
    if (!cfg.tmdbApiKey) return;

    const snowballRemaining = this.quota.getSnapshot('snowball_items').remaining;
    if (snowballRemaining <= 0) return;

    const fetchCap = Math.min(3, snowballRemaining);

    // Fetch up to 3 missing recommended titles per trigger, bounded by daily snowball quota (depth=1 only)
    const missing = this.db
      .prepare(
        `SELECT target_tmdb_id, target_media_type
         FROM media_relations
         WHERE source_media_id = ? AND target_media_id IS NULL
         ORDER BY rank ASC
         LIMIT ?`
      )
      .all(sourceMediaId, fetchCap) as { target_tmdb_id: number; target_media_type: MediaType }[];

    let added = 0;
    for (const rel of missing) {
      if (!this.quota.isAvailable('tmdb', 2)) break;
      try {
        this.quota.consume('snowball_items');
        const newId = await this.tmdb.syncMediaDetail(
          rel.target_tmdb_id,
          rel.target_media_type,
          'similar',
          { cacheImages: false }
        );
        added++;
        if (cfg.ai.enabled) {
          this.enqueue('ai_refine', { mediaId: newId }, 20);
        }
        if (cfg.ratings.enabled && this.ratings.hasAnyConfiguredKey()) {
          this.enqueue('ratings_fetch', { mediaId: newId }, 30);
        }
      } catch (err) {
        if (err instanceof QuotaLimitError) break;
        // continue on individual title error
      }
    }

    if (added > 0) {
      this.db
        .prepare(
          `INSERT INTO sync_logs (action, status, message, items_added) VALUES ('snowball', 'ok', ?, ?)`
        )
        .run(`根据标记自动延展 ${added} 部相似推荐`, added);
    }
  }
}
