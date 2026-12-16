/**
 * A fake of the files path: the sessions Lambda's POST /sessions/{id}/file-url
 * plus S3 behind the links it hands out. Strict on purpose, so a client bug
 * that production would reject fails here too:
 *
 *  - the link request goes through the server's REAL validator
 *    (fluxury-infra/lib/lambdas/file-url.ts), and only the session owner gets a link
 *  - an S3 request must use the link's method and send exactly the headers the
 *    server returned (and nothing that identifies the user: no Authorization)
 *  - PUT body length must equal the size that was signed
 *  - If-Match / If-None-Match behave like S3 (412 on mismatch, 404 for If-Match
 *    on a missing key)
 *
 * `requests` records every S3-side request so tests can assert on what the
 * browser actually sent.
 */
import {
  parseFileUrlRequest, sessionFileKey, isValidSessionId, SESSION_FILES, URL_TTL_SECONDS,
} from '../../../fluxury-infra/lib/lambdas/file-url'

export interface S3Request { method: string; url: string; headers: Record<string, string>; bodyBytes: number }

interface Link { key: string; method: 'GET' | 'PUT'; headers: Record<string, string>; size?: number; contentType: string }

const httpError = (status: number, message = `HTTP ${status}`) =>
  Object.assign(new Error(message), { response: { status, data: { error: message } } })

export function createFakeFiles(opts: { bucketHost?: string; ownerOf?: (sessionId: string) => string | undefined } = {}) {
  const host = opts.bucketHost ?? 'https://fake-files-bucket.s3.us-east-1.amazonaws.com'
  const objects = new Map<string, { body: Uint8Array; etag: string; contentType: string }>()
  const owners = new Map<string, string>() // sessionId -> userId
  const links = new Map<string, Link>()
  const requests: S3Request[] = []
  /** Every response S3 returned. A browser cancels a response nobody reads, and reports the request as failed. */
  const responses: Response[] = []
  const linkRequests: Array<{ path: string; body: unknown }> = []
  const state = { caller: 'user-1' as string | null, offline: false, etagCounter: 0, linkCounter: 0 }

  const text = (key: string) => {
    const o = objects.get(key)
    return o ? new TextDecoder().decode(o.body) : undefined
  }

  /** What the sessions Lambda does for POST /sessions/{id}/file-url. */
  async function post(path: string, rawBody: unknown) {
    linkRequests.push({ path, body: rawBody })
    const m = /^\/sessions\/([^/]+)\/file-url$/.exec(path)
    if (!m) throw httpError(404)
    const sessionId = decodeURIComponent(m[1])
    if (!state.caller) throw httpError(401)
    if (!isValidSessionId(sessionId)) throw httpError(400)
    const parsed = parseFileUrlRequest(JSON.stringify(rawBody))
    if (!parsed.ok) throw httpError(400, parsed.error)
    const owner = opts.ownerOf?.(sessionId) ?? owners.get(sessionId)
    if (owner === undefined) throw httpError(404, 'Session not found')
    if (owner !== state.caller) throw httpError(403, 'Not your session')

    const req = parsed.value
    const contentType = SESSION_FILES[req.file].contentType
    const headers: Record<string, string> = {}
    if (req.method === 'PUT') {
      headers['Content-Type'] = contentType
      if (req.ifMatch) headers['If-Match'] = req.ifMatch
      if (req.ifNoneMatch) headers['If-None-Match'] = req.ifNoneMatch
    }
    const id = `link${++state.linkCounter}`
    const key = sessionFileKey(sessionId, req.file)
    links.set(id, { key, method: req.method, headers, size: req.method === 'PUT' ? req.size : undefined, contentType })
    return { data: { url: `${host}/${key}?X-Amz-Signature=${id}`, method: req.method, headers, expiresIn: URL_TTL_SECONDS } }
  }

  const deny = (status: number, code: string) =>
    track(new Response(`<Error><Code>${code}</Code></Error>`, { status }))
  function track(r: Response) { responses.push(r); return r }

  /** What S3 does with a request to a presigned link. */
  async function s3Fetch(input: RequestInfo | URL, init: RequestInit = {}): Promise<Response> {
    if (state.offline) throw new TypeError('Failed to fetch')
    const url = new URL(String(input))
    const headers: Record<string, string> = {}
    new Headers(init.headers).forEach((v, k) => { headers[k.toLowerCase()] = v })
    // ArrayBuffer.isView, not instanceof: jsdom's Uint8Array is a different realm
    const body: Uint8Array = init.body == null ? new Uint8Array()
      : ArrayBuffer.isView(init.body) ? new Uint8Array(init.body.buffer, init.body.byteOffset, init.body.byteLength)
      : new TextEncoder().encode(String(init.body))
    const method = (init.method ?? 'GET').toUpperCase()
    requests.push({ method, url: url.toString(), headers, bodyBytes: body.byteLength })

    if (url.origin !== host) return deny(403, 'AccessDenied') // not our bucket
    const link = links.get(url.searchParams.get('X-Amz-Signature') ?? '')
    if (!link || url.pathname !== `/${link.key}`) return deny(403, 'SignatureDoesNotMatch')
    if (method !== link.method) return deny(403, 'SignatureDoesNotMatch')
    if ('authorization' in headers) return deny(400, 'InvalidArgument') // a link plus a header signature is refused

    const current = objects.get(link.key)

    if (method === 'GET') {
      if (!current) return deny(404, 'NoSuchKey')
      return track(new Response(current.body as BodyInit, { status: 200, headers: { ETag: current.etag, 'Content-Type': link.contentType } }))
    }

    // PUT: signed headers must match exactly, and the body must be the signed size
    for (const [name, value] of Object.entries(link.headers)) {
      if (headers[name.toLowerCase()] !== value) return deny(403, 'SignatureDoesNotMatch')
    }
    for (const name of ['if-match', 'if-none-match', 'content-type']) {
      if (name in headers && !Object.keys(link.headers).some((h) => h.toLowerCase() === name)) return deny(403, 'SignatureDoesNotMatch')
    }
    if (body.byteLength !== link.size) return deny(403, 'SignatureDoesNotMatch')

    const ifMatch = headers['if-match']
    const ifNoneMatch = headers['if-none-match']
    if (ifMatch !== undefined && !current) return deny(404, 'NoSuchKey')
    if (ifMatch !== undefined && current?.etag !== ifMatch) return deny(412, 'PreconditionFailed')
    if (ifNoneMatch === '*' && current) return deny(412, 'PreconditionFailed')

    const etag = `"e${++state.etagCounter}"`
    objects.set(link.key, { body: new Uint8Array(body), etag, contentType: link.contentType })
    return track(new Response('', { status: 200, headers: { ETag: etag } }))
  }

  return {
    post, s3Fetch, requests, responses, linkRequests, objects, owners, text, state,
    /** Make a session exist and belong to `userId`. */
    createSession(sessionId: string, userId = 'user-1') { owners.set(sessionId, userId) },
    deleteSession(sessionId: string) {
      owners.delete(sessionId)
      for (const k of [...objects.keys()]) if (k.startsWith(`sessions/${sessionId}/`)) objects.delete(k)
    },
    reset() {
      objects.clear(); owners.clear(); links.clear(); requests.length = 0; responses.length = 0; linkRequests.length = 0
      state.caller = 'user-1'; state.offline = false; state.etagCounter = 0; state.linkCounter = 0
    },
  }
}

export type FakeFiles = ReturnType<typeof createFakeFiles>
