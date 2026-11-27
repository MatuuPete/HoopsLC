import { describe, expect, it } from 'vitest'
import { blocksToHtml, blocksToPlain, layoutPage, parseDelimited, type PositionedText } from './textBlocks'

describe('parseDelimited', () => {
  it('handles quotes, escaped quotes, newlines in cells and CRLF', () => {
    const csv = '﻿Name,Note\r\n"Doe, Jane","said ""hi""\nthen left"\r\nBob,\r\n'
    expect(parseDelimited(csv, ',')).toEqual([
      ['Name', 'Note'],
      ['Doe, Jane', 'said "hi"\nthen left'],
      ['Bob', ''],
    ])
  })

  it('reads TSV and drops blank lines', () => {
    expect(parseDelimited('a\tb\n\n1\t2', '\t')).toEqual([
      ['a', 'b'],
      ['1', '2'],
    ])
  })
})

/** A run of text at (x, y), 10pt, with a 5pt average character width. */
function run(str: string, x: number, y: number): PositionedText {
  return { str, x, y, width: str.length * 5, size: 10 }
}

describe('layoutPage', () => {
  it('keeps prose as text and finds a table under it', () => {
    const blocks = layoutPage([
      run('Weekly report', 50, 700),
      run('Player', 50, 660),
      run('PTS', 200, 660),
      run('REB', 300, 660),
      run('Jalen Brunson', 50, 645),
      run('31', 200, 645),
      run('4', 305, 645),
      run('Luka', 50, 630),
      run('Doncic', 75, 630),
      run('28', 200, 630),
      run('9', 305, 630),
    ])
    expect(blocks).toEqual([
      { type: 'text', text: 'Weekly report' },
      {
        type: 'table',
        rows: [
          ['Player', 'PTS', 'REB'],
          ['Jalen Brunson', '31', '4'],
          ['Luka Doncic', '28', '9'],
        ],
      },
    ])
  })

  it('aligns a row with an empty cell to the right column', () => {
    const blocks = layoutPage([
      run('Name', 50, 500),
      run('Team', 200, 500),
      run('Age', 300, 500),
      run('Giannis', 50, 485),
      run('29', 300, 485),
    ])
    expect(blocks).toEqual([
      {
        type: 'table',
        rows: [
          ['Name', 'Team', 'Age'],
          ['Giannis', '', '29'],
        ],
      },
    ])
  })

  it('splits a single run with wide spaces into columns', () => {
    const blocks = layoutPage([run('Item      Qty', 50, 400), run('Ball      2', 50, 385)])
    expect(blocks).toEqual([
      {
        type: 'table',
        rows: [
          ['Item', 'Qty'],
          ['Ball', '2'],
        ],
      },
    ])
  })

  it('treats a lone two-column line as text', () => {
    expect(layoutPage([run('Total', 50, 300), run('42', 300, 300)])).toEqual([
      { type: 'text', text: 'Total   42' },
    ])
  })
})

describe('clipboard formats', () => {
  const blocks = [
    { type: 'text' as const, text: 'Box <score>' },
    { type: 'table' as const, rows: [['A', 'B\tC'], ['1', '2']] },
  ]

  it('writes tables as tab-separated text', () => {
    expect(blocksToPlain(blocks)).toBe('Box <score>\n\nA\tB C\n1\t2')
  })

  it('writes tables as escaped HTML tables', () => {
    const html = blocksToHtml(blocks)
    expect(html).toContain('<p>Box &lt;score&gt;</p>')
    expect(html).toContain('<tr><td>A</td><td>B\tC</td></tr><tr><td>1</td><td>2</td></tr>')
  })
})
