/**
 * DOM-side helpers: reading a Word document's HTML (from mammoth) into the
 * block model, and turning a highlighted selection in the viewer into clean
 * HTML for the clipboard.
 */
import { escapeHtml, pushSpan, safeHref, tidy, type Block, type Line, type ListItem, type Span } from './textBlocks'

type Style = Omit<Span, 'text'>

const LINE_BREAKERS = new Set(['P', 'DIV', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'LI'])
const NEVER_TEXT = new Set(['SCRIPT', 'STYLE', 'TEMPLATE', 'NOSCRIPT', 'IFRAME', 'OBJECT', 'SVG'])
const SKIP_INLINE = new Set(['UL', 'OL', 'TABLE', ...NEVER_TEXT])

function safeImageSrc(src: string | null): string | null {
  return src && /^data:image\/(png|jpe?g|gif|webp|bmp);/i.test(src) ? src : null
}

/** Collects an element's inline text as styled spans; nested blocks become line breaks. */
function inline(node: Node, style: Style, line: Line, images: Block[]): void {
  for (const child of Array.from(node.childNodes)) {
    if (child.nodeType === Node.TEXT_NODE) {
      pushSpan(line, { ...style, text: (child.textContent ?? '').replace(/\s+/g, ' ') })
      continue
    }
    if (!(child instanceof Element)) continue
    const tag = child.tagName.toUpperCase()
    if (SKIP_INLINE.has(tag)) continue
    if (tag === 'BR') {
      pushSpan(line, { text: '\n' })
    } else if (tag === 'IMG') {
      const src = safeImageSrc(child.getAttribute('src'))
      if (src) images.push({ type: 'image', src, alt: child.getAttribute('alt') ?? '' })
    } else {
      if (LINE_BREAKERS.has(tag) && line.length && !/\n$/.test(line[line.length - 1].text)) {
        pushSpan(line, { text: '\n' })
      }
      const next: Style = { ...style }
      if (tag === 'STRONG' || tag === 'B' || tag === 'TH') next.bold = true
      if (tag === 'EM' || tag === 'I') next.italic = true
      if (tag === 'A') next.href = safeHref(child.getAttribute('href')) ?? style.href
      inline(child, next, line, images)
    }
  }
}

function lineOf(el: Element, style: Style, images: Block[]): Line {
  const line: Line = []
  inline(el, style, line, images)
  return tidy(line)
}

/** Splits a line on its '\n' breaks into separate lines. */
function splitLines(line: Line): Line[] {
  const lines: Line[] = [[]]
  for (const span of line) {
    span.text.split('\n').forEach((part, i) => {
      if (i > 0) lines.push([])
      pushSpan(lines[lines.length - 1], { ...span, text: part })
    })
  }
  return lines.map(tidy).filter((l) => l.length)
}

function collectList(list: Element, level: number, items: ListItem[], images: Block[]): void {
  const ordered = list.tagName === 'OL'
  const start = Number(list.getAttribute('start')) || 1
  let index = 0
  for (const li of Array.from(list.children)) {
    if (li.tagName !== 'LI') continue
    items.push({ level, ordered, n: ordered ? start + index : undefined, spans: lineOf(li, {}, images) })
    index += 1
    for (const nested of Array.from(li.children)) {
      if (nested.tagName === 'UL' || nested.tagName === 'OL') collectList(nested, level + 1, items, images)
    }
  }
}

function tableRows(table: Element, images: Block[]): Line[][] {
  const rows: Line[][] = []
  for (const tr of Array.from(table.querySelectorAll('tr'))) {
    if (tr.closest('table') !== table) continue
    rows.push(
      Array.from(tr.children)
        .filter((c) => c.tagName === 'TD' || c.tagName === 'TH')
        .map((cell) => lineOf(cell, cell.tagName === 'TH' ? { bold: true } : {}, images)),
    )
  }
  return rows.filter((r) => r.length)
}

function walk(parent: Element, blocks: Block[]): void {
  for (const el of Array.from(parent.children)) {
    const tag = el.tagName.toUpperCase()
    const images: Block[] = []
    if (NEVER_TEXT.has(tag)) continue
    if (/^H[1-6]$/.test(tag)) {
      const spans = lineOf(el, {}, images)
      if (spans.length) blocks.push({ type: 'heading', level: Math.min(3, Number(tag[1])) as 1 | 2 | 3, spans })
    } else if (tag === 'UL' || tag === 'OL') {
      const items: ListItem[] = []
      collectList(el, 0, items, images)
      if (items.length) blocks.push({ type: 'list', items })
    } else if (tag === 'TABLE') {
      const rows = tableRows(el, images)
      if (rows.length) blocks.push({ type: 'table', rows })
    } else if (tag === 'PRE') {
      blocks.push({ type: 'code', text: el.textContent ?? '' })
    } else if (tag === 'IMG') {
      const src = safeImageSrc(el.getAttribute('src'))
      if (src) blocks.push({ type: 'image', src, alt: el.getAttribute('alt') ?? '' })
    } else if (['DIV', 'SECTION', 'ARTICLE', 'BLOCKQUOTE', 'MAIN', 'BODY'].includes(tag)) {
      walk(el, blocks)
    } else {
      const lines = splitLines(lineOf(el, {}, images))
      if (lines.length) blocks.push({ type: 'paragraph', lines })
    }
    blocks.push(...images)
  }
}

/**
 * Reads HTML into blocks. The HTML is parsed into an inert document and only
 * its text and structure are kept, so nothing in it can run or load.
 */
