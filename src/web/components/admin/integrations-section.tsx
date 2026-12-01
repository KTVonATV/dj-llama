import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { toast } from 'sonner'
import { ConfirmDialog } from '@/web/components/confirm-dialog'
import { Button } from '@/web/components/ui/button'
import { Input } from '@/web/components/ui/input'
import { ApiError, getIntegrationsKey, regenerateIntegrationsKey } from '@/web/lib/api'

const apiMessage = (err: unknown, fallback: string) =>
  err instanceof ApiError ? err.message : fallback

// Settings -> Administration -> API Key: what other apps (a dashboard's Music
// recommendations) send to read DJ Llama's recommendations. Made the first time it's
// looked at; DJLLAMA_INTEGRATIONS_TOKEN, if set, is the key instead.
export function IntegrationsSection() {
  const queryClient = useQueryClient()
  const { data, error } = useQuery({ queryKey: ['integrationsKey'], queryFn: getIntegrationsKey })
  const [shown, setShown] = useState(false)
  const [copied, setCopied] = useState('')
  const [confirming, setConfirming] = useState(false)

  async function copy(text: string, what: string) {
    try {
      await navigator.clipboard.writeText(text)
      setCopied(what)
      window.setTimeout(() => setCopied(''), 1500)
    } catch {
      // Clipboard unavailable (non-secure context): show it so it can be selected.
      setShown(true)
    }
  }

  async function regenerate() {
    setConfirming(false)
    try {
      const { key } = await regenerateIntegrationsKey()
      queryClient.setQueryData(['integrationsKey'], { ...data, key })
      setShown(true)
      toast.success('New API key made. Give it to the apps that use the old one.')
    } catch (err) {
      toast.error(apiMessage(err, "Couldn't make a new key"))
    }
  }

  return (
    <div className="space-y-4">
      <p className="text-sm text-muted">
        For other apps, like a dashboard's Music recommendations. They read DJ Llama's
        recommendations from the feed below, sending the key as an{' '}
        <code className="text-text">Authorization: Bearer</code> header.
      </p>
      {error && <p className="text-sm text-reject">{apiMessage(error, "Couldn't load the key")}</p>}
      {data?.envManaged ? (
        <p className="text-sm text-muted">
          Set by the <code className="text-text">DJLLAMA_INTEGRATIONS_TOKEN</code> environment
          variable. Change it there.
        </p>
      ) : (
        <div className="space-y-1.5">
          <label htmlFor="integrations-key" className="block text-xs font-medium text-muted">
            Key
          </label>
          <div className="flex gap-2">
            <Input
              readOnly
              id="integrations-key"
              className="font-mono"
              value={data?.key ? (shown ? data.key : '•'.repeat(24)) : ''}
            />
            <Button
              variant="outline"
              size="sm"
              onClick={() => setShown(!shown)}
              disabled={!data?.key}
            >
              {shown ? 'Hide' : 'Show'}
            </Button>
            <Button
              variant="outline"
              size="sm"
              onClick={() => data && copy(data.key, 'key')}
              disabled={!data?.key}
            >
              {copied === 'key' ? 'Copied' : 'Copy'}
            </Button>
          </div>
        </div>
      )}
      <div className="space-y-1.5">
        <label htmlFor="integrations-feed" className="block text-xs font-medium text-muted">
          Recommendations Feed
        </label>
        <div className="flex gap-2">
          <Input readOnly id="integrations-feed" className="font-mono" value={data?.feed ?? ''} />
          <Button
            variant="outline"
            size="sm"
            onClick={() => data && copy(data.feed, 'feed')}
            disabled={!data?.feed}
          >
            {copied === 'feed' ? 'Copied' : 'Copy'}
          </Button>
        </div>
      </div>
      {!data?.envManaged && (
        <Button variant="outline" size="sm" onClick={() => setConfirming(true)} disabled={!data}>
          Make a New Key
        </Button>
      )}
      {confirming && (
        <ConfirmDialog
          title="Make a New API Key"
          message="Apps using the current key stop working until you give them the new one."
          confirmLabel="Make a New Key"
          onConfirm={regenerate}
          onCancel={() => setConfirming(false)}
        />
      )}
    </div>
  )
}
