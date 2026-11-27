import {
  useEffect,
  useRef,
  useState,
  type ClipboardEvent,
  type DragEvent,
  type KeyboardEvent,
} from 'react'
import { useClips, type StagedFile, type UploadProgress } from '../data/useClips'
import type { Clip } from '../data/clipsApi'
import { MAX_FILE_BYTES, MAX_FILES_PER_CLIP, acceptFiles, formatBytes, nameForPastedFile } from '../data/clipFiles'
import { Eyebrow } from '../components/LineupParts'
import { ClipAttachments, StagedFileList } from '../components/ClipFiles'
import { IconButton, SearchInput, buttonPrimary, buttonSecondary, trashPath } from '../components/ui'

const canReadClipboard = typeof navigator !== 'undefined' && !!navigator.clipboard?.readText

/** Clips longer than this start collapsed. */
const COLLAPSE_LINES = 6
const COLLAPSE_CHARS = 420

const toolButton =
  'inline-flex h-7 items-center gap-1.5 rounded-md px-2 text-xs font-medium text-muted transition-colors hover:bg-white/[0.06] hover:text-text focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent disabled:pointer-events-none disabled:opacity-40'

function formatRelative(iso: string, now: number): string {
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return ''
  const minutes = Math.floor((now - date.getTime()) / 60_000)
  if (minutes < 1) return 'Just now'
  if (minutes < 60) return `${minutes}m ago`
  const hours = Math.floor(minutes / 60)
  if (hours < 24) return `${hours}h ago`
  if (hours < 48) return 'Yesterday'
  return date.toLocaleDateString(undefined, { month: 'short', day: 'numeric' })
}

function formatFull(iso: string): string {
  return new Date(iso).toLocaleString(undefined, {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  })
}

function plural(n: number, word: string): string {
  return `${n.toLocaleString()} ${word}${n === 1 ? '' : 's'}`
}

/** Re-renders every minute so relative timestamps stay current. */
function useNow(): number {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 60_000)
    return () => window.clearInterval(id)
  }, [])
  return now
}

/** True while files are dragged over the window, so the drop zone can light up. */
function useWindowFileDrag(): boolean {
  const [dragging, setDragging] = useState(false)
  useEffect(() => {
    let depth = 0
    const hasFiles = (e: globalThis.DragEvent) => !!e.dataTransfer?.types.includes('Files')
    const onEnter = (e: globalThis.DragEvent) => {
      if (!hasFiles(e)) return
      depth += 1
      setDragging(true)
    }
    const onLeave = (e: globalThis.DragEvent) => {
      if (!hasFiles(e)) return
      depth = Math.max(0, depth - 1)
      if (depth === 0) setDragging(false)
    }
    // A file dropped anywhere but the drop zone would otherwise replace the page.
    const onOver = (e: globalThis.DragEvent) => {
      if (hasFiles(e)) e.preventDefault()
    }
    const onDrop = (e: globalThis.DragEvent) => {
      if (hasFiles(e)) e.preventDefault()
      depth = 0
      setDragging(false)
    }
    window.addEventListener('dragenter', onEnter)
    window.addEventListener('dragleave', onLeave)
    window.addEventListener('dragover', onOver)
    window.addEventListener('drop', onDrop)
    return () => {
      window.removeEventListener('dragenter', onEnter)
      window.removeEventListener('dragleave', onLeave)
      window.removeEventListener('dragover', onOver)
      window.removeEventListener('drop', onDrop)
    }
  }, [])
  return dragging
}

