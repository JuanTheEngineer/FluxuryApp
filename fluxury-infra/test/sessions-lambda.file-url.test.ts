import { describe, it, expect, jest, beforeEach } from '@jest/globals'

/**
 * POST /sessions/{id}/file-url: the only way the browser reads or writes a
 * session's files. It hands out a 15-minute presigned S3 link, but only to the
 * session's owner, and only for the two files a session owns.
 *
 * DynamoDB is faked. The S3 presigner is REAL (fake credentials), so these
 * tests inspect the URLs S3 would actually receive: key, expiry, which headers
 * are signed, and that no checksum parameter sneaks in.
 */

const ddbSend = jest.fn<(cmd: any) => Promise<any>>()

jest.mock('@aws-sdk/client-dynamodb', () => ({ DynamoDBClient: class {} }))
jest.mock('@aws-sdk/lib-dynamodb', () => {
  const cmd = (type: string) => class { type = type; constructor(public input: any) {} }
  return {
    DynamoDBDocumentClient: { from: () => ({ send: (c: any) => ddbSend(c) }) },
    GetCommand: cmd('Get'), PutCommand: cmd('Put'), QueryCommand: cmd('Query'),
    UpdateCommand: cmd('Update'), DeleteCommand: cmd('Delete'), ScanCommand: cmd('Scan'),
  }
})

process.env.TABLE_NAME = 'sessions-table'
process.env.BUCKET_NAME = 'files-bucket'
process.env.AWS_REGION = 'us-east-1'
process.env.AWS_ACCESS_KEY_ID = 'AKIAFAKEFAKEFAKEFAKE'
process.env.AWS_SECRET_ACCESS_KEY = 'fakefakefakefakefakefakefakefakefakefake'

// eslint-disable-next-line @typescript-eslint/no-var-requires
const { handler } = require('../lib/lambdas/sessions')

const SESSION_ID = '3f1c2a9e-1b2c-4d5e-8f90-123456789abc'
const OWNER = 'user-1'

function event(opts: { id?: string; body?: unknown; sub?: string | null; method?: string; rawBody?: string }): any {
  const claims = opts.sub === null ? undefined : { sub: opts.sub ?? OWNER }
  return {
    httpMethod: opts.method ?? 'POST',
    resource: '/sessions/{id}/file-url',
    pathParameters: { id: opts.id ?? SESSION_ID },
    headers: {},
    body: opts.rawBody ?? (opts.body === undefined ? null : JSON.stringify(opts.body)),
    requestContext: { authorizer: claims ? { claims } : undefined },
  }
}

const parsed = (res: any) => JSON.parse(res.body)
const urlOf = (res: any) => new URL(parsed(res).url)
const signedHeaders = (u: URL) => (u.searchParams.get('X-Amz-SignedHeaders') ?? '').split(';')

beforeEach(() => {
  ddbSend.mockReset()
  ddbSend.mockResolvedValue({ Item: { id: SESSION_ID, userId: OWNER } })
})

