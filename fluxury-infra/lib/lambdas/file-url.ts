/**
 * Request rules for POST /sessions/{id}/file-url (see
 * docs/research/files-access-presigned.md). Pure functions, no AWS calls, so
 * every refusal is cheap to test.
 *
 * The browser never names an S3 key. It names one of the files a session owns,
 * and the key is built here from the already-validated session id.
 */

export const URL_TTL_SECONDS = 900 // 15 minutes
export const MAX_UPLOAD_BYTES = 2 * 1024 * 1024

/** The only files a session owns. Allowlist: anything else is refused. */
export const SESSION_FILES = {
  script: { name: 'script.json', contentType: 'application/json' },
  artwork: { name: 'artwork.jpg', contentType: 'image/jpeg' },
} as const

export type SessionFile = keyof typeof SESSION_FILES

export type FileUrlRequest =
  | { file: SessionFile; method: 'GET' }
  | { file: SessionFile; method: 'PUT'; size: number; ifMatch?: string; ifNoneMatch?: '*' }

export type Parsed = { ok: true; value: FileUrlRequest } | { ok: false; error: string }

/** Session ids come from uuid(); anything else would let a crafted id widen the S3 key. */
export function isValidSessionId(id: string | undefined): id is string {
  return !!id && /^[A-Za-z0-9-]{1,64}$/.test(id)
}

/** S3 ETags are quoted hex (multipart adds "-N"). Strict, so nothing can ride along in a header. */
const ETAG = /^"[A-Za-z0-9-]{1,64}"$/

const isSessionFile = (v: unknown): v is SessionFile =>
  typeof v === 'string' && Object.prototype.hasOwnProperty.call(SESSION_FILES, v)

const refuse = (error: string): Parsed => ({ ok: false, error })

export function parseFileUrlRequest(rawBody: string | null | undefined): Parsed {
  let body: unknown
  try {
    body = rawBody ? JSON.parse(rawBody) : undefined
  } catch {
    return refuse('Body must be JSON')
  }
  if (!body || typeof body !== 'object' || Array.isArray(body)) return refuse('Body must be a JSON object')
  const b = body as Record<string, unknown>

  if (!isSessionFile(b.file)) return refuse('file must be "script" or "artwork"')

  if (b.method === 'GET') {
    if ('size' in b || 'ifMatch' in b || 'ifNoneMatch' in b) return refuse('size and conditions are for PUT only')
    return { ok: true, value: { file: b.file, method: 'GET' } }
  }

  if (b.method !== 'PUT') return refuse('method must be "GET" or "PUT"')

  const { size, ifMatch, ifNoneMatch } = b
  if (typeof size !== 'number' || !Number.isInteger(size) || size < 1 || size > MAX_UPLOAD_BYTES) {
    return refuse(`size must be a whole number of bytes, 1 to ${MAX_UPLOAD_BYTES}`)
  }
  if (ifMatch !== undefined && ifNoneMatch !== undefined) return refuse('Use ifMatch or ifNoneMatch, not both')
  if (ifMatch !== undefined && (typeof ifMatch !== 'string' || !ETAG.test(ifMatch))) return refuse('ifMatch must be an ETag')
  if (ifNoneMatch !== undefined && ifNoneMatch !== '*') return refuse('ifNoneMatch must be "*"')

  return {
    ok: true,
    value: {
      file: b.file,
      method: 'PUT',
      size,
      ...(ifMatch !== undefined ? { ifMatch: ifMatch as string } : {}),
      ...(ifNoneMatch !== undefined ? { ifNoneMatch: '*' as const } : {}),
    },
  }
}

export function sessionFileKey(sessionId: string, file: SessionFile): string {
  return `sessions/${sessionId}/${SESSION_FILES[file].name}`
}
