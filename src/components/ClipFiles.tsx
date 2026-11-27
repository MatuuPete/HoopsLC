import { useEffect, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { downloadUrl, signClipFileUrls, type ClipFile } from '../data/clipsApi'
import { fileExtension, formatBytes, isImage, previewKind } from '../data/clipFiles'
import type { StagedFile } from '../data/useClips'
import { EmptyTextError, copyContent, copyImage, loadFileContent, type Block, type FileContent } from '../lib/fileText'
import { IconButton } from './ui'

const focusRing =
  'focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent'

/** Signed links last an hour; renew a little before that. */
const RESIGN_MS = 50 * 60_000

/** Square tile showing a file's extension, tinted by broad kind. */
export function FileBadge({ name, type, size = 'md' }: { name: string; type: string; size?: 'sm' | 'md' | 'lg' }) {
  const ext = fileExtension(name) || 'FILE'
  const tone =
    type === 'application/pdf' || ext === 'PDF'
      ? 'text-red-300 bg-red-400/10 border-red-400/20'
      : type.startsWith('image/')
        ? 'text-sky-300 bg-sky-400/10 border-sky-400/20'
        : type.startsWith('video/') || type.startsWith('audio/')
          ? 'text-violet-300 bg-violet-400/10 border-violet-400/20'
          : /sheet|excel|csv/.test(type)
            ? 'text-accent bg-accent/10 border-accent/20'
            : /word|document|text/.test(type)
              ? 'text-blue-300 bg-blue-400/10 border-blue-400/20'
              : 'text-muted bg-white/[0.04] border-border'
  const dims =
    size === 'sm' ? 'h-9 w-9 text-[9px]' : size === 'lg' ? 'h-16 w-16 text-sm' : 'h-10 w-10 text-[10px]'
  return (
    <span
      aria-hidden
      className={`flex shrink-0 items-center justify-center rounded-md border font-mono font-semibold tracking-wide ${tone} ${dims}`}
    >
      {ext}
    </span>
  )
}

function Icon({ children, className = 'h-3.5 w-3.5' }: { children: ReactNode; className?: string }) {
  return (
    <svg viewBox="0 0 16 16" className={className} fill="none" aria-hidden>
      {children}
    </svg>
  )
}

const stroke = { stroke: 'currentColor', strokeWidth: 1.4, strokeLinecap: 'round', strokeLinejoin: 'round' } as const

const downloadPath = <path d="M8 2.5v8m0 0L5 7.5m3 3 3-3M3 12.5v1h10v-1" {...stroke} />
const closePath = <path d="m4.5 4.5 7 7m0-7-7 7" {...stroke} strokeWidth={1.5} />
const eyePath = (
  <>
    <path d="M1.5 8S4 3.5 8 3.5 14.5 8 14.5 8 12 12.5 8 12.5 1.5 8 1.5 8Z" {...stroke} />
    <circle cx="8" cy="8" r="2" {...stroke} />
  </>
)
const externalPath = <path d="M9 2.5h4.5V7M13.5 2.5 7.5 8.5M11.5 9.5v3a1 1 0 0 1-1 1h-7a1 1 0 0 1-1-1v-7a1 1 0 0 1 1-1h3" {...stroke} />
const chevronLeft = <path d="M10 3.5 5.5 8l4.5 4.5" {...stroke} strokeWidth={1.6} />
const chevronRight = <path d="M6 3.5 10.5 8 6 12.5" {...stroke} strokeWidth={1.6} />
const checkPath = <path d="m3.5 8.5 3 3 6-7" {...stroke} strokeWidth={1.6} />
const copyPath = (
  <>
    <rect x="5.5" y="5.5" width="8" height="8" rx="1.5" {...stroke} />
    <path d="M10.5 5.5V4a1.5 1.5 0 0 0-1.5-1.5H4A1.5 1.5 0 0 0 2.5 4v5A1.5 1.5 0 0 0 4 10.5h1.5" {...stroke} />
  </>
)

/* ------------------------------------------------------------------ */
/* Composer: files staged before saving                                */
/* ------------------------------------------------------------------ */

function StagedThumb({ file }: { file: File }) {
  const [url, setUrl] = useState<string | null>(null)
  useEffect(() => {
    const next = URL.createObjectURL(file)
    setUrl(next)
    return () => URL.revokeObjectURL(next)
  }, [file])
  if (!url) return <span className="h-9 w-9 shrink-0 rounded-md bg-white/[0.04]" />
  return <img src={url} alt="" className="h-9 w-9 shrink-0 rounded-md border border-border object-cover" />
}

export function StagedFileList({
  items,
  disabled,
  onRemove,
}: {
  items: StagedFile[]
  disabled: boolean
  onRemove: (key: string) => void
}) {
  if (items.length === 0) return null
  return (
    <ul className="grid gap-2 px-4 pb-4 sm:grid-cols-2 sm:px-5" aria-label="Attached files">
      {items.map(({ key, file, name }) => (
        <li
          key={key}
          className="flex min-w-0 items-center gap-3 rounded-lg border border-border bg-bg/60 py-2 pl-2 pr-1.5"
        >
          {isImage(file) ? <StagedThumb file={file} /> : <FileBadge name={name} type={file.type} size="sm" />}
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm text-text" title={name}>
              {name}
            </p>
            <p className="font-mono text-[11px] tabular-nums text-muted">{formatBytes(file.size)}</p>
          </div>
          {!disabled && (
            <IconButton label={`Remove ${name}`} onClick={() => onRemove(key)}>
              {closePath}
            </IconButton>
          )}
        </li>
      ))}
    </ul>
  )
}

/* ------------------------------------------------------------------ */
/* Shared                                                              */
/* ------------------------------------------------------------------ */

function useSignedUrls(paths: string[]): Record<string, string> {
  const [urls, setUrls] = useState<Record<string, string>>({})
  const key = paths.join('\n')

  useEffect(() => {
    if (!key) return
    let cancelled = false
    const sign = () =>
      signClipFileUrls(key.split('\n'))
        .then((next) => {
          if (!cancelled) setUrls(next)
        })
        .catch(() => {})
    sign()
    const id = window.setInterval(sign, RESIGN_MS)
    return () => {
      cancelled = true
      window.clearInterval(id)
    }
  }, [key])

  return urls
}

function useDownload(file: ClipFile, onError: (message: string) => void) {
  const [busy, setBusy] = useState(false)
  async function start() {
    if (busy) return
    setBusy(true)
    try {
      // The link carries Content-Disposition: attachment, so navigating to
      // it saves the file without leaving the page.
      window.location.assign(await downloadUrl(file))
    } catch (err) {
      onError(err instanceof Error ? err.message : `Couldn't download “${file.name}”`)
    } finally {
      setBusy(false)
    }
  }
  return { busy, start }
}

/* ------------------------------------------------------------------ */
/* Viewer                                                              */
/* ------------------------------------------------------------------ */

function Unavailable({ file, message }: { file: ClipFile; message: string }) {
  return (
    <div className="flex max-w-sm flex-col items-center gap-4 rounded-xl border border-border bg-panel px-8 py-10 text-center">
      <FileBadge name={file.name} type={file.type} size="lg" />
      <div>
        <p className="text-sm font-medium text-text">{message}</p>
        <p className="mt-1 text-xs text-muted">Download it to open it in another app.</p>
      </div>
    </div>
  )
}

/** Tables longer than this show their first rows only; Copy still takes them all. */
const MAX_RENDER_ROWS = 1000

function TableBlock({ rows }: { rows: string[][] }) {
  const shown = rows.length > MAX_RENDER_ROWS ? rows.slice(0, MAX_RENDER_ROWS) : rows
  return (
    <div className="overflow-x-auto rounded-lg border border-border">
      <table className="min-w-full border-collapse text-sm">
        <tbody>
          {shown.map((row, r) => (
            <tr key={r} className={r === 0 ? 'bg-white/[0.05] font-medium' : 'even:bg-white/[0.02]'}>
              {row.map((cell, c) => (
                <td
                  key={c}
                  className="whitespace-pre-wrap border-b border-r border-border px-3 py-1.5 align-top text-text last:border-r-0"
                >
                  {cell}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      {shown !== rows && (
        <p className="border-t border-border px-3 py-2 text-xs text-muted">
          Showing the first {MAX_RENDER_ROWS.toLocaleString()} of {rows.length.toLocaleString()} rows. Copy takes
          them all.
        </p>
      )}
    </div>
  )
}

function BlocksView({ content }: { content: FileContent }) {
  if (content.mono) {
    const text = content.blocks.map((b) => (b.type === 'text' ? b.text : '')).join('\n\n')
    return (
      <pre className="h-full w-full max-w-5xl select-text overflow-auto whitespace-pre-wrap break-words rounded-xl border border-border bg-panel p-5 font-mono text-[13px] leading-relaxed text-text sm:p-6">
        {text}
      </pre>
    )
  }
  return (
    <div className="h-full w-full max-w-5xl select-text overflow-auto rounded-xl border border-border bg-panel p-5 sm:p-8">
      <div className="flex flex-col gap-5">
        {content.blocks.map((block: Block, i) =>
          block.type === 'table' ? (
            <TableBlock key={i} rows={block.rows} />
          ) : (
            <p key={i} className="whitespace-pre-wrap break-words text-[15px] leading-relaxed text-text">
              {block.text}
            </p>
          ),
        )}
      </div>
    </div>
  )
}

/** A text file, CSV as a table, or a PDF's text and tables — all selectable. */
function TextPreview({ url, file, kind }: { url: string; file: ClipFile; kind: 'text' | 'pdf' }) {
  const [state, setState] = useState<FileContent | 'loading' | 'error'>('loading')

  useEffect(() => {
    let cancelled = false
    setState('loading')
    loadFileContent(file, url, kind)
      .then((content) => !cancelled && setState(content))
      .catch(() => !cancelled && setState('error'))
    return () => {
      cancelled = true
    }
    // Keyed on the path: a live refresh hands over a new but identical file object.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [file.path, url, kind])

  if (state === 'loading') {
    return <p className="animate-pulse text-sm text-muted">{kind === 'pdf' ? 'Reading text…' : 'Loading…'}</p>
  }
  if (state === 'error') return <Unavailable file={file} message="This file couldn't be loaded." />
  if (state.blocks.length === 0) {
    return (
      <Unavailable
        file={file}
        message={kind === 'pdf' ? 'This PDF has no text to select. It may be scanned pages.' : 'This file is empty.'}
      />
    )
  }
  return <BlocksView content={state} />
}

function ViewerStage({ file, url, pdfMode }: { file: ClipFile; url: string | undefined; pdfMode: PdfMode }) {
  const [failed, setFailed] = useState(false)
  useEffect(() => setFailed(false), [file.path])

  const kind = previewKind(file)
  if (kind === 'none') return <Unavailable file={file} message="No preview for this file type." />
  if (!url) return <p className="animate-pulse text-sm text-muted">Loading…</p>
  if (failed) return <Unavailable file={file} message="Your browser can't show this file." />

  switch (kind) {
    case 'image':
      return (
        <img
          src={url}
          alt={file.name}
          onError={() => setFailed(true)}
          className="max-h-full max-w-full rounded-md object-contain shadow-2xl"
        />
      )
    case 'pdf':
      if (pdfMode === 'text') return <TextPreview url={url} file={file} kind="pdf" />
      return (
        <iframe
          key={url}
          src={url}
          title={file.name}
          className="h-full w-full max-w-5xl rounded-md border border-border bg-white"
        />
      )
    case 'video':
      return (
        <video
          key={url}
          src={url}
          controls
          playsInline
          onError={() => setFailed(true)}
          className="max-h-full max-w-full rounded-md bg-black"
        />
      )
    case 'audio':
      return (
        <div className="flex w-full max-w-md flex-col items-center gap-5 rounded-xl border border-border bg-panel px-6 py-8">
          <FileBadge name={file.name} type={file.type} size="lg" />
          <audio key={url} src={url} controls onError={() => setFailed(true)} className="w-full" />
        </div>
      )
    case 'text':
      return <TextPreview url={url} file={file} kind="text" />
  }
}

type PdfMode = 'page' | 'text'
type CopyState = 'idle' | 'working' | 'copied' | 'failed'

/** Copies a text file's text, a PDF's text, or an image. */
function ViewerCopyButton({
  file,
  url,
  onMessage,
}: {
  file: ClipFile
  url: string | undefined
  onMessage: (message: string) => void
}) {
  const [state, setState] = useState<CopyState>('idle')
  const kind = previewKind(file)

  useEffect(() => setState('idle'), [file.path])
  useEffect(() => {
    if (state !== 'copied' && state !== 'failed') return
    const id = window.setTimeout(() => setState('idle'), 2000)
    return () => window.clearTimeout(id)
  }, [state])

  if (!url || (kind !== 'text' && kind !== 'pdf' && kind !== 'image')) return null
  const what = kind === 'image' ? 'image' : 'text'

  async function handleCopy() {
    if (!url || state === 'working') return
    setState('working')
    const content = kind === 'image' ? null : loadFileContent(file, url, kind as 'text' | 'pdf')
    try {
      await (content ? copyContent(content) : copyImage(url))
      setState('copied')
      const hasTable = content ? (await content).blocks.some((b) => b.type === 'table') : false
      onMessage(
        kind === 'image'
          ? 'Image copied'
          : hasTable
            ? 'Copied. Tables paste as tables in Excel, Sheets, Word and Docs.'
            : 'Text copied',
      )
    } catch (err) {
      setState('failed')
      const loaded = content ? await content.catch(() => null) : null
      if (err instanceof EmptyTextError || (loaded !== null && loaded.blocks.length === 0)) {
        onMessage(kind === 'pdf' ? 'This PDF has no text to copy. It may be scanned pages.' : 'This file is empty.')
      } else if (err instanceof Error && err.name === 'NotAllowedError') {
        onMessage('Your browser blocked clipboard access.')
      } else {
        onMessage(err instanceof Error ? err.message : `Couldn't copy the ${what}.`)
      }
    }
  }

  return (
    <button
      type="button"
      onClick={handleCopy}
      aria-label={`Copy ${what}`}
      title={`Copy ${what}`}
      className={`${viewerButton} ${state === 'copied' ? 'text-accent hover:text-accent' : state === 'failed' ? 'text-red-400 hover:text-red-400' : ''}`}
    >
      <Icon className={`h-3.5 w-3.5 ${state === 'working' ? 'animate-pulse' : ''}`}>
        {state === 'copied' ? checkPath : copyPath}
      </Icon>
      <span className="hidden sm:inline">
        {state === 'working' ? 'Copying…' : state === 'copied' ? 'Copied' : state === 'failed' ? 'Copy failed' : `Copy ${what}`}
      </span>
    </button>
  )
}

const viewerButton = `inline-flex h-9 items-center justify-center gap-1.5 rounded-lg px-2.5 text-sm font-medium text-muted transition-colors hover:bg-white/[0.08] hover:text-text ${focusRing}`

function FileViewer({
  files,
  urls,
  index,
  onIndex,
  onClose,
}: {
  files: ClipFile[]
  urls: Record<string, string>
  index: number
  onIndex: (index: number) => void
  onClose: () => void
}) {
  const file = files[index]
  const url = urls[file.path]
  const many = files.length > 1
  const closeRef = useRef<HTMLButtonElement>(null)
  const [toast, setToast] = useState<string | null>(null)
  const download = useDownload(file, setToast)
  const isPdf = previewKind(file) === 'pdf'
  const [pdfMode, setPdfMode] = useState<PdfMode>('page')

  useEffect(() => {
    if (!toast) return
    const id = window.setTimeout(() => setToast(null), 3500)
    return () => window.clearTimeout(id)
  }, [toast])

  const go = (delta: number) => onIndex((index + delta + files.length) % files.length)

  useEffect(() => {
    const previousFocus = document.activeElement as HTMLElement | null
    const previousOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    closeRef.current?.focus()
    return () => {
      document.body.style.overflow = previousOverflow
      previousFocus?.focus()
    }
  }, [])

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key === 'Escape') onClose()
      else if (many && e.key === 'ArrowRight') go(1)
      else if (many && e.key === 'ArrowLeft') go(-1)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`Viewing ${file.name}`}
      className="fixed inset-0 z-50 flex flex-col bg-black/90 font-body backdrop-blur-sm"
    >
      <header className="flex items-center gap-3 border-b border-white/10 bg-bg/80 px-3 py-2 sm:px-5">
        <FileBadge name={file.name} type={file.type} size="sm" />
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-medium text-text" title={file.name}>
            {file.name}
          </p>
          <p className="font-mono text-[11px] tabular-nums text-muted">
            {formatBytes(file.size)}
            {many && (
              <>
                <span className="mx-1.5 text-border">/</span>
                {index + 1} of {files.length}
              </>
            )}
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-0.5">
          {isPdf && (
            <div
              role="radiogroup"
              aria-label="PDF view"
              className="mr-1 flex rounded-lg border border-white/10 bg-white/[0.03] p-0.5"
            >
              {(['page', 'text'] as const).map((mode) => (
                <button
                  key={mode}
                  type="button"
                  role="radio"
                  aria-checked={pdfMode === mode}
                  onClick={() => setPdfMode(mode)}
                  title={mode === 'page' ? 'Show the pages' : 'Show selectable text and tables'}
                  className={`h-7 rounded-md px-2.5 text-xs font-medium transition-colors ${focusRing} ${
                    pdfMode === mode ? 'bg-white/[0.1] text-text' : 'text-muted hover:text-text'
                  }`}
                >
                  {mode === 'page' ? 'Page' : 'Text'}
                </button>
              ))}
            </div>
          )}
          <ViewerCopyButton file={file} url={url} onMessage={setToast} />
          {url && previewKind(file) !== 'none' && (
            <a href={url} target="_blank" rel="noreferrer" className={viewerButton} title="Open in new tab">
              <Icon>{externalPath}</Icon>
              <span className="hidden sm:inline">Open in new tab</span>
            </a>
          )}
          <button
            type="button"
            onClick={download.start}
            disabled={download.busy}
            className={`${viewerButton} disabled:opacity-50`}
            title="Download"
            aria-label={`Download ${file.name}`}
          >
            <Icon className={`h-3.5 w-3.5 ${download.busy ? 'animate-pulse' : ''}`}>{downloadPath}</Icon>
            <span className="hidden sm:inline">Download</span>
          </button>
          <button ref={closeRef} type="button" onClick={onClose} className={viewerButton} aria-label="Close viewer">
            <Icon className="h-4 w-4">{closePath}</Icon>
          </button>
        </div>
      </header>

      <div
        className="relative flex min-h-0 flex-1 items-center justify-center p-3 sm:p-6"
        onClick={(e) => {
          if (e.target === e.currentTarget) onClose()
        }}
      >
        <ViewerStage file={file} url={url} pdfMode={pdfMode} />

        {toast && (
          <p
            role="status"
            className="pointer-events-none absolute bottom-5 left-1/2 max-w-[calc(100%-2rem)] -translate-x-1/2 rounded-lg border border-white/10 bg-panel px-4 py-2.5 text-center text-sm text-text shadow-2xl"
          >
            {toast}
          </p>
        )}

        {many && (
          <>
            <button
              type="button"
              onClick={() => go(-1)}
              aria-label="Previous file"
              className={`absolute left-2 top-1/2 flex h-10 w-10 -translate-y-1/2 items-center justify-center rounded-full border border-white/10 bg-bg/80 text-text transition-colors hover:bg-panel sm:left-4 ${focusRing}`}
            >
              <Icon className="h-4 w-4">{chevronLeft}</Icon>
            </button>
            <button
              type="button"
              onClick={() => go(1)}
              aria-label="Next file"
              className={`absolute right-2 top-1/2 flex h-10 w-10 -translate-y-1/2 items-center justify-center rounded-full border border-white/10 bg-bg/80 text-text transition-colors hover:bg-panel sm:right-4 ${focusRing}`}
            >
              <Icon className="h-4 w-4">{chevronRight}</Icon>
            </button>
          </>
        )}
      </div>
    </div>,
    document.body,
  )
}

/* ------------------------------------------------------------------ */
/* Saved clip: previews, view and download                             */
/* ------------------------------------------------------------------ */

function FileRow({
  file,
  onView,
  onError,
}: {
  file: ClipFile
  onView: (() => void) | null
  onError: (message: string) => void
}) {
  const download = useDownload(file, onError)
  return (
    <li className="flex min-w-0 items-center gap-3 bg-bg/40 py-2 pl-2 pr-2">
      <FileBadge name={file.name} type={file.type} size="sm" />
      <div className="min-w-0 flex-1">
        {onView ? (
          <button
            type="button"
            onClick={onView}
            className={`block max-w-full truncate text-left text-sm text-text hover:underline hover:underline-offset-2 ${focusRing}`}
            title={`View ${file.name}`}
          >
            {file.name}
          </button>
        ) : (
          <p className="truncate text-sm text-text" title={file.name}>
            {file.name}
          </p>
        )}
        <p className="font-mono text-[11px] tabular-nums text-muted">
          {formatBytes(file.size)}
          {!onView && <span className="text-muted/70"> · No preview</span>}
        </p>
      </div>
      <div className="flex shrink-0 items-center gap-1">
        {onView && (
          <button
            type="button"
            onClick={onView}
            aria-label={`View ${file.name}`}
            className={`inline-flex h-8 items-center gap-1.5 rounded-md border border-border px-2.5 text-xs font-medium text-text transition-colors hover:border-muted hover:bg-white/5 ${focusRing}`}
          >
            <Icon>{eyePath}</Icon>
            View
          </button>
        )}
        <button
          type="button"
          onClick={download.start}
          disabled={download.busy}
          aria-label={`Download ${file.name}`}
          title="Download"
          className={`inline-flex h-8 items-center justify-center gap-1.5 rounded-md text-xs font-medium text-muted transition-colors hover:bg-white/[0.06] hover:text-text disabled:opacity-50 ${
            onView ? 'w-8' : 'border border-border px-2.5 text-text hover:border-muted'
          } ${focusRing}`}
        >
          <Icon className={`h-3.5 w-3.5 ${download.busy ? 'animate-pulse' : ''}`}>{downloadPath}</Icon>
          {!onView && <span className="hidden sm:inline">{download.busy ? 'Preparing…' : 'Download'}</span>}
        </button>
      </div>
    </li>
  )
}

export function ClipAttachments({
  files,
  onError,
}: {
  files: ClipFile[]
  onError: (message: string) => void
}) {
  const urls = useSignedUrls(files.map((f) => f.path))
  const viewable = files.filter((f) => previewKind(f) !== 'none')
  const images = files.filter(isImage)
  const [viewing, setViewing] = useState<number | null>(null)

  if (files.length === 0) return null
  const open = (file: ClipFile) => setViewing(viewable.indexOf(file))

  return (
    <div className="flex flex-col gap-3">
      {images.length > 0 && (
        <div className={`grid gap-2 ${images.length === 1 ? 'grid-cols-1' : 'grid-cols-2 sm:grid-cols-3'}`}>
          {images.map((file) => {
            const url = urls[file.path]
            return (
              <button
                key={file.path}
                type="button"
                onClick={() => open(file)}
                aria-label={`View ${file.name}`}
                className={`group relative block overflow-hidden rounded-lg border border-border bg-bg ${
                  images.length === 1 ? 'max-h-80' : 'aspect-[4/3]'
                } ${focusRing}`}
              >
                {url ? (
                  <img
                    src={url}
                    alt={file.name}
                    loading="lazy"
                    className={`mx-auto w-full transition-transform duration-300 group-hover:scale-[1.02] ${
                      images.length === 1 ? 'max-h-80 object-contain' : 'h-full object-cover'
                    }`}
                  />
                ) : (
                  <span className="block h-full min-h-[8rem] w-full animate-pulse bg-white/[0.03]" />
                )}
              </button>
            )
          })}
        </div>
      )}

      <ul className="flex flex-col divide-y divide-border overflow-hidden rounded-lg border border-border">
        {files.map((file) => (
          <FileRow
            key={file.path}
            file={file}
            onView={previewKind(file) !== 'none' ? () => open(file) : null}
            onError={onError}
          />
        ))}
      </ul>

      {viewing !== null && viewable[viewing] && (
        <FileViewer
          files={viewable}
          urls={urls}
          index={viewing}
          onIndex={setViewing}
          onClose={() => setViewing(null)}
        />
      )}
    </div>
  )
}
