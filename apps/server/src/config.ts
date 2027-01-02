import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type {
  AiPreset,
  AppConfigPublic,
  AppConfigUpdate,
  CopyFormat,
  CustomLinkTemplate,
  RateLimitsConfig,
  RatingsProviderPreference,
} from '@cinebox/shared';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
// Workspace root is 3 levels up from apps/server/src (or dist)
export const WORKSPACE_ROOT = path.resolve(__dirname, '../../..');

export function resolveDataDir(): string {
  const envDir = process.env.DATA_DIR;
  if (envDir) return path.resolve(envDir);
  return path.join(WORKSPACE_ROOT, 'data');
}

export interface InternalConfig {
  port: number;
  tmdbApiKey: string;
  proxyUrl: string;
  watchRegions: string[];
  authPassword: string;
  defaultCopyFormat: CopyFormat;
  customLinks: CustomLinkTemplate[];
  ai: {
    enabled: boolean;
    preset: AiPreset;
    baseUrl: string;
    apiKey: string;
    model: string;
  };
  ratings: {
    enabled: boolean;
    provider: RatingsProviderPreference;
    omdbApiKey: string;
    mdblistApiKey: string;
  };
  limits: RateLimitsConfig;
}

const DEFAULT_CONFIG: InternalConfig = {
  port: 3456,
  tmdbApiKey: '',
  proxyUrl: '',
  watchRegions: ['US', 'HK', 'TW'],
  authPassword: '',
  defaultCopyFormat: 'original_year',
  customLinks: [],
  ai: {
    enabled: false,
    preset: 'deepseek',
    baseUrl: 'https://api.deepseek.com/v1',
    apiKey: '',
    model: 'deepseek-chat',
  },
  ratings: {
    enabled: false,
    provider: 'auto',
    omdbApiKey: '',
    mdblistApiKey: '',
  },
  limits: {
    tmdbDailyLimit: 1200,
    omdbDailyLimit: 800,
    mdblistDailyLimit: 800,
    snowballDailyMaxItems: 15,
    syncMinIntervalMinutes: 30,
    expandBatchSize: 180,
    maxLibraryItems: 3000,
    expandStrategy: 'balanced',
    autoExpandDaily: true,
    mediaCacheMaxMb: 1536,
  },
};

function clampInt(val: unknown, fallback: number, min: number, max: number): number {
  const n = Number(val);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, Math.round(n)));
}

function clampStrategy(val: unknown, fallback: RateLimitsConfig['expandStrategy']): RateLimitsConfig['expandStrategy'] {
  if (val === 'balanced' || val === 'latest_first' || val === 'classics_first') return val;
  return fallback;
}

function clampLimits(raw: Partial<RateLimitsConfig> | undefined, base: RateLimitsConfig): RateLimitsConfig {
  return {
    tmdbDailyLimit: clampInt(raw?.tmdbDailyLimit, base.tmdbDailyLimit, 100, 3000),
    omdbDailyLimit: clampInt(raw?.omdbDailyLimit, base.omdbDailyLimit, 50, 950),
    mdblistDailyLimit: clampInt(raw?.mdblistDailyLimit, base.mdblistDailyLimit, 50, 950),
    snowballDailyMaxItems: clampInt(raw?.snowballDailyMaxItems, base.snowballDailyMaxItems, 0, 50),
    syncMinIntervalMinutes: clampInt(raw?.syncMinIntervalMinutes, base.syncMinIntervalMinutes, 0, 720),
    expandBatchSize: clampInt(raw?.expandBatchSize, base.expandBatchSize, 10, 300),
    maxLibraryItems: clampInt(raw?.maxLibraryItems, base.maxLibraryItems, 200, 20000),
    expandStrategy: clampStrategy(raw?.expandStrategy, base.expandStrategy),
    autoExpandDaily: typeof raw?.autoExpandDaily === 'boolean' ? raw.autoExpandDaily : base.autoExpandDaily,
    mediaCacheMaxMb: clampInt(raw?.mediaCacheMaxMb, base.mediaCacheMaxMb, 200, 20480),
  };
}

