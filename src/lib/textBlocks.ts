/**
 * File text as paragraphs and tables, so tables survive a copy and paste
 * into Excel, Sheets or Word. Pure functions: no DOM, no PDF.js.
 */

export type Block = { type: 'text'; text: string } | { type: 'table'; rows: string[][] }

/* ------------------------------------------------------------------ */
/* CSV / TSV                                                           */
/* ------------------------------------------------------------------ */

/** Parses CSV (RFC 4180 quoting) or TSV into rows of cells. */
export function parseDelimited(input: string, delimiter: ',' | '\t'): string[][] {
  const text = input.replace(/^﻿/, '')
  const rows: string[][] = []
  let row: string[] = []
  let cell = ''
  let quoted = false

  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i]
    if (quoted) {
      if (ch === '"' && text[i + 1] === '"') {
        cell += '"'
        i += 1
      } else if (ch === '"') {
        quoted = false
      } else {
        cell += ch
      }
    } else if (ch === '"' && cell === '') {
      quoted = true
    } else if (ch === delimiter) {
      row.push(cell)
      cell = ''
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i += 1
      row.push(cell)
      rows.push(row)
      row = []
      cell = ''
    } else {
      cell += ch
    }
  }
  if (cell !== '' || row.length > 0) {
    row.push(cell)
    rows.push(row)
  }
  return rows.filter((r) => r.some((c) => c.trim() !== ''))
}

/* ------------------------------------------------------------------ */
/* PDF page layout                                                     */
/* ------------------------------------------------------------------ */

/** A run of text on a PDF page; y grows upward, as in PDF space. */
export interface PositionedText {
  str: string
  x: number
  y: number
  width: number
  /** Font size, the unit for every gap threshold below. */
  size: number
}

interface Cell {
  text: string
  x0: number
  x1: number
}

interface Row {
  y: number
  size: number
  cells: Cell[]
}

/** Gap (in font sizes) between two runs on a line that starts a new column. */
const COLUMN_GAP = 1.2
/** Gap (in font sizes) that is a word space rather than letters touching. */
const WORD_GAP = 0.15
/** Vertical gap (in line heights) that starts a new paragraph. */
const PARAGRAPH_GAP = 1.8

function median(values: number[]): number {
  if (values.length === 0) return 0
  const sorted = [...values].sort((a, b) => a - b)
  return sorted[Math.floor(sorted.length / 2)]
}

/** Splits a run that has a wide space inside it ("Name     Age") into parts. */
function splitRun(item: PositionedText): PositionedText[] {
  if (!/\S\s{3,}\S/.test(item.str)) return [item]
  const charWidth = item.width / Math.max(1, item.str.length)
  const parts: PositionedText[] = []
  const re = /\S+(?:\s{1,2}\S+)*/g
  for (let m = re.exec(item.str); m; m = re.exec(item.str)) {
    parts.push({ ...item, str: m[0], x: item.x + m.index * charWidth, width: m[0].length * charWidth })
  }
  return parts
}

function buildRows(items: PositionedText[]): Row[] {
  const runs = items
    .filter((it) => it.str.trim() !== '')
    .flatMap(splitRun)
    .map((it) => ({ ...it, size: it.size > 0 ? it.size : 10 }))
    .sort((a, b) => b.y - a.y || a.x - b.x)

  const lines: PositionedText[][] = []
  for (const run of runs) {
    const line = lines[lines.length - 1]
    if (line && Math.abs(line[0].y - run.y) <= Math.max(line[0].size, run.size) * 0.5) line.push(run)
    else lines.push([run])
  }

  return lines.map((line) => {
    line.sort((a, b) => a.x - b.x)
    const size = median(line.map((r) => r.size))
    const cells: Cell[] = []
    for (const run of line) {
      const cell = cells[cells.length - 1]
      const gap = cell ? run.x - cell.x1 : Infinity
      if (!cell || gap > size * COLUMN_GAP) {
        cells.push({ text: run.str.trim(), x0: run.x, x1: run.x + run.width })
      } else {
        const joiner = gap > size * WORD_GAP && !/\s$/.test(cell.text) && !/^\s/.test(run.str) ? ' ' : ''
        cell.text = (cell.text + joiner + run.str).replace(/\s+/g, ' ').trim()
        cell.x1 = Math.max(cell.x1, run.x + run.width)
      }
    }
    return { y: line[0].y, size, cells }
  })
}

