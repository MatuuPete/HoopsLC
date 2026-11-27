/** A file attached to a clip, stored in the private `clip-files` bucket. */
export interface ClipFile {
  /** Storage key: `<user id>/<upload id>/<safe name>`. */
  path: string
  name: string
  size: number
  type: string
}

/** Matches the bucket's file_size_limit (Supabase's free-tier ceiling). */
export const MAX_FILE_BYTES = 50 * 1024 * 1024
export const MAX_FILES_PER_CLIP = 10

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return ''
  if (bytes < 1024) return `${bytes} B`
  const units = ['KB', 'MB', 'GB']
  let value = bytes / 1024
  let unit = 0
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024
    unit += 1
  }
  return `${value < 10 ? value.toFixed(1) : Math.round(value)} ${units[unit]}`
}

/** Upper-case extension for the file badge ("PDF", "DOCX"); empty when there is none. */
export function fileExtension(name: string): string {
  const dot = name.lastIndexOf('.')
  if (dot <= 0 || dot === name.length - 1) return ''
  return name.slice(dot + 1).toUpperCase().slice(0, 4)
}

export function isImage(file: Pick<ClipFile, 'type'>): boolean {
  return file.type.startsWith('image/') && file.type !== 'image/svg+xml'
}

export type PreviewKind = 'image' | 'pdf' | 'docx' | 'video' | 'audio' | 'text' | 'none'

const DOCX_TYPE = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'

/** Text files larger than this are too slow to show in the viewer. */
export const MAX_TEXT_PREVIEW_BYTES = 2 * 1024 * 1024

const TEXT_EXTENSIONS = new Set([
  'TXT', 'MD', 'CSV', 'TSV', 'JSON', 'LOG', 'XML', 'YML', 'YAML', 'INI', 'SQL',
  'JS', 'TS', 'TSX', 'JSX', 'CSS', 'HTML', 'HTM', 'PY', 'SH', 'ENV',
])

/** How the in-app viewer can show a file, judged by type and then extension. */
export function previewKind(file: Pick<ClipFile, 'name' | 'type' | 'size'>): PreviewKind {
  const type = file.type.toLowerCase()
  const ext = fileExtension(file.name)
  if (type.startsWith('image/')) return 'image'
  if (type === 'application/pdf' || ext === 'PDF') return 'pdf'
  if (type === DOCX_TYPE || ext === 'DOCX') return 'docx'
  if (type.startsWith('video/')) return 'video'
  if (type.startsWith('audio/')) return 'audio'
  const texty =
    type.startsWith('text/') ||
    /^application\/(json|xml|javascript|x-javascript|sql|yaml|x-yaml|x-sh)$|\+(json|xml)$/.test(type) ||
    TEXT_EXTENSIONS.has(ext)
  if (texty && file.size <= MAX_TEXT_PREVIEW_BYTES) return 'text'
  return 'none'
}

/**
 * A storage-safe object name. Storage keys reject some characters, so the
 * original name is kept in the clip row and only this goes in the path.
 */
export function safeStorageName(name: string): string {
  const cleaned = name
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^A-Za-z0-9._-]+/g, '-')
    .replace(/-{2,}/g, '-')
    .replace(/^[-.]+|-+$/g, '')
  return cleaned.slice(-120) || 'file'
}

/** Pasted screenshots arrive as "image.png"; give them a dated name instead. */
export function nameForPastedFile(file: File, now = new Date()): string {
  if (file.name && file.name !== 'image.png') return file.name
  const ext = file.type.split('/')[1]?.replace('jpeg', 'jpg') || 'png'
  const pad = (n: number) => String(n).padStart(2, '0')
  const stamp = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())} ${pad(now.getHours())}.${pad(now.getMinutes())}.${pad(now.getSeconds())}`
  return `Screenshot ${stamp}.${ext}`
}

/**
 * Splits incoming files into those that fit alongside `alreadyStaged` and a
 * message explaining any that were turned away.
 */
export function acceptFiles(
  incoming: File[],
  alreadyStaged: number,
): { accepted: File[]; rejection: string | null } {
  const tooBig = incoming.filter((f) => f.size > MAX_FILE_BYTES)
  const empty = incoming.filter((f) => f.size === 0)
  const fitting = incoming.filter((f) => f.size > 0 && f.size <= MAX_FILE_BYTES)
  const room = Math.max(0, MAX_FILES_PER_CLIP - alreadyStaged)
  const accepted = fitting.slice(0, room)

  const reasons: string[] = []
  if (tooBig.length === 1) reasons.push(`“${tooBig[0].name}” is over ${formatBytes(MAX_FILE_BYTES)}`)
  else if (tooBig.length > 1) reasons.push(`${tooBig.length} files are over ${formatBytes(MAX_FILE_BYTES)}`)
  if (empty.length === 1) reasons.push(`“${empty[0].name}” is empty`)
  else if (empty.length > 1) reasons.push(`${empty.length} files are empty`)
  if (fitting.length > room) reasons.push(`a clip holds at most ${MAX_FILES_PER_CLIP} files`)

  const rejection = reasons.length
    ? `${reasons.join('; ').replace(/^./, (c) => c.toUpperCase())}.`
    : null
  return { accepted, rejection }
}
