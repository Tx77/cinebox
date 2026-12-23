import { ProxyAgent, fetch as undiciFetch, type Dispatcher } from 'undici';
import { socksDispatcher } from 'fetch-socks';

let cachedProxyUrl = '';
let cachedDispatcher: Dispatcher | undefined;

function getDispatcher(proxyUrl: string): Dispatcher | undefined {
  const trimmed = proxyUrl.trim();
  if (!trimmed) return undefined;
  if (trimmed === cachedProxyUrl && cachedDispatcher) return cachedDispatcher;

  if (trimmed.startsWith('socks5://') || trimmed.startsWith('socks5h://') || trimmed.startsWith('socks://')) {
    const parsed = new URL(trimmed);
    cachedDispatcher = socksDispatcher({
      type: 5,
      host: parsed.hostname,
      port: Number(parsed.port || 1080),
      userId: parsed.username ? decodeURIComponent(parsed.username) : undefined,
      password: parsed.password ? decodeURIComponent(parsed.password) : undefined,
    }) as unknown as Dispatcher;
  } else {
    cachedDispatcher = new ProxyAgent(trimmed);
  }
  cachedProxyUrl = trimmed;
  return cachedDispatcher;
}

export interface ExternalFetchOptions {
  proxyUrl?: string;
  timeoutMs?: number;
  headers?: Record<string, string>;
  method?: string;
  body?: string;
}

/**
 * Fetch external overseas endpoints (TMDB, image CDN) through optional HTTP/HTTPS/SOCKS5 proxy.
 * Local and domestic AI endpoints should NOT use this helper with proxyUrl.
 */
export async function fetchExternal(
  url: string,
  options: ExternalFetchOptions = {}
): Promise<Response> {
  const { proxyUrl = '', timeoutMs = 20000, headers, method, body } = options;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const dispatcher = getDispatcher(proxyUrl);
    const res = await undiciFetch(url, {
      method,
      headers,
      body,
      dispatcher,
      signal: controller.signal,
    });
    return res as unknown as Response;
  } finally {
    clearTimeout(timer);
  }
}
