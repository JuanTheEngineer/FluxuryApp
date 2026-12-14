import { describe, it, expect } from 'vitest'
import { defaultTiming, decodeTiming, withIntro, splitAt, DEFAULT_EDGE_MS } from './timing'

const DUR = 200_000
const shape = (t: ReturnType<typeof defaultTiming>) => t.sections.map((s) => [s.name, s.kind ?? '-', s.startMs, s.endMs, s.bpm])

describe('a new song starts with Intro, Verse 1, Outro', () => {
  it('Intro is the first 10 s, Outro the last 10 s, Verse 1 everything between; no tempo yet', () => {
    expect(shape(defaultTiming(DUR))).toEqual([
      ['Intro', 'intro', 0, DEFAULT_EDGE_MS, null],
      ['Verse 1', '-', DEFAULT_EDGE_MS, DUR - DEFAULT_EDGE_MS, null],
      ['Outro', 'outro', DUR - DEFAULT_EDGE_MS, DUR, null],
    ])
  })

  it('a beat under 40 s gets just Verse 1', () => {
    expect(shape(defaultTiming(30_000))).toEqual([['Verse 1', '-', 0, 30_000, null]])
  })

  it('they are real Intro and Outro: no second Intro, splitting keeps them at the ends', () => {
    const t = defaultTiming(DUR)
    expect(withIntro(t, 5000)).toBe(t)
    const r = splitAt(t, 100_000)
    if ('error' in r) throw new Error(r.error)
    expect(r.timing.sections[0].kind).toBe('intro')
    expect(r.timing.sections.at(-1)!.kind).toBe('outro')
    expect(r.section.name).not.toMatch(/Intro|Outro/)
  })

  it('survives saving and loading unchanged', () => {
    const t = defaultTiming(DUR)
    const back = decodeTiming(JSON.parse(JSON.stringify(t)), DUR)!
    expect(shape(back)).toEqual(shape(t))
  })

  it('a song whose sections were all removed stays empty (stored, not missing)', () => {
    expect(decodeTiming({ v: 1, durationMs: DUR, sections: [] }, DUR)!.sections).toEqual([])
  })
})
