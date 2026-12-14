<template>
  <!-- Change a session's beat. Step 1: pick a beat. Step 2, only when the song
       has pinned lines or sections: say what will happen, with Cancel. -->
  <div class="fixed inset-0 z-[70] flex items-end sm:items-center justify-center bg-black/60" @click.self="emit('close')">
    <div
      role="dialog"
      aria-modal="true"
      :aria-label="confirming ? 'Change the beat?' : 'Pick a beat'"
      data-testid="beat-picker"
      class="w-full sm:max-w-md max-h-[85vh] flex flex-col rounded-t-2xl sm:rounded-2xl border border-slate-700 bg-slate-900 text-slate-100 shadow-2xl"
      @keydown.esc="emit('close')"
    >
      <template v-if="!confirming">
        <div class="flex items-center justify-between px-4 pt-4 pb-2">
          <h2 class="text-base font-semibold">Pick a beat</h2>
          <button type="button" data-testid="beat-picker-close" aria-label="Close" class="w-9 h-9 rounded-lg text-slate-400 hover:text-slate-100" @click="emit('close')">✕</button>
        </div>
        <ul class="overflow-y-auto px-2 pb-3">
          <li v-if="choices.length === 0" class="px-3 py-6 text-center text-sm text-slate-400">No beats yet. Add one on the Beats page.</li>
          <li v-for="b in choices" :key="b.id">
            <button
              type="button"
              data-testid="beat-choice"
              :disabled="b.id === currentBeatId"
              class="w-full flex items-center gap-3 px-3 py-3 rounded-xl text-left hover:bg-slate-800 disabled:opacity-60 disabled:hover:bg-transparent"
              @click="choose(b)"
            >
              <img v-if="b.thumbnailUrl" :src="b.thumbnailUrl" alt="" class="w-11 h-11 rounded object-cover flex-none" />
              <span v-else aria-hidden="true" class="w-11 h-11 rounded bg-slate-800 flex items-center justify-center flex-none">🎵</span>
              <span class="min-w-0 flex-1">
                <span class="block text-sm font-medium truncate">{{ b.name }}</span>
                <span v-if="b.creator" class="block text-xs text-slate-400 truncate">prod. {{ b.creator }}</span>
              </span>
              <span v-if="b.id === currentBeatId" class="text-xs text-amber-400 flex-none">Current</span>
            </button>
          </li>
        </ul>
      </template>

      <div v-else data-testid="beat-change-warning" class="p-4 space-y-3">
        <h2 class="text-base font-semibold">Change the beat to “{{ picked?.name }}”?</h2>
        <ul class="text-sm text-slate-300 space-y-2 list-disc pl-5">
          <li v-if="pinnedCount > 0">
            Your {{ pinnedCount }} pinned line{{ pinnedCount === 1 ? '' : 's' }} keep{{ pinnedCount === 1 ? 's its time' : ' their times' }},
            but {{ pinnedCount === 1 ? 'it' : 'they' }} will point into the new beat. You may need to pin {{ pinnedCount === 1 ? 'it' : 'them' }} again.
          </li>
          <li v-if="hasSections">Your sections and tempos are cleared. The new beat starts with Intro, Verse 1 and Outro.</li>
          <li>Your lyrics stay exactly as they are.</li>
        </ul>
        <div class="flex gap-2 pt-1">
          <button type="button" data-testid="beat-change-cancel" class="flex-1 rounded-lg border border-slate-600 py-2.5 text-sm hover:border-slate-400" @click="emit('close')">Cancel</button>
          <button type="button" data-testid="beat-change-confirm" class="flex-1 rounded-lg bg-amber-500 py-2.5 text-sm font-semibold text-black hover:bg-amber-400" @click="picked && emit('pick', picked.id)">
            Change beat
          </button>
        </div>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue'

type Choice = { id: string; name: string; creator: string; thumbnailUrl: string }
const props = defineProps<{
  beats: { id: string; name?: string; creator?: unknown; thumbnailUrl?: unknown; status?: unknown }[]
  currentBeatId?: string
  /** Lines with a time: they keep it, so the writer is told. */
  pinnedCount: number
  /** Sections were set up: they are cleared, so the writer is told. */
  hasSections: boolean
}>()
const emit = defineEmits<{ pick: [beatId: string]; close: [] }>()

/** Only beats that can play: same rule as the beat list (not downloading, not failed). */
const NOT_PLAYABLE = ['pending_download', 'downloading', 'failed']
const choices = computed<Choice[]>(() =>
  props.beats
    .filter((b) => !NOT_PLAYABLE.includes(String(b.status ?? '')))
    .map((b) => ({
      id: b.id,
      name: b.name || 'Untitled beat',
      creator: typeof b.creator === 'string' ? b.creator : '',
      thumbnailUrl: typeof b.thumbnailUrl === 'string' ? b.thumbnailUrl : '',
    })),
)

const picked = ref<Choice | null>(null)
const confirming = ref(false)
function choose(b: Choice) {
  picked.value = b
  if (props.pinnedCount > 0 || props.hasSections) confirming.value = true
  else emit('pick', b.id)
}
</script>
