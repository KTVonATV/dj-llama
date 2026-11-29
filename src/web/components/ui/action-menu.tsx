import { type LucideIcon, MoreHorizontal } from 'lucide-react'
import { useRef, useState } from 'react'
import { useClickOutside } from '../../hooks/use-click-outside'

export type ActionMenuItem = {
  label: string
  icon?: LucideIcon
  description?: string
  onSelect: () => void
  /** Shown under the label and disables the item. */
  disabledReason?: string
  destructive?: boolean
  hidden?: boolean
}

// The one "⋯" overflow menu for secondary actions -- every row or card puts
// its primary action on a labeled button and the rest in here, so actions
// are always named (icon + text) instead of a strip of unlabeled icons.
// Clicks are stopped from bubbling so it can sit inside a clickable row.
export function ActionMenu({
  label,
  items,
  align = 'right',
}: {
  /** Accessible name for the trigger, e.g. "Actions for Daily Mix 1". */
  label: string
  items: ActionMenuItem[]
  align?: 'left' | 'right'
}) {
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLDivElement>(null)
  const menuRef = useRef<HTMLDivElement>(null)

  useClickOutside(ref, () => setOpen(false), open)

  const visible = items.filter((i) => !i.hidden)
  if (visible.length === 0) return null

  function focusItem(delta: number) {
    const buttons = Array.from(
      menuRef.current?.querySelectorAll<HTMLButtonElement>('button:not(:disabled)') ?? [],
    )
    if (buttons.length === 0) return
    const idx = buttons.indexOf(document.activeElement as HTMLButtonElement)
    const next = idx === -1 ? (delta > 0 ? 0 : buttons.length - 1) : idx + delta
    buttons[(next + buttons.length) % buttons.length]?.focus()
  }

  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: wrapper only stops clicks reaching a clickable parent row
    <div
      ref={ref}
      className="relative shrink-0"
      onClick={(e) => e.stopPropagation()}
      onKeyDown={(e) => {
        e.stopPropagation()
        if (!open) return
        if (e.key === 'ArrowDown') {
          e.preventDefault()
          focusItem(1)
        } else if (e.key === 'ArrowUp') {
          e.preventDefault()
          focusItem(-1)
        }
      }}
    >
      <button
        type="button"
        aria-label={label}
        title="More Actions"
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        className="flex h-9 w-9 items-center justify-center rounded-md text-muted hover:text-text hover:bg-bg transition-colors focus-visible:outline-2 focus-visible:outline-accent"
      >
        <MoreHorizontal size={18} aria-hidden="true" />
      </button>
      {open && (
        <div
          ref={menuRef}
          role="menu"
          className={`absolute ${align === 'right' ? 'right-0' : 'left-0'} top-full z-30 mt-1 w-60 rounded-lg border border-border bg-surface p-1 shadow-xl`}
        >
          {visible.map((item) => {
            const Icon = item.icon
            return (
              <button
                key={item.label}
                type="button"
                role="menuitem"
                disabled={!!item.disabledReason}
                onClick={() => {
                  setOpen(false)
                  item.onSelect()
                }}
                className={`flex w-full items-start gap-2.5 rounded-md px-3 py-2 text-left transition-colors disabled:cursor-not-allowed disabled:opacity-50 enabled:hover:bg-bg focus-visible:bg-bg focus:outline-none ${
                  item.destructive ? 'text-reject' : 'text-text'
                }`}
              >
                {Icon && <Icon size={15} aria-hidden="true" className="mt-0.5 shrink-0" />}
                <span className="min-w-0">
                  <span className="block text-sm">{item.label}</span>
                  {(item.disabledReason ?? item.description) && (
                    <span className="block text-xs text-muted mt-0.5">
                      {item.disabledReason ?? item.description}
                    </span>
                  )}
                </span>
              </button>
            )
          })}
        </div>
      )}
    </div>
  )
}
