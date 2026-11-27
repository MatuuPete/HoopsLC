import { Fragment, useState, type ClipboardEvent, type ReactNode } from 'react'
import { copyBlocks } from '../lib/fileText'
import { selectionToHtml } from '../lib/htmlBlocks'
import { hasHeaderRow, lineText, nestList, type Block, type Line, type ListNode } from '../lib/textBlocks'

const focusRing =
  'focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent'

/** Tables longer than this show their first rows only; copying still takes them all. */
const MAX_RENDER_ROWS = 1000

/** Figures ("1,204", "-3.5%", "$12.00", "(42)") line up on the right, as in a spreadsheet. */
const NUMERIC = /^[-+(]?[$€£¥₱]?\s?\d[\d,.\s]*%?\)?$/

function Spans({ line }: { line: Line }) {
  return (
    <>
      {line.map((span, i) => {
        let node: ReactNode = span.text.split('\n').map((part, j) => (
          <Fragment key={j}>
            {j > 0 && <br />}
            {part}
          </Fragment>
        ))
        if (span.italic) node = <em>{node}</em>
        if (span.bold) node = <strong className="font-semibold text-text">{node}</strong>
        if (span.href) {
          node = (
            <a href={span.href} target="_blank" rel="noreferrer" className="text-accent underline underline-offset-2">
              {node}
            </a>
          )
        }
        return <Fragment key={i}>{node}</Fragment>
      })}
    </>
  )
}

function ListView({ nodes }: { nodes: ListNode[] }) {
  return (
    <>
      {nodes.map((node, i) => {
        const items = node.items.map((item, j) => (
          <li key={j} className="pl-1 marker:text-muted">
            <Spans line={item.spans} />
            {item.children.length > 0 && <ListView nodes={item.children} />}
          </li>
        ))
        return node.ordered ? (
          <ol key={i} start={node.start} className="ml-6 list-decimal space-y-1 [&_ol]:mt-1 [&_ol]:list-[lower-alpha] [&_ul]:mt-1">
            {items}
          </ol>
        ) : (
          <ul key={i} className="ml-6 list-disc space-y-1 [&_ol]:mt-1 [&_ul]:mt-1 [&_ul]:list-[circle]">
            {items}
          </ul>
        )
      })}
    </>
  )
}

function TableView({
  rows,
  onCopy,
}: {
  rows: Line[][]
  onCopy: () => Promise<void>
}) {
  const [state, setState] = useState<'idle' | 'copied' | 'failed'>('idle')
  const header = hasHeaderRow(rows)
  const shown = rows.length > MAX_RENDER_ROWS ? rows.slice(0, MAX_RENDER_ROWS) : rows
  const width = Math.max(...rows.map((r) => r.length))

  async function handleCopy() {
    try {
      await onCopy()
      setState('copied')
    } catch {
      setState('failed')
    }
    window.setTimeout(() => setState('idle'), 1800)
  }

  return (
    <div className="group relative">
      <button
        type="button"
        data-copy-skip
        onClick={handleCopy}
        className={`absolute -top-3 right-2 z-10 inline-flex h-7 select-none items-center gap-1.5 rounded-md border border-border bg-bg px-2 text-xs font-medium shadow-lg transition-opacity sm:opacity-0 sm:group-hover:opacity-100 sm:focus-visible:opacity-100 ${focusRing} ${
          state === 'copied' ? 'text-accent' : state === 'failed' ? 'text-red-400' : 'text-muted hover:text-text'
        }`}
      >
        {state === 'copied' ? 'Table copied' : state === 'failed' ? 'Copy failed' : 'Copy table'}
      </button>
      <div className="overflow-x-auto rounded-lg border border-border">
        <table className="min-w-full border-collapse text-sm">
          <tbody>
            {shown.map((row, r) => {
              const isHead = header && r === 0
              const Cell = isHead ? 'th' : 'td'
              return (
                <tr key={r} className={isHead ? 'bg-white/[0.06]' : 'even:bg-white/[0.02]'}>
                  {Array.from({ length: width }, (_, c) => {
                    const cell = row[c] ?? []
                    const numeric = !isHead && NUMERIC.test(lineText(cell).trim())
                    return (
                      <Cell
                        key={c}
                        className={`border-b border-r border-border px-3 py-2 align-top last:border-r-0 ${
                          isHead ? 'text-left font-semibold text-text' : 'text-text/90'
                        } ${numeric ? 'text-right font-mono tabular-nums' : ''}`}
                      >
                        <Spans line={cell} />
                      </Cell>
                    )
                  })}
                </tr>
              )
            })}
          </tbody>
        </table>
        {shown !== rows && (
          <p data-copy-skip className="select-none border-t border-border px-3 py-2 text-xs text-muted">
            Showing the first {MAX_RENDER_ROWS.toLocaleString()} of {rows.length.toLocaleString()} rows. Copy table
            takes them all.
          </p>
        )}
      </div>
    </div>
  )
}

