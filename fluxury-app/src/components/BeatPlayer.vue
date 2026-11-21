<template>
  <!-- Timeline view ("Try new") player, as in mockup v6: the beat's artwork
       behind it, a big round Play in the middle, ⏮ / ⏭ by bars, Loop on the
       left, the page's Pin on the right, volume behind the speaker icon.
       Same audio as the classic player below; only the controls differ. -->
  <div
    v-if="beatUrl && variant === 'timeline'"
    data-testid="beat-player"
    data-variant="timeline"
    class="fixed bottom-0 left-0 right-0 border-t border-slate-700 bg-slate-900 bg-cover bg-center"
    :class="volumeOpen ? 'z-[60]' : 'z-40'"
    :style="artworkUrl ? { backgroundImage: `url(&quot;${artworkUrl}&quot;)` } : { backgroundImage: 'linear-gradient(120deg,#4c1d95,#831843 60%,#78350f)' }"
  >
    <div class="relative bg-slate-950/80 backdrop-blur-sm text-slate-100 px-4 pt-2 pb-[max(12px,env(safe-area-inset-bottom))]">
      <div v-if="loadError" class="text-center text-red-300 text-sm py-3">{{ loadError }}</div>
      <template v-else>
        <!-- Beat name and producer; time; volume -->
        <div class="flex items-center gap-2 min-h-[40px]">
          <div class="min-w-0 flex-1 leading-tight">
            <div class="text-sm font-semibold truncate">{{ title || filename }}</div>
            <div v-if="subtitle" class="text-[11px] text-slate-400 truncate">{{ subtitle }}</div>
          </div>
          <slot name="extra" />
          <span v-if="isLoading" class="text-xs text-amber-400" role="status">Loading beat…</span>
          <span v-else class="text-xs text-slate-300 tabular-nums">{{ formatTime(currentTime) }} / {{ formatTime(duration) }}</span>
          <div ref="volumeRoot" class="relative">
            <button
              type="button"
              data-testid="volume-button"
              :aria-expanded="volumeOpen"
              :aria-label="`Volume ${Math.round(volume * 100)}%`"
              class="w-10 h-10 -mr-2 rounded-lg flex items-center justify-center text-slate-100"
              :class="volumeOpen ? 'bg-violet-500/40' : 'hover:bg-slate-700/60'"
              @click="volumeOpen = !volumeOpen"
            >
              <svg aria-hidden="true" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                <path d="M11 5L6 9H2v6h4l5 4z" fill="currentColor" />
                <path v-if="volume === 0" d="M22 9l-6 6M16 9l6 6" />
                <path v-else d="M15.5 8.5a5 5 0 0 1 0 7" />
                <path v-if="volume >= 0.5" d="M19 5a10 10 0 0 1 0 14" />
              </svg>
            </button>
            <!-- Vertical slider: drag to set, closes 1.5 s after letting go or on a tap elsewhere -->
            <div
              v-if="volumeOpen"
              data-testid="volume-popover"
              class="absolute right-0 bottom-full mb-2 w-12 rounded-2xl border border-slate-700 bg-slate-800 shadow-2xl p-1.5 flex flex-col items-center gap-1.5"
            >
              <div
                ref="volumeTrack"
                data-testid="volume-slider"
                role="slider"
                tabindex="0"
                aria-label="Volume"
                aria-orientation="vertical"
                :aria-valuenow="Math.round(volume * 100)"
                aria-valuemin="0"
                aria-valuemax="100"
                class="relative w-9 h-32 cursor-pointer touch-none focus:outline-none focus-visible:ring-2 focus-visible:ring-violet-300 rounded"
                @pointerdown="volumeDown"
                @pointermove="volumeMove"
                @pointerup="volumeUp"
                @pointercancel="volumeUp"
                @keydown.up.prevent="setVolume(volume + 0.1)"
                @keydown.down.prevent="setVolume(volume - 0.1)"
              >
                <div class="absolute left-1/2 -ml-0.5 w-1 top-1 bottom-1 rounded bg-slate-600" />
                <div class="absolute left-1/2 -ml-0.5 w-1 bottom-1 rounded bg-violet-400" :style="{ height: `calc(${volume * 100}% - 8px)` }" />
                <div class="absolute left-1/2 -ml-2 w-4 h-4 rounded-full bg-slate-50 shadow" :style="{ bottom: `calc(${volume * 100}% - ${volume * 16}px)` }" />
              </div>
              <button
                type="button"
                data-testid="mute"
                :aria-label="volume === 0 ? 'Unmute' : 'Mute'"
                class="w-9 h-9 rounded-lg bg-slate-900 text-slate-100 flex items-center justify-center"
                @click="toggleMute"
              >
                <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                  <path d="M11 5L6 9H2v6h4l5 4z" fill="currentColor" />
                  <path v-if="volume === 0" d="M15.5 8.5a5 5 0 0 1 0 7" />
                  <path v-else d="M22 9l-6 6M16 9l6 6" />
                </svg>
              </button>
            </div>
          </div>
        </div>

        <!-- Beats in the current bar (when the section has a tempo) -->
        <div class="flex gap-1 h-1 my-2" aria-hidden="true">
          <template v-if="meter">
            <span
              v-for="k in meter.beats"
              :key="k"
              class="flex-1 rounded-full"
              :style="{ background: k <= meter.beat ? meter.color : 'rgba(148,163,184,.3)' }"
            />
          </template>
        </div>

        <div class="flex items-center justify-between">
          <button
            type="button"
            data-testid="loop-toggle"
            :aria-pressed="loopOn"
            :aria-label="canLoopSection ? 'Loop this section' : 'Loop the song'"
            :disabled="!canControl"
            class="w-14 h-[52px] rounded-2xl flex flex-col items-center justify-center gap-0.5 disabled:opacity-40 transition-colors"
            :class="loopOn ? 'bg-violet-500/60 text-white' : 'text-slate-400 hover:text-slate-200'"
            @click="onLoopClick"
          >
            <svg aria-hidden="true" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M17 2l4 4-4 4" /><path d="M3 11V9a3 3 0 0 1 3-3h15" /><path d="M7 22l-4-4 4-4" /><path d="M21 13v2a3 3 0 0 1-3 3H3" /></svg>
            <span class="text-[9px] font-bold tracking-wider">LOOP</span>
          </button>
          <button
            type="button"
            data-testid="jump-back"
            :aria-label="`Back ${jumpLabel}`"
            :disabled="!canControl"
            class="w-14 h-[52px] rounded-2xl bg-slate-800/80 text-slate-100 flex flex-col items-center justify-center gap-0.5 disabled:opacity-40"
            @click="jump(-1)"
          >
            <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="currentColor"><path d="M6 5h2v14H6zM20 5v14L9 12z" /></svg>
            <span class="text-[9px] text-slate-300">{{ jumpLabel }}</span>
          </button>
          <button
            type="button"
            data-testid="play-toggle"
            :aria-label="isPlaying ? 'Pause' : 'Play'"
            :disabled="!canControl || duration === 0"
            class="w-16 h-16 rounded-full bg-slate-50 text-slate-900 shadow-lg flex items-center justify-center disabled:opacity-40 active:scale-95 transition-transform"
            @click="togglePlay"
          >
            <svg v-if="isPlaying" aria-hidden="true" width="26" height="26" viewBox="0 0 24 24" fill="currentColor"><path d="M6 5h4v14H6zM14 5h4v14h-4z" /></svg>
            <svg v-else aria-hidden="true" width="26" height="26" viewBox="0 0 24 24" fill="currentColor" class="ml-1"><path d="M7 4.5v15l13-7.5z" /></svg>
          </button>
          <button
            type="button"
            data-testid="jump-forward"
            :aria-label="`Forward ${jumpLabel}`"
            :disabled="!canControl"
            class="w-14 h-[52px] rounded-2xl bg-slate-800/80 text-slate-100 flex flex-col items-center justify-center gap-0.5 disabled:opacity-40"
            @click="jump(1)"
          >
            <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="currentColor"><path d="M16 5h2v14h-2zM4 5v14l11-7z" /></svg>
            <span class="text-[9px] text-slate-300">{{ jumpLabel }}</span>
          </button>
          <div class="w-14 flex justify-end">
            <slot name="actions" />
          </div>
        </div>
      </template>
    </div>
  </div>

  <div
      v-else-if="beatUrl"
      data-testid="beat-player"
      class="fixed bottom-0 left-0 right-0 bg-surface-elevated border-t border-slate-700 p-4 shadow-2xl flex flex-col gap-2 transition-all z-40"
  >
    <!-- Error State -->
    <div v-if="loadError" class="text-center text-red-400 text-sm">
      {{ loadError }}
    </div>

    <!-- Main Player UI. Rendered while the audio loads too (controls disabled),
         so the bar keeps its height instead of growing from a one-line message. -->
    <div v-else :aria-busy="isLoading">
      <div class="flex justify-between items-center">
        <span class="text-sm font-medium text-slate-100">{{ filename }}</span>
        <span v-if="isLoading" class="text-xs text-amber-500" role="status">Loading beat…</span>
        <span v-else class="text-xs text-slate-400">{{ formatTime(currentTime) }} / {{ formatTime(duration) }}</span>
      </div>

      <!-- Progress Bar -->
      <input
          type="range"
          min="0"
          :max="duration || 100"
          step="0.1"
          v-model.number="currentTime"
          @input="seekAudio"
          :disabled="duration === 0"
          class="w-full"
      />

      <!-- Controls -->
      <div class="flex gap-2 items-center flex-wrap">
        <button @click="skip(-5)" :disabled="!canControl" class="px-3 py-1.5 bg-slate-700 text-slate-200 rounded-lg text-sm hover:bg-slate-600 disabled:opacity-40 disabled:cursor-not-allowed transition-colors">-5s</button>
        <button @click="togglePlay" :disabled="!canControl || duration === 0" class="px-4 py-1.5 bg-amber-500 text-black rounded-lg text-sm font-medium hover:bg-amber-400 disabled:opacity-40 transition-colors">
          {{ isPlaying ? 'Pause' : 'Play' }}
        </button>
        <button @click="skip(5)" :disabled="!canControl" class="px-3 py-1.5 bg-slate-700 text-slate-200 rounded-lg text-sm hover:bg-slate-600 disabled:opacity-40 disabled:cursor-not-allowed transition-colors">+5s</button>
        <button @click="toggleLoop" :disabled="!canControl" class="px-3 py-1.5 bg-slate-700 text-slate-200 rounded-lg text-sm hover:bg-slate-600 disabled:opacity-40 disabled:cursor-not-allowed transition-colors">
          {{ isLooping ? 'Loop ∞' : 'Loop Off' }}
        </button>

        <!-- Write button -->
        <button
          v-if="props.showWriteButton"
          @click="emit('start-session')"
          class="ml-auto px-4 py-1.5 bg-green-600 text-white rounded-lg text-sm font-medium hover:bg-green-500 transition-colors"
        >
          ✍️ Write
        </button>

        <!-- Extra controls from the page (the timeline editor's Pin), right side, near the thumb -->
        <div v-if="$slots.actions" class="ml-auto flex items-center gap-2">
          <slot name="actions" />
        </div>
      </div>

      <!-- Volume -->
      <div class="flex items-center gap-2">
        <span class="text-xs text-slate-400">Vol</span>
        <input
            type="range"
            min="0"
            max="1"
            step="0.1"
            v-model.number="volume"
            @input="updateVolume"
            class="flex-1"
        />
        <span class="text-xs text-slate-400 w-8">{{ Math.round(volume * 100) }}%</span>
      </div>
    </div>
  </div>
  <div
      v-else
      class="fixed bottom-0 left-0 right-0 bg-surface-elevated border-t border-slate-700 p-4 text-center text-slate-500 z-40"
  >
    No Song Selected
  </div>
</template>

<script setup lang="ts">
import { Howl } from 'howler'
import { ref, watch, computed, onBeforeUnmount } from 'vue'

const props = defineProps<{
  beatUrl?: string
  initialPosition?: number    // seconds — seek to this on load, stay paused
  initialVolume?: number      // 0–1, overrides default 0.8
  initialLoop?: boolean       // overrides default true
  showWriteButton?: boolean   // show "Write" button in the player
  // --- Timeline view ("Try new") ---
  /** 'timeline' shows the v6 player; the default is the classic one. */
  variant?: 'classic' | 'timeline'
  artworkUrl?: string
  title?: string
  subtitle?: string
  /** Where ⏮ / ⏭ land from `ms` (in ms); null means "jump by seconds" (no tempo). */
  jumpTo?: (ms: number, dir: 1 | -1) => number | null
  /** Text under ⏮ / ⏭, e.g. "2 bars". */
  jumpLabel?: string
  /** Beats in the current bar, drawn as dashes. */
  meter?: { beats: number; beat: number; color: string } | null
  /** With sections, Loop repeats the section; the page owns that state. */
  canLoopSection?: boolean
  /** The section being looped, in ms; playback wraps from its end to its start. */
  loopRange?: [number, number] | null
}>()

const emit = defineEmits<{
  'beat-audible': []
  'update:playbackState': [state: { position: number; volume: number; looping: boolean }]
  'start-session': []
  /** Playhead in seconds, about 10 times a second while playing and on every seek. */
  'time': [seconds: number]
  /** Length of the loaded beat in seconds. */
  'duration': [seconds: number]
  /** The timeline Loop button, when the page loops sections. */
  'section-loop': []
}>()

const sound = ref<Howl | null>(null)
const isPlaying = ref(false)
const isLooping = ref(props.initialLoop ?? true)
const currentTime = ref(0)
const duration = ref(0)
const updateInterval = ref<number | null>(null)
const isLoading = ref(false)
/** The Howl exists as soon as loading starts; controls wait for the audio. */
const canControl = computed(() => !!sound.value && !isLoading.value)
const loadError = ref<string | null>(null)
const volume = ref(props.initialVolume ?? 0.8)

let beatAudibleEmitted = false
let isUserAction = true

const filename = computed(() => props.beatUrl?.split('/').pop()?.replace(/\.[^/.]+$/, '') ?? 'Unknown')

const formatTime = (s: number) => {
  const min = Math.floor(s / 60)
  const sec = Math.floor(s % 60)
  return `${min}:${sec.toString().padStart(2, '0')}`
}

const clearIntervalIfNeeded = () => {
  if (updateInterval.value) {
    clearInterval(updateInterval.value)
    updateInterval.value = null
  }
}

function emitPlaybackState() {
  if (!isUserAction || !sound.value) return
  emit('update:playbackState', {
    position: sound.value.seek() as number,
    volume: volume.value,
    looping: isLooping.value,
  })
}

watch(() => props.beatUrl, (url) => {
  beatAudibleEmitted = false

  if (!url) {
    // Clear everything when no URL is provided
    if (sound.value) {
      sound.value.stop()
      sound.value.unload()
      clearIntervalIfNeeded()
    }
    sound.value = null
    isPlaying.value = false
    currentTime.value = 0
    duration.value = 0
    loadError.value = null
    return
  }

  // Clean up previous sound
  if (sound.value) {
    sound.value.stop()
    sound.value.unload()
    clearIntervalIfNeeded()
  }

  isLoading.value = true
  loadError.value = null

  // Apply initial props for the new sound
  volume.value = props.initialVolume ?? 0.8
  isLooping.value = props.initialLoop ?? true

  // Detect audio format from URL
  const audioFormats = ['mp3', 'wav', 'ogg', 'aac', 'm4a', 'flac']
  const urlFormat = url.split('.').pop()?.toLowerCase()
  const format = audioFormats.includes(urlFormat || '') ? [urlFormat!] : ['mp3', 'wav'] // Default fallback

  sound.value = new Howl({
    src: [url],
    format: format,
    html5: true,
    loop: props.initialLoop ?? true,
    volume: props.initialVolume ?? 0.8,
    preload: true,
    onload: () => {
      isLoading.value = false
      duration.value = sound.value?.duration() || 0
      console.log('Audio loaded successfully:', url)

      // Seek to initial position if provided, stay paused
      if (props.initialPosition != null && props.initialPosition > 0 && sound.value) {
        isUserAction = false
        sound.value.seek(props.initialPosition)
        currentTime.value = props.initialPosition
        isUserAction = true
      }
    },
    onloaderror: (id, error) => {
      isLoading.value = false
      loadError.value = 'Failed to load audio file'
      console.error('Audio load error:', error, url)
    },
    onplay: () => {
      // Emit beat-audible on first play per session load
      if (!beatAudibleEmitted) {
        beatAudibleEmitted = true
        emit('beat-audible')
      }

      isPlaying.value = true
      clearIntervalIfNeeded() // Clear any existing interval
      updateInterval.value = setInterval(() => {
        if (sound.value && sound.value.playing()) {
          currentTime.value = sound.value.seek() as number
        }
      }, 100) // More frequent updates for smoother progress
    },
    onpause: () => {
      isPlaying.value = false
      clearIntervalIfNeeded()
    },
    onend: () => {
      isPlaying.value = false
      clearIntervalIfNeeded()
      if (!isLooping.value) {
        currentTime.value = 0
      }
    },
    onstop: () => {
      isPlaying.value = false
      clearIntervalIfNeeded()
    }
  })

  // Don't auto-play when loading - wait for user interaction
  // sound.value.play()
}, { immediate: true })

const togglePlay = () => {
  if (!sound.value) return
  sound.value.playing() ? sound.value.pause() : sound.value.play()
  emitPlaybackState()
}

const seekAudio = () => {
  if (!sound.value || duration.value === 0) return

  let newTime = currentTime.value

  // Clamp time to valid range
  if (newTime < 0) {
    newTime = 0
  } else if (newTime > duration.value) {
    newTime = duration.value
  }

  // Handle looping edge cases
  if (isLooping.value) {
    if (newTime < 0) {
      // Wrap to end of track
      newTime = duration.value + newTime
    } else if (newTime >= duration.value) {
      // Wrap to beginning
      newTime = newTime % duration.value
    }
  } else {
    // Non-looping mode - clamp to bounds
    newTime = Math.max(0, Math.min(newTime, duration.value - 0.1))
  }

  try {
    sound.value.seek(newTime)
    currentTime.value = newTime
  } catch (error) {
    console.warn('Seek operation failed:', error)
    // Reset to safe position
    currentTime.value = sound.value.seek() as number
  }
  emitPlaybackState()
}

const skip = (seconds: number) => {
  if (!sound.value || duration.value === 0) return

  const currentSeek = sound.value.seek() as number
  let newTime = currentSeek + seconds

  // Handle boundaries
  if (isLooping.value) {
    // Wrap around for looping
    if (newTime < 0) {
      newTime = duration.value + newTime
    } else if (newTime >= duration.value) {
      newTime = newTime % duration.value
    }
  } else {
    // Clamp for non-looping
    newTime = Math.max(0, Math.min(newTime, duration.value - 0.1))
  }

  currentTime.value = newTime
  seekAudio()
  emitPlaybackState()
}

const updateVolume = () => {
  if (sound.value) {
    sound.value.volume(volume.value)
  }
  emitPlaybackState()
}

const toggleLoop = () => {
  if (!sound.value) return
  const newLoop = !sound.value.loop()
  sound.value.loop(newLoop)
  isLooping.value = newLoop
  emitPlaybackState()
}

onBeforeUnmount(() => {
  if (sound.value) sound.value.unload()
  clearIntervalIfNeeded()
})

watch(currentTime, (t) => {
  emit('time', t)
  // Section loop: from the end of the looped section, back to its start.
  const r = props.loopRange
  if (r && isPlaying.value && t * 1000 >= r[1] - 30) seekTo(r[0] / 1000)
})
watch(duration, (d) => {
  if (d > 0) emit('duration', d)
})

// --- Timeline player controls ---
const jumpLabel = computed(() => props.jumpLabel ?? '5 s')
function jump(dir: 1 | -1) {
  if (!sound.value || duration.value === 0) return
  const nowMs = getPosition() * 1000
  const target = props.jumpTo?.(nowMs, dir)
  seekTo(target != null ? target / 1000 : nowMs / 1000 + dir * 5)
}
const loopOn = computed(() => (props.canLoopSection ? !!props.loopRange : isLooping.value))
function onLoopClick() {
  if (props.canLoopSection) emit('section-loop')
  else toggleLoop()
}

// Volume popover: the speaker opens it; it closes 1.5 s after a drag or on a tap elsewhere.
const volumeOpen = ref(false)
const volumeRoot = ref<HTMLElement>()
const volumeTrack = ref<HTMLElement>()
let volumeDragging = false
let volumeTimer: ReturnType<typeof setTimeout> | undefined
let preMute = 0.8
function setVolume(v: number) {
  volume.value = Math.round(Math.min(1, Math.max(0, v)) * 20) / 20
  updateVolume()
}
function volumeAt(e: PointerEvent) {
  const r = volumeTrack.value!.getBoundingClientRect()
  setVolume(1 - (e.clientY - r.top) / r.height)
}
function volumeDown(e: PointerEvent) {
  const el = e.currentTarget as Element
  el.setPointerCapture(e.pointerId)
  volumeDragging = true
  clearTimeout(volumeTimer)
  volumeAt(e)
}
function volumeMove(e: PointerEvent) {
  if (volumeDragging) volumeAt(e)
}
function volumeUp() {
  if (!volumeDragging) return
  volumeDragging = false
  volumeTimer = setTimeout(() => (volumeOpen.value = false), 1500)
}
function toggleMute() {
  clearTimeout(volumeTimer)
  if (volume.value > 0) {
    preMute = volume.value
    setVolume(0)
  } else setVolume(preMute || 0.8)
}
function onDocPointerDown(e: PointerEvent) {
  if (volumeOpen.value && !volumeRoot.value?.contains(e.target as Node)) volumeOpen.value = false
}
watch(volumeOpen, (open) => {
  clearTimeout(volumeTimer)
  if (open) document.addEventListener('pointerdown', onDocPointerDown)
  else document.removeEventListener('pointerdown', onDocPointerDown)
})
onBeforeUnmount(() => {
  document.removeEventListener('pointerdown', onDocPointerDown)
  clearTimeout(volumeTimer)
})

/** The exact playhead right now (more precise than the last 'time' event). */
function getPosition(): number {
  const s = sound.value?.seek()
  return typeof s === 'number' ? s : currentTime.value
}

/** Move the playhead to `seconds` (clamped to the track), playing or not. */
function seekTo(seconds: number) {
  if (!sound.value || duration.value === 0) return
  currentTime.value = Math.max(0, Math.min(seconds, duration.value - 0.1))
  seekAudio()
}
defineExpose({ getPosition, seekTo })
</script>
