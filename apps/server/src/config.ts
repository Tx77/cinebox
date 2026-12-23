import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { AiPreset, AppConfigPublic, AppConfigUpdate, CopyFormat, CustomLinkTemplate } from '@cinebox/shared';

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
};

function maskSecret(val: string): string {
  if (!val) return '';
  if (val.length <= 8) return '••••••••';
  return `${val.slice(0, 4)}••••${val.slice(-4)}`;
}

export class ConfigManager {
  readonly dataDir: string;
  readonly mediaDir: string;
  readonly dbPath: string;
  readonly configPath: string;
  private config: InternalConfig;

  constructor(dataDir?: string) {
    this.dataDir = dataDir ?? resolveDataDir();
    this.mediaDir = path.join(this.dataDir, 'media');
    this.dbPath = path.join(this.dataDir, 'cinebox.db');
    this.configPath = path.join(this.dataDir, 'config.json');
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
      customLinks: Array.isArray(fileCfg.customLinks) ? fileCfg.customLinks : [],
      watchRegions: Array.isArray(fileCfg.watchRegions) && fileCfg.watchRegions.length > 0
        ? fileCfg.watchRegions
        : DEFAULT_CONFIG.watchRegions,
    };

    if (process.env.PORT) merged.port = Number(process.env.PORT) || merged.port;
    if (process.env.TMDB_API_KEY) merged.tmdbApiKey = process.env.TMDB_API_KEY;
    if (process.env.PROXY_URL) merged.proxyUrl = process.env.PROXY_URL;
    if (process.env.AUTH_PASSWORD !== undefined && process.env.AUTH_PASSWORD !== '') {
      merged.authPassword = process.env.AUTH_PASSWORD;
    }

    return merged;
  }

  get(): InternalConfig {
    return this.config;
  }

  getPublic(): AppConfigPublic {
    const c = this.config;
    return {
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
    };
  }

  update(patch: AppConfigUpdate): AppConfigPublic {
    const next: InternalConfig = {
      ...this.config,
      ai: { ...this.config.ai },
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

    this.config = next;
    fs.writeFileSync(this.configPath, JSON.stringify(next, null, 2), 'utf-8');
    return this.getPublic();
  }
}
