// @vitest-environment node
import { describe, expect, it } from 'vitest'
import {
  censoredTitleMatcher,
  stripFeaturing,
  uncensoredWords,
} from '@/core/targets/playlist-match'

describe('stripFeaturing', () => {
  it('drops feat./with credits and keeps case', () => {
    expect(stripFeaturing('I LIKE IT (feat. Loe Shimmy)')).toBe('I LIKE IT')
    expect(stripFeaturing('Different Species (feat. Gunna)')).toBe('Different Species')
    expect(stripFeaturing('Song [with Someone]')).toBe('Song')
    expect(stripFeaturing('Song feat. Someone')).toBe('Song')
  })

  it('leaves other parentheticals alone', () => {
    expect(stripFeaturing('Plain (Remix)')).toBe('Plain (Remix)')
  })
})

describe('censoredTitleMatcher', () => {
  it('matches one letter per asterisk', () => {
    const m = censoredTitleMatcher('Ni**as In Paris')
    expect(m?.('Niggas in Paris')).toBe(true)
    expect(m?.('Niggas in Paris (Live)')).toBe(false)
    expect(m?.('Nias In Paris')).toBe(false)
  })

  it('returns null for uncensored titles', () => {
    expect(censoredTitleMatcher('Paris')).toBeNull()
  })

  it('builds query text from the uncensored words', () => {
    expect(uncensoredWords('Ni**as In Paris')).toBe('In Paris')
  })
})
