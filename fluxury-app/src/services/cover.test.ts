import { describe, it, expect } from 'vitest'
import { coverFor, fitWithin, coverError } from './cover'
import { parseS3Url } from './s3Service'

describe('which cover a song shows', () => {
  it('its own picture first, then its beat’s, then none', () => {
    expect(coverFor('s3://b/sessions/1/artwork.jpg?v=1', 'https://img/beat.jpg')).toEqual({ url: 's3://b/sessions/1/artwork.jpg?v=1', source: 'own' })
    expect(coverFor('', 'https://img/beat.jpg')).toEqual({ url: 'https://img/beat.jpg', source: 'beat' })
    expect(coverFor(undefined, null)).toEqual({ url: '', source: 'none' })
  })
})

describe('shrinking a photo', () => {
  it('keeps the shape, longest side at most 800 px, never scales up', () => {
    expect(fitWithin(4032, 3024)).toEqual({ w: 800, h: 600 })
    expect(fitWithin(1080, 1920)).toEqual({ w: 450, h: 800 })
    expect(fitWithin(300, 200)).toEqual({ w: 300, h: 200 })
  })
})

describe('errors in plain words', () => {
  it('says what was wrong', () => {
    expect(coverError(new Error('not-an-image'))).toMatch(/isn’t a picture/)
    expect(coverError(new Error('too-big'))).toMatch(/too big/)
    expect(coverError(new Error('Network Error'))).toMatch(/connection/)
  })
})

describe('stored cover URLs', () => {
  it('parses s3:// with a version query, and ignores other URLs', () => {
    expect(parseS3Url('s3://files-bucket/sessions/abc/artwork.jpg?v=17')).toEqual({ bucket: 'files-bucket', key: 'sessions/abc/artwork.jpg' })
    expect(parseS3Url('https://example.com/x.jpg')).toBeNull()
    expect(parseS3Url('data:image/jpeg;base64,AAA')).toBeNull()
  })
})
