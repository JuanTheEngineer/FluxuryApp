import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { mount, flushPromises } from '@vue/test-utils'
import { nextTick } from 'vue'
import BeatPlayer from './BeatPlayer.vue'

// Mock howler — Web Audio API is not available in jsdom
vi.mock('howler', () => {
  const mockHowl = vi.fn().mockImplementation((config: any) => {
    const instance = {
      play: vi.fn(() => { config.onplay?.() }),
      pause: vi.fn(() => { config.onpause?.() }),
      stop: vi.fn(() => { config.onstop?.() }),
      seek: vi.fn((pos?: number) => pos ?? 0),
      volume: vi.fn((v?: number) => v ?? config.volume ?? 0.8),
      loop: vi.fn((l?: boolean) => l ?? config.loop ?? true),
      duration: vi.fn(() => 200),
      playing: vi.fn(() => false),
      unload: vi.fn(),
    }
    // Trigger onload after a tick so the component processes it
    setTimeout(() => config.onload?.(), 0)
    return instance
  })
  return { Howl: mockHowl }
})

// Import after mock so we can inspect Howl calls
import { Howl } from 'howler'
const MockedHowl = vi.mocked(Howl)

describe('BeatPlayer enhancements', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    MockedHowl.mockClear()
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  // Helper to mount and wait for Howl onload
  async function mountPlayer(props: Record<string, unknown> = {}) {
    const wrapper = mount(BeatPlayer, {
      props: {
        beatUrl: '/beats/test.wav',
        ...props,
      },
    })
    // Advance timers to trigger the setTimeout onload callback
    vi.advanceTimersByTime(1)
    await flushPromises()
    await nextTick()
    return wrapper
  }

  function getHowlInstance() {
    const calls = MockedHowl.mock.results
    return calls[calls.length - 1]?.value as any
  }

  describe('beat-audible event', () => {
    it('fires exactly once on first play trigger', async () => {
      const wrapper = await mountPlayer()
      const howlInstance = getHowlInstance()

      // Simulate user pressing play
      howlInstance.playing.mockReturnValue(false)
      // Find the Play button and click it
      const playButton = wrapper.find('[data-testid="play-toggle"]')
      expect(playButton).toBeDefined()
      await playButton!.trigger('click')

      expect(wrapper.emitted('beat-audible')).toHaveLength(1)
    })

    it('does NOT fire on second play trigger (same session)', async () => {
      const wrapper = await mountPlayer()
      const howlInstance = getHowlInstance()

      // First play
      howlInstance.playing.mockReturnValue(false)
      const playButton = wrapper.find('[data-testid="play-toggle"]')
      await playButton!.trigger('click')

      // After first play, the button text changes to 'Pause'
      await nextTick()

      // Pause then play again
      howlInstance.playing.mockReturnValue(true)
      const pauseButton = wrapper.find('[data-testid="play-toggle"]')
      if (pauseButton) {
        await pauseButton.trigger('click')
      }
      await nextTick()

      // Play again
      howlInstance.playing.mockReturnValue(false)
      const playButton2 = wrapper.find('[data-testid="play-toggle"]')
      if (playButton2) {
        await playButton2.trigger('click')
      }

      // Should still only have emitted once
      expect(wrapper.emitted('beat-audible')).toHaveLength(1)
    })

    it('resets when beatUrl prop changes (new session)', async () => {
      const wrapper = await mountPlayer()
      const firstHowl = getHowlInstance()

      // First play
      firstHowl.playing.mockReturnValue(false)
      const playButton = wrapper.find('[data-testid="play-toggle"]')
      await playButton!.trigger('click')

      expect(wrapper.emitted('beat-audible')).toHaveLength(1)

      // Change the beat URL (new session)
      await wrapper.setProps({ beatUrl: '/beats/another.wav' })
      vi.advanceTimersByTime(1)
      await flushPromises()
      await nextTick()

      // Play on the new beat
      const secondHowl = getHowlInstance()
      secondHowl.playing.mockReturnValue(false)
      const newPlayButton = wrapper.find('[data-testid="play-toggle"]')
      await newPlayButton!.trigger('click')

      // Should have fired again for the new session
      expect(wrapper.emitted('beat-audible')).toHaveLength(2)
    })
  })

  describe('initialPosition prop', () => {
    it('seeks to initialPosition on load without playing', async () => {
      const wrapper = await mountPlayer({ initialPosition: 45 })
      const howlInstance = getHowlInstance()

      // Seek should have been called with the initial position
      expect(howlInstance.seek).toHaveBeenCalledWith(45)

      // Should NOT have called play — component stays paused
      expect(howlInstance.play).not.toHaveBeenCalled()

      // The button should say 'Play' (not playing)
      const playButton = wrapper.find('[data-testid="play-toggle"]')
      expect(playButton).toBeDefined()
    })
  })

  describe('initialVolume prop', () => {
    it('Howl is constructed with the provided volume', async () => {
      await mountPlayer({ initialVolume: 0.5 })

      // Verify the Howl constructor was called with the provided volume
      const calls = MockedHowl.mock.calls
      const constructorCall = calls[calls.length - 1][0] as any
      expect(constructorCall.volume).toBe(0.5)
    })

    it('defaults to 0.8 when initialVolume is not provided', async () => {
      await mountPlayer()

      const calls = MockedHowl.mock.calls
      const constructorCall = calls[calls.length - 1][0] as any
      expect(constructorCall.volume).toBe(0.8)
    })
  })

  describe('initialLoop prop', () => {
    it('Howl is constructed with the provided loop state', async () => {
      await mountPlayer({ initialLoop: false })

      const calls = MockedHowl.mock.calls
      const constructorCall = calls[calls.length - 1][0] as any
      expect(constructorCall.loop).toBe(false)
    })

    it('Howl is constructed with loop=true when initialLoop=true is provided', async () => {
      await mountPlayer({ initialLoop: true })

      const calls = MockedHowl.mock.calls
      const constructorCall = calls[calls.length - 1][0] as any
      expect(constructorCall.loop).toBe(true)
    })
  })

  describe('update:playbackState event', () => {
    it('emits when user changes volume', async () => {
      const wrapper = await mountPlayer()
      const howlInstance = getHowlInstance()
      howlInstance.seek.mockReturnValue(10)

      // The speaker opens the volume slider; the arrow keys change it
      await wrapper.find('[data-testid="volume-button"]').trigger('click')
      const slider = wrapper.find('[data-testid="volume-slider"]')
      expect(slider.exists()).toBe(true)
      await slider.trigger('keydown', { key: 'ArrowDown' })
      await nextTick()

      const emitted = wrapper.emitted('update:playbackState')
      expect(emitted).toBeDefined()
      expect(emitted!.length).toBeGreaterThanOrEqual(1)

      // Check the emitted payload contains volume info
      const lastPayload = emitted![emitted!.length - 1][0] as any
      expect(lastPayload).toHaveProperty('volume')
      expect(lastPayload).toHaveProperty('position')
      expect(lastPayload).toHaveProperty('looping')
    })

    it('emits when user toggles loop', async () => {
      const wrapper = await mountPlayer()
      const howlInstance = getHowlInstance()
      howlInstance.seek.mockReturnValue(10)
      // mock loop() to return current state then toggled state
      howlInstance.loop.mockReturnValue(true)

      // Find the loop toggle button
      const loopButton = wrapper.find('[data-testid="loop-toggle"]')
      expect(loopButton).toBeDefined()
      await loopButton!.trigger('click')
      await nextTick()

      const emitted = wrapper.emitted('update:playbackState')
      expect(emitted).toBeDefined()
      expect(emitted!.length).toBeGreaterThanOrEqual(1)

      const lastPayload = emitted![emitted!.length - 1][0] as any
      expect(lastPayload).toHaveProperty('looping')
    })

    it('does NOT emit during programmatic seek on mount (initialPosition)', async () => {
      await mountPlayer({ initialPosition: 30 })

      // The component should NOT have emitted update:playbackState
      // because seeking on mount is a non-user (programmatic) action
      const wrapper = mount(BeatPlayer, {
        props: {
          beatUrl: '/beats/resume.wav',
          initialPosition: 30,
        },
      })
      vi.advanceTimersByTime(1)
      await flushPromises()
      await nextTick()

      const emitted = wrapper.emitted('update:playbackState')
      // Should not emit during programmatic operations on mount
      expect(emitted).toBeUndefined()
    })
  })
})

