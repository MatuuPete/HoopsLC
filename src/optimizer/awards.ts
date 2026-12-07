import type { Player } from './types'

export interface Award {
  award: string
  /** Badge label, e.g. "POTW". */
  short: string
  offense: number
  defense: number
}

/** The awards currently given out. */
const AWARD_TYPES = {
  playerOfTheWeek: { award: 'Player of the Week', short: 'POTW' },
  rookieOfTheWeek: { award: 'Rookie of the Week', short: 'ROTW' },
  playerOfTheMonth: { award: 'Player of the Month', short: 'POTM' },
  rookieOfTheMonth: { award: 'Rookie of the Month', short: 'ROTM' },
} as const

/**
 * Current award holders and the stat bonus each one grants. Bonuses stack on
 * top of a player's catalog offense/defense everywhere stats are totalled, and
 * in both lineup optimization modes. Keyed by player name in nameKey form
 * (lower case, no periods) so catalog and hand-entered players both match,
 * "AJ" and "A.J." alike; update this table when the awards change. Awards
 * with no holder yet are simply left out.
 */
const AWARDS: Record<string, Award> = {
  'victor wembanyama': { ...AWARD_TYPES.playerOfTheMonth, offense: 5, defense: 0 },
  'giannis antetokounmpo': { ...AWARD_TYPES.playerOfTheMonth, offense: 5, defense: 0 },
  'aj dybantsa': { ...AWARD_TYPES.rookieOfTheMonth, offense: 5, defense: 0 },
  'yaxel lendeborg': { ...AWARD_TYPES.rookieOfTheMonth, offense: 5, defense: 0 },
  // Rookie of the Week: not awarded yet
  // Player of the Week: not awarded yet
}

/** A name as AWARDS keys it: lower case, periods dropped, spaces collapsed. */
function nameKey(name: string): string {
  return name.replace(/\./g, '').trim().replace(/\s+/g, ' ').toLowerCase()
}

export function awardFor(name: string): Award | null {
  return AWARDS[nameKey(name)] ?? null
}

/** Offense including any award bonus. */
export function effectiveOffense(player: Pick<Player, 'name' | 'offense'>): number {
  return player.offense + (awardFor(player.name)?.offense ?? 0)
}

/** Defense including any award bonus. */
export function effectiveDefense(player: Pick<Player, 'name' | 'defense'>): number {
  return player.defense + (awardFor(player.name)?.defense ?? 0)
}
