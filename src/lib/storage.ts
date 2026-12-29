import { MEDIA_BUCKET, supabase } from './supabase'

export function getMediaUrl(path: string | null | undefined): string | null {
  if (!path) return null
  if (path.startsWith('http://') || path.startsWith('https://') || path.startsWith('blob:')) return path
  return supabase.storage.from(MEDIA_BUCKET).getPublicUrl(path).data.publicUrl
}

/** Uploads a file under <userId>/<kind>/<uuid>.<ext> and returns the storage path. */
export async function uploadMedia(
  userId: string,
  kind: 'images' | 'videos' | 'documents' | 'audio' | 'avatars',
  file: Blob,
  extension: string,
  contentType?: string,
): Promise<{ path: string; size: number }> {
  const safeExt = extension.replace(/[^a-z0-9]/gi, '').toLowerCase() || 'bin'
  const path = `${userId}/${kind}/${crypto.randomUUID()}.${safeExt}`
  const { error } = await supabase.storage
    .from(MEDIA_BUCKET)
    .upload(path, file, {
      cacheControl: kind === 'avatars' ? '3600' : '31536000',
      upsert: false,
      contentType: contentType || file.type || `application/octet-stream`,
    })
  if (error) throw error
  return { path, size: file.size }
}

export async function downloadMedia(path: string): Promise<Blob> {
  const { data, error } = await supabase.storage.from(MEDIA_BUCKET).download(path)
  if (error || !data) throw error || new Error('Could not load media')
  return data
}

export async function deleteMedia(paths: string[]): Promise<void> {
  const unique = [...new Set(paths.filter(Boolean))]
  if (!unique.length) return
  // Remove in batches of 50
  for (let i = 0; i < unique.length; i += 50) {
    const batch = unique.slice(i, i + 50)
    const { error } = await supabase.storage.from(MEDIA_BUCKET).remove(batch)
    if (error) {
      // view-once or moderated files may already be gone; ignore missing-object errors
      if (!/not found|No such file/i.test(error.message)) throw error
    }
  }
}
