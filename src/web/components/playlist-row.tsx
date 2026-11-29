import type { ReactNode } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { strategyPolicy } from '@/core/playlists/policy'
import { getSeasonalPreset } from '@/core/playlists/seasonal-presets'
import type { PlaylistRow as PlaylistRowData } from '../lib/api'
import {
  formatPlaylistRelativeTime,
  formatSchedule,
  STATUS_BADGES,
  strategyBadge,
} from '../lib/playlist-format'
import { ImportSourceBadge } from './import-playlist'
import { PlaylistCover } from './playlist-cover'
import {
  EnabledToggle,
  GenerateButton,
  type PlaylistMenuOptions,
  PushToPlexButton,
  usePlaylistMenu,
} from './playlist-row-actions'
import { ActionMenu } from './ui/action-menu'

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

// Seasonal rows are pushed and torn down by the server's seasonal tick, so
// instead of a schedule they show when they're live.
function seasonalWindowText(playlist: PlaylistRowData): string | null {
  const window =
    playlist.config?.windowOverride ?? getSeasonalPreset(playlist.config?.presetKey)?.window
  if (!window) return null
  return `Automatic · ${MONTHS[window.startMonth - 1]} ${window.startDay} – ${MONTHS[window.endMonth - 1]} ${window.endDay}`
}

// Per-row "how it's made" line for the built-in strategies.
export function describePlaylist(row: PlaylistRowData): string | null {
  switch (row.strategy) {
    case 'daily_mix':
      return 'Genre-based mix from your own library'
    case 'weekly_digest':
      return 'From your last 7 days of listening'
    case 'rediscover':
      return "Artists you haven't played in 30+ days"
    case 'genre_focus':
      return row.config?.genre ? `Genre: ${row.config.genre}` : 'Deep dive into a genre'
    case 'mood_mix':
      return row.config?.mood ? `Mood: ${row.config.mood}` : 'Tracks matching a mood'
    default:
      return row.description
  }
}

function Pill({ className, children }: { className: string; children: ReactNode }) {
  return (
    <span
      className={`shrink-0 text-micro-lg font-medium px-2 py-0.5 rounded-full whitespace-nowrap ${className}`}
    >
      {children}
    </span>
  )
}

