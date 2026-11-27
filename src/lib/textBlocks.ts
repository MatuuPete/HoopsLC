/**
 * File text as headings, paragraphs, lists and tables with bold, italic and
 * links kept, so a copy and paste into Confluence, Word, Docs or a
 * spreadsheet looks like the original. Pure functions: no DOM, no PDF.js.
 */

export interface Span {
  text: string
  bold?: boolean
  italic?: boolean
  /** Only http(s) and mailto links are kept. */
  href?: string
}

/** One line of text: a run of styled spans. A '\n' inside a span is a line break. */
export type Line = Span[]

export interface ListItem {
  /** Nesting depth, 0 at the outside. */
  level: number
  ordered: boolean
  /** The item's number in an ordered list, when the source gave one. */
  n?: number
  spans: Line
}

export type Block =
  | { type: 'heading'; level: 1 | 2 | 3; spans: Line }
  /** Lines a PDF wrapped are joined; real line breaks are kept as separate lines. */
  | { type: 'paragraph'; lines: Line[] }
  | { type: 'list'; items: ListItem[] }
  /** Rows of cells; each cell is a run of spans. */
  | { type: 'table'; rows: Line[][] }
  /** Monospace text shown and copied exactly as written (code, logs). */
  | { type: 'code'; text: string }
  /** An embedded image (data: URL only). */
  | { type: 'image'; src: string; alt: string }

export const lineText = (line: Line): string => line.map((s) => s.text).join('')

const sameStyle = (a: Span, b: Span) => !!a.bold === !!b.bold && !!a.italic === !!b.italic && a.href === b.href

/** Appends text to a line, merging into the last span when the style matches. */
export function pushSpan(line: Line, span: Span): void {
  if (!span.text) return
  const last = line[line.length - 1]
  if (last && sameStyle(last, span)) last.text += span.text
  else line.push({ ...span })
}

/** Trims a line's outer whitespace and collapses runs of spaces (keeping line breaks). */
export function tidy(line: Line): Line {
  const out: Line = []
  for (const span of line) pushSpan(out, { ...span, text: span.text.replace(/[^\S\n]+/g, ' ') })
  if (out.length) {
    out[0].text = out[0].text.replace(/^\s+/, '')
    out[out.length - 1].text = out[out.length - 1].text.replace(/\s+$/, '')
  }
  return out.filter((s) => s.text !== '')
}

export function safeHref(href: string | null | undefined): string | undefined {
  if (!href) return undefined
  const trimmed = href.trim()
  return /^(https?:|mailto:)/i.test(trimmed) ? trimmed : undefined
}

/* ------------------------------------------------------------------ */
/* Lists                                                               */
/* ------------------------------------------------------------------ */

const BULLET = '[•◦▪▫●○■□‣⁃∙·*–—-]'
const ORDINAL = '(?:\\d{1,3}|[a-z]|[ivx]{1,5}|[A-Z](?=\\)))'
const MARKER_ONLY = new RegExp(`^(?:${BULLET}|\\(?${ORDINAL}[.)])$`)
const MARKER_PREFIX = new RegExp(`^(${BULLET}|\\(?${ORDINAL}[.)])\\s+(?=\\S)`)

export interface ListMarker {
  ordered: boolean
  n?: number
}

/** Reads a list marker ("•", "-", "3.", "b)", "(iv)"); null when it isn't one. */
export function parseMarker(marker: string): ListMarker | null {
  const m = marker.trim()
  if (new RegExp(`^${BULLET}$`).test(m)) return { ordered: false }
  const ord = /^\(?([0-9]{1,3}|[a-zA-Z]|[ivx]{1,5})[.)]$/.exec(m)
  if (!ord) return null
  const token = ord[1]
  if (/^\d+$/.test(token)) return { ordered: true, n: Number(token) }
  if (/^[ivx]{2,5}$/.test(token)) return { ordered: true, n: romanToNumber(token) }
  return { ordered: true, n: token.toLowerCase().charCodeAt(0) - 96 }
}

function romanToNumber(s: string): number {
  const v: Record<string, number> = { i: 1, v: 5, x: 10 }
  let total = 0
  for (let i = 0; i < s.length; i += 1) {
    const cur = v[s[i]]
    total += cur < (v[s[i + 1]] ?? 0) ? -cur : cur
  }
  return total
}

