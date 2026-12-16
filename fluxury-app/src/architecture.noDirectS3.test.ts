import { describe, it, expect } from 'vitest'
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'

/**
 * The browser must not hold AWS permissions of its own. Files are reached only
 * through presigned links from the sessions API (docs/research/files-access-presigned.md).
 * These checks fail if someone brings direct S3 access back: the identity-pool
 * role has no S3 permission, so such code would also break in production, but
 * this catches it in a unit test, before a deploy.
 */

const SRC = join(__dirname)
const APP = join(__dirname, '..')

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const p = join(dir, name)
    if (statSync(p).isDirectory()) return sourceFiles(p)
    return /\.(ts|vue|js)$/.test(name) && !/\.test\.ts$/.test(name) ? [p] : []
  })
}

const FORBIDDEN: Array<[string, RegExp]> = [
  ['the AWS S3 SDK', /@aws-sdk\/client-s3/],
  ['S3 commands', /\b(GetObjectCommand|PutObjectCommand|ListObjectsV2Command|DeleteObjectCommand)\b/],
  ['Cognito identity-pool credentials', /\.credentials\b/],
  ['Cognito identity client', /@aws-sdk\/client-cognito-identity|@aws-sdk\/credential-providers/],
]

describe('no direct S3 access from the browser app', () => {
  const files = sourceFiles(SRC)

  it('scans the source tree (guard against scanning nothing)', () => {
    expect(files.length).toBeGreaterThan(50)
    expect(files.map((f) => relative(SRC, f))).toContain('services/s3Service.ts')
  })

  it.each(FORBIDDEN)('no source file uses %s', (_what, pattern) => {
    const offenders = files.filter((f) => pattern.test(readFileSync(f, 'utf8'))).map((f) => relative(SRC, f))
    expect(offenders).toEqual([])
  })

  it('the app does not depend on the S3 SDK (it would ship in the bundle)', () => {
    const pkg = JSON.parse(readFileSync(join(APP, 'package.json'), 'utf8'))
    expect(Object.keys(pkg.dependencies ?? {})).not.toContain('@aws-sdk/client-s3')
  })

  it('s3Service sends no sign-in token to S3 (credentials omitted on every fetch)', () => {
    const src = readFileSync(join(SRC, 'services/s3Service.ts'), 'utf8')
    expect(src.match(/\bfetch\(/g)).toHaveLength(1)
    expect(src).toMatch(/credentials: 'omit'/)
  })
})
