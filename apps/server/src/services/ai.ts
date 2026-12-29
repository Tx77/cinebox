import { z } from 'zod';
import {
  getAwardBodyMeta,
  getDefaultMediaTypeForAward,
  type AwardBody,
  type MediaType,
} from '@cinebox/shared';
import type { ConfigManager } from '../config.js';
import { withTransaction, type CineboxDb } from '../db/index.js';

const refineOutputSchema = z.object({
  tagline_zh: z.string().trim().min(2).max(60),
  overview_zh_refined: z.string().trim().min(12).max(320),
  vibe_tags: z.array(z.string().trim().min(1).max(12)).min(1).max(5),
});

export interface AiRefineResult {
  skipped: boolean;
  reason?: string;
  taglineZh?: string;
  overviewZhRefined?: string;
  vibeTags?: string[];
  model?: string;
}

function normalizeChatUrl(baseUrl: string): string {
  const clean = baseUrl.trim().replace(/\/+$/, '');
  if (clean.endsWith('/chat/completions')) return clean;
  return `${clean}/chat/completions`;
}

function extractJsonObject(raw: string): unknown {
  const trimmed = raw.trim();
  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenced ? fenced[1].trim() : trimmed;
  const start = candidate.indexOf('{');
  const end = candidate.lastIndexOf('}');
  const slice = start >= 0 && end > start ? candidate.slice(start, end + 1) : candidate;
  return JSON.parse(slice);
}

/**
 * OpenAI-compatible AI copy refinement service.
 * Connects directly (no overseas proxy) to DeepSeek API, local Ollama `/v1`, or any compatible endpoint.
 */
export class AiService {
  constructor(
    private db: CineboxDb,
    private configManager: ConfigManager
  ) {}

