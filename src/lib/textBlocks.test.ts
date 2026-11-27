import { describe, expect, it } from 'vitest'
import {
  blocksToHtml,
  blocksToMarkdown,
  blocksToPlain,
  bodySize,
  layoutPage,
  lineText,
  parseDelimited,
  parseMarker,
  proseBlocks,
  tableFromGrid,
  type Block,
  type PositionedText,
} from './textBlocks'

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

/** A run of text at (x, y), 10pt unless given, with a 5pt average character width. */
function run(str: string, x: number, y: number, extra: Partial<PositionedText> = {}): PositionedText {
  const size = extra.size ?? 10
  return { str, x, y, width: str.length * size * 0.5, size, ...extra }
}

/** A table block's cells as plain strings. */
function grid(block: Block | undefined): string[][] {
  if (block?.type !== 'table') throw new Error(`expected a table, got ${block?.type}`)
  return block.rows.map((r) => r.map(lineText))
}

describe('layoutPage: tables', () => {
  it('finds a table under a line of prose', () => {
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
    expect(blocks[0]).toEqual({ type: 'paragraph', lines: [[{ text: 'Weekly report' }]] })
    expect(grid(blocks[1])).toEqual([
      ['Player', 'PTS', 'REB'],
      ['Jalen Brunson', '31', '4'],
      ['Luka Doncic', '28', '9'],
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
    expect(grid(blocks[0])).toEqual([
      ['Name', 'Team', 'Age'],
      ['Giannis', '', '29'],
    ])
  })

  it('splits a single run with wide spaces into columns', () => {
    const blocks = layoutPage([run('Item      Qty', 50, 400), run('Ball      2', 50, 385)])
    expect(grid(blocks[0])).toEqual([
      ['Item', 'Qty'],
      ['Ball', '2'],
    ])
  })

  it('treats a lone two-column line as text', () => {
    expect(blocksToPlain(layoutPage([run('Total', 50, 300), run('42', 300, 300)]))).toBe('Total   42')
  })

  it('makes a bold first row a header', () => {
    const blocks = layoutPage([
      run('Name', 50, 500, { bold: true }),
      run('Age', 200, 500, { bold: true }),
      run('Jokic', 50, 485),
      run('31', 200, 485),
    ])
    expect(blocksToHtml(blocks)).toBe(
      '<table><tbody><tr><th><strong>Name</strong></th><th><strong>Age</strong></th></tr>' +
        '<tr><td>Jokic</td><td>31</td></tr></tbody></table>',
    )
  })
})

describe('layoutPage: formatting', () => {
  it('keeps a bold label and a normal description on the same line', () => {
    const blocks = layoutPage([run('Deadline:', 50, 500, { bold: true }), run('Friday at noon', 100, 500)])
    expect(blocksToHtml(blocks)).toBe('<p><strong>Deadline:</strong> Friday at noon</p>')
  })

  it('turns larger text into headings by size', () => {
    const blocks = layoutPage([
      run('Season Plan', 50, 760, { size: 20, bold: true }),
      run('Overview', 50, 720, { size: 14, bold: true }),
      run('The body text of the plan sits here.', 50, 700),
      run('More body text follows on the next line.', 50, 688),
      run('And a third line of body text.', 50, 676),
    ])
    expect(blocks.map((b) => (b.type === 'heading' ? `h${b.level}` : b.type))).toEqual(['h1', 'h2', 'paragraph'])
    expect(blocksToHtml(blocks.slice(0, 1))).toBe('<h1><strong>Season Plan</strong></h1>')
  })

  it('rejoins lines the PDF wrapped at the margin, but keeps short lines apart', () => {
    const blocks = layoutPage([
      run('This sentence is long enough that the PDF wrapped it at the', 50, 500),
      run('margin here.', 50, 488),
      run('Short line', 50, 476),
      run('Another short line', 50, 464),
    ])
    expect(blocksToHtml(blocks)).toBe(
      '<p>This sentence is long enough that the PDF wrapped it at the margin here.<br>Short line<br>Another short line</p>',
    )
  })

  it('starts a new paragraph after a big vertical gap', () => {
    const blocks = layoutPage([run('First.', 50, 500), run('Second.', 50, 450)])
    expect(blocks.map((b) => b.type)).toEqual(['paragraph', 'paragraph'])
  })

  it('finds the body size by character count', () => {
    expect(bodySize([run('Big title', 0, 0, { size: 24 }), run('lots and lots of body text', 0, 0)])).toBe(10)
  })
})

describe('layoutPage: lists', () => {
  it('turns numbered lines into an ordered list, keeping the starting number', () => {
    const blocks = layoutPage([
      run('3. Warm up', 50, 500),
      run('4. Shoot around', 50, 488),
      run('5. Scrimmage', 50, 476),
    ])
    expect(blocksToHtml(blocks)).toBe('<ol start="3"><li>Warm up</li><li>Shoot around</li><li>Scrimmage</li></ol>')
  })

  it('reads bullets set apart from their text, which would otherwise look like a table', () => {
    const blocks = layoutPage([run('•', 50, 500), run('Defense', 70, 500), run('•', 50, 488), run('Rebounding', 70, 488)])
    expect(blocksToHtml(blocks)).toBe('<ul><li>Defense</li><li>Rebounding</li></ul>')
  })

  it('nests indented items and keeps bold inside items', () => {
    const blocks = layoutPage([
      run('1.', 50, 500),
      run('Offense:', 65, 500, { bold: true }),
      run('spacing', 110, 500),
      run('a.', 80, 488),
      run('Corners', 95, 488),
      run('b.', 80, 476),
      run('Wings', 95, 476),
      run('2.', 50, 464),
      run('Defense', 65, 464),
    ])
    expect(blocksToHtml(blocks)).toBe(
      '<ol><li><strong>Offense:</strong> spacing<ol><li>Corners</li><li>Wings</li></ol></li><li>Defense</li></ol>',
    )
    expect(blocksToPlain(blocks)).toBe('1. Offense: spacing\n   1. Corners\n   2. Wings\n2. Defense')
  })

  it('joins a wrapped line onto its list item and ends the list at a paragraph', () => {
    const blocks = layoutPage([
      run('-', 50, 500),
      run('A long item that wraps', 65, 500),
      run('onto the next line', 65, 488),
      run('Back to normal text.', 50, 476),
    ])
    expect(blocksToHtml(blocks)).toBe(
      '<ul><li>A long item that wraps onto the next line</li></ul><p>Back to normal text.</p>',
    )
  })

  it('keeps links', () => {
    const blocks = layoutPage([run('See', 50, 500), run('the docs', 70, 500, { href: 'https://example.com/a' })])
    expect(blocksToHtml(blocks)).toBe('<p>See <a href="https://example.com/a">the docs</a></p>')
  })
})

describe('parseMarker', () => {
  it('reads bullets, numbers, letters and roman numerals', () => {
    expect(parseMarker('•')).toEqual({ ordered: false })
    expect(parseMarker('12.')).toEqual({ ordered: true, n: 12 })
    expect(parseMarker('c)')).toEqual({ ordered: true, n: 3 })
    expect(parseMarker('(iv)')).toEqual({ ordered: true, n: 4 })
    expect(parseMarker('Total')).toBeNull()
  })
})

describe('proseBlocks', () => {
  it('splits paragraphs on blank lines and keeps line breaks', () => {
    expect(blocksToHtml(proseBlocks('Line one\nLine two\n\n\nNext para'))).toBe(
      '<p>Line one<br>Line two</p><p>Next para</p>',
    )
  })
})

describe('markdown', () => {
  it('writes headings, emphasis, links, lists and tables', () => {
    const blocks: Block[] = [
      { type: 'heading', level: 2, spans: [{ text: 'Plan' }] },
      {
        type: 'paragraph',
        lines: [[{ text: 'Due: ', bold: true }, { text: 'see ' }, { text: 'site', href: 'https://x.io/a_(b)' }]],
      },
      {
        type: 'list',
        items: [
          { level: 0, ordered: true, n: 1, spans: [{ text: 'One' }] },
          { level: 1, ordered: false, spans: [{ text: 'Sub *star*' }] },
        ],
      },
      tableFromGrid([
        ['Name', 'Pts'],
        ['A|B', '9'],
      ]),
    ]
    expect(blocksToMarkdown(blocks)).toBe(
      [
        '## Plan',
        '',
        '**Due:** see [site](https://x.io/a_(b%29)',
        '',
        '1. One',
        '   - Sub \\*star\\*',
        '',
        '| **Name** | **Pts** |',
        '| --- | --- |',
        '| A\\|B | 9 |',
      ].join('\n'),
    )
  })
})

describe('clipboard formats', () => {
  const blocks: Block[] = [
    { type: 'heading', level: 2, spans: [{ text: 'Box <score>' }] },
    { type: 'paragraph', lines: [[{ text: 'Name: ', bold: true }, { text: 'Jokic', italic: true }]] },
    tableFromGrid([
      ['A', 'B\tC'],
      ['1', '2'],
    ]),
  ]

  it('writes plain text with tab-separated tables', () => {
    expect(blocksToPlain(blocks)).toBe('Box <score>\n\nName: Jokic\n\nA\tB C\n1\t2')
  })

  it('writes clean, escaped semantic HTML', () => {
    expect(blocksToHtml(blocks)).toBe(
      '<h2>Box &lt;score&gt;</h2>' +
        '<p><strong>Name: </strong><em>Jokic</em></p>' +
        '<table><tbody><tr><th><strong>A</strong></th><th><strong>B\tC</strong></th></tr>' +
        '<tr><td>1</td><td>2</td></tr></tbody></table>',
    )
  })
})
