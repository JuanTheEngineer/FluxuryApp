import { createAuthenticatedClient } from '@/api/auth-interceptor'
import { ScriptConflictError, type ExpectedVersion } from './scriptConflict'
import type { StoredScript } from './api/contracts'

/**
 * A session's files (lyrics, cover) live in S3, but the browser has no S3
 * permissions of its own. For every read or write it asks the sessions API for
 * a short presigned link (POST /sessions/{id}/file-url); the server hands one
 * out only to the session's owner. See docs/research/files-access-presigned.md.
 *
 * The request to S3 itself carries no sign-in token: the link is the permission.
 */

const BUCKET_NAME = import.meta.env.VITE_S3_BUCKET_NAME || ''

const artworkCache = new Map<string, Promise<string>>()

/** "s3://bucket/key?v=1" → { bucket, key }, or null for any other URL. */
export function parseS3Url(url: string): { bucket: string; key: string } | null {
  const m = /^s3:\/\/([^/]+)\/([^?]+)/.exec(url)
  return m ? { bucket: m[1], key: decodeURIComponent(m[2]) } : null
}

/** The only key shape a cover may have; the session id is what the server checks. */
const ARTWORK_KEY = /^sessions\/([A-Za-z0-9-]{1,64})\/artwork\.jpg$/

interface FileLink {
  url: string
  method: 'GET' | 'PUT'
  /** Send exactly these with the request to `url`. */
  headers: Record<string, string>
  expiresIn: number
}

type LinkRequest =
  | { file: 'script' | 'artwork'; method: 'GET' }
  | { file: 'script' | 'artwork'; method: 'PUT'; size: number; ifMatch?: string; ifNoneMatch?: '*' }

let api: ReturnType<typeof createAuthenticatedClient> | undefined

/** Asks the server for a link. Rejects with the API's error (403 not yours, 404 no such session...). */
async function fileLink(sessionId: string, request: LinkRequest): Promise<FileLink> {
  api ??= createAuthenticatedClient()
  const res = await api.post<FileLink>(`/sessions/${encodeURIComponent(sessionId)}/file-url`, request)
  return res.data
}

/** S3 refusal as an error carrying the same name and status the AWS SDK used to give. */
function storageError(status: number): Error {
  const name = status === 404 ? 'NoSuchKey'
    : status === 412 ? 'PreconditionFailed'
    : status === 409 ? 'ConditionalRequestConflict'
    : status === 403 ? 'AccessDenied'
    : 'StorageError'
  return Object.assign(new Error(`${name} (${status})`), { name, $metadata: { httpStatusCode: status } })
}

function isConditionalWriteRefused(err: unknown): boolean {
  const status = (err as { $metadata?: { httpStatusCode?: number } })?.$metadata?.httpStatusCode
  return status === 412 || status === 409
}

/** Sends one request to a presigned link. credentials 'omit': nothing but the link identifies us. */
async function useLink(link: FileLink, body?: Uint8Array): Promise<Response> {
  const res = await fetch(link.url, {
    method: link.method,
    headers: link.headers,
    body: body as BodyInit | undefined,
    credentials: 'omit',
  })
  // Always read the response to the end: the browser cancels one nobody reads,
  // and reports that request as failed even though S3 accepted it.
  if (!res.ok) {
    await res.arrayBuffer().catch(() => {})
    throw storageError(res.status)
  }
  return res
}

async function putFile(sessionId: string, file: 'script' | 'artwork', bytes: Uint8Array, conditions: { ifMatch?: string; ifNoneMatch?: '*' } = {}) {
  const link = await fileLink(sessionId, { file, method: 'PUT', size: bytes.byteLength, ...conditions })
  const res = await useLink(link, bytes)
  await res.arrayBuffer() // S3 answers a PUT with an empty body; the headers (ETag) stay readable
  return res
}

export const S3Service = {
  /**
   * Conditional write (S3 conditional writes): `expectedVersion` string sends
   * If-Match, null sends If-None-Match: *. A refused write (412, or 409 when
   * two conditional writes race) becomes ScriptConflictError.
   */
  async uploadSessionScript(
    sessionId: string,
    scriptData: unknown,
    expectedVersion?: ExpectedVersion,
  ): Promise<{ url: string; version: string | null }> {
    const bytes = new TextEncoder().encode(JSON.stringify(scriptData))
    const conditions = typeof expectedVersion === 'string' ? { ifMatch: expectedVersion }
      : expectedVersion === null ? { ifNoneMatch: '*' as const }
      : {}

    try {
      const res = await putFile(sessionId, 'script', bytes, conditions)
      return { url: `s3://${BUCKET_NAME}/sessions/${sessionId}/script.json`, version: res.headers.get('ETag') }
    } catch (err) {
      if (isConditionalWriteRefused(err)) throw new ScriptConflictError(sessionId)
      throw err
    }
  },

  async downloadSessionScript(sessionId: string): Promise<StoredScript> {
    const link = await fileLink(sessionId, { file: 'script', method: 'GET' })
    const res = await useLink(link)
    const body = await res.text()
    if (!body) throw new Error('Empty script response from S3')
    return { content: JSON.parse(body), version: res.headers.get('ETag') }
  },

  /**
   * Store a session's cover (already resized to a small JPEG by the caller).
   * Always the same key, so a new cover replaces the old one (S3 versioning
   * keeps the previous one); `?v=` makes the stored URL change so no screen
   * shows a stale cached copy.
   */
  async uploadArtwork(sessionId: string, file: File): Promise<string> {
    const bytes = new Uint8Array(await file.arrayBuffer())
    await putFile(sessionId, 'artwork', bytes)
    return `s3://${BUCKET_NAME}/sessions/${sessionId}/artwork.jpg?v=${Date.now()}`
  },

  /**
   * A blob: URL for an s3:// cover (the browser can't load s3:// itself).
   * Cached per URL. The stored URL is data a user can edit, so only the exact
   * `sessions/<id>/artwork.jpg` shape is followed, and the server still checks
   * that the session is the caller's.
   */
  async artworkSrc(artworkUrl: string): Promise<string> {
    const parsed = parseS3Url(artworkUrl)
    if (!parsed) return artworkUrl
    const cached = artworkCache.get(artworkUrl)
    if (cached) return cached
    const pending = (async () => {
      const sessionId = ARTWORK_KEY.exec(parsed.key)?.[1]
      if (!sessionId) throw new Error('Not a session cover')
      const link = await fileLink(sessionId, { file: 'artwork', method: 'GET' })
      const res = await useLink(link)
      return URL.createObjectURL(new Blob([await res.arrayBuffer()], { type: 'image/jpeg' }))
    })()
    artworkCache.set(artworkUrl, pending)
    pending.catch(() => artworkCache.delete(artworkUrl))
    return pending
  },
}