function CopyButton({ text }: { text: string }) {
  const [state, setState] = useState<'idle' | 'copied' | 'failed'>('idle')

  useEffect(() => {
    if (state === 'idle') return
    const id = window.setTimeout(() => setState('idle'), 1800)
    return () => window.clearTimeout(id)
  }, [state])

  async function handleCopy() {
    try {
      await navigator.clipboard.writeText(text)
      setState('copied')
    } catch {
      setState('failed')
    }
  }

  return (
    <button
      type="button"
      onClick={handleCopy}
      aria-live="polite"
      className={`inline-flex h-7 items-center gap-1.5 rounded-md px-2 text-xs font-medium transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent ${
        state === 'copied'
          ? 'bg-accent/10 text-accent'
          : state === 'failed'
            ? 'text-red-400'
            : 'text-muted hover:bg-white/[0.06] hover:text-text'
      }`}
    >
      <svg viewBox="0 0 16 16" className="h-3.5 w-3.5" fill="none" aria-hidden>
        {state === 'copied' ? (
          <path d="m3.5 8.5 3 3 6-7" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
        ) : (
          <>
            <rect x="5.5" y="5.5" width="8" height="8" rx="1.5" stroke="currentColor" strokeWidth="1.4" />
            <path d="M10.5 5.5V4a1.5 1.5 0 0 0-1.5-1.5H4A1.5 1.5 0 0 0 2.5 4v5A1.5 1.5 0 0 0 4 10.5h1.5" stroke="currentColor" strokeWidth="1.4" />
          </>
        )}
      </svg>
      {state === 'copied' ? 'Copied' : state === 'failed' ? 'Copy failed' : 'Copy'}
    </button>
  )
}

function ClipCard({
  clip,
  latest,
  now,
  onDelete,
  onError,
}: {
  clip: Clip
  latest: boolean
  now: number
  onDelete: (clip: Clip) => void
  onError: (message: string) => void
}) {
  const long = clip.body.split('\n').length > COLLAPSE_LINES || clip.body.length > COLLAPSE_CHARS
  const [expanded, setExpanded] = useState(false)
  const bodyId = `clip-${clip.id}`
  const hasText = clip.body.length > 0
  const totalBytes = clip.files.reduce((sum, f) => sum + f.size, 0)

  return (
    <article
      className={`rounded-xl border bg-panel transition-colors ${latest ? 'border-accent/30' : 'border-border'}`}
    >
      <header className="flex items-center justify-between gap-3 px-4 pt-3">
        <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted">
          {latest && (
            <span className="inline-flex h-5 items-center gap-1.5 rounded-full bg-accent/10 px-2 text-[11px] font-semibold text-accent">
              <span className="h-1.5 w-1.5 rounded-full bg-accent" />
              Latest
            </span>
          )}
          <time dateTime={clip.createdAt} title={formatFull(clip.createdAt)}>
            {formatRelative(clip.createdAt, now)}
          </time>
          {hasText && (
            <>
              <span className="text-border" aria-hidden>
                /
              </span>
              <span className="font-mono text-[11px] tabular-nums">{plural(clip.body.length, 'char')}</span>
            </>
          )}
          {clip.files.length > 0 && (
            <>
              <span className="text-border" aria-hidden>
                /
              </span>
              <span className="font-mono text-[11px] tabular-nums">
                {plural(clip.files.length, 'file')} · {formatBytes(totalBytes)}
              </span>
            </>
          )}
        </div>
        <div className="-mr-1 flex items-center gap-0.5">
          {hasText && <CopyButton text={clip.body} />}
          <IconButton label="Delete clip" tone="danger" onClick={() => onDelete(clip)}>
            {trashPath}
          </IconButton>
        </div>
      </header>

      <div className="flex flex-col gap-3 px-4 pb-4 pt-2">
        {hasText && (
          <div>
            <p
              id={bodyId}
              className={`whitespace-pre-wrap break-words text-[15px] leading-relaxed text-text ${
                long && !expanded ? 'line-clamp-6' : ''
              }`}
            >
              {clip.body}
            </p>
            {long && (
              <button
                type="button"
                onClick={() => setExpanded((v) => !v)}
                aria-expanded={expanded}
                aria-controls={bodyId}
                className="mt-2 text-xs font-medium text-accent hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent"
              >
                {expanded ? 'Show less' : 'Show all'}
              </button>
            )}
          </div>
        )}
        <ClipAttachments files={clip.files} onError={onError} />
      </div>
    </article>
  )
}

