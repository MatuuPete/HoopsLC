import { useEffect, useState } from 'react'
import { downloadUrl, signClipFileUrls, type ClipFile } from '../data/clipsApi'
import { fileExtension, formatBytes, isImage } from '../data/clipFiles'
import type { StagedFile } from '../data/useClips'
import { IconButton } from './ui'

const focusRing =
  'focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent'

/** Signed preview links last an hour; renew a little before that. */
const RESIGN_MS = 50 * 60_000

/** Square tile showing a file's extension, tinted by broad kind. */
export function FileBadge({ name, type, size = 'md' }: { name: string; type: string; size?: 'sm' | 'md' }) {
  const ext = fileExtension(name) || 'FILE'
  const tone =
    type === 'application/pdf'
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
  return (
    <span
      aria-hidden
      className={`flex shrink-0 items-center justify-center rounded-md border font-mono font-semibold tracking-wide ${tone} ${
        size === 'sm' ? 'h-9 w-9 text-[9px]' : 'h-10 w-10 text-[10px]'
      }`}
    >
      {ext}
    </span>
  )
}

const downloadPath = (
  <path
    d="M8 2.5v8m0 0L5 7.5m3 3 3-3M3 12.5v1h10v-1"
    stroke="currentColor"
    strokeWidth="1.4"
    strokeLinecap="round"
    strokeLinejoin="round"
  />
)

const closePath = <path d="m4.5 4.5 7 7m0-7-7 7" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />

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
/* Saved clip: previews and downloads                                  */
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

function DownloadButton({ file, onError }: { file: ClipFile; onError: (message: string) => void }) {
  const [busy, setBusy] = useState(false)

  async function handleClick() {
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

  return (
    <button
      type="button"
      onClick={handleClick}
      disabled={busy}
      aria-label={`Download ${file.name}`}
      title="Download"
      className={`inline-flex h-8 shrink-0 items-center gap-1.5 rounded-md border border-border px-2.5 text-xs font-medium text-text transition-colors hover:border-muted hover:bg-white/5 disabled:opacity-50 ${focusRing}`}
    >
      <svg viewBox="0 0 16 16" className={`h-3.5 w-3.5 ${busy ? 'animate-pulse' : ''}`} fill="none" aria-hidden>
        {downloadPath}
      </svg>
      <span className="hidden sm:inline">{busy ? 'Preparing…' : 'Download'}</span>
    </button>
  )
}

export function ClipAttachments({
  files,
  onError,
}: {
  files: ClipFile[]
  onError: (message: string) => void
}) {
  const images = files.filter(isImage)
  const urls = useSignedUrls(images.map((f) => f.path))
  if (files.length === 0) return null

  return (
    <div className="flex flex-col gap-3">
      {images.length > 0 && (
        <div className={`grid gap-2 ${images.length === 1 ? 'grid-cols-1' : 'grid-cols-2 sm:grid-cols-3'}`}>
          {images.map((file) => {
            const url = urls[file.path]
            return (
              <a
                key={file.path}
                href={url}
                target="_blank"
                rel="noreferrer"
                aria-label={`Open ${file.name}`}
                className={`group relative block overflow-hidden rounded-lg border border-border bg-bg ${
                  images.length === 1 ? 'max-h-80' : 'aspect-[4/3]'
                } ${focusRing}`}
              >
                {url ? (
                  <img
                    src={url}
                    alt={file.name}
                    loading="lazy"
                    className={`w-full transition-transform duration-300 group-hover:scale-[1.02] ${
                      images.length === 1 ? 'max-h-80 object-contain' : 'h-full object-cover'
                    }`}
                  />
                ) : (
                  <span className="block h-full min-h-[8rem] w-full animate-pulse bg-white/[0.03]" />
                )}
              </a>
            )
          })}
        </div>
      )}

      <ul className="flex flex-col divide-y divide-border overflow-hidden rounded-lg border border-border">
        {files.map((file) => (
          <li key={file.path} className="flex min-w-0 items-center gap-3 bg-bg/40 py-2 pl-2 pr-2">
            <FileBadge name={file.name} type={file.type} size="sm" />
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm text-text" title={file.name}>
                {file.name}
              </p>
              <p className="font-mono text-[11px] tabular-nums text-muted">{formatBytes(file.size)}</p>
            </div>
            <DownloadButton file={file} onError={onError} />
          </li>
        ))}
      </ul>
    </div>
  )
}