export interface ListNode {
  ordered: boolean
  start: number
  items: { spans: Line; children: ListNode[] }[]
}

/** Turns flat, levelled items into nested lists. */
export function nestList(items: ListItem[]): ListNode[] {
  const roots: ListNode[] = []
  const stack: { level: number; node: ListNode }[] = []

  const attach = (node: ListNode) => {
    const parent = stack[stack.length - 1]
    if (!parent) {
      roots.push(node)
      return
    }
    let last = parent.node.items[parent.node.items.length - 1]
    if (!last) {
      last = { spans: [], children: [] }
      parent.node.items.push(last)
    }
    last.children.push(node)
  }

  for (const item of items) {
    while (stack.length && stack[stack.length - 1].level > item.level) stack.pop()
    const top = stack[stack.length - 1]
    if (!top || top.level < item.level || top.node.ordered !== item.ordered) {
      if (top && top.level === item.level) stack.pop()
      const node: ListNode = { ordered: item.ordered, start: item.n ?? 1, items: [] }
      attach(node)
      stack.push({ level: item.level, node })
    }
    stack[stack.length - 1].node.items.push({ spans: item.spans, children: [] })
  }
  return roots
}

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

/** A CSV/TSV grid as a table block; the first row is the header. */
export function tableFromGrid(grid: string[][]): Block {
  return {
    type: 'table',
    rows: grid.map((row, r) => row.map((cell) => (cell ? [{ text: cell, bold: r === 0 }] : []))),
  }
}

/** Plain prose (.txt, .md): paragraphs split on blank lines, line breaks kept. */
export function proseBlocks(text: string): Block[] {
  return text
    .replace(/\r\n?/g, '\n')
    .split(/\n\s*\n/)
    .map((para) => para.replace(/^\n+|\s+$/g, ''))
    .filter(Boolean)
    .map((para) => ({ type: 'paragraph' as const, lines: para.split('\n').map((l) => [{ text: l }]) }))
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
  bold?: boolean
  italic?: boolean
  href?: string
}

interface Cell {
  spans: Line
  x0: number
  x1: number
}

interface Row {
  y: number
  size: number
  x0: number
  x1: number
  cells: Cell[]
}

/** Gap (in font sizes) between two runs on a line that starts a new column. */
const COLUMN_GAP = 1.2
/** Gap (in font sizes) that is a word space rather than letters touching. */
const WORD_GAP = 0.15
/** Vertical gap (in line heights) that starts a new paragraph. */
const PARAGRAPH_GAP = 1.8
/** Text this much larger than the body is a heading. */
const HEADING_RATIO = 1.15

function median(values: number[]): number {
  if (values.length === 0) return 0
  const sorted = [...values].sort((a, b) => a - b)
  return sorted[Math.floor(sorted.length / 2)]
}

/** The body font size: the size most characters are set in. */
export function bodySize(items: PositionedText[]): number {
  const counts = new Map<number, number>()
  for (const it of items) {
    const size = Math.round(it.size * 2) / 2
    if (size > 0) counts.set(size, (counts.get(size) ?? 0) + it.str.trim().length)
  }
  let best = 10
  let bestCount = -1
  for (const [size, count] of counts) {
    if (count > bestCount) {
      best = size
      bestCount = count
    }
  }
  return best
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
    const size = Math.max(...line.map((r) => r.size))
    const gapUnit = median(line.map((r) => r.size))
    const cells: Cell[] = []
    for (const run of line) {
      const cell = cells[cells.length - 1]
      const gap = cell ? run.x - cell.x1 : Infinity
      const style = { bold: run.bold, italic: run.italic, href: run.href }
      if (!cell || gap > gapUnit * COLUMN_GAP) {
        cells.push({ spans: [{ text: run.str, ...style }], x0: run.x, x1: run.x + run.width })
      } else {
        const prev = lineText(cell.spans)
        if (gap > gapUnit * WORD_GAP && !/\s$/.test(prev) && !/^\s/.test(run.str)) {
          // The space takes the style of what it sits between, so "**a b**" stays one bold span.
          const last = cell.spans[cell.spans.length - 1]
          pushSpan(cell.spans, sameStyle(last, style as Span) ? { ...style, text: ' ' } : { text: ' ' })
        }
        pushSpan(cell.spans, { text: run.str, ...style })
        cell.x1 = Math.max(cell.x1, run.x + run.width)
      }
    }
    for (const cell of cells) cell.spans = tidy(cell.spans)
    return { y: line[0].y, size, x0: cells[0].x0, x1: cells[cells.length - 1].x1, cells }
  })
}

