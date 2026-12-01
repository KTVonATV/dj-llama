// @vitest-environment node
import { describe, expect, it, vi } from 'vitest'
import type { LidarrAlbum, LidarrArtist } from '@/core/clients/lidarr'
import {
  isAutoRepairable,
  isStuckCandidate,
  lidarrExternalAlbumId,
  repairStuckLidarrRequests,
  STUCK_REQUEST_MIN_AGE_MS,
  stuckInLidarrReason,
} from '@/core/targets/lidarr-stuck'

const artist = (id: number, mbid: string, monitored: boolean) =>
  ({ id, artistName: `Artist ${id}`, foreignArtistId: mbid, monitored }) as LidarrArtist
const album = (id: number, monitored: boolean) =>
  ({ id, title: `Album ${id}`, foreignAlbumId: `rg-${id}`, monitored }) as LidarrAlbum

const old = new Date(Date.now() - STUCK_REQUEST_MIN_AGE_MS - 60_000)
const req = (over: Partial<Parameters<typeof isStuckCandidate>[0] & { id: number }> = {}) => ({
  id: 1,
  artistName: 'Artist',
  albumTitle: 'Album',
  status: 'dispatched',
  artistMbid: 'a1',
  targetActions: { 'lidarr-1': { status: 'added', externalId: 10 } } as Record<string, unknown>,
  createdAt: old,
  libraryConfirmedAt: null,
  dismissedAt: null,
  ...over,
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
  const getAlbums = (albums: LidarrAlbum[]) => async () => albums

  it('flags an unmonitored album', async () => {
    const artists = new Map([['a1', artist(5, 'a1', true)]])
    const r = await stuckInLidarrReason(req(), artists, getAlbums([album(10, false)]))
    expect(r?.reason).toBe('album_unmonitored')
  })

  it('flags a monitored album under an unmonitored artist', async () => {
    const artists = new Map([['a1', artist(5, 'a1', false)]])
    const r = await stuckInLidarrReason(req(), artists, getAlbums([album(10, true)]))
    expect(r?.reason).toBe('artist_unmonitored')
  })

  it('returns null when both are monitored (just waiting on a release)', async () => {
    const artists = new Map([['a1', artist(5, 'a1', true)]])
    expect(await stuckInLidarrReason(req(), artists, getAlbums([album(10, true)]))).toBeNull()
  })

  it('reports missing artist/album but never as auto-repairable', async () => {
    const none = await stuckInLidarrReason(req(), new Map(), getAlbums([]))
    expect(none?.reason).toBe('artist_missing')
    const artists = new Map([['a1', artist(5, 'a1', true)]])
    const gone = await stuckInLidarrReason(req(), artists, getAlbums([]))
    expect(gone?.reason).toBe('album_missing')
    expect(isAutoRepairable('artist_missing')).toBe(false)
    expect(isAutoRepairable('album_missing')).toBe(false)
    expect(isAutoRepairable('album_unmonitored')).toBe(true)
  })
})

describe('repairStuckLidarrRequests', () => {
  function client() {
    return {
      getArtists: vi.fn(async () => [artist(5, 'a1', false)]),
      getAlbums: vi.fn(async () => [album(10, false)]),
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
