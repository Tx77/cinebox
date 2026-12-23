/**
 * Copy text safely even on non-HTTPS LAN HTTP origins (iPhone/iPad/Android browsers).
 */
export async function copyTextSafe(text: string): Promise<boolean> {
  try {
    if (typeof navigator !== 'undefined' && navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // fallback below
  }

  try {
    const textarea = document.createElement('textarea');
    textarea.value = text;
    textarea.setAttribute('readonly', '');
    textarea.style.position = 'fixed';
    textarea.style.top = '-9999px';
    textarea.style.left = '-9999px';
    document.body.appendChild(textarea);
    textarea.select();
    textarea.setSelectionRange(0, text.length);
    const ok = document.execCommand('copy');
    document.body.removeChild(textarea);
    return ok;
  } catch {
    return false;
  }
}

export function formatRuntime(minutes: number | null, lang: 'zh' | 'en'): string | null {
  if (!minutes || minutes <= 0) return null;
  if (lang === 'zh') return `${minutes} 分钟`;
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return h > 0 ? `${h}h ${m}m` : `${m}m`;
}

export function getDisplayTitles(
  item: { titleZh: string | null; titleOriginal: string },
  lang: 'zh' | 'en'
): { primary: string; secondary: string | null } {
  if (lang === 'en') {
    const sec = item.titleZh && item.titleZh !== item.titleOriginal ? item.titleZh : null;
    return { primary: item.titleOriginal, secondary: sec };
  }
  const primary = item.titleZh || item.titleOriginal;
  const secondary = item.titleZh && item.titleOriginal !== item.titleZh ? item.titleOriginal : null;
  return { primary, secondary };
}