/** Lines up a run of multi-column rows into a grid, using the widest row's columns. */
function toTable(rows: Row[]): Line[][] {
  const reference = rows.reduce((best, row) => (row.cells.length > best.cells.length ? row : best))
  const columns = reference.cells.map((c) => ({ x0: c.x0, x1: c.x1 }))

  return rows.map((row) => {
    const out: Line[] = columns.map(() => [])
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
      if (out[best].length) pushSpan(out[best], { text: ' ' })
      for (const span of cell.spans) pushSpan(out[best], span)
    }
    return out
  })
}

function headingLevel(size: number, body: number): 1 | 2 | 3 | null {
  const ratio = size / body
  if (ratio >= 1.6) return 1
  if (ratio >= 1.3) return 2
  if (ratio >= HEADING_RATIO) return 3
  return null
}

/** Splits a row into a list marker and the item's text, if it is a list item. */
function asListRow(row: Row): { marker: ListMarker; spans: Line; textX: number } | null {
  const first = row.cells[0]
  const firstText = lineText(first.spans)

  // The marker set apart from the text ("•      Item"): the row looks like two columns.
  if (row.cells.length >= 2 && MARKER_ONLY.test(firstText)) {
    const marker = parseMarker(firstText)
    if (!marker) return null
    const spans: Line = []
    row.cells.slice(1).forEach((cell, i) => {
      if (i > 0) pushSpan(spans, { text: ' ' })
      for (const span of cell.spans) pushSpan(spans, span)
    })
    return { marker, spans, textX: row.cells[1].x0 }
  }

  // The marker run in with the text ("1. Item").
  const m = MARKER_PREFIX.exec(firstText)
  if (!m || row.cells.length > 2) return null
  const marker = parseMarker(m[1])
  if (!marker) return null
  const spans: Line = []
  let skip = m[0].length
  for (const span of first.spans) {
    if (skip >= span.text.length) {
      skip -= span.text.length
      continue
    }
    pushSpan(spans, { ...span, text: span.text.slice(skip) })
    skip = 0
  }
  for (const cell of row.cells.slice(1)) {
    pushSpan(spans, { text: ' ' })
    for (const span of cell.spans) pushSpan(spans, span)
  }
  const charWidth = (first.x1 - first.x0) / Math.max(1, firstText.length)
  return { marker, spans, textX: first.x0 + m[0].length * charWidth }
}

/**
 * Turns one PDF page's text runs into headings, paragraphs, lists and
 * tables. `body` is the document's body font size (defaults to this page's).
 */