// The one playlist row used everywhere on the Playlists page (and the admin
// all-users list): cover, name + type/status pills, a single meta line, one
// labeled primary action, the on/off switch where it applies, and every
// other action in a labeled "⋯" menu. Replaces the old PlaylistCard grid
// plus three hand-rolled row layouts, each with its own strip of unlabeled
// icon buttons.
export function PlaylistRow({
  playlist,
  onChanged,
  menu,
  owner,
  generateFn,
  enabledUpdateFn,
  enabledQueryKey,
  extra,
}: {
  playlist: PlaylistRowData
  onChanged: () => void
  menu: PlaylistMenuOptions
  /** Admin all-users view: owner username; also makes the row non-navigable. */
  owner?: string
  generateFn?: (id: number) => Promise<unknown>
  enabledUpdateFn?: (id: number, enabled: boolean) => Promise<unknown>
  enabledQueryKey?: readonly unknown[]
  /** Extra line under the meta (e.g. seasonal window controls). */
  extra?: ReactNode
}) {
  const navigate = useNavigate()
  const { items, dialogs } = usePlaylistMenu(playlist, menu)
  const section = strategyPolicy(playlist.strategy).section
  const typeBadge = strategyBadge(playlist.strategy)
  const seasonal = section === 'seasonal'
  // Seasonal 'pending_review' only means "out of season" -- not something to review.
  const statusBadge = seasonal ? undefined : STATUS_BADGES[playlist.status]
  const pendingReview = playlist.status === 'pending_review' && section === 'custom'
  // Daily Mix is always on and seasonal rows are switched by their preset,
  // so neither gets its own toggle here.
  const showToggle = section !== 'daily-mix' && section !== 'seasonal'
  const href = owner ? null : `/playlists/${playlist.id}`
  const description = describePlaylist(playlist)

  const meta: string[] = []
  if (playlist.trackCount != null) {
    meta.push(
      section === 'imported'
        ? `${playlist.trackCount} in Plex`
        : `${playlist.trackCount} ${playlist.trackCount === 1 ? 'track' : 'tracks'}`,
    )
  }
  if (seasonal) {
    const windowText = seasonalWindowText(playlist)
    if (windowText) meta.push(windowText)
  } else {
    meta.push(formatSchedule(playlist.schedule))
  }
  if (!seasonal || playlist.lastGeneratedAt) {
    meta.push(
      playlist.lastGeneratedAt
        ? `Updated ${formatPlaylistRelativeTime(playlist.lastGeneratedAt, 'never')}`
        : 'Not generated yet',
    )
  }
  if (!seasonal && playlist.status === 'pending_review' && playlist.reviewExpiresAt) {
    meta.push(`Expires ${formatPlaylistRelativeTime(playlist.reviewExpiresAt, 'never')}`)
  }

  return (
    <>
      {/* biome-ignore lint/a11y/useKeyWithClickEvents lint/a11y/noStaticElementInteractions: mouse convenience only -- the playlist name is the keyboard-reachable link */}
      <div
        onClick={href ? () => navigate(href) : undefined}
        className={`flex flex-wrap items-center gap-x-3 gap-y-2 py-3 px-3 -mx-3 rounded-lg transition-colors ${
          href ? 'cursor-pointer hover:bg-surface' : ''
        } ${playlist.enabled ? '' : 'opacity-70'}`}
      >
        <div className="flex items-center gap-3 flex-1 min-w-[14rem]">
          <PlaylistCover
            name={playlist.name}
            coverUrl={playlist.coverUrl}
            collageUrls={playlist.collageUrls}
            size={11}
          />
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-1.5 min-w-0">
              {href ? (
                <Link
                  to={href}
                  onClick={(e) => e.stopPropagation()}
                  className="font-medium text-sm text-text truncate hover:text-accent transition-colors"
                  title={playlist.name}
                >
                  {playlist.name}
                </Link>
              ) : (
                <span className="font-medium text-sm text-text truncate" title={playlist.name}>
                  {playlist.name}
                </span>
              )}
              <Pill className={typeBadge.className}>{typeBadge.label}</Pill>
              {statusBadge && <Pill className={statusBadge.className}>{statusBadge.label}</Pill>}
              {!playlist.enabled && <Pill className="bg-muted/15 text-muted">Paused</Pill>}
            </div>
            <div className="flex items-center gap-1.5 mt-0.5 min-w-0 text-xs text-muted">
              {playlist.config?.importSource && (
                <ImportSourceBadge
                  source={playlist.config.importSource}
                  url={playlist.config.importPlaylistId}
                />
              )}
              {owner && <span className="text-text font-medium shrink-0">{owner} ·</span>}
              <span className="truncate">{meta.join(' · ')}</span>
            </div>
            {description && <p className="text-xs text-muted/80 truncate mt-0.5">{description}</p>}
            {extra}
          </div>
        </div>

        {/* biome-ignore lint/a11y/useKeyWithClickEvents lint/a11y/noStaticElementInteractions: stops action clicks from opening the row */}
        <div
          className="flex items-center gap-2 ml-auto shrink-0"
          onClick={(e) => e.stopPropagation()}
        >
          {seasonal ? null : pendingReview ? (
            <PushToPlexButton playlistId={playlist.id} onPushed={onChanged} />
          ) : (
            <GenerateButton
              playlistId={playlist.id}
              onGenerated={onChanged}
              generateFn={generateFn}
              title={section === 'imported' ? 'Re-sync from the source playlist now' : undefined}
            />
          )}
          {showToggle && (
            <EnabledToggle
              playlistId={playlist.id}
              enabled={playlist.enabled}
              updateFn={enabledUpdateFn}
              queryKey={enabledQueryKey}
            />
          )}
          <ActionMenu label={`More actions for ${playlist.name}`} items={items} />
        </div>
      </div>
      {dialogs}
    </>
  )
}
