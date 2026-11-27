import { supabase } from '../lib/supabaseClient'
import { safeStorageName, type ClipFile } from './clipFiles'

export type { ClipFile } from './clipFiles'

const BUCKET = 'clip-files'

export interface Clip {
  id: string
  body: string
  files: ClipFile[]
  createdAt: string
}

interface ClipRow {
  id: string
  body: string
  files: ClipFile[] | null
  created_at: string
}

const COLUMNS = 'id, body, files, created_at'

function fromRow(row: ClipRow): Clip {
  return { id: row.id, body: row.body, files: row.files ?? [], createdAt: row.created_at }
}

export async function listClips(): Promise<Clip[]> {
  const { data, error } = await supabase
    .from('clips')
    .select(COLUMNS)
    .order('created_at', { ascending: false })
  if (error) throw error
  return (data as ClipRow[]).map(fromRow)
}

/** Uploads one file under the user's folder. */
export async function uploadClipFile(file: File, name: string, userId: string): Promise<ClipFile> {
  const path = `${userId}/${crypto.randomUUID()}/${safeStorageName(name)}`
  const type = file.type || 'application/octet-stream'
  const { error } = await supabase.storage.from(BUCKET).upload(path, file, {
    contentType: type,
    upsert: false,
  })
  if (error) throw new Error(`Couldn't upload “${name}”: ${error.message}`)
  return { path, name, size: file.size, type }
}

export async function removeClipFiles(paths: string[]): Promise<void> {
  if (paths.length === 0) return
  const { error } = await supabase.storage.from(BUCKET).remove(paths)
  if (error) throw error
}

export async function createClip(body: string, files: ClipFile[], userId: string): Promise<Clip> {
  const { data, error } = await supabase
    .from('clips')
    .insert({ user_id: userId, body, files })
    .select(COLUMNS)
    .single()
  if (error) throw error
  return fromRow(data as ClipRow)
}

/** Deletes the clip row, then its files. A file left behind is harmless; a dangling row is not. */
export async function deleteClip(clip: Clip): Promise<void> {
  const { error } = await supabase.from('clips').delete().eq('id', clip.id)
  if (error) throw error
  await removeClipFiles(clip.files.map((f) => f.path)).catch(() => {})
}

/** Short-lived links for showing previews. Missing paths come back absent. */
export async function signClipFileUrls(paths: string[]): Promise<Record<string, string>> {
  if (paths.length === 0) return {}
  const { data, error } = await supabase.storage.from(BUCKET).createSignedUrls(paths, 60 * 60)
  if (error) throw error
  const urls: Record<string, string> = {}
  for (const entry of data) {
    if (entry.path && entry.signedUrl) urls[entry.path] = entry.signedUrl
  }
  return urls
}

/** A one-minute link that downloads the file under its original name. */
export async function downloadUrl(file: ClipFile): Promise<string> {
  const { data, error } = await supabase.storage
    .from(BUCKET)
    .createSignedUrl(file.path, 60, { download: file.name })
  if (error) throw error
  return data.signedUrl
}

/** Calls `onChange` whenever a clip is added or removed on any device. Returns an unsubscribe. */
export function subscribeToClips(onChange: () => void): () => void {
  const channel = supabase
    .channel('clips')
    .on('postgres_changes', { event: '*', schema: 'public', table: 'clips' }, onChange)
    .subscribe()
  return () => {
    supabase.removeChannel(channel)
  }
}