export function layoutPage(items: PositionedText[], body = bodySize(items)): Block[] {
  const rows = buildRows(items)
  const rightEdge = rows.length ? Math.max(...rows.map((r) => r.x1)) : 0
  const blocks: Block[] = []
  let para: { lines: Line[]; last: Row } | null = null
  let list: { block: Extract<Block, { type: 'list' }>; baseX: number; textX: number; last: Row } | null = null
  let tableRows: Row[] = []
  let tableGaps: boolean[] = []

  const flushPara = () => {
    if (para) blocks.push({ type: 'paragraph', lines: para.lines })
    para = null
  }
  const closeList = () => {
    list = null
  }

  /** Joins a wrapped line onto the end of the previous one. */
  const joinWrapped = (prev: Line, next: Line) => {
    const last = prev[prev.length - 1]
    if (last && /\w-$/.test(last.text)) last.text = last.text.slice(0, -1)
    else pushSpan(prev, { text: ' ' })
    for (const span of next) pushSpan(prev, span)
  }

  const addTextRow = (row: Row, line: Line, bigGap: boolean) => {
    const level = headingLevel(row.size, body)
    if (level) {
      flushPara()
      closeList()
      const prev = blocks[blocks.length - 1]
      // A title that wraps onto a second line stays one heading.
      if (!bigGap && prev?.type === 'heading' && prev.level === level) joinWrapped(prev.spans, line)
      else blocks.push({ type: 'heading', level, spans: line })
      return
    }

    const listRow = asListRow(row)
    if (listRow) {
      flushPara()
      if (!list || listRow.textX < list.baseX - row.size * 0.5) {
        const block: Extract<Block, { type: 'list' }> = { type: 'list', items: [] }
        blocks.push(block)
        list = { block, baseX: row.x0, textX: listRow.textX, last: row }
      }
      const depth = Math.max(0, Math.min(4, Math.round((row.x0 - list.baseX) / (row.size * 1.5))))
      list.block.items.push({ level: depth, ordered: listRow.marker.ordered, n: listRow.marker.n, spans: listRow.spans })
      list.textX = listRow.textX
      list.last = row
      return
    }

    // A line indented under a list item's text is that item wrapping.
    if (list && !bigGap && row.x0 >= list.textX - row.size * 0.6) {
      const items = list.block.items
      joinWrapped(items[items.length - 1].spans, line)
      list.last = row
      return
    }
    closeList()

    if (!para || bigGap) {
      flushPara()
      para = { lines: [line], last: row }
      return
    }
    // A line that ran to the right margin was wrapped by the PDF: rejoin it.
    const prevLine = para.lines[para.lines.length - 1]
    const wrapped =
      para.last.x1 >= rightEdge - row.size * 3 &&
      !/[.:;!?]$/.test(lineText(prevLine)) &&
      !!prevLine[prevLine.length - 1]?.bold === !!line[0]?.bold
    if (wrapped) joinWrapped(prevLine, line)
    else para.lines.push(line)
    para.last = row
  }

  const flushTable = () => {
    if (tableRows.length >= 2) {
      flushPara()
      closeList()
      blocks.push({ type: 'table', rows: toTable(tableRows) })
    } else {
      // A lone two-column line ("Total      42") reads better as text.
      tableRows.forEach((row, i) => {
        const line: Line = []
        row.cells.forEach((cell, c) => {
          if (c > 0) pushSpan(line, { text: '   ' })
          for (const span of cell.spans) pushSpan(line, span)
        })
        addTextRow(row, line, tableGaps[i])
      })
    }
    tableRows = []
    tableGaps = []
  }

  let lastRow: Row | null = null
  for (const row of rows) {
    const bigGap = lastRow !== null && lastRow.y - row.y > Math.max(lastRow.size, row.size) * PARAGRAPH_GAP
    const isList = !headingLevel(row.size, body) && asListRow(row) !== null
    if (row.cells.length >= 2 && !isList) {
      if (bigGap && tableRows.length) flushTable()
      tableRows.push(row)
      tableGaps.push(bigGap)
    } else {
      if (tableRows.length) flushTable()
      addTextRow(row, row.cells.length === 1 ? row.cells[0].spans : [], bigGap)
    }
    lastRow = row
  }
  if (tableRows.length) flushTable()
  flushPara()
  return blocks
}

/* ------------------------------------------------------------------ */
/* Clipboard formats                                                   */
/* ------------------------------------------------------------------ */

const flat = (cell: string) => cell.replace(/[\t\r\n]+/g, ' ')

function listToPlain(nodes: ListNode[], depth = 0): string[] {
  const out: string[] = []
  for (const node of nodes) {
    node.items.forEach((item, i) => {
      const marker = node.ordered ? `${node.start + i}.` : '•'
      if (item.spans.length) out.push(`${'   '.repeat(depth)}${marker} ${lineText(item.spans)}`)
      out.push(...listToPlain(item.children, depth + 1))
    })
  }
  return out
}

/** Plain text; tables tab-separated so a plain paste into a spreadsheet still splits columns. */
export function blocksToPlain(blocks: Block[]): string {
  return blocks
    .map((b) => {
      switch (b.type) {
        case 'heading':
          return lineText(b.spans)
        case 'paragraph':
          return b.lines.map(lineText).join('\n')
        case 'list':
          return listToPlain(nestList(b.items)).join('\n')
        case 'table':
          return b.rows.map((r) => r.map((c) => flat(lineText(c))).join('\t')).join('\n')
        case 'code':
          return b.text
        case 'image':
          return ''
      }
    })
    .filter(Boolean)
    .join('\n\n')
}

export function escapeHtml(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
}

export function spansToHtml(line: Line): string {
  return line
    .map((s) => {
      let html = escapeHtml(s.text).replace(/\n/g, '<br>')
      if (s.italic) html = `<em>${html}</em>`
      if (s.bold) html = `<strong>${html}</strong>`
      if (s.href) html = `<a href="${escapeHtml(s.href)}">${html}</a>`
      return html
    })
    .join('')
}

