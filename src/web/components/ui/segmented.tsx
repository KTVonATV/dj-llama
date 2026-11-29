import type { ReactNode } from 'react'

export type SegmentedOption<T> = {
  value: T
  label: ReactNode
  /** Small count shown after the label; hidden when 0 or undefined. */
  count?: number
}

// The one segmented control (tabs / filter chips / range picker) -- used to
// be hand-rolled separately on Discover, Requests (twice), Settings and the
// Dashboard with slightly different padding and borders.
export function Segmented<T extends string | number | boolean>({
  label,
  options,
  value,
  onChange,
  size = 'md',
  stretch = false,
  className = '',
}: {
  /** Accessible group name. */
  label: string
  options: readonly SegmentedOption<T>[]
  value: T
  onChange: (value: T) => void
  size?: 'sm' | 'md'
  /** Fill the row on mobile (each option flex-1); fit content from sm up. */
  stretch?: boolean
  className?: string
}) {
  const pad = size === 'sm' ? 'px-2.5 py-1 text-xs' : 'px-3 py-1.5 text-xs sm:text-sm'
  return (
    <fieldset
      // min-w-0: a fieldset defaults to min-width:min-content, which would
      // stretch the whole page instead of letting the chips scroll.
      className={`flex items-center gap-0.5 sm:gap-1 bg-surface border border-border rounded-lg p-1 min-w-0 overflow-x-auto overscroll-x-contain [scrollbar-width:none] ${
        stretch ? 'w-full sm:w-fit' : 'w-fit max-w-full'
      } ${className}`}
    >
      <legend className="sr-only">{label}</legend>
      {options.map((option) => {
        const selected = option.value === value
        return (
          <button
            key={String(option.value)}
            type="button"
            aria-pressed={selected}
            onClick={() => onChange(option.value)}
            className={`${stretch ? 'flex-1 sm:flex-none' : 'shrink-0'} ${pad} rounded font-medium whitespace-nowrap transition-colors ${
              selected ? 'bg-accent text-accent-fg' : 'text-muted hover:text-text'
            }`}
          >
            {option.label}
            {option.count != null && option.count > 0 && (
              <span className={`ml-1 text-[0.7rem] sm:text-xs ${selected ? 'opacity-70' : ''}`}>
                {option.count}
              </span>
            )}
          </button>
        )
      })}
    </fieldset>
  )
}