function maskSecret(val: string): string {
  if (!val) return '';
  if (val.length <= 8) return '••••••••';
  return `${val.slice(0, 4)}••••${val.slice(-4)}`;
}

export function isReadOnlyEnv(): boolean {
  const val = (process.env.READ_ONLY_MODE ?? '').trim().toLowerCase();
  return val === '1' || val === 'true' || val === 'yes';
}

export class ConfigManager {
  readonly dataDir: string;
  readonly mediaDir: string;
  readonly dbPath: string;
  readonly configPath: string;
  readonly readOnly: boolean;
  private config: InternalConfig;

  constructor(dataDir?: string, opts?: { readOnly?: boolean }) {
    this.dataDir = dataDir ?? resolveDataDir();
    this.mediaDir = path.join(this.dataDir, 'media');
    this.dbPath = path.join(this.dataDir, 'cinebox.db');
    this.configPath = path.join(this.dataDir, 'config.json');
    this.readOnly = opts?.readOnly ?? isReadOnlyEnv();
    fs.mkdirSync(this.mediaDir, { recursive: true });
    this.config = this.load();
  }

  private load(): InternalConfig {
    let fileCfg: Partial<InternalConfig> = {};
    if (fs.existsSync(this.configPath)) {
      try {
        fileCfg = JSON.parse(fs.readFileSync(this.configPath, 'utf-8')) as Partial<InternalConfig>;
      } catch {
        fileCfg = {};
      }
    }

    const merged: InternalConfig = {
      ...DEFAULT_CONFIG,
      ...fileCfg,
      ai: {
        ...DEFAULT_CONFIG.ai,
        ...(fileCfg.ai ?? {}),
      },
      ratings: {
        ...DEFAULT_CONFIG.ratings,
        ...(fileCfg.ratings ?? {}),
      },
      limits: clampLimits(fileCfg.limits, DEFAULT_CONFIG.limits),
      customLinks: Array.isArray(fileCfg.customLinks) ? fileCfg.customLinks : [],
      watchRegions: Array.isArray(fileCfg.watchRegions) && fileCfg.watchRegions.length > 0
        ? fileCfg.watchRegions
        : DEFAULT_CONFIG.watchRegions,
    };

    if (process.env.PORT) merged.port = Number(process.env.PORT) || merged.port;
    if (process.env.TMDB_API_KEY) merged.tmdbApiKey = process.env.TMDB_API_KEY;
    if (process.env.PROXY_URL) merged.proxyUrl = process.env.PROXY_URL;
    if (process.env.OMDB_API_KEY) merged.ratings.omdbApiKey = process.env.OMDB_API_KEY;
    if (process.env.MDBLIST_API_KEY) merged.ratings.mdblistApiKey = process.env.MDBLIST_API_KEY;
    if (process.env.AUTH_PASSWORD !== undefined && process.env.AUTH_PASSWORD !== '') {
      merged.authPassword = process.env.AUTH_PASSWORD;
    }

    return merged;
  }

  get(): InternalConfig {
    return this.config;
  }