/** A table's first row is a header when every non-empty cell in it is bold. */
export function hasHeaderRow(rows: Line[][]): boolean {
  if (rows.length < 2) return false
  const filled = rows[0].filter((c) => lineText(c).trim())
  return filled.length > 0 && filled.every((c) => c.every((s) => s.bold || !s.text.trim()))
}

function listToHtml(nodes: ListNode[]): string {
  return nodes
    .map((node) => {
      const tag = node.ordered ? 'ol' : 'ul'
      const start = node.ordered && node.start !== 1 ? ` start="${node.start}"` : ''
      const items = node.items.map((item) => `<li>${spansToHtml(item.spans)}${listToHtml(item.children)}</li>`)
      return `<${tag}${start}>${items.join('')}</${tag}>`
    })
    .join('')
}

/** Clean semantic HTML: what Confluence, Word, Docs and Excel paste with formatting intact. */
export function blocksToHtml(blocks: Block[]): string {
  return blocks
    .map((b) => {
      switch (b.type) {
        case 'heading':
          return `<h${b.level}>${spansToHtml(b.spans)}</h${b.level}>`
        case 'paragraph':
          return `<p>${b.lines.map(spansToHtml).join('<br>')}</p>`
        case 'list':
          return listToHtml(nestList(b.items))
        case 'code':
          return `<pre><code>${escapeHtml(b.text)}</code></pre>`
        case 'image':
          return `<img src="${escapeHtml(b.src)}" alt="${escapeHtml(b.alt)}">`
        case 'table': {
          const header = hasHeaderRow(b.rows)
          const rows = b.rows
            .map((r, i) => {
              const tag = header && i === 0 ? 'th' : 'td'
              return `<tr>${r.map((c) => `<${tag}>${spansToHtml(c)}</${tag}>`).join('')}</tr>`
            })
            .join('')
          return `<table><tbody>${rows}</tbody></table>`
        }
      }
    })
    .join('')
}

/* Markdown ----------------------------------------------------------- */

const escapeMd = (s: string) => s.replace(/([\\`*_[\]<>#|])/g, '\\$1')

function spansToMarkdown(line: Line, inTable = false): string {
  return line
    .map((s) => {
      // Emphasis markers must hug the text, so move outer spaces outside them.
      const [, lead, core, trail] = /^(\s*)([\s\S]*?)(\s*)$/.exec(s.text) ?? ['', '', s.text, '']
      if (!core) return s.text
      let md = escapeMd(core).replace(/\n/g, inTable ? '<br>' : '  \n')
      if (s.italic) md = `_${md}_`
      if (s.bold) md = `**${md}**`
      if (s.href) md = `[${md}](${s.href.replace(/\)/g, '%29')})`
      return `${lead}${md}${trail}`
    })
    .join('')
}

function listToMarkdown(nodes: ListNode[], indent = ''): string[] {
  const out: string[] = []
  for (const node of nodes) {
    node.items.forEach((item, i) => {
      const marker = node.ordered ? `${node.start + i}.` : '-'
      out.push(`${indent}${marker} ${spansToMarkdown(item.spans)}`)
      out.push(...listToMarkdown(item.children, indent + ' '.repeat(marker.length + 1)))
    })
  }
  return out
}

/** GitHub-flavoured Markdown: for chats, READMEs and wikis that take Markdown. */
export function blocksToMarkdown(blocks: Block[]): string {
  return blocks
    .map((b) => {
      switch (b.type) {
        case 'heading':
          return `${'#'.repeat(b.level)} ${spansToMarkdown(b.spans)}`
        case 'paragraph':
          return b.lines.map((l) => spansToMarkdown(l)).join('  \n')
        case 'list':
          return listToMarkdown(nestList(b.items)).join('\n')
        case 'code':
          return `\`\`\`\n${b.text.replace(/\n$/, '')}\n\`\`\``
        case 'image':
          return ''
        case 'table': {
          const width = Math.max(...b.rows.map((r) => r.length))
          const row = (r: Line[]) =>
            `| ${Array.from({ length: width }, (_, i) => spansToMarkdown(r[i] ?? [], true)).join(' | ')} |`
          const [head, ...rest] = b.rows
          return [row(head), `| ${Array(width).fill('---').join(' | ')} |`, ...rest.map(row)].join('\n')
        }
      }
    })
    .filter(Boolean)
    .join('\n\n')
}