export function htmlToBlocks(html: string): Block[] {
  const doc = new DOMParser().parseFromString(html, 'text/html')
  const blocks: Block[] = []
  walk(doc.body, blocks)
  return blocks
}

/* ------------------------------------------------------------------ */
/* Selection copy                                                      */
/* ------------------------------------------------------------------ */

const KEEP = new Set([
  'H1', 'H2', 'H3', 'P', 'BR', 'STRONG', 'EM', 'A', 'UL', 'OL', 'LI',
  'TABLE', 'THEAD', 'TBODY', 'TR', 'TH', 'TD', 'PRE', 'CODE', 'IMG',
])
const RENAME: Record<string, string> = { B: 'STRONG', I: 'EM' }
const STRUCTURAL = new Set(['TABLE', 'THEAD', 'TBODY', 'TR', 'UL', 'OL', 'LI'])
const LINE_LEVEL = 'p,h1,h2,h3,li,td,th,pre'

function openTag(el: Element, olStart: Map<Element, number>, source?: Element): string {
  const tag = (RENAME[el.tagName] ?? el.tagName).toLowerCase()
  let attrs = ''
  if (tag === 'a') {
    const href = safeHref(el.getAttribute('href'))
    if (href) attrs = ` href="${escapeHtml(href)}"`
  } else if (tag === 'ol') {
    const start = olStart.get(source ?? el)
    if (start && start !== 1) attrs = ` start="${start}"`
  } else if (tag === 'img') {
    const src = safeImageSrc(el.getAttribute('src'))
    attrs = src ? ` src="${escapeHtml(src)}" alt="${escapeHtml(el.getAttribute('alt') ?? '')}"` : ''
  }
  return `<${tag}${attrs}>`
}

function serialize(node: Node, olStart: Map<Element, number>, cloneSource: Map<Element, Element>): string {
  if (node.nodeType === Node.TEXT_NODE) return escapeHtml(node.textContent ?? '')
  const inner = Array.from(node.childNodes)
    .map((c) => serialize(c, olStart, cloneSource))
    .join('')
  if (!(node instanceof Element)) return inner
  // Viewer controls (like a table's Copy button) are never part of the copy.
  if (node.hasAttribute('data-copy-skip') || node.tagName === 'BUTTON') return ''
  const tag = RENAME[node.tagName] ?? node.tagName
  if (!KEEP.has(tag) || node.getAttribute('aria-hidden') === 'true') return inner
  if (tag === 'BR') return '<br>'
  if (tag === 'IMG') return safeImageSrc(node.getAttribute('src')) ? openTag(node, olStart) : ''
  return `${openTag(node, olStart, cloneSource.get(node))}${inner}</${tag.toLowerCase()}>`
}

/** The number an ordered list should start at so a partial copy keeps the original numbering. */
function startFor(ol: Element, range: Range): number {
  const base = Number(ol.getAttribute('start')) || 1
  const items = Array.from(ol.children).filter((c) => c.tagName === 'LI')
  const first = items.findIndex((li) => range.intersectsNode(li))
  return base + Math.max(0, first)
}

/**
 * Clean HTML for a selection inside `root`: semantic tags only (no classes or
 * colours from the app's theme), partial tables and lists wrapped so they
 * stay valid, and numbered lists keeping their numbers.
 */
export function selectionToHtml(range: Range, root: Element): string {
  const fragment = range.cloneContents()
  const common =
    range.commonAncestorContainer instanceof Element
      ? range.commonAncestorContainer
      : range.commonAncestorContainer.parentElement
  if (!common) return ''

  // Pair each list in the fragment with the original it was cloned from (same document order).
  const olStart = new Map<Element, number>()
  const cloneSource = new Map<Element, Element>()
  const originals = Array.from(root.querySelectorAll('ol')).filter(
    (ol) => range.intersectsNode(ol) && !ol.contains(common),
  )
  Array.from(fragment.querySelectorAll('ol')).forEach((clone, i) => {
    const original = originals[i]
    if (original) {
      cloneSource.set(clone, original)
      olStart.set(original, startFor(original, range))
    }
  })

  let html = Array.from(fragment.childNodes)
    .map((n) => serialize(n, olStart, cloneSource))
    .join('')

  const wrap = (el: Element) => {
    if (el.tagName === 'OL') olStart.set(el, startFor(el, range))
    const tag = (RENAME[el.tagName] ?? el.tagName).toLowerCase()
    html = `${openTag(el, olStart)}${html}</${tag}>`
  }

  const multiBlock =
    STRUCTURAL.has(common.tagName) && !(common.tagName === 'LI' && !fragment.querySelector('ul,ol'))
  if (multiBlock) {
    // Rows or items from one table or list: rebuild the table or list around them.
    for (let el: Element | null = common; el && el !== root; el = el.parentElement) {
      if (STRUCTURAL.has(el.tagName)) wrap(el)
    }
  } else {
    // Inside one line: keep its inline formatting, and the heading or code block it sits in.
    const lineBlock = common.closest(LINE_LEVEL)
    for (let el: Element | null = common; el && el !== root; el = el.parentElement) {
      const tag = RENAME[el.tagName] ?? el.tagName
      if (['STRONG', 'EM', 'A', 'CODE'].includes(tag)) wrap(el)
      if (el === lineBlock) {
        if (['H1', 'H2', 'H3', 'PRE'].includes(tag)) wrap(el)
        break
      }
    }
  }
  return html
}
