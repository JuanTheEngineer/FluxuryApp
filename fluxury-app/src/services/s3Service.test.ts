import { describe, it, expect, vi, beforeEach } from 'vitest'
import { createFakeFiles } from '../../tests/helpers/fakeFiles'

/**
 * S3Service talks to the sessions API for presigned links, then to S3 with
 * those links. The fake behind both is strict (see tests/helpers/fakeFiles.ts):
 * wrong headers, wrong size, a sign-in token on the S3 request, or someone
 * else's session all fail the way production would.
 */

const files = createFakeFiles()
vi.mock('@/api/auth-interceptor', () => ({
  createAuthenticatedClient: () => ({ post: (path: string, body: unknown) => files.post(path, body) }),
}))

let S3Service: typeof import('./s3Service').S3Service
let ScriptConflictError: typeof import('./scriptConflict').ScriptConflictError

const S1 = 'session-1'

beforeEach(async () => {
  files.reset()
  files.createSession(S1)
  vi.stubGlobal('fetch', files.s3Fetch)
  vi.stubGlobal('URL', Object.assign(URL, { createObjectURL: () => 'blob:fake' }))
  vi.resetModules()
  ;({ S3Service } = await import('./s3Service'))
  ;({ ScriptConflictError } = await import('./scriptConflict'))
})

describe('script upload', () => {
  it('first save sends If-None-Match: * and returns the new version', async () => {
    const res = await S3Service.uploadSessionScript(S1, { a: 1 }, null)
    expect(files.linkRequests[0].body).toEqual({ file: 'script', method: 'PUT', size: 7, ifNoneMatch: '*' })
    expect(res.version).toBe('"e1"')
    expect(files.text(`sessions/${S1}/script.json`)).toBe('{"a":1}')
  })

  it('later save sends If-Match with the version it read', async () => {
    const first = await S3Service.uploadSessionScript(S1, { a: 1 }, null)
    const second = await S3Service.uploadSessionScript(S1, { a: 2 }, first.version)
    expect(files.linkRequests[1].body).toMatchObject({ ifMatch: first.version })
    expect(files.requests[1].headers['if-match']).toBe(first.version)
    expect(second.version).not.toBe(first.version)
  })

  it('writes unconditionally when the expected version is unknown', async () => {
    await S3Service.uploadSessionScript(S1, { a: 1 })
    expect(files.linkRequests[0].body).not.toHaveProperty('ifMatch')
    expect(files.linkRequests[0].body).not.toHaveProperty('ifNoneMatch')
  })

  it('returns the s3:// URL the session record stores', async () => {
    const res = await S3Service.uploadSessionScript(S1, {}, null)
    expect(res.url).toMatch(new RegExp(`^s3://.*/sessions/${S1}/script\\.json$`))
  })

  it('sizes the link in bytes, not characters (multi-byte lyrics)', async () => {
    const lyrics = { text: 'ñandú 🎤 愛' }
    await S3Service.uploadSessionScript(S1, lyrics, null)
    const bytes = new TextEncoder().encode(JSON.stringify(lyrics)).byteLength
    expect(bytes).toBeGreaterThan(JSON.stringify(lyrics).length)
    expect((files.linkRequests[0].body as any).size).toBe(bytes)
    expect(files.text(`sessions/${S1}/script.json`)).toBe(JSON.stringify(lyrics))
  })

  it('a stale version is a ScriptConflictError and nothing is written', async () => {
    await S3Service.uploadSessionScript(S1, { a: 1 }, null)
    await expect(S3Service.uploadSessionScript(S1, { a: 'mine' }, '"stale"')).rejects.toBeInstanceOf(ScriptConflictError)
    expect(files.text(`sessions/${S1}/script.json`)).toBe('{"a":1}')
  })

  it('creating over an existing script (If-None-Match) is a conflict too', async () => {
    await S3Service.uploadSessionScript(S1, { a: 1 }, null)
    await expect(S3Service.uploadSessionScript(S1, { a: 2 }, null)).rejects.toBeInstanceOf(ScriptConflictError)
  })

  it('If-Match on a deleted file keeps S3\'s 404 in the error (the store uses it to detect deletion)', async () => {
    await expect(S3Service.uploadSessionScript(S1, {}, '"v1"')).rejects.toMatchObject({
      name: 'NoSuchKey', $metadata: { httpStatusCode: 404 },
    })
  })

  it('conflict on a 409 race is also a ScriptConflictError', async () => {
    vi.stubGlobal('fetch', async () => new Response('', { status: 409 }))
    await expect(S3Service.uploadSessionScript(S1, {}, '"v1"')).rejects.toBeInstanceOf(ScriptConflictError)
  })

  it('network failure passes through as the browser error (autosave retries it)', async () => {
    files.state.offline = true
    await expect(S3Service.uploadSessionScript(S1, {}, null)).rejects.toBeInstanceOf(TypeError)
  })
})

describe('script download', () => {
  it('returns the content and the version it was read at', async () => {
    const saved = await S3Service.uploadSessionScript(S1, { x: 1 }, null)
    expect(await S3Service.downloadSessionScript(S1)).toEqual({ content: { x: 1 }, version: saved.version })
  })

  it('a missing script rejects (callers must not fall back to an empty document)', async () => {
    await expect(S3Service.downloadSessionScript(S1)).rejects.toMatchObject({ name: 'NoSuchKey' })
  })
})

