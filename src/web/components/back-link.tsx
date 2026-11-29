import { ArrowLeft } from 'lucide-react'
import { useNavigate } from 'react-router-dom'

// "Back" that actually goes back -- keeping the search query, filter or
// artist page you came from -- and only falls back to a fixed route when the
// page was opened directly (no in-app history to return to).
export function BackLink({ fallback, label = 'Back' }: { fallback: string; label?: string }) {
  const navigate = useNavigate()
  return (
    <button
      type="button"
      onClick={() => {
        if ((window.history.state as { idx?: number } | null)?.idx) navigate(-1)
        else navigate(fallback)
      }}
      className="text-sm text-muted hover:text-text inline-flex items-center gap-1 transition-colors"
    >
      <ArrowLeft size={14} aria-hidden="true" />
      {label}
    </button>
  )
}