export function AdminClipboardPage() {
  const { clips, loading, error, addClip, removeClip } = useClips()
  const now = useNow()
  const windowDrag = useWindowFileDrag()
  const fileInput = useRef<HTMLInputElement>(null)
  const [draft, setDraft] = useState('')
  const [staged, setStaged] = useState<StagedFile[]>([])
  const [overZone, setOverZone] = useState(false)
  const [progress, setProgress] = useState<UploadProgress | null>(null)
  const [saving, setSaving] = useState(false)
  const [notice, setNotice] = useState<string | null>(null)
  const [query, setQuery] = useState('')

  const trimmed = draft.trim()
  const canSave = (trimmed.length > 0 || staged.length > 0) && !saving
  const stagedBytes = staged.reduce((sum, s) => sum + s.file.size, 0)
  const needle = query.trim().toLowerCase()
  const visible = needle
    ? clips.filter(
        (clip) =>
          clip.body.toLowerCase().includes(needle) ||
          clip.files.some((f) => f.name.toLowerCase().includes(needle)),
      )
    : clips

  function stageFiles(incoming: File[], pasted = false) {
    if (incoming.length === 0) return
    const { accepted, rejection } = acceptFiles(incoming, staged.length)
    setNotice(rejection)
    if (accepted.length === 0) return
    setStaged((prev) => [
      ...prev,
      ...accepted.map((file) => ({
        key: crypto.randomUUID(),
        file,
        name: pasted ? nameForPastedFile(file) : file.name,
      })),
    ])
  }

  async function handleSave() {
    if (!canSave) return
    setSaving(true)
    setNotice(null)
    try {
      await addClip(trimmed ? draft : '', staged, setProgress)
      setDraft('')
      setStaged([])
    } catch (err) {
      setNotice(err instanceof Error ? err.message : 'Failed to save clip')
    } finally {
      setSaving(false)
      setProgress(null)
    }
  }

  async function handlePaste() {
    setNotice(null)
    try {
      // Prefer the rich API so copied screenshots come through as files.
      if (navigator.clipboard.read) {
        const items = await navigator.clipboard.read()
        const images: File[] = []
        let text = ''
        for (const item of items) {
          const imageType = item.types.find((t) => t.startsWith('image/'))
          if (imageType) {
            const blob = await item.getType(imageType)
            images.push(new File([blob], 'image.png', { type: imageType }))
          } else if (item.types.includes('text/plain')) {
            text += await (await item.getType('text/plain')).text()
          }
        }
        if (images.length) stageFiles(images, true)
        if (text) setDraft((prev) => (prev.trim() ? `${prev}\n${text}` : text))
        if (images.length || text) return
      }
      const text = await navigator.clipboard.readText()
      if (!text) {
        setNotice('Your clipboard is empty.')
        return
      }
      setDraft((prev) => (prev.trim() ? `${prev}\n${text}` : text))
    } catch {
      setNotice('Clipboard access was blocked. Long-press the box and choose Paste instead.')
    }
  }

  function handleTextareaPaste(e: ClipboardEvent<HTMLTextAreaElement>) {
    const files = Array.from(e.clipboardData.files)
    if (files.length === 0) return
    // Pasting a copied file or screenshot attaches it; any text still pastes.
    if (!e.clipboardData.getData('text/plain')) e.preventDefault()
    stageFiles(files, true)
  }

  function handleDrop(e: DragEvent<HTMLElement>) {
    e.preventDefault()
    setOverZone(false)
    if (saving) return
    stageFiles(Array.from(e.dataTransfer.files))
  }

  async function handleDelete(clip: Clip) {
    if (clip.files.length > 0 && !window.confirm(`Delete this clip and its ${plural(clip.files.length, 'file')}?`)) {
      return
    }
    try {
      await removeClip(clip)
    } catch (err) {
      setNotice(err instanceof Error ? err.message : 'Failed to delete clip')
    }
  }

  function handleKeyDown(e: KeyboardEvent<HTMLTextAreaElement>) {
    if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
      e.preventDefault()
      handleSave()
    }
  }

  const saveLabel = progress && progress.total > 0
    ? progress.done < progress.total
      ? `Uploading ${progress.done + 1} of ${progress.total}…`
      : 'Saving…'
    : saving
      ? 'Saving…'
      : 'Save clip'

  return (
    <div className="mx-auto w-full max-w-3xl px-4 py-6 font-body sm:px-6 lg:py-10">
      <header className="border-b border-border pb-6">
        <h1 className="font-display text-4xl uppercase leading-none tracking-wide text-text sm:text-5xl">
          Clipboard
        </h1>
        <p className="mt-3 text-sm text-muted">
          Paste text or drop in documents on one device, pick them up on another. Clips are private to your
          account.
        </p>
      </header>

      <section
        onDragOver={(e) => {
          e.preventDefault()
          if (!overZone) setOverZone(true)
        }}
        onDragLeave={(e) => {
          if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOverZone(false)
        }}
        onDrop={handleDrop}
        className={`relative mt-6 rounded-xl border bg-panel transition-colors lg:mt-8 ${
          overZone
            ? 'border-accent'
            : windowDrag
              ? 'border-dashed border-accent/50'
              : 'border-border focus-within:border-accent/40'
        }`}
      >
        <div className="flex items-center justify-between gap-3 border-b border-border px-4 py-2.5 sm:px-5">
          <label htmlFor="clip-draft">
            <Eyebrow>New clip</Eyebrow>
          </label>
          <div className="-mr-2 flex items-center gap-0.5">
            <button
              type="button"
              onClick={() => fileInput.current?.click()}
              disabled={saving || staged.length >= MAX_FILES_PER_CLIP}
              className={toolButton}
            >
              <svg viewBox="0 0 16 16" className="h-3.5 w-3.5" fill="none" aria-hidden>
                <path
                  d="m13 7.5-5.2 5.2a3.2 3.2 0 0 1-4.5-4.5l5.4-5.4a2.1 2.1 0 0 1 3 3L6.5 11a1 1 0 0 1-1.5-1.5l4.8-4.8"
                  stroke="currentColor"
                  strokeWidth="1.4"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>
              Attach files
            </button>
            {canReadClipboard && (
              <button type="button" onClick={handlePaste} disabled={saving} className={toolButton}>
                <svg viewBox="0 0 16 16" className="h-3.5 w-3.5" fill="none" aria-hidden>
                  <rect x="3" y="3" width="10" height="11" rx="1.5" stroke="currentColor" strokeWidth="1.4" />
                  <path d="M6 3V2.5A.5.5 0 0 1 6.5 2h3a.5.5 0 0 1 .5.5V3M5.5 7h5M5.5 10h3" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
                </svg>
                <span className="hidden sm:inline">Paste from clipboard</span>
                <span className="sm:hidden">Paste</span>
              </button>
            )}
          </div>
          <input
            ref={fileInput}
            type="file"
            multiple
            hidden
            onChange={(e) => {
              stageFiles(Array.from(e.target.files ?? []))
              e.target.value = ''
            }}
          />
        </div>

        <textarea
          id="clip-draft"
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={handleKeyDown}
          onPaste={handleTextareaPaste}
          disabled={saving}
          placeholder={staged.length ? 'Add a note (optional)…' : 'Paste or type text here, or drop files in…'}
          rows={staged.length ? 3 : 6}
          className="block min-h-[6rem] w-full resize-y bg-transparent px-4 py-4 text-[15px] leading-relaxed text-text placeholder:text-muted/70 focus:outline-none disabled:opacity-60 sm:px-5"
        />

        <StagedFileList
          items={staged}
          disabled={saving}
          onRemove={(key) => setStaged((prev) => prev.filter((s) => s.key !== key))}
        />

        {staged.length === 0 && (
          <button
            type="button"
            onClick={() => fileInput.current?.click()}
            disabled={saving}
            className="mx-4 mb-4 flex w-[calc(100%-2rem)] items-center justify-center gap-2 rounded-lg border border-dashed border-border px-4 py-3 text-xs text-muted transition-colors hover:border-muted hover:text-text focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent sm:mx-5 sm:w-[calc(100%-2.5rem)]"
          >
            <svg viewBox="0 0 16 16" className="h-3.5 w-3.5" fill="none" aria-hidden>
              <path d="M8 11V3m0 0L5 6m3-3 3 3M3 10.5v2h10v-2" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
            <span>
              <span className="font-medium text-text sm:hidden">Upload documents</span>
              <span className="hidden sm:inline">
                Drop documents here or <span className="text-text underline underline-offset-2">browse</span>
              </span>
              <span className="text-muted/70"> · up to {formatBytes(MAX_FILE_BYTES)} each</span>
            </span>
          </button>
        )}

        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border px-4 py-3 sm:px-5">
          <span className="font-mono text-[11px] tabular-nums text-muted">
            {plural(draft.length, 'char')}
            {staged.length > 0 && (
              <>
                <span className="mx-2 text-border">/</span>
                {plural(staged.length, 'file')} · {formatBytes(stagedBytes)}
              </>
            )}
            <span className="hidden sm:inline">
              <span className="mx-2 text-border">/</span>Ctrl + Enter to save
            </span>
          </span>
          <div className="flex gap-2">
            {(draft || staged.length > 0) && !saving && (
              <button
                type="button"
                onClick={() => {
                  setDraft('')
                  setStaged([])
                }}
                className={buttonSecondary}
              >
                Clear
              </button>
            )}
            <button type="button" onClick={handleSave} disabled={!canSave} className={buttonPrimary}>
              {saveLabel}
            </button>
          </div>
        </div>

        {progress && progress.total > 0 && (
          <div className="absolute inset-x-0 bottom-0 h-0.5 overflow-hidden rounded-b-xl" aria-hidden>
            <div
              className="h-full bg-accent transition-[width] duration-300"
              style={{ width: `${Math.max(6, (progress.done / progress.total) * 100)}%` }}
            />
          </div>
        )}

        {overZone && (
          <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center gap-2 rounded-xl bg-bg/85 backdrop-blur-[2px]">
            <svg viewBox="0 0 16 16" className="h-6 w-6 text-accent" fill="none" aria-hidden>
              <path d="M8 11V3m0 0L5 6m3-3 3 3M3 10.5v2h10v-2" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
            <p className="text-sm font-medium text-text">Drop to attach</p>
            <p className="text-xs text-muted">Up to {MAX_FILES_PER_CLIP} files, {formatBytes(MAX_FILE_BYTES)} each</p>
          </div>
        )}
      </section>

      {(notice || error) && (
        <p
          role="alert"
          className="mt-4 rounded-xl border border-red-400/25 bg-red-400/[0.05] px-5 py-3 text-sm text-red-300"
        >
          {notice ?? error}
        </p>
      )}

      <section className="mt-10">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Eyebrow>Saved clips</Eyebrow>
            <span className="rounded-full bg-white/[0.08] px-1.5 font-mono text-[11px] tabular-nums text-text">
              {clips.length}
            </span>
          </div>
          {clips.length > 3 && (
            <div className="w-full sm:w-64">
              <SearchInput value={query} onChange={setQuery} placeholder="Search clips and files" label="Search clips" />
            </div>
          )}
        </div>

        {loading ? (
          <div className="rounded-xl border border-border bg-panel px-5 py-10 text-center text-sm text-muted">
            Loading clips…
          </div>
        ) : clips.length === 0 ? (
          <div className="rounded-xl border border-dashed border-border px-6 py-12 text-center">
            <p className="text-sm text-text">Nothing saved yet</p>
            <p className="mt-1 text-sm text-muted">
              Save a clip or a document on your phone and it shows up here on your laptop.
            </p>
          </div>
        ) : visible.length === 0 ? (
          <div className="rounded-xl border border-border bg-panel px-5 py-10 text-center text-sm text-muted">
            No clips match “{query.trim()}”.
          </div>
        ) : (
          <div className="flex flex-col gap-3">
            {visible.map((clip) => (
              <ClipCard
                key={clip.id}
                clip={clip}
                latest={clip.id === clips[0].id}
                now={now}
                onDelete={handleDelete}
                onError={setNotice}
              />
            ))}
          </div>
        )}
      </section>
    </div>
  )
}