describe('what the browser sends to S3', () => {
  it('never sends a sign-in token or any credentials, only what the link says', async () => {
    await S3Service.uploadSessionScript(S1, { a: 1 }, null)
    await S3Service.downloadSessionScript(S1)
    for (const r of files.requests) {
      expect(Object.keys(r.headers)).not.toContain('authorization')
      expect(Object.keys(r.headers)).not.toContain('x-amz-security-token')
      expect(new URL(r.url).host).toBe('fake-files-bucket.s3.us-east-1.amazonaws.com')
    }
  })

  it('uses fetch with credentials omitted', async () => {
    const spy = vi.fn(files.s3Fetch)
    vi.stubGlobal('fetch', spy)
    await S3Service.uploadSessionScript(S1, {}, null)
    expect(spy.mock.calls[0][1]).toMatchObject({ credentials: 'omit', method: 'PUT' })
  })

  it('reads every S3 response to the end (an unread one is cancelled, and the browser reports a failed request)', async () => {
    const saved = await S3Service.uploadSessionScript(S1, { a: 1 }, null)
    await S3Service.uploadSessionScript(S1, { a: 2 }, saved.version)
    await S3Service.downloadSessionScript(S1)
    await S3Service.uploadArtwork(S1, new File([new Uint8Array([1])], 'c.jpg')).catch(() => {})
    await expect(S3Service.uploadSessionScript(S1, { a: 3 }, '"stale"')).rejects.toBeDefined()
    expect(files.responses.length).toBeGreaterThanOrEqual(4)
    expect(files.responses.filter((r) => !r.bodyUsed).length).toBe(0)
  })

  it('asks for a fresh link on every save (conditions are signed into each one)', async () => {
    await S3Service.uploadSessionScript(S1, { a: 1 }, null)
    await S3Service.uploadSessionScript(S1, { a: 2 }, '"e1"')
    expect(files.linkRequests).toHaveLength(2)
  })
})

describe('someone else\'s session', () => {
  beforeEach(() => files.createSession('theirs', 'user-2'))

  it('no link: upload and download are refused (403) and nothing reaches S3', async () => {
    await expect(S3Service.uploadSessionScript('theirs', { x: 1 }, null)).rejects.toMatchObject({ response: { status: 403 } })
    await expect(S3Service.downloadSessionScript('theirs')).rejects.toMatchObject({ response: { status: 403 } })
    expect(files.requests).toEqual([])
  })

  it('a session that does not exist: 404 from the API, nothing reaches S3', async () => {
    await expect(S3Service.downloadSessionScript('nope')).rejects.toMatchObject({ response: { status: 404 } })
    expect(files.requests).toEqual([])
  })
})

describe('cover', () => {
  // jsdom's File has no arrayBuffer(); browsers do
  const jpeg = () => {
    const f = new File([new Uint8Array([1, 2, 3, 4, 5])], 'c.jpg', { type: 'image/jpeg' })
    f.arrayBuffer = async () => new Uint8Array([1, 2, 3, 4, 5]).buffer
    return f
  }

  it('upload stores artwork.jpg and returns the s3:// URL with a version stamp', async () => {
    const url = await S3Service.uploadArtwork(S1, jpeg())
    expect(url).toMatch(new RegExp(`^s3://.*/sessions/${S1}/artwork\\.jpg\\?v=\\d+$`))
    expect(files.objects.get(`sessions/${S1}/artwork.jpg`)?.body).toEqual(new Uint8Array([1, 2, 3, 4, 5]))
    expect(files.linkRequests[0].body).toEqual({ file: 'artwork', method: 'PUT', size: 5 })
  })

  it('shows a stored cover as a blob URL, fetched once per URL', async () => {
    const url = await S3Service.uploadArtwork(S1, jpeg())
    const before = files.requests.length
    expect(await S3Service.artworkSrc(url)).toBe('blob:fake')
    expect(await S3Service.artworkSrc(url)).toBe('blob:fake')
    expect(files.requests.length - before).toBe(1)
  })

  it('a URL that is not s3:// is returned as is (data: and https: covers)', async () => {
    expect(await S3Service.artworkSrc('data:image/png;base64,AAA')).toBe('data:image/png;base64,AAA')
    expect(files.linkRequests).toEqual([])
  })

  it.each([
    ['another file in the session', 's3://b/sessions/session-1/script.json'],
    ['a beat', 's3://b/beats/b1/audio.wav'],
    ['path traversal', 's3://b/sessions/session-1/../session-2/artwork.jpg'],
    ['a nested key', 's3://b/sessions/session-1/x/artwork.jpg'],
    ['no session id', 's3://b/sessions//artwork.jpg'],
    ['wrong extension', 's3://b/sessions/session-1/artwork.png'],
  ])('refuses %s without asking the server for anything', async (_label, url) => {
    await expect(S3Service.artworkSrc(url)).rejects.toThrow('Not a session cover')
    expect(files.linkRequests).toEqual([])
    expect(files.requests).toEqual([])
  })

  it('a cover URL pointing at someone else\'s session is refused by the server (403)', async () => {
    files.createSession('theirs', 'user-2')
    await expect(S3Service.artworkSrc('s3://b/sessions/theirs/artwork.jpg')).rejects.toMatchObject({ response: { status: 403 } })
    expect(files.requests).toEqual([])
  })

  it('a failed cover load is not cached (a retry asks again)', async () => {
    const url = 's3://b/sessions/session-1/artwork.jpg?v=1'
    await expect(S3Service.artworkSrc(url)).rejects.toMatchObject({ name: 'NoSuchKey' })
    await S3Service.uploadArtwork(S1, jpeg())
    await expect(S3Service.artworkSrc(url)).resolves.toBe('blob:fake')
  })
})