describe('owner gets a link', () => {
  it('PUT script: right key, 15 minutes, size and Content-Type signed, no checksum parameters', async () => {
    const res = await handler(event({ body: { file: 'script', method: 'PUT', size: 321 } }))
    expect(res.statusCode).toBe(200)
    const u = urlOf(res)
    expect(u.host).toBe('files-bucket.s3.us-east-1.amazonaws.com')
    expect(u.pathname).toBe(`/sessions/${SESSION_ID}/script.json`)
    expect(u.searchParams.get('X-Amz-Expires')).toBe('900')
    expect(signedHeaders(u)).toEqual(expect.arrayContaining(['content-length', 'content-type', 'host']))
    // An empty-body checksum in the URL makes S3 reject the real upload.
    expect([...u.searchParams.keys()].filter((k) => /checksum/i.test(k))).toEqual([])
    expect(parsed(res)).toMatchObject({ method: 'PUT', expiresIn: 900, headers: { 'Content-Type': 'application/json' } })
  })

  it('PUT with ifMatch signs If-Match and tells the browser to send it', async () => {
    const res = await handler(event({ body: { file: 'script', method: 'PUT', size: 10, ifMatch: '"abc123"' } }))
    expect(res.statusCode).toBe(200)
    expect(signedHeaders(urlOf(res))).toContain('if-match')
    expect(parsed(res).headers['If-Match']).toBe('"abc123"')
  })

  it('PUT with ifNoneMatch "*" signs If-None-Match', async () => {
    const res = await handler(event({ body: { file: 'script', method: 'PUT', size: 10, ifNoneMatch: '*' } }))
    expect(res.statusCode).toBe(200)
    expect(signedHeaders(urlOf(res))).toContain('if-none-match')
    expect(parsed(res).headers['If-None-Match']).toBe('*')
  })

  it('PUT artwork: artwork.jpg, image/jpeg', async () => {
    const res = await handler(event({ body: { file: 'artwork', method: 'PUT', size: 50_000 } }))
    expect(res.statusCode).toBe(200)
    expect(urlOf(res).pathname).toBe(`/sessions/${SESSION_ID}/artwork.jpg`)
    expect(parsed(res).headers['Content-Type']).toBe('image/jpeg')
  })

  it.each([
    ['script', 'script.json', 'application/json'],
    ['artwork', 'artwork.jpg', 'image/jpeg'],
  ])('GET %s: right key, 15 minutes, response type forced, no headers to send', async (file, name, type) => {
    const res = await handler(event({ body: { file, method: 'GET' } }))
    expect(res.statusCode).toBe(200)
    const u = urlOf(res)
    expect(u.pathname).toBe(`/sessions/${SESSION_ID}/${name}`)
    expect(u.searchParams.get('X-Amz-Expires')).toBe('900')
    expect(u.searchParams.get('response-content-type')).toBe(type)
    expect([...u.searchParams.keys()].filter((k) => /checksum/i.test(k))).toEqual([])
    expect(parsed(res).headers).toEqual({})
  })

  it('checks ownership with a consistent read of the session record', async () => {
    await handler(event({ body: { file: 'script', method: 'GET' } }))
    expect(ddbSend).toHaveBeenCalledTimes(1)
    const cmd = ddbSend.mock.calls[0][0]
    expect(cmd.type).toBe('Get')
    expect(cmd.input).toMatchObject({ TableName: 'sessions-table', Key: { id: SESSION_ID }, ConsistentRead: true })
  })

  it('does not log the link', async () => {
    const log = jest.spyOn(console, 'log').mockImplementation(() => {})
    const info = jest.spyOn(console, 'info').mockImplementation(() => {})
    await handler(event({ body: { file: 'script', method: 'GET' } }))
    expect([...log.mock.calls, ...info.mock.calls].flat().join(' ')).not.toMatch(/X-Amz-Signature/)
    log.mockRestore(); info.mockRestore()
  })
})

describe('only the owner gets a link', () => {
  it('another user: 403, and no link in the response', async () => {
    const res = await handler(event({ sub: 'someone-else', body: { file: 'script', method: 'GET' } }))
    expect(res.statusCode).toBe(403)
    expect(res.body).not.toMatch(/X-Amz-Signature|amazonaws/)
  })

  it('another user cannot get an upload link either', async () => {
    const res = await handler(event({ sub: 'someone-else', body: { file: 'script', method: 'PUT', size: 5 } }))
    expect(res.statusCode).toBe(403)
    expect(res.body).not.toMatch(/X-Amz-Signature|amazonaws/)
  })

  it('a session that does not exist: 404', async () => {
    ddbSend.mockResolvedValue({})
    const res = await handler(event({ body: { file: 'script', method: 'GET' } }))
    expect(res.statusCode).toBe(404)
  })

  it('no token claims: 401, and the database is not even asked', async () => {
    const res = await handler(event({ sub: null, body: { file: 'script', method: 'GET' } }))
    expect(res.statusCode).toBe(401)
    expect(ddbSend).not.toHaveBeenCalled()
  })

  it('a session record with no owner is not anyone\'s', async () => {
    ddbSend.mockResolvedValue({ Item: { id: SESSION_ID } })
    const res = await handler(event({ body: { file: 'script', method: 'GET' } }))
    expect(res.statusCode).toBe(403)
  })

  it('database failure: 500 and no link', async () => {
    const err = jest.spyOn(console, 'error').mockImplementation(() => {})
    ddbSend.mockRejectedValue(new Error('boom'))
    const res = await handler(event({ body: { file: 'script', method: 'GET' } }))
    expect(res.statusCode).toBe(500)
    expect(res.body).not.toMatch(/amazonaws/)
    err.mockRestore()
  })
})