describe('BeatPlayer while the audio loads', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    MockedHowl.mockClear()
  })
  afterEach(() => vi.useRealTimers())

  it('keeps the full player layout (no height jump) with controls disabled', async () => {
    // Mount without advancing timers: the mocked onload hasn't fired yet
    const w = mount(BeatPlayer, { props: { beatUrl: '/beats/test.wav' } })
    await nextTick()

    expect(w.text()).toContain('Loading beat…')
    expect(w.text()).not.toContain('Loading audio')
    for (const id of ['jump-back', 'play-toggle', 'jump-forward', 'loop-toggle']) {
      expect(w.find(`[data-testid="${id}"]`).attributes('disabled')).toBeDefined()
    }
    expect(w.findAll('input[type="range"]')).toHaveLength(1) // the seek bar (volume is behind the speaker)
  })

  it('enables the controls once the audio has loaded', async () => {
    const w = mount(BeatPlayer, { props: { beatUrl: '/beats/test.wav' } })
    vi.advanceTimersByTime(1)
    await flushPromises()
    await nextTick()

    expect(w.text()).not.toContain('Loading beat…')
    const play = w.find('[data-testid="play-toggle"]')
    expect(play.attributes('disabled')).toBeUndefined()
  })
})

describe('BeatPlayer layouts', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    MockedHowl.mockClear()
  })
  afterEach(() => vi.useRealTimers())

  async function mountWith(props: Record<string, unknown>, slots: Record<string, string> = {}) {
    const w = mount(BeatPlayer, { props: { beatUrl: '/beats/test.wav', ...props }, slots })
    vi.advanceTimersByTime(1)
    await flushPromises()
    await nextTick()
    return w
  }

  it('everywhere but the timeline: a seek bar, 5 s jumps, and the song loop', async () => {
    const w = await mountWith({})
    expect(w.find('[data-testid="beat-player"]').attributes('data-variant')).toBe('plain')
    expect(w.find('[data-testid="seek-bar"]').exists()).toBe(true)
    expect(w.find('[data-testid="jump-forward"]').text()).toContain('5 s')
    expect(w.find('[data-testid="loop-toggle"]').attributes('aria-label')).toBe('Loop the song')
  })

  it('the timeline view: no seek bar (the song strip is the timeline), the page decides the jumps', async () => {
    const jumpTo = vi.fn(() => 18_000)
    const w = await mountWith({ variant: 'timeline', jumpTo, jumpLabel: '2 bars', canLoopSection: true })
    expect(w.find('[data-testid="beat-player"]').attributes('data-variant')).toBe('timeline')
    expect(w.find('[data-testid="seek-bar"]').exists()).toBe(false)
    expect(w.find('[data-testid="jump-forward"]').text()).toContain('2 bars')
    await w.find('[data-testid="jump-forward"]').trigger('click')
    expect(jumpTo).toHaveBeenCalledWith(0, 1)
    expect(getHowl().seek).toHaveBeenCalledWith(18)
    await w.find('[data-testid="loop-toggle"]').trigger('click')
    expect(w.emitted('section-loop')).toHaveLength(1)
  })

  it('the beat list: a Write button on the right, unless the page puts its own action there', async () => {
    const w = await mountWith({ showWriteButton: true })
    await w.find('[data-testid="write-to-beat"]').trigger('click')
    expect(w.emitted('start-session')).toHaveLength(1)
    const withPin = await mountWith({ showWriteButton: true }, { actions: '<button data-testid="pin">PIN</button>' })
    expect(withPin.find('[data-testid="write-to-beat"]').exists()).toBe(false)
    expect(withPin.find('[data-testid="pin"]').exists()).toBe(true)
  })

  it('shows the beat name and producer, and the artwork behind the controls', async () => {
    const w = await mountWith({ title: 'Die Trying', subtitle: 'prod. PND', artworkUrl: 'https://img.example/x.jpg' })
    expect(w.text()).toContain('Die Trying')
    expect(w.text()).toContain('prod. PND')
    expect(w.find('[data-testid="beat-player"]').attributes('style')).toContain('https://img.example/x.jpg')
  })

  function getHowl() {
    const r = MockedHowl.mock.results
    return r[r.length - 1]?.value as any
  }
})
