interface CinemaLoaderProps {
  fullPage?: boolean;
  label?: string;
  delayed?: boolean;
  className?: string;
}

/**
 * Minimal Apple TV+ style monochrome cinema loading indicator.
 * Replaces bulky grey wireframe skeletons with a whisper-thin ring spinner.
 */
export function CinemaLoader({
  fullPage = false,
  label,
  delayed = fullPage,
  className = '',
}: CinemaLoaderProps) {
  const delayClass = delayed ? 'cinema-loading-delayed' : '';

  if (fullPage) {
    return (
      <div
        role="status"
        aria-live="polite"
        className={`flex min-h-[72vh] w-full flex-col items-center justify-center bg-[#0B0C10] px-6 ${className}`}
      >
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0"
          style={{
            background:
              'radial-gradient(45% 38% at 50% 42%, rgba(255, 255, 255, 0.03), transparent 72%)',
          }}
        />
        <div className={`relative z-10 flex flex-col items-center gap-3.5 ${delayClass}`}>
          <span className="h-7 w-7 animate-spin rounded-full border-[1.5px] border-white/10 border-t-white/85" />
          {label && (
            <span className="text-xs tracking-[0.06em] text-zinc-400">{label}</span>
          )}
        </div>
      </div>
    );
  }

  return (
    <div
      role="status"
      aria-live="polite"
      className={`flex items-center justify-center gap-2.5 ${delayClass} ${className}`}
    >
      <span className="h-4 w-4 animate-spin rounded-full border-[1.5px] border-white/12 border-t-white/80" />
      {label && <span className="text-xs text-zinc-400">{label}</span>}
    </div>
  );
}
