/**
 * Reading stored files into the block model (headings, paragraphs, lists,
 * tables) and putting them on the clipboard. PDF.js and mammoth load on first
 * use so they stay out of the main bundle.
 */
import {
  blocksToHtml,
  blocksToMarkdown,
  blocksToPlain,
  bodySize,
  layoutPage,
  parseDelimited,
  proseBlocks,
  safeHref,
  tableFromGrid,
  type Block,
  type PositionedText,
} from './textBlocks'
import { htmlToBlocks } from './htmlBlocks'

export type { Block } from './textBlocks'

export type ContentKind = 'text' | 'pdf' | 'docx'
export type CopyFormat = 'formatted' | 'plain' | 'markdown'

interface Source {
  path: string
  name: string
  type: string
}

const CODE_EXTENSIONS = /\.(js|jsx|ts|tsx|json|xml|ya?ml|ini|sql|css|html?|py|sh|env|log)$/i

const contentCache = new Map<string, Promise<Block[]>>()

async function fetchOk(url: string): Promise<Response> {
  const res = await fetch(url)
  if (!res.ok) throw new Error(`Couldn't load the file (${res.status})`)
  return res
}

async function loadText(file: Source, url: string): Promise<Block[]> {
  const text = await (await fetchOk(url)).text()
  const name = file.name.toLowerCase()
  if (name.endsWith('.tsv') || file.type === 'text/tab-separated-values') {
    const rows = parseDelimited(text, '\t')
    return rows.length ? [tableFromGrid(rows)] : []
  }
  if (name.endsWith('.csv') || file.type === 'text/csv') {
    const rows = parseDelimited(text, ',')
    return rows.length ? [tableFromGrid(rows)] : []
  }
  if (!text.trim()) return []
  if (CODE_EXTENSIONS.test(name)) return [{ type: 'code', text }]
  return proseBlocks(text)
}

const BOLD_FONT = /bold|black|heavy|semibold|demibold|extrabold|ultrabold/i
const ITALIC_FONT = /italic|oblique/i

interface PdfFont {
  name?: string
  bold?: boolean
  black?: boolean
  italic?: boolean
}

async function loadPdf(url: string): Promise<Block[]> {
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs')
  const { default: workerSrc } = await import('pdfjs-dist/legacy/build/pdf.worker.min.mjs?url')
  pdfjs.GlobalWorkerOptions.workerSrc = workerSrc

  // Fonts are only inspected for their names, never installed or evaluated.
  const pdf = await pdfjs.getDocument({ url, disableFontFace: true, isEvalSupported: false }).promise
  try {
    const pages: PositionedText[][] = []
    for (let n = 1; n <= pdf.numPages; n += 1) {
      const page = await pdf.getPage(n)
      const [content, annotations] = await Promise.all([page.getTextContent(), page.getAnnotations()])
      // Parsing the page's drawing commands is what loads its fonts, which carry the bold/italic flags.
      await page.getOperatorList()

      const links = (annotations as { subtype?: string; url?: string; rect?: number[] }[])
        .filter((a) => a.subtype === 'Link' && a.rect && safeHref(a.url))
        .map((a) => ({ rect: a.rect as number[], href: safeHref(a.url) as string }))

      const fontCache = new Map<string, { bold: boolean; italic: boolean }>()
      const styleOf = (fontName: string) => {
        let style = fontCache.get(fontName)
        if (!style) {
          let font: PdfFont | null = null
          try {
            if (page.commonObjs.has(fontName)) font = page.commonObjs.get(fontName) as PdfFont
          } catch {
            font = null
          }
          const family = content.styles[fontName]?.fontFamily ?? ''
          const name = `${font?.name ?? ''} ${family}`
          style = {
            bold: !!font?.bold || !!font?.black || BOLD_FONT.test(name),
            italic: !!font?.italic || ITALIC_FONT.test(name),
          }
          fontCache.set(fontName, style)
        }
        return style
      }

      const items: PositionedText[] = []
      for (const item of content.items) {
        if (!('str' in item)) continue
        const [a, b, c, d, x, y] = item.transform as number[]
        const size = Math.hypot(c, d) || Math.hypot(a, b) || item.height
        const cx = x + item.width / 2
        const cy = y + size * 0.3
        const link = links.find(
          ({ rect: [x1, y1, x2, y2] }) =>
            cx >= Math.min(x1, x2) && cx <= Math.max(x1, x2) && cy >= Math.min(y1, y2) && cy <= Math.max(y1, y2),
        )
        items.push({ str: item.str, x, y, width: item.width, size, ...styleOf(item.fontName), href: link?.href })
      }
      pages.push(items)
      page.cleanup()
    }

    // Headings are judged against the whole document's body size, not each page's.
    const body = bodySize(pages.flat())
    return pages.flatMap((items) => layoutPage(items, body))
  } finally {
    pdf.destroy()
  }
}

async function loadDocx(url: string): Promise<Block[]> {
  const [{ default: mammoth }, res] = await Promise.all([import('mammoth/mammoth.browser.min.js'), fetchOk(url)])
  const { value } = await mammoth.convertToHtml({ arrayBuffer: await res.arrayBuffer() })
  return htmlToBlocks(value)
}

/**
 * A file's contents as blocks, cached by storage path (signed URLs change,
 * the file does not). A PDF of scanned pages has no blocks.
 */
export function loadFileContent(file: Source, url: string, kind: ContentKind): Promise<Block[]> {
  let pending = contentCache.get(file.path)
  if (!pending) {
    pending = kind === 'pdf' ? loadPdf(url) : kind === 'docx' ? loadDocx(url) : loadText(file, url)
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

const canWriteRich = () => typeof ClipboardItem !== 'undefined' && !!navigator.clipboard?.write

const htmlDocument = (body: string) => `<meta charset="utf-8">${body}`

/**
 * Copies blocks in the chosen format. "formatted" carries HTML (headings,
 * bold, lists, tables) for Confluence, Word, Docs and spreadsheets, plus
 * plain text for everything else. The ClipboardItem is created straight away
 * with promises for its contents: Safari only allows the write if it starts
 * inside the click, even when the file takes a moment to read.
 */
export async function copyBlocks(content: Promise<Block[]>, format: CopyFormat = 'formatted'): Promise<void> {
  const ready = content.then((blocks) => {
    if (blocks.length === 0) throw new EmptyTextError()
    return blocks
  })
  const text = (blocks: Block[]) => (format === 'markdown' ? blocksToMarkdown(blocks) : blocksToPlain(blocks))

  if (canWriteRich()) {
    const items: Record<string, Promise<Blob>> = {
      'text/plain': ready.then((b) => new Blob([text(b)], { type: 'text/plain' })),
    }
    if (format === 'formatted') {
      items['text/html'] = ready.then((b) => new Blob([htmlDocument(blocksToHtml(b))], { type: 'text/html' }))
    }
    await navigator.clipboard.write([new ClipboardItem(items)])
    return
  }
  await navigator.clipboard.writeText(text(await ready))
}

async function toPng(url: string): Promise<Blob> {
  const blob = await (await fetchOk(url)).blob()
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

export async function copyImage(url: string): Promise<void> {
  if (!canWriteRich()) throw new Error("This browser can't copy images")
  await navigator.clipboard.write([new ClipboardItem({ 'image/png': toPng(url) })])
}
