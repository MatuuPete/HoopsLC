import type { Award } from './awards'
import type { Big3 } from './big3'

export type Position = 'PG' | 'SG' | 'SF' | 'PF' | 'C'

export const POSITIONS: Position[] = ['PG', 'SG', 'SF', 'PF', 'C']

export type XTier = 'standard' | 'legend'

/** Offense + Defense must equal exactly `statTotal` for an X Player of that tier. */
export const X_TIERS: Record<XTier, { label: string; shortLabel: string; statTotal: number }> = {
  standard: { label: 'X Player', shortLabel: 'X', statTotal: 450 },
  legend: { label: 'Legend X', shortLabel: 'LX', statTotal: 500 },
}

export interface Player {
  id: string
  name: string
  positions: Position[]
  isXPlayer: boolean
  /** Set only for X Players; null for regular players. */
  xTier: XTier | null
  baseSalary: number
  currentSalary: number
  offense: number
  defense: number
  catalogPlayerId: string | null
  /**
   * X Players only: the team whose Team Big 3 they can join. Catalog
   * players take their team from the catalog instead.
   */
  team?: string | null
  /**
   * X Players only: the X Pool entry this player was added from. Its name,
   * team, positions and stats then follow the pool; null for custom X Players.
   */
  xPoolId?: string | null
}

export interface LineupSlot {
  position: Position
  player: Player
}

/**
 * A point-in-time snapshot of one slot in a saved lineup. Values are copied
 * from the player at save time so a saved lineup keeps rendering what it was
 * even after catalog prices or stats change.
 */
export interface SavedLineupSlot {
  position: Position
  /**
   * The owned player this slot was filled with. Used to lock that player out
   * of future lineups. Optional only for back-compat with lineups saved
   * before this field existed — those contribute nothing to the locked set.
   */
  playerId?: string
  name: string
  isXPlayer: boolean
  /** Absent on lineups saved before Legend X existed — those are standard. */
  xTier?: XTier
  currentSalary: number
  baseSalary: number
  /** Offense and defense include any award bonus the player had at save time. */
  offense: number
  defense: number
  /** Absent when the player had no award, or on lineups saved before awards existed. */
  award?: Award
  /** The team whose Big 3 the player was part of at save time; offense/defense include its bonus. */
  big3Team?: string
  /** The player was in the Super Big 3 at save time; offense/defense include its bonus. */
  superBig3?: boolean
}

/** Bench spots a lineup can have on top of the starting five. */
export const MAX_BENCH_SIZE = 6

/**
 * How much the bench counts when the builder ranks lineups. Some games give
 * the bench real minutes (for example ones played without props equipment),
 * so a deeper bench is worth giving up some starting-five power for.
 */
export type BenchTier = 'starters' | 'rotation' | 'deep'

export const BENCH_TIERS: BenchTier[] = ['starters', 'rotation', 'deep']

export const BENCH_TIER_INFO: Record<
  BenchTier,
  { level: 1 | 2 | 3; label: string; minutes: string; summary: string }
> = {
  starters: {
    level: 1,
    label: 'Starters first',
    minutes: 'Bench breaks ties',
    summary: 'The strongest five comes first; the bench gets the best of what is left.',
  },
  rotation: {
    level: 2,
    label: 'Rotation',
    minutes: 'Bench counts half',
    summary: 'Each bench player counts half as much as a starter, so the cap is shared between both.',
  },
  deep: {
    level: 3,
    label: 'Deep bench',
    minutes: 'Bench counts fully',
    summary: 'Every bench player counts as much as a starter: the strongest whole team that fits.',
  },
}

/**
 * A point-in-time snapshot of one bench player in a saved lineup, copied at
 * save time like SavedLineupSlot. Bench players are never X Players and have
 * no slot, so they keep every position they can play instead.
 */
export interface SavedBenchPlayer {
  playerId: string
  name: string
  positions: Position[]
  currentSalary: number
  baseSalary: number
  /** Offense and defense include any award bonus the player had at save time. */
  offense: number
  defense: number
  award?: Award
  big3Team?: string
}

export type ObjectiveMode = 'power' | 'stats'

