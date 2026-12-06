import { supabase } from '../lib/supabaseClient'
import { BENCH_TIERS, MAX_BENCH_SIZE, type BenchTier, type ObjectiveMode } from '../optimizer/types'
import type { Big3, Big3Mode } from '../optimizer/big3'
import type { PlayerRoleLists } from '../optimizer/playerRoles'

const DEFAULT_CAP = 3000

interface Settings {
  salaryCap: number
  requiredPlayerIds: string[]
  unavailablePlayerIds: string[]
  objectiveMode: ObjectiveMode
  offenseWeight: number
  savedLineupCount: number
  benchEnabled: boolean
  benchSize: number
  benchTier: BenchTier
  preferredBenchPlayerIds: string[]
  legendEventEnabled: boolean
  big3Mode: Big3Mode
  /** How many Team Big 3s count, when big3Mode is 'team'. */
  big3Count: number
  /** A locked Super Big 3; empty means the builder picks it. */
  superBig3PlayerIds: string[]
  /** Locked Team Big 3s; empty means the builder picks them. */
  teamBig3Locks: Big3[]
}

export async function getSettings(): Promise<Settings> {
  const { data, error } = await supabase
    .from('settings')
    .select(
      'salary_cap, required_player_ids, unavailable_player_ids, objective_mode, offense_weight, saved_lineup_count, bench_enabled, bench_size, bench_tier, preferred_bench_player_ids, legend_event_enabled, big3_count, big3_mode, super_big3_player_ids, team_big3_locks',
    )
    .maybeSingle()
  if (error) throw error
  return {
    salaryCap: data?.salary_cap ?? DEFAULT_CAP,
    requiredPlayerIds: data?.required_player_ids ?? [],
    unavailablePlayerIds: data?.unavailable_player_ids ?? [],
    objectiveMode: (data?.objective_mode as ObjectiveMode) ?? 'power',
    offenseWeight: data?.offense_weight ?? 0.5,
    savedLineupCount: data?.saved_lineup_count ?? 0,
    benchEnabled: data?.bench_enabled ?? false,
    benchSize: data?.bench_size ?? MAX_BENCH_SIZE,
    benchTier: BENCH_TIERS.includes(data?.bench_tier as BenchTier) ? (data?.bench_tier as BenchTier) : 'starters',
    preferredBenchPlayerIds: data?.preferred_bench_player_ids ?? [],
    legendEventEnabled: data?.legend_event_enabled ?? false,
    big3Mode: (data?.big3_mode as Big3Mode) ?? 'off',
    big3Count: data?.big3_count ?? 0,
    superBig3PlayerIds: data?.super_big3_player_ids ?? [],
    teamBig3Locks: (data?.team_big3_locks as Big3[] | null) ?? [],
  }
}

export async function setSalaryCap(userId: string, salaryCap: number): Promise<void> {
  const { error } = await supabase.from('settings').upsert({ user_id: userId, salary_cap: salaryCap })
  if (error) throw error
}

export async function setObjectiveMode(userId: string, objectiveMode: ObjectiveMode): Promise<void> {
  const { error } = await supabase.from('settings').upsert({ user_id: userId, objective_mode: objectiveMode })
  if (error) throw error
}

export async function setOffenseWeight(userId: string, offenseWeight: number): Promise<void> {
  const { error } = await supabase.from('settings').upsert({ user_id: userId, offense_weight: offenseWeight })
  if (error) throw error
}

export async function setSavedLineupCount(userId: string, savedLineupCount: number): Promise<void> {
  const { error } = await supabase
    .from('settings')
    .upsert({ user_id: userId, saved_lineup_count: savedLineupCount })
  if (error) throw error
}

export async function setBenchEnabled(userId: string, benchEnabled: boolean): Promise<void> {
  const { error } = await supabase.from('settings').upsert({ user_id: userId, bench_enabled: benchEnabled })
  if (error) throw error
}

export async function setBenchSize(userId: string, benchSize: number): Promise<void> {
  const { error } = await supabase.from('settings').upsert({ user_id: userId, bench_size: benchSize })
  if (error) throw error
}

export async function setBenchTier(userId: string, benchTier: BenchTier): Promise<void> {
  const { error } = await supabase.from('settings').upsert({ user_id: userId, bench_tier: benchTier })
  if (error) throw error
}

export async function setLegendEventEnabled(userId: string, legendEventEnabled: boolean): Promise<void> {
  const { error } = await supabase
    .from('settings')
    .upsert({ user_id: userId, legend_event_enabled: legendEventEnabled })
  if (error) throw error
}

/** Saves the Big 3 mode and Team Big 3 count together, so they never disagree. */
export async function setBig3(userId: string, big3Mode: Big3Mode, big3Count: number): Promise<void> {
  const { error } = await supabase
    .from('settings')
    .upsert({ user_id: userId, big3_mode: big3Mode, big3_count: big3Count })
  if (error) throw error
}

export async function setTeamBig3Locks(userId: string, locks: Big3[]): Promise<void> {
  const { error } = await supabase.from('settings').upsert({ user_id: userId, team_big3_locks: locks })
  if (error) throw error
}

export async function setSuperBig3PlayerIds(userId: string, ids: string[]): Promise<void> {
  const { error } = await supabase.from('settings').upsert({ user_id: userId, super_big3_player_ids: ids })
  if (error) throw error
}

/** Saves all three player-role lists in one write, so a role change never leaves them half-updated. */
export async function setPlayerRoles(userId: string, lists: PlayerRoleLists): Promise<void> {
  const { error } = await supabase.from('settings').upsert({
    user_id: userId,
    required_player_ids: lists.requiredPlayerIds,
    preferred_bench_player_ids: lists.preferredBenchPlayerIds,
    unavailable_player_ids: lists.unavailablePlayerIds,
  })
  if (error) throw error
}
