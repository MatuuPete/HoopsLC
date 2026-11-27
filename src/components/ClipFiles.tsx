import { useEffect, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { downloadUrl, signClipFileUrls, type ClipFile } from '../data/clipsApi'
import { fileExtension, formatBytes, isImage, previewKind } from '../data/clipFiles'
import type { StagedFile } from '../data/useClips'
import {
  EmptyTextError,
  copyBlocks,
  copyImage,
  loadFileContent,
  type Block,
  type ContentKind,
  type CopyFormat,
} from '../lib/fileText'
import { DocumentView } from './DocumentView'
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
const chevronDown = <path d="m4 6 4 4 4-4" {...stroke} strokeWidth={1.6} />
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

type DocKind = ContentKind

/** Which reader turns this file into a document, if any. */
function docKind(file: ClipFile): DocKind | null {
  const kind = previewKind(file)
  return kind === 'text' || kind === 'pdf' || kind === 'docx' ? kind : null
}

/** A text file, CSV, Word document or a PDF's text — selectable and copyable with formatting. */
function DocumentPreview({
  url,
  file,
  kind,
  onMessage,
}: {
  url: string
  file: ClipFile
  kind: DocKind
  onMessage: (message: string) => void
}) {
  const [state, setState] = useState<Block[] | 'loading' | 'error'>('loading')

  useEffect(() => {
    let cancelled = false
    setState('loading')
    loadFileContent(file, url, kind)
      .then((blocks) => !cancelled && setState(blocks))
      .catch(() => !cancelled && setState('error'))
    return () => {
      cancelled = true
    }
    // Keyed on the path: a live refresh hands over a new but identical file object.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [file.path, url, kind])

  if (state === 'loading') {
    return <p className="animate-pulse text-sm text-muted">{kind === 'text' ? 'Loading…' : 'Reading document…'}</p>
  }
  if (state === 'error') return <Unavailable file={file} message="This file couldn't be read." />
  if (state.length === 0) {
    return (
      <Unavailable
        file={file}
        message={kind === 'pdf' ? 'This PDF has no text to select. It may be scanned pages.' : 'This file is empty.'}
      />
    )
  }
  return <DocumentView blocks={state} onMessage={onMessage} />
}

function ViewerStage({
  file,
  url,
  pdfMode,
  onMessage,
}: {
  file: ClipFile
  url: string | undefined
  pdfMode: PdfMode
  onMessage: (message: string) => void
}) {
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
      if (pdfMode === 'text') return <DocumentPreview url={url} file={file} kind="pdf" onMessage={onMessage} />
      return (
        <iframe
          key={url}
          src={url}
          title={file.name}
          className="h-full w-full max-w-5xl rounded-md border border-border bg-white"
        />
      )
    case 'docx':
    case 'text':
      return <DocumentPreview url={url} file={file} kind={kind} onMessage={onMessage} />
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
  }
}

type PdfMode = 'page' | 'text'
type CopyState = 'idle' | 'working' | 'copied' | 'failed'

const PDF_MODE_KEY = 'clipboard.pdfMode'

function readPdfMode(): PdfMode {
  try {
    return window.localStorage.getItem(PDF_MODE_KEY) === 'text' ? 'text' : 'page'
  } catch {
    return 'page'
  }
}

function savePdfMode(mode: PdfMode) {
  try {
    window.localStorage.setItem(PDF_MODE_KEY, mode)
  } catch {
    // Remembering the choice is a convenience; private windows may refuse.
  }
}

const COPY_OPTIONS: { format: CopyFormat; label: string; hint: string }[] = [
  { format: 'formatted', label: 'Copy with formatting', hint: 'Confluence, Word, Google Docs, Excel' },
  { format: 'plain', label: 'Copy as plain text', hint: 'Chats, email, plain text fields' },
  { format: 'markdown', label: 'Copy as Markdown', hint: 'GitHub, Slack, Notion, Markdown editors' },
]

const COPIED_MESSAGE: Record<CopyFormat, string> = {
  formatted: 'Copied with formatting. Headings, bold, lists and tables paste as they look here.',
  plain: 'Copied as plain text.',
  markdown: 'Copied as Markdown.',
}

/** Copies the whole document (in a chosen format) or an image. */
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
  const [menuOpen, setMenuOpen] = useState(false)
  const menuRef = useRef<HTMLDivElement>(null)
  const kind = previewKind(file)
  const doc = docKind(file)

  useEffect(() => {
    setState('idle')
    setMenuOpen(false)
  }, [file.path])

  useEffect(() => {
    if (state !== 'copied' && state !== 'failed') return
    const id = window.setTimeout(() => setState('idle'), 2000)
    return () => window.clearTimeout(id)
  }, [state])

  useEffect(() => {
    if (!menuOpen) return
    // Capture phase, so Escape closes the menu without also closing the viewer.
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation()
        setMenuOpen(false)
      }
    }
    const onPointer = (e: PointerEvent) => {
      if (!menuRef.current?.contains(e.target as Node)) setMenuOpen(false)
    }
    window.addEventListener('keydown', onKey, true)
    window.addEventListener('pointerdown', onPointer)
    return () => {
      window.removeEventListener('keydown', onKey, true)
      window.removeEventListener('pointerdown', onPointer)
    }
  }, [menuOpen])

  if (!url || (!doc && kind !== 'image')) return null
  const what = kind === 'image' ? 'image' : 'all'

  async function handleCopy(format: CopyFormat = 'formatted') {
    setMenuOpen(false)
    if (!url || state === 'working') return
    setState('working')
    const content = doc ? loadFileContent(file, url, doc) : null
    try {
      await (content ? copyBlocks(content, format) : copyImage(url))
      setState('copied')
      onMessage(content ? COPIED_MESSAGE[format] : 'Image copied')
    } catch (err) {
      setState('failed')
      const loaded = content ? await content.catch(() => null) : null
      if (err instanceof EmptyTextError || (loaded !== null && loaded.length === 0)) {
        onMessage(kind === 'pdf' ? 'This PDF has no text to copy. It may be scanned pages.' : 'This file is empty.')
      } else if (err instanceof Error && err.name === 'NotAllowedError') {
        onMessage('Your browser blocked clipboard access.')
      } else {
        onMessage(err instanceof Error ? err.message : "Couldn't copy.")
      }
    }
  }

  const tone =
    state === 'copied' ? 'text-accent hover:text-accent' : state === 'failed' ? 'text-red-400 hover:text-red-400' : ''
  const label =
    state === 'working' ? 'Copying…' : state === 'copied' ? 'Copied' : state === 'failed' ? 'Copy failed' : `Copy ${what}`

  return (
    <div ref={menuRef} className="relative flex items-center">
      <button
        type="button"
        onClick={() => handleCopy()}
        aria-label={kind === 'image' ? 'Copy image' : 'Copy all with formatting'}
        title={kind === 'image' ? 'Copy image' : 'Copy all with formatting'}
        className={`${viewerButton} ${doc ? 'rounded-r-none pr-2' : ''} ${tone}`}
      >
        <Icon className={`h-3.5 w-3.5 ${state === 'working' ? 'animate-pulse' : ''}`}>
          {state === 'copied' ? checkPath : copyPath}
        </Icon>
        <span className="hidden sm:inline">{label}</span>
      </button>
      {doc && (
        <button
          type="button"
          onClick={() => setMenuOpen((v) => !v)}
          aria-label="More copy options"
          aria-haspopup="menu"
          aria-expanded={menuOpen}
          className={`${viewerButton} rounded-l-none px-1.5`}
        >
          <Icon className="h-3 w-3">{chevronDown}</Icon>
        </button>
      )}
      {menuOpen && (
        <div
          role="menu"
          className="absolute right-0 top-full z-20 mt-1.5 w-72 overflow-hidden rounded-xl border border-white/10 bg-panel p-1 shadow-2xl"
        >
          {COPY_OPTIONS.map((option) => (
            <button
              key={option.format}
              type="button"
              role="menuitem"
              onClick={() => handleCopy(option.format)}
              className={`flex w-full flex-col items-start rounded-lg px-3 py-2 text-left transition-colors hover:bg-white/[0.06] ${focusRing}`}
            >
              <span className="text-sm font-medium text-text">{option.label}</span>
              <span className="text-xs text-muted">{option.hint}</span>
            </button>
          ))}
          <p className="mt-1 border-t border-border px-3 pb-1.5 pt-2 text-[11px] leading-snug text-muted">
            Tip: select any part and press {navigator.platform.startsWith('Mac') ? '⌘' : 'Ctrl'}+C to copy just
            that, formatting included.
          </p>
        </div>
      )}
    </div>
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
  const [pdfMode, setPdfModeState] = useState<PdfMode>(readPdfMode)
  const setPdfMode = (mode: PdfMode) => {
    setPdfModeState(mode)
    savePdfMode(mode)
  }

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
      if (e.key === 'Escape') {
        onClose()
        return
      }
      // Leave arrow keys alone while someone is selecting text to copy.
      const selecting = e.shiftKey || e.ctrlKey || e.metaKey || e.altKey || !window.getSelection()?.isCollapsed
      if (!many || selecting) return
      if (e.key === 'ArrowRight') go(1)
      else if (e.key === 'ArrowLeft') go(-1)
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
        <ViewerStage file={file} url={url} pdfMode={pdfMode} onMessage={setToast} />

        {toast ? (
          <p
            role="status"
            className="pointer-events-none absolute bottom-5 left-1/2 w-max max-w-[calc(100%-2rem)] -translate-x-1/2 rounded-lg border border-white/10 bg-panel px-4 py-2.5 text-center text-sm text-text shadow-2xl"
          >
            {toast}
          </p>
        ) : (
          isPdf &&
          pdfMode === 'page' &&
          url && (
            <button
              type="button"
              onClick={() => setPdfMode('text')}
              className={`absolute bottom-5 left-1/2 w-max max-w-[calc(100%-2rem)] -translate-x-1/2 rounded-full border border-white/10 bg-panel/95 px-4 py-2 text-xs text-muted shadow-2xl transition-colors hover:text-text ${focusRing}`}
            >
              To copy with bold, lists and tables intact, switch to{' '}
              <span className="font-semibold text-text">Text</span>
            </button>
          )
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
