import { useState, type FormEvent } from 'react'
import { POSITIONS, type Player, type Position } from '../optimizer/types'
import { ReadOnlyStat } from './CatalogPlayerSalaryForm'
import { Field, FormCard, PositionPicker, buttonPrimary, buttonSecondary } from './ui'

interface XPoolPositionsFormProps {
  player: Player
  onSubmit: (positions: Position[]) => Promise<void>
  onCancel: () => void
}

/** Edits an X Pool player's positions, the only thing on them that doesn't have to match the pool. */
export function XPoolPositionsForm({ player, onSubmit, onCancel }: XPoolPositionsFormProps) {
  const [positions, setPositions] = useState<Position[]>(player.positions)
  const [submitting, setSubmitting] = useState(false)
  const [submitError, setSubmitError] = useState<string | null>(null)

  const positionsValid = positions.length > 0

  function togglePosition(position: Position) {
    setPositions((current) =>
      POSITIONS.filter((p) => (p === position ? !current.includes(p) : current.includes(p))),
    )
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault()
    if (!positionsValid) return
    setSubmitting(true)
    setSubmitError(null)
    try {
      await onSubmit(positions)
    } catch (err) {
      setSubmitError(err instanceof Error ? err.message : 'Failed to save player')
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <FormCard eyebrow="Edit positions" title={player.name} onClose={onCancel}>
      <form onSubmit={handleSubmit} className="flex flex-col gap-5">
        <div className="grid grid-cols-3 gap-4 rounded-lg border border-border bg-bg px-4 py-3">
          <ReadOnlyStat label="Team" value={player.team ?? '—'} />
          <ReadOnlyStat label="Offense" value={player.offense} />
          <ReadOnlyStat label="Defense" value={player.defense} />
        </div>

        <Field
          label="Positions"
          hint={
            positionsValid ? (
              "Only changes your roster. The next X Pool import that includes this player sets them back to the pool's."
            ) : (
              <span className="text-red-400">Select at least one position.</span>
            )
          }
        >
          <PositionPicker selected={positions} onToggle={togglePosition} />
        </Field>

        {submitError && <p className="text-sm text-red-400">{submitError}</p>}

        <div className="flex gap-2 border-t border-border pt-5">
          <button type="submit" disabled={submitting || !positionsValid} className={buttonPrimary}>
            {submitting ? 'Saving…' : 'Save changes'}
          </button>
          <button type="button" onClick={onCancel} className={buttonSecondary}>
            Cancel
          </button>
        </div>
      </form>
    </FormCard>
  )
}
