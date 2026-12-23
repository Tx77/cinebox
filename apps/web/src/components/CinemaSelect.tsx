import * as Select from '@radix-ui/react-select';
import { Check, ChevronDown } from 'lucide-react';

export interface CinemaSelectOption {
  value: string;
  label: string;
}

interface CinemaSelectProps {
  value: string;
  onValueChange: (value: string) => void;
  options: CinemaSelectOption[];
  placeholder?: string;
  ariaLabel?: string;
  className?: string;
  size?: 'sm' | 'md';
}

/**
 * Refined dark glass dropdown powered by @radix-ui/react-select.
 * Replaces ugly native browser <select> popups across Catalog, Lists, and Settings.
 */
export function CinemaSelect({
  value,
  onValueChange,
  options,
  placeholder,
  ariaLabel,
  className = '',
  size = 'sm',
}: CinemaSelectProps) {
  const triggerSize =
    size === 'md'
      ? 'h-9 rounded-xl px-3.5 text-xs'
      : 'h-8 rounded-full px-3.5 text-xs';

  return (
    <Select.Root value={value} onValueChange={onValueChange}>
      <Select.Trigger
        aria-label={ariaLabel}
        className={`inline-flex items-center justify-between gap-2 whitespace-nowrap bg-white/[0.06] font-medium text-zinc-100 ring-1 ring-white/[0.08] outline-none transition hover:bg-white/[0.11] hover:ring-white/20 data-[state=open]:bg-white/[0.12] data-[state=open]:ring-white/25 ${triggerSize} ${className}`}
      >
        <Select.Value placeholder={placeholder} />
        <Select.Icon asChild>
          <ChevronDown className="h-3.5 w-3.5 shrink-0 text-zinc-400 transition-transform duration-200 [[data-state=open]_&]:rotate-180" />
        </Select.Icon>
      </Select.Trigger>

      <Select.Portal>
        <Select.Content
          position="popper"
          sideOffset={6}
          align="start"
          className="z-[130] max-h-72 min-w-[var(--radix-select-trigger-width)] overflow-hidden rounded-2xl bg-[#141720]/96 p-1.5 text-xs text-zinc-100 shadow-[0_24px_64px_rgba(0,0,0,0.78)] ring-1 ring-white/[0.12] backdrop-blur-xl"
        >
          <Select.Viewport className="space-y-0.5">
            {options.map((opt) => (
              <Select.Item
                key={opt.value}
                value={opt.value}
                className="relative flex cursor-pointer select-none items-center justify-between gap-4 rounded-xl px-3 py-2 text-xs text-zinc-200 outline-none transition-colors data-[highlighted]:bg-white/[0.1] data-[highlighted]:text-white data-[state=checked]:font-semibold data-[state=checked]:text-white"
              >
                <Select.ItemText>{opt.label}</Select.ItemText>
                <Select.ItemIndicator>
                  <Check className="h-3.5 w-3.5 text-white" />
                </Select.ItemIndicator>
              </Select.Item>
            ))}
          </Select.Viewport>
        </Select.Content>
      </Select.Portal>
    </Select.Root>
  );
}