  getPublic(opts?: { includeAdminSecrets?: boolean }): AppConfigPublic {
    const c = this.config;
    const hideSecrets = this.readOnly || opts?.includeAdminSecrets === false;
    if (hideSecrets) {
      return {
        readOnly: this.readOnly,
        port: c.port,
        hasTmdbApiKey: false,
        tmdbApiKeyMasked: '',
        proxyUrl: '',
        watchRegions: c.watchRegions,
        authEnabled: false,
        defaultCopyFormat: c.defaultCopyFormat,
        customLinks: c.customLinks,
        ai: {
          enabled: false,
          preset: c.ai.preset,
          baseUrl: '',
          hasApiKey: false,
          apiKeyMasked: '',
          model: c.ai.model,
        },
        ratings: {
          enabled: false,
          provider: c.ratings.provider,
          hasOmdbApiKey: false,
          omdbApiKeyMasked: '',
          hasMdblistApiKey: false,
          mdblistApiKeyMasked: '',
        },
        limits: { ...c.limits },
      };
    }
    return {
      readOnly: false,
      port: c.port,
      hasTmdbApiKey: Boolean(c.tmdbApiKey),
      tmdbApiKeyMasked: maskSecret(c.tmdbApiKey),
      proxyUrl: c.proxyUrl,
      watchRegions: c.watchRegions,
      authEnabled: Boolean(c.authPassword),
      defaultCopyFormat: c.defaultCopyFormat,
      customLinks: c.customLinks,
      ai: {
        enabled: c.ai.enabled,
        preset: c.ai.preset,
        baseUrl: c.ai.baseUrl,
        hasApiKey: Boolean(c.ai.apiKey),
        apiKeyMasked: maskSecret(c.ai.apiKey),
        model: c.ai.model,
      },
      ratings: {
        enabled: c.ratings.enabled,
        provider: c.ratings.provider,
        hasOmdbApiKey: Boolean(c.ratings.omdbApiKey),
        omdbApiKeyMasked: maskSecret(c.ratings.omdbApiKey),
        hasMdblistApiKey: Boolean(c.ratings.mdblistApiKey),
        mdblistApiKeyMasked: maskSecret(c.ratings.mdblistApiKey),
      },
      limits: { ...c.limits },
    };
  }

  update(patch: AppConfigUpdate): AppConfigPublic {
    const next: InternalConfig = {
      ...this.config,
      ai: { ...this.config.ai },
      ratings: { ...this.config.ratings },
      limits: { ...this.config.limits },
    };

    if (patch.tmdbApiKey !== undefined) next.tmdbApiKey = patch.tmdbApiKey.trim();
    if (patch.proxyUrl !== undefined) next.proxyUrl = patch.proxyUrl.trim();
    if (patch.watchRegions !== undefined && patch.watchRegions.length > 0) {
      next.watchRegions = patch.watchRegions.map((r) => r.trim().toUpperCase()).filter(Boolean);
    }
    if (patch.authPassword !== undefined) next.authPassword = patch.authPassword;
    if (patch.defaultCopyFormat !== undefined) next.defaultCopyFormat = patch.defaultCopyFormat;
    if (patch.customLinks !== undefined) next.customLinks = patch.customLinks;

    if (patch.ai) {
      if (patch.ai.enabled !== undefined) next.ai.enabled = patch.ai.enabled;
      if (patch.ai.preset !== undefined) next.ai.preset = patch.ai.preset;
      if (patch.ai.baseUrl !== undefined) next.ai.baseUrl = patch.ai.baseUrl.trim();
      if (patch.ai.apiKey !== undefined) next.ai.apiKey = patch.ai.apiKey.trim();
      if (patch.ai.model !== undefined) next.ai.model = patch.ai.model.trim();
    }

    if (patch.ratings) {
      if (patch.ratings.enabled !== undefined) next.ratings.enabled = patch.ratings.enabled;
      if (patch.ratings.provider !== undefined) next.ratings.provider = patch.ratings.provider;
      if (patch.ratings.omdbApiKey !== undefined) next.ratings.omdbApiKey = patch.ratings.omdbApiKey.trim();
      if (patch.ratings.mdblistApiKey !== undefined) next.ratings.mdblistApiKey = patch.ratings.mdblistApiKey.trim();
    }

    if (patch.limits) {
      next.limits = clampLimits(patch.limits, next.limits);
    }

    this.config = next;
    fs.writeFileSync(this.configPath, JSON.stringify(next, null, 2), 'utf-8');
    return this.getPublic();
  }
}
