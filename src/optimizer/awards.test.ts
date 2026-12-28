import { describe, it, expect } from 'vitest'
import { awardFor, effectiveDefense, effectiveOffense } from './awards'
import type { Player } from './types'

function makePlayer(name: string, overrides: Partial<Player> = {}): Player {
  return {
    id: name,
    name,
    positions: ['PG'],
    isXPlayer: false,
    xTier: null,
    baseSalary: 100,
    currentSalary: 100,
    offense: 200,
    defense: 100,
    catalogPlayerId: null,
    ...overrides,
  }
}

describe('awards', () => {
  it('looks up an award by player name, ignoring case and surrounding spaces', () => {
    expect(awardFor('Austin Reaves')).toMatchObject({ award: 'Player of the Month', offense: 5, defense: 0 })
    expect(awardFor('  austin reaves ')).toMatchObject({ award: 'Player of the Month', offense: 5, defense: 0 })
    expect(awardFor('Jayson Tatum')).toMatchObject({ award: 'Player of the Month', offense: 5, defense: 0 })
  })

  it('gives AJ Dybantsa Rookie of the Month, with or without periods in a name', () => {
    expect(awardFor('AJ Dybantsa')).toMatchObject({ award: 'Rookie of the Month', short: 'ROTM', offense: 5, defense: 0 })
    expect(awardFor('A.J. Dybantsa')).toMatchObject({ award: 'Rookie of the Month', offense: 5, defense: 0 })
    expect(awardFor('Yaxel Lendeborg')).toBeNull()
    expect(effectiveOffense(makePlayer('A.J.  Dybantsa', { offense: 150 }))).toBe(155)
  })

  it('returns null for players without an award', () => {
    expect(awardFor('Stephen Curry')).toBeNull()
    expect(awardFor('Victor Wembanyama')).toBeNull()
    expect(awardFor('Giannis Antetokounmpo')).toBeNull()
  })

  it('adds the award bonus to offense and defense', () => {
    const reaves = makePlayer('Austin Reaves', { offense: 180, defense: 120 })
    expect(effectiveOffense(reaves)).toBe(185)
    expect(effectiveDefense(reaves)).toBe(120)
  })

  it('leaves players without an award unchanged', () => {
    const curry = makePlayer('Stephen Curry', { offense: 267, defense: 121 })
    expect(effectiveOffense(curry)).toBe(267)
    expect(effectiveDefense(curry)).toBe(121)
  })
})
