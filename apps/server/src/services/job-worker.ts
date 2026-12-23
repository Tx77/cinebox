import type { JobQueueStats, MediaType } from '@cinebox/shared';
import type { ConfigManager } from '../config.js';
import type { CineboxDb } from '../db/index.js';
import type { AiService } from './ai.js';
import type { TmdbService } from './tmdb.js';

export type JobType = 'ai_refine' | 'snowball_recommend';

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
    private ai: AiService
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

    const next = this.db
      .prepare(
        `SELECT id, job_type, priority, payload_json, attempts
         FROM jobs
         WHERE status = 'pending'
         ORDER BY priority ASC, id ASC
         LIMIT 1`
      )
      .get() as JobRow | undefined;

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
      }

      this.db
        .prepare(`UPDATE jobs SET status = 'done', error = NULL, updated_at = datetime('now') WHERE id = ?`)
        .run(next.id);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      const nextStatus = next.attempts + 1 >= 3 ? 'failed' : 'pending';
      this.db
        .prepare(
          `UPDATE jobs SET status = ?, error = ?, updated_at = datetime('now') WHERE id = ?`
        )
        .run(nextStatus, msg.slice(0, 300), next.id);
    } finally {
      this.processing = false;
      this.currentType = null;
    }
  }

  private async handleSnowball(sourceMediaId: number): Promise<void> {
    if (!this.configManager.get().tmdbApiKey) return;

    // Fetch up to 5 missing recommended titles (depth=1 only, no cascading snowball)
    const missing = this.db
      .prepare(
        `SELECT target_tmdb_id, target_media_type
         FROM media_relations
         WHERE source_media_id = ? AND target_media_id IS NULL
         ORDER BY rank ASC
         LIMIT 5`
      )
      .all(sourceMediaId) as { target_tmdb_id: number; target_media_type: MediaType }[];

    let added = 0;
    for (const rel of missing) {
      try {
        const newId = await this.tmdb.syncMediaDetail(
          rel.target_tmdb_id,
          rel.target_media_type,
          'similar',
          { cacheImages: false }
        );
        added++;
        if (this.configManager.get().ai.enabled) {
          this.enqueue('ai_refine', { mediaId: newId }, 20);
        }
        await new Promise((resolve) => setTimeout(resolve, 400));
      } catch {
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
