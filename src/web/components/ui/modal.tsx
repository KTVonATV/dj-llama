import { X } from 'lucide-react'
import { type ReactNode, useEffect } from 'react'

// Shared dialog shell: backdrop click and Esc close it, the panel scrolls
// when tall, and the title row always carries a labeled close button.
export function Modal({
  title,
  onClose,
  children,
  footer,
  size = 'md',
}: {
  title: string
  onClose: () => void
  children: ReactNode
  /** Right-aligned action row pinned under the scrolling body. */
  footer?: ReactNode
  size?: 'sm' | 'md' | 'lg'
}) {
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key === 'Escape') onClose()
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [onClose])

  const width = size === 'sm' ? 'max-w-sm' : size === 'lg' ? 'max-w-2xl' : 'max-w-lg'

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center">
      <div className="absolute inset-0 bg-black/50" onClick={onClose} aria-hidden="true" />
      <div
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className={`relative bg-bg border border-border rounded-t-xl sm:rounded-lg shadow-xl w-full ${width} sm:mx-4 max-h-[92vh] flex flex-col`}
      >
        <div className="flex items-center justify-between gap-3 px-5 pt-4 pb-3 border-b border-border">
          <h2 className="text-lg font-semibold text-text">{title}</h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            title="Close"
            className="flex h-9 w-9 items-center justify-center rounded-md text-muted hover:text-text hover:bg-surface transition-colors"
          >
            <X size={18} aria-hidden="true" />
          </button>
        </div>
        <div className="px-5 py-4 space-y-4 overflow-y-auto">{children}</div>
        {footer && (
          <div className="flex justify-end gap-2 px-5 py-3 border-t border-border">{footer}</div>
        )}
      </div>
    </div>
  )
}
