import { useCallback, useEffect, useState } from 'react'
import {
  createClip,
  deleteClip,
  listClips,
  removeClipFiles,
  subscribeToClips,
  uploadClipFile,
  type Clip,
  type ClipFile,
} from './clipsApi'
import { useAuth } from '../auth/AuthContext'

/** A file waiting in the composer, with the name it will be saved under. */
export interface StagedFile {
  key: string
  file: File
  name: string
}

export interface UploadProgress {
  done: number
  total: number
}

export function useClips() {
  const { session } = useAuth()
  const userId = session?.user.id ?? null
  const [clips, setClips] = useState<Clip[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  // Background refreshes keep `loading` untouched so the list doesn't flash.
  const refresh = useCallback(async () => {
    try {
      setClips(await listClips())
      setError(null)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load clips')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    if (!userId) return
    refresh()

    // Pick up clips saved on another device: live through Realtime, and
    // again whenever this tab comes back into view in case the socket dropped.
    const unsubscribe = subscribeToClips(refresh)
    const onVisible = () => {
      if (document.visibilityState === 'visible') refresh()
    }
    document.addEventListener('visibilitychange', onVisible)
    window.addEventListener('focus', onVisible)
    return () => {
      unsubscribe()
      document.removeEventListener('visibilitychange', onVisible)
      window.removeEventListener('focus', onVisible)
    }
  }, [userId, refresh])

  /**
   * Uploads the files one at a time (so progress is meaningful on a phone
   * connection), then saves the clip. If anything fails, files already
   * uploaded are removed so no orphans are left in storage.
   */
  async function addClip(
    body: string,
    staged: StagedFile[] = [],
    onProgress?: (progress: UploadProgress) => void,
  ) {
    if (!userId) return
    const uploaded: ClipFile[] = []
    try {
      for (const item of staged) {
        onProgress?.({ done: uploaded.length, total: staged.length })
        uploaded.push(await uploadClipFile(item.file, item.name, userId))
      }
      onProgress?.({ done: uploaded.length, total: staged.length })
      const created = await createClip(body, uploaded, userId)
      setClips((prev) => [created, ...prev.filter((clip) => clip.id !== created.id)])
    } catch (err) {
      await removeClipFiles(uploaded.map((f) => f.path)).catch(() => {})
      throw err
    }
  }

  async function removeClip(clip: Clip) {
    await deleteClip(clip)
    setClips((prev) => prev.filter((c) => c.id !== clip.id))
  }

  return { clips, loading, error, addClip, removeClip, refresh }
}
