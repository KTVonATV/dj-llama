// @vitest-environment node
import { describe, expect, it, vi } from 'vitest'
import type { LidarrAlbum, LidarrArtist } from '@/core/clients/lidarr'
import {
  type AlbumLookup,
  isAutoRepairable,
  isStuckCandidate,
  lidarrAlbumLookup,
  lidarrExternalAlbumId,
  repairStuckLidarrRequests,
  STUCK_REQUEST_MIN_AGE_MS,
  stuckInLidarrReason,
} from '@/core/targets/lidarr-stuck'

const artist = (id: number, mbid: string, monitored: boolean) =>
  ({ id, artistName: `Artist ${id}`, foreignArtistId: mbid, monitored }) as LidarrArtist
const album = (id: number, monitored: boolean, foreignAlbumId = `rg-${id}`) =>
  ({ id, title: `Album ${id}`, foreignAlbumId, monitored }) as LidarrAlbum

const old = new Date(Date.now() - STUCK_REQUEST_MIN_AGE_MS - 60_000)
type Req = Parameters<typeof isStuckCandidate>[0] & {
  id: number
  artistName: string
  albumTitle: string | null
}
const req = (over: Partial<Req> = {}): Req => ({
  id: 1,
  artistName: 'Artist',
  albumTitle: 'Album',
  status: 'dispatched',
  artistMbid: 'a1',
  releaseGroupMbid: 'rg-10',
  targetActions: { 'lidarr-1': { status: 'added', externalId: 10 } },
  createdAt: old,
  libraryConfirmedAt: null,
  dismissedAt: null,
  ...over,
})

const lookupOf = (albums: LidarrAlbum[], merged?: LidarrAlbum): AlbumLookup => ({
  getAlbum: async (id) => albums.find((a) => a.id === id) ?? null,
  resolveReleaseGroup: async () => merged ?? null,
})

describe('lidarrExternalAlbumId', () => {
  it('reads the id from any lidarr-* action', () => {
    expect(lidarrExternalAlbumId({ 'lidarr-3': { externalId: 55 } })).toBe(55)
    expect(lidarrExternalAlbumId({ plex: { externalId: 55 } })).toBeNull()
    expect(lidarrExternalAlbumId(null)).toBeNull()
  })
})

describe('isStuckCandidate', () => {
  it('only considers old, dispatched, unconfirmed, undismissed requests', () => {
    expect(isStuckCandidate(req())).toBe(true)
    expect(isStuckCandidate(req({ createdAt: new Date() }))).toBe(false)
    expect(isStuckCandidate(req({ status: 'failed' }))).toBe(false)
    expect(isStuckCandidate(req({ libraryConfirmedAt: new Date() }))).toBe(false)
    expect(isStuckCandidate(req({ dismissedAt: new Date() }))).toBe(false)
  })
})

describe('stuckInLidarrReason', () => {
  const monitoredArtist = new Map([['a1', artist(5, 'a1', true)]])

  it('flags an unmonitored album', async () => {
    const r = await stuckInLidarrReason(req(), monitoredArtist, lookupOf([album(10, false)]))
    expect(r?.reason).toBe('album_unmonitored')
  })

  it('flags a monitored album under an unmonitored artist', async () => {
    const artists = new Map([['a1', artist(5, 'a1', false)]])
    const r = await stuckInLidarrReason(req(), artists, lookupOf([album(10, true)]))
    expect(r?.reason).toBe('artist_unmonitored')
  })

  it('returns null when both are monitored (just waiting on a release)', async () => {
    expect(
      await stuckInLidarrReason(req(), monitoredArtist, lookupOf([album(10, true)])),
    ).toBeNull()
  })

  it('never reports a failed Lidarr lookup as missing', async () => {
    const failing: AlbumLookup = {
      getAlbum: async () => {
        throw new Error('The operation was aborted')
      },
      resolveReleaseGroup: async () => null,
    }
    expect(await stuckInLidarrReason(req(), monitoredArtist, failing)).toBeNull()
  })

  it('follows a re-keyed (merged) release-group to the replacement album', async () => {
    const replacement = album(11, false, 'rg-merged')
    const r = await stuckInLidarrReason(req(), monitoredArtist, lookupOf([], replacement))
    expect(r?.reason).toBe('album_unmonitored')
    expect(r?.album?.id).toBe(11)
  })

  it('reports missing artist/album but never as auto-repairable', async () => {
    const none = await stuckInLidarrReason(req(), new Map(), lookupOf([]))
    expect(none?.reason).toBe('artist_missing')
    const gone = await stuckInLidarrReason(req(), monitoredArtist, lookupOf([]))
    expect(gone?.reason).toBe('album_missing')
    expect(isAutoRepairable('artist_missing')).toBe(false)
    expect(isAutoRepairable('album_missing')).toBe(false)
    expect(isAutoRepairable('album_unmonitored')).toBe(true)
  })
})

describe('lidarrAlbumLookup.resolveReleaseGroup', () => {
  it('follows Lidarr lookup redirects for merged release-groups', async () => {
    const merged = album(11, false, 'rg-merged')
    const client = {
      getAlbum: vi.fn(async () => null),
      getAlbumByForeignId: vi.fn(async (mbid: string) => (mbid === 'rg-merged' ? merged : null)),
      lookupAlbum: vi.fn(async () => [{ title: 'A', foreignAlbumId: 'rg-merged' }] as never),
    }
    expect(await lidarrAlbumLookup(client).resolveReleaseGroup('rg-old')).toBe(merged)
    expect(client.lookupAlbum).toHaveBeenCalledWith('lidarr:rg-old')
  })
})

describe('repairStuckLidarrRequests', () => {
  function client() {
    return {
      getArtists: vi.fn(async () => [artist(5, 'a1', false)]),
      getAlbum: vi.fn(async () => album(10, false)),
      getAlbumByForeignId: vi.fn(async () => null),
      lookupAlbum: vi.fn(async () => []),
      setArtistsMonitored: vi.fn(async () => []),
      setAlbumsMonitored: vi.fn(async () => []),
      triggerCommand: vi.fn(async () => ({})),
    }
  }

  it('dry run reports without writing', async () => {
    const c = client()
    const report = await repairStuckLidarrRequests(c, [req()], { dryRun: true })
    expect(report.stuck).toHaveLength(1)
    expect(report.repaired).toBe(0)
    expect(c.setAlbumsMonitored).not.toHaveBeenCalled()
    expect(c.triggerCommand).not.toHaveBeenCalled()
  })

  it('re-monitors album + artist and runs one batched search', async () => {
    const c = client()
    const report = await repairStuckLidarrRequests(c, [req(), req({ id: 2 })], { dryRun: false })
    expect(report.repaired).toBe(1)
    expect(c.setArtistsMonitored).toHaveBeenCalledWith([5], true)
    expect(c.setAlbumsMonitored).toHaveBeenCalledWith([10], true)
    expect(c.triggerCommand).toHaveBeenCalledTimes(1)
    expect(c.triggerCommand).toHaveBeenCalledWith('AlbumSearch', { albumIds: [10] })
  })
})
