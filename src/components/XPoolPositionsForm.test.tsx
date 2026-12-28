// @vitest-environment jsdom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Player } from '../optimizer/types'
import { PlayerTable } from './PlayerTable'
import { XPoolPositionsForm } from './XPoolPositionsForm'

const lebron: Player = {
  id: 'lx',
  name: 'LeBron James',
  positions: ['SF', 'PF'],
  isXPlayer: true,
  xTier: 'legend',
  baseSalary: 999,
  currentSalary: 999,
  offense: 280,
  defense: 220,
  catalogPlayerId: null,
  team: 'LAL',
  xPoolId: 'pool-1',
}

let host: HTMLDivElement
let root: Root

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  host = document.body.appendChild(document.createElement('div'))
  root = createRoot(host)
})

afterEach(async () => {
  await act(async () => root.unmount())
  host.remove()
  vi.unstubAllGlobals()
})

async function click(match: (b: HTMLButtonElement) => boolean) {
  const button = [...host.querySelectorAll('button')].find(match)
  if (!button) throw new Error('button not found')
  await act(async () => button.click())
}

const text = (label: string) => (b: HTMLButtonElement) => b.textContent === label

describe('editing an X Pool player', () => {
  it('has an edit button on their roster row', async () => {
    const onEdit = vi.fn()
    await act(async () => root.render(<PlayerTable players={[lebron]} onEdit={onEdit} onDelete={() => {}} />))
    await click((b) => b.getAttribute('aria-label') === 'Edit LeBron James')
    expect(onEdit).toHaveBeenCalledWith(lebron)
  })

  it('saves the toggled positions in court order', async () => {
    const onSubmit = vi.fn().mockResolvedValue(undefined)
    await act(async () => root.render(<XPoolPositionsForm player={lebron} onSubmit={onSubmit} onCancel={() => {}} />))
    await click(text('PG'))
    await click(text('PF'))
    await click(text('Save changes'))
    expect(onSubmit).toHaveBeenCalledWith(['PG', 'SF'])
  })

  it("can't be saved without a position", async () => {
    const onSubmit = vi.fn()
    await act(async () => root.render(<XPoolPositionsForm player={lebron} onSubmit={onSubmit} onCancel={() => {}} />))
    await click(text('SF'))
    await click(text('PF'))
    await click(text('Save changes'))
    expect(onSubmit).not.toHaveBeenCalled()
  })
})
