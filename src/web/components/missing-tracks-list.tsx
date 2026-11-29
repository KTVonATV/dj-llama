import { useQuery, useQueryClient } from '@tanstack/react-query'
import { AlertTriangle, Search, X } from 'lucide-react'
import { Link } from 'react-router-dom'
import { toast } from 'sonner'
import {
  deletePlaylistMissingTrackApi,
  getPlaylistMissingTracks,
  type PlaylistMissingTrack,
} from '../lib/api'
import { ArtistThumb } from './artist-thumb'

// One imported playlist's missing-tracks list -- lazily fetched on expand,
// live-reconciled server-side on every re-sync (external-import.ts) so this
// always reflects what's currently unmatched, not a growing history.
export function MissingTracksList({ playlistId }: { playlistId: number }) {
  const queryClient = useQueryClient()
  // Keyed under the 'playlists' prefix so the SSE 'playlist-generated' handler's
  // queryClient.invalidateQueries({ queryKey: ['playlists'] }) (use-realtime-updates.ts)
  // refetches this too -- otherwise this list only reflected what existed on expand
  // and stayed stale through a whole regenerate cycle until manually collapsed/reopened.
  const { data: tracks = null, isLoading: loading } = useQuery<PlaylistMissingTrack[]>({
    queryKey: ['playlists', playlistId, 'missing-tracks'],
    queryFn: () => getPlaylistMissingTracks(playlistId),
  })

  async function dismiss(trackId: number) {
    try {
      await deletePlaylistMissingTrackApi(playlistId, trackId)
      queryClient.setQueryData<PlaylistMissingTrack[]>(
        ['playlists', playlistId, 'missing-tracks'],
        (prev) => prev?.filter((t) => t.id !== trackId) ?? prev,
      )
    } catch {
      toast.error('Failed to dismiss track')
    }
  }

  if (loading) return <p className="text-xs text-muted py-1">Loading...</p>
  if (!tracks || tracks.length === 0) {
    return <p className="text-xs text-muted py-1">Nothing missing -- every track matched.</p>
  }

  // Grouped by album, not flattened per-track -- a request is always made at
  // the album level (the album the track originally appeared on), so the
  // list should reflect that unit instead of reading like an unrelated pile
  // of individual songs.
  const groups = new Map<
    string,
    {
      albumTitle: string | null
      resolvedAlbumTitle: string | null
      artistName: string
      coverUrl: string | null
      tracks: PlaylistMissingTrack[]
    }
  >()
  for (const track of tracks) {
    const key = `${track.artistName.toLowerCase()}::${(track.albumTitle ?? '').toLowerCase()}`
    const existing = groups.get(key)
    if (existing) {
      existing.tracks.push(track)
      existing.coverUrl ??= track.coverUrl
    } else {
      groups.set(key, {
        albumTitle: track.albumTitle,
        resolvedAlbumTitle: track.resolvedAlbumTitle,
        artistName: track.artistName,
        coverUrl: track.coverUrl,
        tracks: [track],
      })
    }
  }

  return (
    <ul className="space-y-3 py-1">
      {[...groups.values()].map((group) => (
        <li
          key={`${group.artistName}::${group.albumTitle ?? ''}`}
          className="flex items-start gap-2.5"
        >
          <ArtistThumb
            name={group.albumTitle ?? group.artistName}
            imageUrl={group.coverUrl}
            size={10}
            className="shrink-0"
          />
          <div className="min-w-0 flex-1 space-y-1">
            <p className="text-xs font-medium text-text truncate">
              {group.resolvedAlbumTitle
                ? `Requesting ${group.resolvedAlbumTitle} · ${group.artistName}`
                : group.albumTitle
                  ? `Tagged on the source playlist as ${group.albumTitle} · ${group.artistName} (not yet resolved)`
                  : `Missing track · ${group.artistName}`}
            </p>
            <ul className="space-y-1 pl-3 border-l border-border">
              {group.tracks.map((track) => (
                <li key={track.id} className="flex items-center justify-between gap-2 text-xs">
                  <span className="text-muted truncate min-w-0 flex items-center gap-1">
                    {track.reason === 'search_error' && (
                      <AlertTriangle
                        size={11}
                        className="text-warning shrink-0"
                        aria-hidden="true"
                      />
                    )}
                    <span
                      className="truncate"
                      title={
                        track.reason === 'search_error'
                          ? 'Plex search failed last sync -- this may resolve on its own next sync rather than needing a request.'
                          : undefined
                      }
                    >
                      {track.trackName}
                    </span>
                  </span>
                  <span className="flex items-center gap-1 shrink-0">
                    <Link
                      to={`/requests?q=${encodeURIComponent(`${track.artistName} ${track.trackName}`)}`}
                      className="p-1 text-muted hover:text-accent transition-colors"
                      title="Search & Request"
                      aria-label={`Search for ${track.trackName}`}
                    >
                      <Search size={12} aria-hidden="true" />
                    </Link>
                    <button
                      type="button"
                      onClick={() => dismiss(track.id)}
                      className="p-1 text-muted hover:text-reject transition-colors"
                      title="Dismiss"
                      aria-label={`Dismiss ${track.trackName}`}
                    >
                      <X size={12} aria-hidden="true" />
                    </button>
                  </span>
                </li>
              ))}
            </ul>
          </div>
        </li>
      ))}
    </ul>
  )
}
