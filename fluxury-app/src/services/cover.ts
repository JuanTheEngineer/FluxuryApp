/**
 * Song covers: a song shows its own uploaded picture if it has one, otherwise
 * its beat's picture, otherwise a plain gradient.
 */

export type CoverSource = 'own' | 'beat' | 'none'

/** Which picture a song shows, and where it comes from. */
export function coverFor(artworkUrl: string | undefined | null, beatThumbnailUrl: string | undefined | null): { url: string; source: CoverSource } {
  if (artworkUrl) return { url: artworkUrl, source: 'own' }
  if (beatThumbnailUrl) return { url: beatThumbnailUrl, source: 'beat' }
  return { url: '', source: 'none' }
}

/** Largest side of a stored cover, in pixels (covers show at most ~400 px wide). */
export const COVER_MAX_PX = 800
export const COVER_MAX_UPLOAD_BYTES = 25 * 1024 * 1024

/** Size to scale a w×h picture to so its longest side is at most `max`. Never scales up. */
export function fitWithin(w: number, h: number, max = COVER_MAX_PX): { w: number; h: number } {
  const s = Math.min(1, max / Math.max(w, h))
  return { w: Math.max(1, Math.round(w * s)), h: Math.max(1, Math.round(h * s)) }
}

/**
 * Turn a picked photo into a small JPEG (a phone photo is several MB). Uses
 * createImageBitmap, which also applies the photo's rotation.
 */
export async function shrinkCover(file: File): Promise<File> {
  if (!file.type.startsWith('image/')) throw new Error('not-an-image')
  if (file.size > COVER_MAX_UPLOAD_BYTES) throw new Error('too-big')
  const bmp = await createImageBitmap(file, { imageOrientation: 'from-image' } as ImageBitmapOptions)
  const { w, h } = fitWithin(bmp.width, bmp.height)
  const canvas = document.createElement('canvas')
  canvas.width = w
  canvas.height = h
  canvas.getContext('2d')!.drawImage(bmp, 0, 0, w, h)
  bmp.close?.()
  const blob = await new Promise<Blob | null>((res) => canvas.toBlob(res, 'image/jpeg', 0.85))
  if (!blob) throw new Error('not-an-image')
  return new File([blob], 'cover.jpg', { type: 'image/jpeg' })
}

/** A plain sentence for a failed cover change. */
export function coverError(err: unknown): string {
  const m = (err as Error | null)?.message
  if (m === 'not-an-image') return 'That file isn’t a picture we can use. Try a JPEG or PNG.'
  if (m === 'too-big') return 'That picture is too big (over 25 MB).'
  return 'Couldn’t change the cover. Check your connection and try again.'
}
