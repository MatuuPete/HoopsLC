/**
 * Reading stored files as paragraphs and tables, and putting file contents on
 * the clipboard. PDF.js is loaded on first use so it stays out of the main bundle.
 */
import { blocksToHtml, blocksToPlain, layoutPage, parseDelimited, type Block, type PositionedText } from './textBlocks'

export type { Block } from './textBlocks'

export interface FileContent {
  blocks: Block[]
  /** Code and plain-text files keep a monospace, as-written look. */
  mono: boolean
}

export type ContentKind = 'text' | 'pdf'

interface Source {
  path: string
  name: string
  type: string
}

const contentCache = new Map<string, Promise<FileContent>>()

function delimiterFor(file: Source): ',' | '\t' | null {
  const name = file.name.toLowerCase()
  if (name.endsWith('.tsv') || file.type === 'text/tab-separated-values') return '\t'
  if (name.endsWith('.csv') || file.type === 'text/csv') return ','
  return null
}

async function loadText(file: Source, url: string): Promise<FileContent> {
  const res = await fetch(url)
  if (!res.ok) throw new Error(`Couldn't load the file (${res.status})`)
  const text = await res.text()
  const delimiter = delimiterFor(file)
  if (delimiter) {
    const rows = parseDelimited(text, delimiter)
    return { blocks: rows.length ? [{ type: 'table', rows }] : [], mono: false }
  }
  return { blocks: text.trim() ? [{ type: 'text', text }] : [], mono: true }
}

async function loadPdf(url: string): Promise<FileContent> {
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs')
  const { default: workerSrc } = await import('pdfjs-dist/legacy/build/pdf.worker.min.mjs?url')
  pdfjs.GlobalWorkerOptions.workerSrc = workerSrc

  const pdf = await pdfjs.getDocument({ url }).promise
  try {
    const blocks: Block[] = []
    for (let n = 1; n <= pdf.numPages; n += 1) {
      const page = await pdf.getPage(n)
      const content = await page.getTextContent()
      const items: PositionedText[] = []
      for (const item of content.items) {
        if (!('str' in item)) continue
        const [a, b, , d, x, y] = item.transform as number[]
        items.push({
          str: item.str,
          x,
          y,
          width: item.width,
          size: Math.abs(d) || Math.hypot(a, b) || item.height,
        })
      }
      blocks.push(...layoutPage(items))
    }
    return { blocks, mono: false }
  } finally {
    pdf.destroy()
  }
}

/**
 * A text file's or PDF's contents, cached by storage path (signed URLs
 * change, the file does not). A PDF of scanned pages has no blocks.
 */
export function loadFileContent(file: Source, url: string, kind: ContentKind): Promise<FileContent> {
  let pending = contentCache.get(file.path)
  if (!pending) {
    pending = kind === 'pdf' ? loadPdf(url) : loadText(file, url)
    pending.catch(() => contentCache.delete(file.path))
    contentCache.set(file.path, pending)
  }
  return pending
}

/** The file had nothing to copy (an empty file or a scanned PDF). */
export class EmptyTextError extends Error {
  constructor() {
    super('No text to copy')
  }
}

async function toPng(url: string): Promise<Blob> {
  const res = await fetch(url)
  if (!res.ok) throw new Error(`Couldn't load the image (${res.status})`)
  const blob = await res.blob()
  if (blob.type === 'image/png') return blob

  // Clipboards only reliably take PNG, so redraw anything else.
  const bitmap = await createImageBitmap(blob)
  const canvas = document.createElement('canvas')
  canvas.width = bitmap.width
  canvas.height = bitmap.height
  canvas.getContext('2d')?.drawImage(bitmap, 0, 0)
  bitmap.close()
  return new Promise((resolve, reject) =>
    canvas.toBlob((png) => (png ? resolve(png) : reject(new Error("Couldn't convert the image"))), 'image/png'),
  )
}

const canWriteRich = () => typeof ClipboardItem !== 'undefined' && !!navigator.clipboard?.write

/**
 * Copies the contents as plain text and, for anything with tables, as HTML so
 * spreadsheets and word processors paste real rows and columns. The
 * ClipboardItem is created straight away with promises for its contents:
 * Safari only allows the write if it starts inside the click.
 */
export async function copyContent(content: Promise<FileContent>): Promise<void> {
  const ready = content.then((c) => {
    if (c.blocks.length === 0) throw new EmptyTextError()
    return c
  })
  if (canWriteRich()) {
    const plain = ready.then((c) => new Blob([blocksToPlain(c.blocks)], { type: 'text/plain' }))
    const html = ready.then((c) => {
      const out = c.mono
        ? `<meta charset="utf-8"><pre>${blocksToPlain(c.blocks).replace(/&/g, '&amp;').replace(/</g, '&lt;')}</pre>`
        : blocksToHtml(c.blocks)
      return new Blob([out], { type: 'text/html' })
    })
    await navigator.clipboard.write([new ClipboardItem({ 'text/plain': plain, 'text/html': html })])
    return
  }
  await navigator.clipboard.writeText(blocksToPlain((await ready).blocks))
}

export async function copyImage(url: string): Promise<void> {
  if (!canWriteRich()) throw new Error("This browser can't copy images")
  await navigator.clipboard.write([new ClipboardItem({ 'image/png': toPng(url) })])
}
