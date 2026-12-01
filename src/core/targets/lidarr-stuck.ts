import type { LidarrAlbum, LidarrArtist } from '@/core/clients/lidarr'

// A request DJ Llama recorded as 'dispatched' to Lidarr, but which Lidarr
// will never actually grab: the album (or its artist) is sitting
// unmonitored, or the album row is gone. Confirmed live (2026-11): a race
// with Lidarr's own post-add refresh left 76 dispatched requests' albums
// unmonitored, and since 'dispatched' was treated as final they were never
// retried. Only requests old enough that a real download would have landed
// by now, and not yet seen in the library, are considered.
export const STUCK_REQUEST_MIN_AGE_MS = 24 * 60 * 60_000

export type StuckCandidate = {
  status: string
  artistMbid: string
  targetActions: Record<string, unknown> | null
  createdAt: Date
  libraryConfirmedAt: Date | null
  dismissedAt: Date | null
}

/** The Lidarr album id a dispatch recorded, from any `lidarr-*` target action. */
export function lidarrExternalAlbumId(
  targetActions: Record<string, unknown> | null,
): number | null {
  if (!targetActions) return null
  for (const [key, action] of Object.entries(targetActions)) {
    if (!key.startsWith('lidarr-') || !action || typeof action !== 'object') continue
    const id = Number((action as { externalId?: unknown }).externalId)
    if (Number.isFinite(id) && id > 0) return id
  }
  return null
}

export function isStuckCandidate(req: StuckCandidate, now = Date.now()): boolean {
  return (
    req.status === 'dispatched' &&
    req.libraryConfirmedAt == null &&
    req.dismissedAt == null &&
    now - req.createdAt.getTime() >= STUCK_REQUEST_MIN_AGE_MS
  )
}

export type StuckReason =
  | 'artist_missing'
  | 'artist_unmonitored'
  | 'album_missing'
  | 'album_unmonitored'

/**
 * Reasons safe to fix automatically. A missing artist/album may have been
 * deleted from Lidarr on purpose, so those are only reported, never re-added.
 */
export function isAutoRepairable(reason: StuckReason): boolean {
  return reason === 'album_unmonitored' || reason === 'artist_unmonitored'
}

/**
 * Why Lidarr won't grab this dispatched request, or null if it's genuinely
 * waiting on Lidarr (monitored, just no release found yet / downloading).
 * `artistsByMbid` is one up-front getArtists() snapshot; `getAlbums` should
 * be memoized by the caller when checking many requests.
 */
export async function stuckInLidarrReason(
  req: StuckCandidate,
  artistsByMbid: Map<string, LidarrArtist>,
  getAlbums: (artistId: number) => Promise<LidarrAlbum[]>,
): Promise<{ reason: StuckReason; artist?: LidarrArtist; album?: LidarrAlbum } | null> {
  const artist = artistsByMbid.get(req.artistMbid)
  if (!artist) return { reason: 'artist_missing' }
  const albumId = lidarrExternalAlbumId(req.targetActions)
  const album =
    albumId == null ? undefined : (await getAlbums(artist.id)).find((a) => a.id === albumId)
  if (!album) return { reason: 'album_missing', artist }
  if (!album.monitored) return { reason: 'album_unmonitored', artist, album }
  if (!artist.monitored) return { reason: 'artist_unmonitored', artist, album }
  return null
}

type RepairClient = {
  getArtists: () => Promise<LidarrArtist[]>
  getAlbums: (artistId: number) => Promise<LidarrAlbum[]>
  setArtistsMonitored: (artistIds: number[], monitored: boolean) => Promise<unknown>
  setAlbumsMonitored: (albumIds: number[], monitored: boolean) => Promise<unknown>
  triggerCommand: (name: string, body?: Record<string, unknown>) => Promise<unknown>
}

export type StuckRequestReport = {
  checked: number
  stuck: Array<{
    requestId: number
    artistName: string
    albumTitle: string | null
    reason: StuckReason
    repairable: boolean
  }>
  repaired: number
}

/**
 * Finds dispatched requests Lidarr will never grab and, unless `dryRun`,
 * re-monitors their album + artist and triggers one batched AlbumSearch.
 * Missing artists/albums are reported only (see isAutoRepairable).
 */
export async function repairStuckLidarrRequests(
  client: RepairClient,
  requests: Array<StuckCandidate & { id: number; artistName: string; albumTitle: string | null }>,
  { dryRun }: { dryRun: boolean },
): Promise<StuckRequestReport> {
  const artistsByMbid = new Map((await client.getArtists()).map((a) => [a.foreignArtistId, a]))
  const albumsCache = new Map<number, Promise<LidarrAlbum[]>>()
  const getAlbums = (artistId: number) => {
    let p = albumsCache.get(artistId)
    if (!p) {
      p = client.getAlbums(artistId).catch(() => [])
      albumsCache.set(artistId, p)
    }
    return p
  }

  const report: StuckRequestReport = { checked: 0, stuck: [], repaired: 0 }
  const artistIds = new Set<number>()
  const albumIds = new Set<number>()
  for (const req of requests) {
    if (!isStuckCandidate(req)) continue
    report.checked++
    const found = await stuckInLidarrReason(req, artistsByMbid, getAlbums)
    if (!found) continue
    const repairable = isAutoRepairable(found.reason)
    report.stuck.push({
      requestId: req.id,
      artistName: req.artistName,
      albumTitle: req.albumTitle,
      reason: found.reason,
      repairable,
    })
    if (repairable && found.artist && found.album) {
      artistIds.add(found.artist.id)
      albumIds.add(found.album.id)
    }
  }

  if (!dryRun && albumIds.size > 0) {
    await client.setArtistsMonitored([...artistIds], true)
    await client.setAlbumsMonitored([...albumIds], true)
    await client.triggerCommand('AlbumSearch', { albumIds: [...albumIds] })
    report.repaired = albumIds.size
  }
  return report
}