export interface LineupPreferences {
  requiredPlayerIds: string[]
  unavailablePlayerIds: string[]
  objectiveMode: ObjectiveMode
  offenseWeight: number
  /**
   * Bench spots to fill after the starting five; 0 or absent means no bench.
   * benchTier sets how much the bench counts against the starting five; both
   * share the same cap. Each bench player backs up a
   * different position, so five cover PG, SG, SF, PF and C; a sixth is anyone.
   */
  benchSize?: number
  /**
   * How much the bench counts (see BenchTier). Absent means 'starters': the
   * starting five always ranks first and the bench only breaks ties.
   */
  benchTier?: BenchTier
  /**
   * Regular players forced onto the bench, like requiredPlayerIds is for the
   * starting five. Ignored when there is no bench; X Players are skipped.
   */
  preferredBenchPlayerIds?: string[]
  /**
   * A Legend X event: the lineup may field one more X Player on top of the
   * usual one, as long as one of the two is a Legend X. Absent means off.
   */
  extraLegendX?: boolean
  /**
   * Team Big 3: three of a team's stars in one lineup (starters or bench)
   * each get +25% of their base ratings. `stars` maps catalogPlayerId to team
   * (see big3Stars); `maxCount` is how many Big 3s may count (0-2). Absent
   * means off. `locked` trios are always fielded (up to maxCount of them);
   * any Big 3 left over is the builder's pick.
   */
  big3?: { maxCount: number; stars: Map<string, string>; locked?: Big3[] }
  /**
   * Super Big 3: three starters of any team each get +22% of their base
   * ratings. With `lockedIds` (three player ids) those players start and get
   * it; with none, the builder picks the best three. Absent means off. Never
   * set together with `big3`.
   */
  superBig3?: { lockedIds: string[] }
}

export interface LineupSuccess {
  success: true
  slots: LineupSlot[]
  /** Regular players only; empty when no bench was asked for. */
  bench: Player[]
  /** The Big 3s this lineup counts; empty when it has none or the bonus is off. */
  big3s: Big3[]
  /** The three starters getting the Super Big 3 bonus; empty when it's off. */
  superBig3: string[]
  /** Starters plus bench: everything that counts against the cap. */
  totalBaseSalary: number
  /** Starting five only. */
  totalCurrentSalary: number
  remainingCap: number
}

export interface LineupMissingPosition {
  success: false
  reason: 'missing_position'
  missingPositions: Position[]
}

export interface LineupCapTooLow {
  success: false
  reason: 'cap_too_low'
  cheapestPossibleBaseSalary: number
  closestLineup: LineupSlot[]
  closestBench: Player[]
  closestTotalCurrentSalary: number
}

export interface LineupNoValidXSlot {
  success: false
  reason: 'no_valid_x_slot'
  positionsWithoutXPlayer: Position[]
  positionsWithoutRegularPlayer: Position[]
}

export interface LineupRequiredPlayersConflict {
  success: false
  reason: 'required_players_conflict'
  conflictingPlayerIds: string[]
}

/** More X Players are set to Start than the X Player limit allows. */
export interface LineupXPlayersConflict {
  success: false
  reason: 'x_players_conflict'
  conflictingPlayerIds: string[]
  extraLegendX: boolean
}

/** A starting five exists, but not enough regular players are left to fill the bench. */
export interface LineupBenchTooSmall {
  success: false
  reason: 'bench_too_small'
  requestedBenchSize: number
  maxBenchSize: number
}

/** More players are preferred for the bench than it has spots. */
export interface LineupBenchPreferredOverflow {
  success: false
  reason: 'bench_preferred_overflow'
  preferredCount: number
  benchSize: number
}

/**
 * The players set to Bench can't each back up a different position (for
 * example two centers on a two-player bench).
 */
export interface LineupBenchPreferredPositions {
  success: false
  reason: 'bench_preferred_positions'
  playerIds: string[]
}

/** A locked Super Big 3 player is set to Out or already in a saved lineup. */
export interface LineupSuperBig3Unavailable {
  success: false
  reason: 'super_big3_unavailable'
  playerIds: string[]
}

/**
 * A locked Team Big 3 can't be fielded: a player is set to Out, already in a
 * saved lineup, or no longer able to join that team's Big 3.
 */
export interface LineupBig3LockedUnavailable {
  success: false
  reason: 'big3_locked_unavailable'
  playerIds: string[]
}

export type LineupResult =
  | LineupSuccess
  | LineupMissingPosition
  | LineupCapTooLow
  | LineupNoValidXSlot
  | LineupRequiredPlayersConflict
  | LineupXPlayersConflict
  | LineupBenchTooSmall
  | LineupBenchPreferredOverflow
  | LineupBenchPreferredPositions
  | LineupSuperBig3Unavailable
  | LineupBig3LockedUnavailable
