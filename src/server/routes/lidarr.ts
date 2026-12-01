import { Hono } from 'hono'
import { createLidarrClient } from '@/core/clients/lidarr'
import { repairStuckLidarrRequests, STUCK_REQUEST_MIN_AGE_MS } from '@/core/targets/lidarr-stuck'
import { throttledLidarrWrite } from '@/core/targets/lidarr-throttle'
import { logAndSanitize } from '@/core/validation'
import { listDispatchedUnconfirmedAlbumRequests } from '@/db/queries/requests'
import type { AppDependencies } from '@/server'
import { apiError } from '@/server/helpers/problem'
import { adminGuard } from '@/server/middleware/admin-guard'
import { lidarrAddSchema } from '@/server/schemas/lidarr'
import { zJson } from '@/server/schemas/validator'
import type { HonoEnv } from '@/server/types'

export function lidarrRoutes(deps: AppDependencies) {
  const router = new Hono<HonoEnv>()

  async function getClient() {
    const settings = await deps.getSettings()
    if (!settings?.lidarrUrl || !settings?.lidarrApiKey) {
      throw new Error('Lidarr not configured')
    }
    return createLidarrClient(
      settings.lidarrUrl as string,
      settings.lidarrApiKey as string,
      (settings.skipTlsVerify as boolean) ?? false,
    )
  }

  router.onError((err, c) => apiError(c, 500, logAndSanitize(err, 'lidarr-route')))

  router.get('/api/v1/lidarr/stats', adminGuard(deps.getUserById), async (c) => {
    const client = await getClient()
    const artists = await client.getArtists()
    return c.json({
      artists: artists.length,
      monitored: artists.filter((a) => a.monitored).length,
    })
  })

  router.get('/api/v1/lidarr/metadataprofiles', adminGuard(deps.getUserById), async (c) => {
    const client = await getClient()
    return c.json(await client.getMetadataProfiles())
  })

  router.get('/api/v1/lidarr/profiles', adminGuard(deps.getUserById), async (c) => {
    const client = await getClient()
    return c.json(await client.getQualityProfiles())
  })

  router.get('/api/v1/lidarr/rootfolders', adminGuard(deps.getUserById), async (c) => {
    const client = await getClient()
    return c.json(await client.getRootFolders())
  })

  router.post(
    '/api/v1/lidarr/add',
    adminGuard(deps.getUserById),
    zJson(lidarrAddSchema),
    async (c) => {
      const { foreignArtistId, artistName, qualityProfileId, metadataProfileId, rootFolderId } =
        c.req.valid('json')
      const client = await getClient()
      const artist = await client.addArtist(
        foreignArtistId,
        artistName,
        qualityProfileId ?? 1,
        metadataProfileId ?? 1,
        rootFolderId,
      )
      return c.json(artist)
    },
  )

  // Requests recorded as sent to Lidarr that Lidarr will never grab (album or
  // artist left unmonitored -- see core/targets/lidarr-stuck.ts). GET is a
  // dry-run report; POST re-monitors and searches the repairable ones.
  async function stuckRequests(dryRun: boolean) {
    const settings = await deps.getSettings()
    const client = await getClient()
    const candidates = await listDispatchedUnconfirmedAlbumRequests(
      deps.db,
      new Date(Date.now() - STUCK_REQUEST_MIN_AGE_MS),
    )
    const run = () => repairStuckLidarrRequests(client, candidates, { dryRun })
    return dryRun
      ? run()
      : throttledLidarrWrite(settings?.lidarrUrl as string, () => client.getCommands(), run)
  }

  router.get('/api/v1/lidarr/stuck-requests', adminGuard(deps.getUserById), async (c) =>
    c.json(await stuckRequests(true)),
  )

  router.post('/api/v1/lidarr/stuck-requests/repair', adminGuard(deps.getUserById), async (c) =>
    c.json(await stuckRequests(false)),
  )

  return router
}