  async testConnection(override?: {
    baseUrl?: string;
    apiKey?: string;
    model?: string;
  }): Promise<{ ok: boolean; message: string }> {
    const cfg = this.configManager.get().ai;
    const baseUrl = (override?.baseUrl ?? cfg.baseUrl).trim();
    const apiKey = (override?.apiKey !== undefined ? override.apiKey : cfg.apiKey).trim();
    const model = (override?.model ?? cfg.model).trim();

    if (!baseUrl || !model) {
      return { ok: false, message: '请填写 Base URL 与模型名称' };
    }

    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (apiKey) headers.Authorization = `Bearer ${apiKey}`;

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 15000);
    try {
      const res = await fetch(normalizeChatUrl(baseUrl), {
        method: 'POST',
        headers,
        signal: controller.signal,
        body: JSON.stringify({
          model,
          messages: [{ role: 'user', content: 'Reply with OK' }],
          max_tokens: 12,
          temperature: 0,
        }),
      });
      if (!res.ok) {
        const text = await res.text().catch(() => '');
        return { ok: false, message: `HTTP ${res.status}: ${text.slice(0, 140)}` };
      }
      return { ok: true, message: `AI 连通正常（${model}）` };
    } catch (err) {
      return { ok: false, message: err instanceof Error ? err.message : String(err) };
    } finally {
      clearTimeout(timer);
    }
  }

  async refineMediaItem(mediaId: number, opts: { force?: boolean } = {}): Promise<AiRefineResult> {
    const cfg = this.configManager.get().ai;
    if (!opts.force && !cfg.enabled) {
      return { skipped: true, reason: 'AI 精修未启用' };
    }
    if (!cfg.baseUrl || !cfg.model) {
      return { skipped: true, reason: '未配置 AI Base URL 或模型名' };
    }

    const row = this.db
      .prepare(
        `SELECT id, media_type, title_zh, title_original, release_year, overview_zh, overview_original
         FROM media_items WHERE id = ?`
      )
      .get(mediaId) as
      | {
          id: number;
          media_type: 'movie' | 'tv';
          title_zh: string | null;
          title_original: string;
          release_year: number | null;
          overview_zh: string | null;
          overview_original: string | null;
        }
      | undefined;

    if (!row) {
      return { skipped: true, reason: '作品不存在' };
    }

    // Guardrail against hallucinations when source synopsis is empty or too short
    const sourceText = [row.overview_zh?.trim(), row.overview_original?.trim()]
      .filter((s): s is string => Boolean(s))
      .sort((a, b) => b.length - a.length)[0] ?? '';

    if (sourceText.length < 15) {
      return { skipped: true, reason: '原始简介过短（<15字），跳过防幻觉' };
    }

    const systemPrompt = [
      '你是一名克制、专业的影迷策展编辑，请把影视简介精修为高质感中文文案。',
      '必须严格返回合法 JSON 对象，不要附加任何解释或 Markdown。字段如下：',
      '{"tagline_zh":"一句话钩子(12-26字，抓人但不剧透)","overview_zh_refined":"自然流畅的中文梗概(60-130字，严格停在第一幕设定，绝不剧透)","vibe_tags":["2-5字氛围标签，3到4个"]}',
    ].join('\n');

    const userPrompt = [
      `类型：${row.media_type === 'tv' ? '剧集' : '电影'}`,
      `片名：${row.title_zh || row.title_original}（${row.title_original}，${row.release_year ?? '未知年份'}）`,
      row.overview_zh ? `中文原简介：${row.overview_zh}` : '',
      row.overview_original ? `英文原简介：${row.overview_original}` : '',
    ]
      .filter(Boolean)
      .join('\n');

    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (cfg.apiKey) headers.Authorization = `Bearer ${cfg.apiKey}`;

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 45000);

    try {
      const res = await fetch(normalizeChatUrl(cfg.baseUrl), {
        method: 'POST',
        headers,
        signal: controller.signal,
        body: JSON.stringify({
          model: cfg.model,
          messages: [
            { role: 'system', content: systemPrompt },
            { role: 'user', content: userPrompt },
          ],
          temperature: 0.4,
          response_format: { type: 'json_object' },
        }),
      });

      if (!res.ok) {
        const text = await res.text().catch(() => '');
        throw new Error(`AI HTTP ${res.status}: ${text.slice(0, 180)}`);
      }

      const body = (await res.json()) as {
        choices?: { message?: { content?: string } }[];
      };
      const content = body.choices?.[0]?.message?.content;
      if (!content) throw new Error('AI 返回内容为空');

      const parsed = refineOutputSchema.parse(extractJsonObject(content));
      const tags = parsed.vibe_tags.slice(0, 4);

      withTransaction(this.db, () => {
        this.db
          .prepare(
            `UPDATE media_items
             SET tagline_zh = ?,
                 overview_zh_refined = ?,
                 vibe_tags_json = ?,
                 llm_model = ?,
                 refined_at = datetime('now'),
                 updated_at = datetime('now')
             WHERE id = ?`
          )
          .run(parsed.tagline_zh, parsed.overview_zh_refined, JSON.stringify(tags), cfg.model, mediaId);

        this.db.prepare(`DELETE FROM media_vibe_tags WHERE media_id = ?`).run(mediaId);
        const insertTag = this.db.prepare(
          `INSERT OR IGNORE INTO media_vibe_tags (media_id, tag) VALUES (?, ?)`
        );
        for (const t of tags) insertTag.run(mediaId, t);
      });

      return {
        skipped: false,
        taglineZh: parsed.tagline_zh,
        overviewZhRefined: parsed.overview_zh_refined,
        vibeTags: tags,
        model: cfg.model,
      };
    } finally {
      clearTimeout(timer);
    }
  }

  /**
   * Check whether AI is configured and usable for batch editorial curation.
   */
  isConfigured(): boolean {
    const cfg = this.configManager.get().ai;
    if (!cfg.baseUrl?.trim() || !cfg.model?.trim()) return false;
    if (cfg.preset === 'ollama') return true;
    return Boolean(cfg.apiKey?.trim());
  }

  /**
   * Generate a concise Chinese editorial tagline for an award ceremony and/or
   * a dignified citation note for an award-winning title. Stored in award_ceremonies / award_film_notes.
   */
  async curateAwardEntry(opts: {
    awardBody: AwardBody;
    ceremonyYear: number;
    tmdbId?: number;
    mediaType?: MediaType;
    force?: boolean;
  }): Promise<{ skipped: boolean; reason?: string; text?: string; model?: string }> {
    const cfg = this.configManager.get().ai;
    if (!this.isConfigured()) {
      return { skipped: true, reason: 'AI 未配置（缺少 Base URL / 模型或 API Key）' };
    }
    if (!opts.force && !cfg.enabled) {
      return { skipped: true, reason: 'AI 精修开关未启用' };
    }

    const awardMeta = getAwardBodyMeta(opts.awardBody);
    const awardLabel = awardMeta.nameZh;
    const mediaType: MediaType = opts.mediaType ?? getDefaultMediaTypeForAward(opts.awardBody) ?? 'movie';
    const mediaNoun = mediaType === 'tv' ? '剧集' : '影片';

    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (cfg.apiKey) headers.Authorization = `Bearer ${cfg.apiKey}`;

    if (opts.tmdbId) {
      const existing = this.db
        .prepare(
          `SELECT citation_zh FROM award_film_notes
           WHERE award_body = ? AND ceremony_year = ? AND tmdb_id = ? AND media_type = ?`
        )
        .get(opts.awardBody, opts.ceremonyYear, opts.tmdbId, mediaType) as { citation_zh: string | null } | undefined;
      if (existing?.citation_zh && !opts.force) {
        return { skipped: true, reason: '已存在授奖词缓存' };
      }

      const rows = this.db
        .prepare(
          `SELECT ma.ceremony_number, ma.film_title_zh, ma.film_title_en, ma.category_name_zh, ma.is_winner,
                  m.title_zh, m.title_original, m.overview_zh, m.overview_original
           FROM media_awards ma
           LEFT JOIN media_items m ON m.tmdb_id = ma.tmdb_id AND m.media_type = ma.media_type
           WHERE ma.award_body = ? AND ma.ceremony_year = ? AND ma.tmdb_id = ? AND ma.media_type = ?`
        )
        .all(opts.awardBody, opts.ceremonyYear, opts.tmdbId, mediaType) as any[];
      if (rows.length === 0) return { skipped: true, reason: '未找到获奖记录' };

      const wins = rows.filter((r) => r.is_winner === 1).map((r) => r.category_name_zh);
      const first = rows[0];
      const title = first.title_zh || first.film_title_zh || first.title_original || first.film_title_en;
      const synopsis = (first.overview_zh || first.overview_original || '').slice(0, 260);

      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 45000);
      try {
        const res = await fetch(normalizeChatUrl(cfg.baseUrl), {
          method: 'POST',
          headers,
          signal: controller.signal,
          body: JSON.stringify({
            model: cfg.model,
            temperature: 0.4,
            response_format: { type: 'json_object' },
            messages: [
              {
                role: 'system',
                content:
                  `你是一名影视典藏馆策展编辑，请为${awardLabel}获奖${mediaNoun}撰写克制、典雅的中文授奖词（45-95字，零剧透、禁夸张感叹号、禁虚构参数）。严格返回 JSON：{"citation_zh":"..."}`,
              },
              {
                role: 'user',
                content: [
                  `第 ${first.ceremony_number} 届${awardLabel}（${opts.ceremonyYear}）`,
                  `${mediaNoun}名：《${title}》`,
                  wins.length > 0 ? `获奖：${wins.join('、')}` : `共 ${rows.length} 项提名`,
                  synopsis ? `参考简介：${synopsis}` : '',
                ]
                  .filter(Boolean)
                  .join('\n'),
              },
            ],
          }),
        });
        if (!res.ok) throw new Error(`AI HTTP ${res.status}`);
        const body = (await res.json()) as { choices?: { message?: { content?: string } }[] };
        const raw = body.choices?.[0]?.message?.content;
        if (!raw) throw new Error('AI 返回内容为空');
        const parsed = z.object({ citation_zh: z.string().trim().min(12).max(200) }).parse(extractJsonObject(raw));
        this.db
          .prepare(
            `INSERT INTO award_film_notes (award_body, ceremony_year, tmdb_id, media_type, citation_zh, llm_model, updated_at)
             VALUES (?, ?, ?, ?, ?, ?, datetime('now'))
             ON CONFLICT(award_body, ceremony_year, tmdb_id, media_type) DO UPDATE SET
               citation_zh = excluded.citation_zh,
               llm_model = excluded.llm_model,
               updated_at = datetime('now')`
          )
          .run(opts.awardBody, opts.ceremonyYear, opts.tmdbId, mediaType, parsed.citation_zh, cfg.model);
        return { skipped: false, text: parsed.citation_zh, model: cfg.model };
      } finally {
        clearTimeout(timer);
      }
    }

    // Ceremony-level editorial tagline
    const cer = this.db
      .prepare(
        `SELECT ceremony_number, editorial_tagline, highlights_json
         FROM award_ceremonies WHERE award_body = ? AND ceremony_year = ?`
      )
      .get(opts.awardBody, opts.ceremonyYear) as
      | { ceremony_number: number; editorial_tagline: string | null; highlights_json: string | null }
      | undefined;
    if (!cer) return { skipped: true, reason: '届次不存在' };
    if (cer.editorial_tagline && !opts.force) {
      return { skipped: true, reason: '已存在年度定调' };
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 35000);
    try {
      const res = await fetch(normalizeChatUrl(cfg.baseUrl), {
        method: 'POST',
        headers,
        signal: controller.signal,
        body: JSON.stringify({
          model: cfg.model,
          temperature: 0.4,
          response_format: { type: 'json_object' },
          messages: [
            {
              role: 'system',
              content:
                `你是一名影视典藏馆策展编辑，请为该届${awardLabel}写一句年度策展定调标题（12-26字，建筑感、克制、有影史视角）。严格返回 JSON：{"editorial_tagline":"..."}`,
            },
            {
              role: 'user',
              content: `第 ${cer.ceremony_number} 届${awardLabel}（${opts.ceremonyYear}），统计切片：${cer.highlights_json || '{}'}`,
            },
          ],
        }),
      });
      if (!res.ok) throw new Error(`AI HTTP ${res.status}`);
      const body = (await res.json()) as { choices?: { message?: { content?: string } }[] };
      const raw = body.choices?.[0]?.message?.content;
      if (!raw) throw new Error('AI 返回内容为空');
      const parsed = z.object({ editorial_tagline: z.string().trim().min(6).max(60) }).parse(extractJsonObject(raw));
      this.db
        .prepare(
          `UPDATE award_ceremonies SET editorial_tagline = ?, synced_at = datetime('now')
           WHERE award_body = ? AND ceremony_year = ?`
        )
        .run(parsed.editorial_tagline, opts.awardBody, opts.ceremonyYear);
      return { skipped: false, text: parsed.editorial_tagline, model: cfg.model };
    } finally {
      clearTimeout(timer);
    }
  }
}
