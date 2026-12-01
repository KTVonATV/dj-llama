import type { LidarrAlbum, LidarrAlbumLookupResult, LidarrArtist } from '@/core/clients/lidarr'

// A request DJ Llama recorded as 'dispatched' to Lidarr, but which Lidarr
// will never actually grab: the album (or its artist) is sitting
// unmonitored, or the album row is gone. Confirmed live (2026-11): a race
// with Lidarr's own post-add refresh left ~100 dispatched requests' albums
// unmonitored, and since 'dispatched' was treated as final they were never
// retried. Only requests old enough that a real download would have landed
// by now, and not yet seen in the library, are considered.
export const STUCK_REQUEST_MIN_AGE_MS = 24 * 60 * 60_000

export type StuckCandidate = {
  status: string
  artistMbid: string
  releaseGroupMbid: string | null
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

export type AlbumLookupClient = {
  // null only on a genuine 404; any other failure must throw.
  getAlbum: (albumId: number) => Promise<LidarrAlbum | null>
  getAlbumByForeignId: (releaseGroupMbid: string) => Promise<LidarrAlbum | null>
  lookupAlbum: (term: string) => Promise<LidarrAlbumLookupResult[]>
}

export type AlbumLookup = {
  getAlbum: AlbumLookupClient['getAlbum']
  /** The album Lidarr now holds for a release-group, following MusicBrainz merges. */
  resolveReleaseGroup: (releaseGroupMbid: string) => Promise<LidarrAlbum | null>
}

export function lidarrAlbumLookup(client: AlbumLookupClient): AlbumLookup {
  return {
    getAlbum: (id) => client.getAlbum(id),
    async resolveReleaseGroup(mbid) {
      const direct = await client.getAlbumByForeignId(mbid)
      if (direct) return direct
      // Lidarr's lookup follows MusicBrainz redirects -- confirmed live
      // (2026-11): Anderson .Paak "A Good Day" c5aca2f3... was merged into
      // 55810f68..., and Lidarr replaced the requested album row with a new,
      // unmonitored one under the merged id.
      const [hit] = await client.lookupAlbum(`lidarr:${mbid}`)
      if (!hit?.foreignAlbumId || hit.foreignAlbumId === mbid) return null
      return client.getAlbumByForeignId(hit.foreignAlbumId)
    },
  }
}

/**
 * Why Lidarr won't grab this dispatched request, or null if it's genuinely
 * waiting on Lidarr (monitored, just no release found yet / downloading) --
 * or if Lidarr couldn't answer. A failed lookup is never reported as
 * "missing": confirmed live (2026-11) that treating a busy-Lidarr timeout as
 * an empty album list misfiled 26 real stuck albums as deleted.
 * `artistsByMbid` is one up-front getArtists() snapshot.
 */
export async function stuckInLidarrReason(
  req: StuckCandidate,
  artistsByMbid: Map<string, LidarrArtist>,
  lookup: AlbumLookup,
): Promise<{ reason: StuckReason; artist?: LidarrArtist; album?: LidarrAlbum } | null> {
  const artist = artistsByMbid.get(req.artistMbid)
  if (!artist) return { reason: 'artist_missing' }

  let album: LidarrAlbum | null = null
  try {
    const albumId = lidarrExternalAlbumId(req.targetActions)
    if (albumId != null) album = await lookup.getAlbum(albumId)
    if (!album && req.releaseGroupMbid) {
      album = await lookup.resolveReleaseGroup(req.releaseGroupMbid)
    }
  } catch {
    return null
  }
  if (!album) return { reason: 'album_missing', artist }
  if (!album.monitored) return { reason: 'album_unmonitored', artist, album }
  if (!artist.monitored) return { reason: 'artist_unmonitored', artist, album }
  return null
}

type RepairClient = AlbumLookupClient & {
  getArtists: () => Promise<LidarrArtist[]>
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
  const lookup = lidarrAlbumLookup(client)

  const report: StuckRequestReport = { checked: 0, stuck: [], repaired: 0 }
  const artistIds = new Set<number>()
  const albumIds = new Set<number>()
  for (const req of requests) {
    if (!isStuckCandidate(req)) continue
    report.checked++
    const found = await stuckInLidarrReason(req, artistsByMbid, lookup)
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