/** Lines up a run of multi-column rows into a grid, using the widest row's columns. */
function toTable(rows: Row[]): string[][] {
  const reference = rows.reduce((best, row) => (row.cells.length > best.cells.length ? row : best))
  const columns = reference.cells.map((c) => ({ x0: c.x0, x1: c.x1 }))

  return rows.map((row) => {
    const out = columns.map(() => '')
    for (const cell of row.cells) {
      let best = 0
      let bestScore = -Infinity
      columns.forEach((col, i) => {
        const overlap = Math.min(cell.x1, col.x1) - Math.max(cell.x0, col.x0)
        const centre = Math.abs((cell.x0 + cell.x1) / 2 - (col.x0 + col.x1) / 2)
        const score = overlap > 0 ? overlap : -centre
        if (score > bestScore) {
          bestScore = score
          best = i
        }
      })
      out[best] = out[best] ? `${out[best]} ${cell.text}` : cell.text
    }
    return out
  })
}

/** Turns one PDF page's text runs into paragraphs and tables. */
export function layoutPage(items: PositionedText[]): Block[] {
  const rows = buildRows(items)
  const blocks: Block[] = []
  let textLines: string[] = []
  let tableRows: Row[] = []
  let lastRow: Row | null = null

  const flushText = () => {
    if (textLines.length) blocks.push({ type: 'text', text: textLines.join('\n').replace(/\n{3,}/g, '\n\n').trim() })
    textLines = []
  }
  const flushTable = () => {
    if (tableRows.length >= 2) {
      flushText()
      blocks.push({ type: 'table', rows: toTable(tableRows) })
    } else {
      // A lone two-column line ("Total      42") reads better as text.
      for (const row of tableRows) textLines.push(row.cells.map((c) => c.text).join('   '))
    }
    tableRows = []
  }

  for (const row of rows) {
    const bigGap = lastRow !== null && lastRow.y - row.y > Math.max(lastRow.size, row.size) * PARAGRAPH_GAP
    if (row.cells.length >= 2) {
      if (bigGap && tableRows.length) flushTable()
      tableRows.push(row)
    } else {
      if (tableRows.length) flushTable()
      if (bigGap && textLines.length) textLines.push('')
      textLines.push(row.cells[0].text)
    }
    lastRow = row
  }
  flushTable()
  flushText()
  return blocks.filter((b) => (b.type === 'text' ? b.text !== '' : b.rows.length > 0))
}

/* ------------------------------------------------------------------ */
/* Clipboard formats                                                   */
/* ------------------------------------------------------------------ */

const flat = (cell: string) => cell.replace(/[\t\r\n]+/g, ' ')

/** Tab-separated tables, so a plain-text paste into a spreadsheet still splits columns. */
export function blocksToPlain(blocks: Block[]): string {
  return blocks
    .map((b) => (b.type === 'text' ? b.text : b.rows.map((r) => r.map(flat).join('\t')).join('\n')))
    .join('\n\n')
}

function escapeHtml(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
}

/** HTML with real <table>s: what Excel, Sheets, Word and Docs paste as a table. */
export function blocksToHtml(blocks: Block[]): string {
  const body = blocks
    .map((b) => {
      if (b.type === 'text') {
        return b.text
          .split(/\n{2,}/)
          .map((p) => `<p>${escapeHtml(p).replace(/\n/g, '<br>')}</p>`)
          .join('')
      }
      const rows = b.rows
        .map((r) => `<tr>${r.map((c) => `<td>${escapeHtml(c)}</td>`).join('')}</tr>`)
        .join('')
      return `<table border="1" cellspacing="0" cellpadding="4" style="border-collapse:collapse"><tbody>${rows}</tbody></table>`
    })
    .join('')
  return `<meta charset="utf-8">${body}`
}
