<template>
  <!-- A song's cover: its own picture, else its beat's, else a gradient.
       With `editable`, it's a button that picks a new picture. While it shows
       the beat's picture (or nothing), a small camera badge says it can be
       changed: a signifier, not a pop-up, so writing is never interrupted. -->
  <component
    :is="editable ? 'button' : 'div'"
    :type="editable ? 'button' : undefined"
    data-testid="song-cover"
    :data-source="cover.source"
    :aria-label="editable ? (cover.source === 'own' ? 'Change song cover' : 'Add a song cover') : undefined"
    class="relative overflow-hidden flex-none bg-gradient-to-br from-violet-600 via-pink-600 to-amber-500"
    :class="[editable ? 'cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-amber-400' : '', shapeClass]"
    @click="editable && input?.click()"
  >
    <img
      v-if="src && !failed"
      :src="src"
      alt=""
      class="absolute inset-0 w-full h-full object-cover"
      @error="failed = true"
    />
    <span v-else-if="placeholder" aria-hidden="true" class="absolute inset-0 flex items-center justify-center text-white/50" :class="placeholderClass">🎤</span>
    <span
      v-if="editable && (cover.source !== 'own' || busy)"
      data-testid="cover-badge"
      aria-hidden="true"
      class="absolute right-0.5 bottom-0.5 w-5 h-5 rounded-full bg-slate-900/85 text-slate-100 flex items-center justify-center ring-1 ring-slate-600"
    >
      <svg v-if="!busy" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M4 8h3l2-3h6l2 3h3v11H4z" /><circle cx="12" cy="13" r="3.5" /></svg>
      <span v-else class="w-2.5 h-2.5 rounded-full border-2 border-slate-400 border-t-amber-400 animate-spin" />
    </span>
    <input
      v-if="editable"
      ref="input"
      data-testid="cover-input"
      type="file"
      accept="image/*"
      class="hidden"
      @change="onPick"
    />
  </component>
</template>

<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { coverFor } from '@/services/cover'
import { storageApi } from '@/services/api'

const props = defineProps<{
  artworkUrl?: string | null
  beatThumbnailUrl?: string | null
  editable?: boolean
  busy?: boolean
  /** Tailwind size/shape classes, e.g. "w-12 h-12 rounded-lg". */
  shapeClass?: string
  placeholder?: boolean
  placeholderClass?: string
}>()
const emit = defineEmits<{ pick: [file: File] }>()

const input = ref<HTMLInputElement>()
const cover = computed(() => coverFor(props.artworkUrl, props.beatThumbnailUrl))
const src = ref('')
const failed = ref(false)

// s3:// covers need signing in to read: resolve them to something <img> can show.
watch(
  () => cover.value.url,
  async (url) => {
    failed.value = false
    src.value = ''
    if (!url) return
    try {
      const shown = await storageApi.artworkSrc(url)
      if (cover.value.url === url) src.value = shown
    } catch {
      failed.value = true
    }
  },
  { immediate: true },
)

function onPick(e: Event) {
  const el = e.target as HTMLInputElement
  const file = el.files?.[0]
  el.value = '' // picking the same file again still counts
  if (file) emit('pick', file)
}
</script>