describe('refuses bad requests (400) before touching the database', () => {
  const hostileIds = ['', '..', '../x', 'a/b', 'a b', '*', 'sessions/', 'x'.repeat(65), '%2e%2e', 'id\n', 'id?x=1']
  it.each(hostileIds.map((id) => [JSON.stringify(id), id]))('session id %s', async (_label, id) => {
    const res = await handler(event({ id, body: { file: 'script', method: 'GET' } }))
    expect(res.statusCode).toBe(400)
    expect(ddbSend).not.toHaveBeenCalled()
  })

  const hostileFiles: unknown[] = [
    undefined, null, '', 'beats', '../beats/b1/audio.wav', 'script.json', 'artwork.jpg', 'script/../../x',
    'constructor', '__proto__', 'toString', 'hasOwnProperty', 'SCRIPT', 42, ['script'], { name: 'script' },
  ]
  it.each(hostileFiles.map((f) => [JSON.stringify(f) ?? 'undefined', f]))('file %s', async (_label, file) => {
    const res = await handler(event({ body: { file, method: 'GET' } }))
    expect(res.statusCode).toBe(400)
    expect(ddbSend).not.toHaveBeenCalled()
  })

  it.each([undefined, 'DELETE', 'POST', 'get', 'HEAD', 7, null])('method %p', async (method) => {
    const res = await handler(event({ body: { file: 'script', method } }))
    expect(res.statusCode).toBe(400)
    expect(ddbSend).not.toHaveBeenCalled()
  })

  it.each([undefined, 0, -1, 1.5, '10', null, NaN, Infinity, 2 * 1024 * 1024 + 1, 10 ** 12])('PUT size %p', async (size) => {
    const res = await handler(event({ body: { file: 'script', method: 'PUT', size } }))
    expect(res.statusCode).toBe(400)
    expect(ddbSend).not.toHaveBeenCalled()
  })

  it('PUT at exactly the size cap is allowed', async () => {
    const res = await handler(event({ body: { file: 'artwork', method: 'PUT', size: 2 * 1024 * 1024 } }))
    expect(res.statusCode).toBe(200)
  })

  it.each([
    ['newline (header injection)', '"abc"\r\nX-Evil: 1'],
    ['no quotes', 'abc'],
    ['spaces', '"a b"'],
    ['non-ASCII', '"é"'],
    ['too long', `"${'a'.repeat(100)}"`],
    ['empty', ''],
    ['not a string', 5],
  ])('ifMatch: %s', async (_label, ifMatch) => {
    const res = await handler(event({ body: { file: 'script', method: 'PUT', size: 5, ifMatch } }))
    expect(res.statusCode).toBe(400)
    expect(ddbSend).not.toHaveBeenCalled()
  })

  it.each(['abc', '"x"', '', 1])('ifNoneMatch %p (only "*")', async (ifNoneMatch) => {
    const res = await handler(event({ body: { file: 'script', method: 'PUT', size: 5, ifNoneMatch } }))
    expect(res.statusCode).toBe(400)
  })

  it('ifMatch together with ifNoneMatch', async () => {
    const res = await handler(event({ body: { file: 'script', method: 'PUT', size: 5, ifMatch: '"a"', ifNoneMatch: '*' } }))
    expect(res.statusCode).toBe(400)
  })

  it('conditions or size on a GET (a mistake worth refusing, not ignoring)', async () => {
    expect((await handler(event({ body: { file: 'script', method: 'GET', ifMatch: '"a"' } }))).statusCode).toBe(400)
    expect((await handler(event({ body: { file: 'script', method: 'GET', size: 5 } }))).statusCode).toBe(400)
  })

  it.each([null, '', '{not json', '[]', '"str"', 'null', '5'])('body %p', async (rawBody) => {
    const res = await handler(event({ rawBody: rawBody as any }))
    expect(res.statusCode).toBe(400)
    expect(ddbSend).not.toHaveBeenCalled()
  })

  it('other HTTP methods on the route: 405', async () => {
    for (const method of ['GET', 'PUT', 'DELETE']) {
      const res = await handler(event({ method, body: { file: 'script', method: 'GET' } }))
      expect(res.statusCode).toBe(405)
    }
  })
})

describe('the key never comes from the client', () => {
  // Whatever the request says, a link only ever points at one of two files
  // under the validated session id.
  const bodies: any[] = [
    { file: 'script', method: 'GET' },
    { file: 'artwork', method: 'GET' },
    { file: 'script', method: 'PUT', size: 1 },
    { file: 'artwork', method: 'PUT', size: 1 },
    { file: 'script', method: 'GET', key: 'beats/b1/audio.wav' },
    { file: 'script', method: 'GET', Key: 'sessions/other/script.json', bucket: 'other-bucket', Bucket: 'other-bucket' },
    { file: 'script', method: 'GET', path: '../../x', prefix: 'sessions/' },
  ]
  it.each(bodies.map((b) => [JSON.stringify(b), b]))('%s', async (_label, body) => {
    const res = await handler(event({ body }))
    if (res.statusCode === 400) return // extra fields may be refused; what matters is no foreign key
    expect(res.statusCode).toBe(200)
    const u = urlOf(res)
    expect(u.pathname).toMatch(new RegExp(`^/sessions/${SESSION_ID}/(script\\.json|artwork\\.jpg)$`))
  })
})

describe('does not disturb the existing session routes', () => {
  it('POST /sessions still creates a session (route is matched by resource, not just method)', async () => {
    ddbSend.mockResolvedValue({})
    const res = await handler({
      httpMethod: 'POST', resource: '/sessions', pathParameters: null, headers: {},
      body: JSON.stringify({ name: 'x' }), requestContext: { authorizer: { claims: { sub: OWNER } } },
    } as any)
    expect(res.statusCode).toBe(201)
  })
})