const headingClass = {
  1: 'text-2xl font-semibold tracking-tight',
  2: 'text-xl font-semibold tracking-tight',
  3: 'text-base font-semibold',
} as const

/**
 * A document as headings, paragraphs, lists and tables. Selecting any part
 * and pressing Ctrl+C copies clean formatting (no theme colours), so it
 * pastes into Confluence, Word or Docs looking like the original.
 */
export function DocumentView({ blocks, onMessage }: { blocks: Block[]; onMessage: (message: string) => void }) {
  function handleCopy(e: ClipboardEvent<HTMLDivElement>) {
    const selection = window.getSelection()
    if (!selection || selection.isCollapsed || selection.rangeCount === 0) return
    const range = selection.getRangeAt(0)
    if (!e.currentTarget.contains(range.commonAncestorContainer)) return
    const html = selectionToHtml(range, e.currentTarget)
    if (!html) return
    e.clipboardData.setData('text/html', `<meta charset="utf-8">${html}`)
    e.clipboardData.setData('text/plain', selection.toString())
    e.preventDefault()
  }

  return (
    <div className="h-full w-full max-w-4xl overflow-auto rounded-xl border border-border bg-panel">
      <article
        onCopy={handleCopy}
        className="flex select-text flex-col gap-4 px-5 py-6 text-[15px] leading-relaxed text-text/90 sm:px-10 sm:py-10"
      >
        {blocks.map((block, i) => {
          switch (block.type) {
            case 'heading': {
              const Tag = `h${block.level}` as const
              return (
                <Tag key={i} className={`${headingClass[block.level]} text-text ${i > 0 ? 'mt-3' : ''}`}>
                  <Spans line={block.spans} />
                </Tag>
              )
            }
            case 'paragraph':
              return (
                <p key={i} className="break-words">
                  {block.lines.map((line, j) => (
                    <Fragment key={j}>
                      {j > 0 && <br />}
                      <Spans line={line} />
                    </Fragment>
                  ))}
                </p>
              )
            case 'list':
              return (
                <div key={i}>
                  <ListView nodes={nestList(block.items)} />
                </div>
              )
            case 'table':
              return (
                <TableView
                  key={i}
                  rows={block.rows}
                  onCopy={async () => {
                    await copyBlocks(Promise.resolve([block]))
                    onMessage('Table copied. It pastes as a table in Confluence, Excel, Sheets, Word and Docs.')
                  }}
                />
              )
            case 'code':
              return (
                <pre
                  key={i}
                  className="overflow-x-auto whitespace-pre-wrap break-words rounded-lg border border-border bg-bg/60 p-4 font-mono text-[13px] leading-relaxed text-text"
                >
                  <code>{block.text}</code>
                </pre>
              )
            case 'image':
              return <img key={i} src={block.src} alt={block.alt} className="max-w-full rounded-md" />
          }
        })}
      </article>
    </div>
  )
}
