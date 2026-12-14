<template>
  <div class="p-4 max-w-3xl mx-auto pb-32">
    <!-- Offline indicator -->
    <div v-if="!isOnline" class="bg-amber-500/10 text-amber-400 text-xs px-3 py-1 rounded mb-2">
      Offline — changes saved locally
    </div>

    <!-- Back button -->
    <router-link to="/sessions" class="text-sm text-slate-400 hover:text-amber-500 transition-colors mb-2 inline-block">
      ← Back to Sessions
    </router-link>

    <!-- Error state -->
    <div v-if="lifecycleState === 'error'" class="text-center py-16">
      <p class="text-red-400 mb-4">Failed to load session</p>
      <button @click="retryLoad" class="bg-amber-500 text-black px-4 py-2 rounded-lg text-sm">Retry</button>
    </div>

    <!-- Empty state -->
    <div v-else-if="lifecycleState === 'idle' && !route.params.id" class="text-center py-16">
      <p class="text-slate-400 mb-4">No Song Selected</p>
      <router-link to="/beats" class="text-amber-500 underline">Browse beats to start writing</router-link>
    </div>

    <!-- Opening: a skeleton shaped like the editor, from the very first frame, so
         nothing flashes empty and nothing moves when the session arrives -->
    <div
      v-else-if="isOpening"
      data-testid="session-skeleton"
      aria-busy="true"
      class="animate-pulse motion-reduce:animate-none"
    >
      <span class="sr-only" role="status">Loading session</span>
      <div class="flex items-center gap-2 mb-2" aria-hidden="true">
        <div class="h-7 w-48 rounded-md bg-slate-700/60" />
        <div class="ml-auto w-10 h-10 rounded-full bg-slate-700/40" />
      </div>
      <div class="bg-surface-elevated border border-slate-700 rounded-lg mt-2 min-h-[50vh] overflow-hidden" aria-hidden="true">
        <div class="h-[42px] border-b border-slate-700 flex items-center gap-3 px-3">
          <div v-for="i in 5" :key="i" class="h-4 w-4 rounded bg-slate-700/60" />
        </div>
        <div class="p-4 space-y-3">
          <div v-for="(width, i) in skeletonLineWidths" :key="i" class="h-4 rounded bg-slate-700/50" :style="{ width }" />
        </div>
      </div>
    </div>

    <!-- Editor (ready/editing/saving/saved states) -->
    <div v-else>
      <!-- Song cover and editable session title -->
      <div class="flex items-center gap-3 mb-2">
        <SongCover
          :artwork-url="session?.artworkUrl"
          :beat-thumbnail-url="sessionBeat?.thumbnailUrl"
          :editable="authStore.isAuthenticated"
          :busy="coverBusy"
          shape-class="w-12 h-12 rounded-lg"
          placeholder
          @pick="changeCover"
        />
        <input
          v-if="authStore.isAuthenticated && isEditingTitle"
          v-model="editableTitle"
          @blur="saveTitle"
          @keydown.enter="saveTitle"
          ref="titleInput"
          class="text-xl font-bold text-slate-100 bg-transparent border-b border-amber-500 outline-none w-full"
        />
        <h1
          v-else
          class="text-xl font-bold text-slate-100 cursor-pointer hover:text-amber-500 transition-colors"
          :class="{ 'cursor-default': !authStore.isAuthenticated }"
          @click="startEditTitle"
        >
          {{ session?.name }}
          <span v-if="authStore.isAuthenticated" class="text-xs text-slate-500 ml-1">✏️</span>
        </h1>

        <!-- Classic / timeline view. Same lyrics either way; remembered on this device. -->
        <button
          v-if="authStore.isAuthenticated && !timelineOn"
          type="button"
          data-testid="editor-mode-toggle"
          :aria-pressed="timelineOn"
          class="ml-auto flex-shrink-0 px-3 h-8 rounded-full text-xs font-medium border transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-violet-400"
          :class="timelineOn
            ? 'border-slate-600 text-slate-300 hover:text-slate-100'
            : 'border-violet-500/60 text-violet-200 bg-violet-500/10 hover:bg-violet-500/20'"
          @click="toggleEditorMode"
        >
          {{ timelineOn ? 'Back to classic' : '✨ Try new' }}
        </button>

        <!-- Session options (⋯). Delete lives here, one tap away from the
             writing area rather than a bare trash icon next to it. -->
        <div v-if="authStore.isAuthenticated" ref="menuRoot" class="relative flex-shrink-0" :class="{ 'ml-auto': timelineOn }">
          <button
            type="button"
            data-testid="session-menu"
            aria-label="Session options"
            aria-haspopup="menu"
            :aria-expanded="menuOpen"
            @click="toggleMenu"
            class="w-10 h-10 rounded-full text-slate-400 hover:text-slate-100 hover:bg-slate-700/60 flex items-center justify-center transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-amber-500"
          >
            <svg aria-hidden="true" viewBox="0 0 24 24" class="w-5 h-5" fill="currentColor">
              <circle cx="5" cy="12" r="1.8" /><circle cx="12" cy="12" r="1.8" /><circle cx="19" cy="12" r="1.8" />
            </svg>
          </button>
          <div
            v-if="menuOpen"
            role="menu"
            aria-label="Session options"
            @keydown.esc.stop="closeMenu(true)"
            class="absolute right-0 mt-1 w-56 z-40 rounded-lg border border-slate-700 bg-surface-elevated text-slate-100 shadow-xl py-1"
          >
            <button
              v-if="timelineOn"
              type="button"
              role="menuitem"
              data-testid="switch-to-classic"
              @click="closeMenu(); toggleEditorMode()"
              class="w-full text-left px-3 py-2 text-sm text-slate-200 hover:bg-slate-700/60 focus:bg-slate-700/60 focus:outline-none"
            >
              Switch to classic editor
            </button>
            <button
              type="button"
              role="menuitem"
              data-testid="change-beat"
              @click="closeMenu(); beatPickerOpen = true"
              class="w-full text-left px-3 py-2 text-sm text-slate-200 hover:bg-slate-700/60 focus:bg-slate-700/60 focus:outline-none"
            >
              {{ sessionBeatId ? 'Change beat' : 'Choose a beat' }}
            </button>
            <button
              v-if="session?.artworkUrl"
              type="button"
              role="menuitem"
              data-testid="remove-cover"
              @click="closeMenu(); removeCover()"
              class="w-full text-left px-3 py-2 text-sm text-slate-200 hover:bg-slate-700/60 focus:bg-slate-700/60 focus:outline-none"
            >
              Use the beat’s picture as cover
            </button>
            <button
              ref="deleteItem"
              type="button"
              role="menuitem"
              data-testid="delete-session"
              @click="deleteThisSession"
              class="w-full text-left px-3 py-2 text-sm text-red-400 hover:bg-red-500/10 focus:bg-red-500/10 focus:outline-none flex items-center gap-2"
            >
              <svg aria-hidden="true" viewBox="0 0 24 24" class="w-4 h-4" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                <path d="M3 6h18M8 6V4a1 1 0 0 1 1-1h6a1 1 0 0 1 1 1v2m2 0v13a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2V6" />
                <path d="M10 11v6M14 11v6" />
              </svg>
              Delete session
            </button>
          </div>
        </div>
      </div>

      <!-- No beat indicator: only once we know (see beatStatus) -->
      <div v-if="beatStatus === 'none'" class="bg-slate-800/50 border border-slate-700 border-dashed rounded-lg px-3 py-2 mb-3 text-sm text-slate-400 flex items-center gap-2">
        <span>🎵</span>
        <span>No beat selected</span>
        <button v-if="authStore.isAuthenticated" type="button" data-testid="choose-beat" class="text-amber-500 hover:text-amber-400 ml-auto text-xs" @click="beatPickerOpen = true">
          Choose a beat →
        </button>
      </div>

      <!-- Deleted elsewhere: nothing is saved until the user keeps the lyrics -->
      <div
        v-if="inDeleted"
        role="alert"
        data-testid="deleted-banner"
        class="mt-2 rounded-lg border border-red-500/40 bg-red-500/10 text-slate-100 p-3"
      >
        <p class="text-sm font-medium">This session was deleted in another tab or on another device.</p>
        <p class="text-xs text-slate-400 mt-0.5">Your lyrics are still here. Save them as a new session to keep writing.</p>
        <button
          data-testid="save-as-new"
          :disabled="restoringDeleted"
          @click="saveAsNewSession"
          class="mt-3 bg-amber-500 text-black px-3 py-1.5 rounded-lg text-sm font-medium hover:bg-amber-400 transition-colors disabled:opacity-40"
        >
          {{ restoringDeleted ? 'Saving…' : 'Save as a new session' }}
        </button>
        <p v-if="restoreError" class="text-xs text-red-400 mt-2">{{ restoreError }}</p>
      </div>

      <!-- Conflict: another copy saved newer work; nothing is saved until the user chooses -->
      <div
        v-if="inConflict"
        role="alert"
        data-testid="conflict-banner"
        class="mt-2 rounded-lg border border-amber-500/40 bg-amber-500/10 text-slate-100 p-3"
      >
        <p class="text-sm font-medium">This session was changed in another tab or on another device.</p>
        <p class="text-xs text-slate-400 mt-0.5">Saving is paused so nothing gets overwritten.</p>
        <div class="flex flex-wrap gap-2 mt-3">
          <button
            data-testid="conflict-keep-mine"
            :disabled="resolvingConflict"
            @click="keepMyVersion"
            class="bg-amber-500 text-black px-3 py-1.5 rounded-lg text-sm font-medium hover:bg-amber-400 transition-colors disabled:opacity-40"
          >
            Keep my version
          </button>
          <button
            data-testid="conflict-use-latest"
            :disabled="resolvingConflict"
            @click="useLatestVersion"
            class="border border-slate-600 text-slate-200 px-3 py-1.5 rounded-lg text-sm hover:border-amber-500 hover:text-amber-400 transition-colors disabled:opacity-40"
          >
            Use the latest version
          </button>
        </div>
        <p class="text-xs text-slate-400 mt-2">Using the latest keeps yours as a copy in My Sessions.</p>
        <p v-if="conflictError" class="text-xs text-red-400 mt-2">{{ conflictError }}</p>
      </div>
      <p v-else-if="conflictNote" data-testid="conflict-note" class="mt-2 text-xs text-slate-400">{{ conflictNote }}</p>

      <!-- Timeline view: the whole beat at a glance, stays in view while writing.
           Scrolling down into the lyrics shrinks it to just the strip, for more
           room to write; scrolling up brings the rest back. -->
      <div
        v-if="timelineOn && durationMs > 0"
        ref="timelineHeaderEl"
        data-testid="timeline-header"
        :data-compact="headerCompact"
        class="sticky top-[53px] z-30 -mx-4 px-4 pt-2 pb-2 bg-surface border-b border-slate-800"
      >
        <SongStrip
          :duration-ms="durationMs"
          :now-ms="nowMs"
          :sections="timing.sections"
          :bars="stripBars"
          :blocks="stripBlocks"
          :current-id="nowPos?.section.id ?? null"
          :target-line="targetLine"
          :selected-id="sectionsOpen && !headerCompact ? selectedSectionId : null"
          :window-range="zoomOpen && !headerCompact ? zoomRange : null"
          :compact="headerCompact"
          @seek="seekMs"
          @tap="onStripTap"
          @edge-move="onEdgeMove"
          @edge-end="onEdgeEnd"
        >
          <template #right>
            <div class="flex items-center gap-2 text-[11px]">
              <span data-testid="beat-position" class="text-slate-300 tabular-nums">
                <template v-if="nowPos">
                  <b :style="{ color: nowPos.section.color }">{{ nowPos.section.name }}</b>
                  <template v-if="nowPos.bar != null"> · bar {{ nowPos.bar }} · beat {{ nowPos.beat }}</template>
                </template>
                <template v-else>{{ fmtMs(nowMs) }}</template>
              </span>
              <button
                type="button"
                data-testid="sections-toggle"
                :aria-expanded="sectionsOpen"
                class="h-7 px-2.5 rounded-full border border-slate-600 bg-slate-800 text-slate-200 hover:border-violet-400"
                @click="sectionsOpen = !sectionsOpen"
              >
                Sections {{ sectionsOpen ? '▴' : '▾' }}
              </button>
            </div>
          </template>
        </SongStrip>
        <template v-if="!headerCompact">
        <SectionPanel
          :open="sectionsOpen"
          :timing="timing"
          :selected-id="selectedSectionId"
          @select="selectSection"
          @split="splitHere"
          @edit="editSection"
          @tempo="setSectionTempo"
          @tempo-to-all="tempoToAll"
          @remove="removeSectionWithUndo"
        />
        <ZoomView
          v-if="zoomOpen"
          :timing="timing"
          :window="zoomRange"
          :ticks="zoomTicks"
          :blocks="zoomBlocks"
          :now-ms="nowMs"
          :target-line="targetLine"
          :playing-line="playingIdx"
          :level="zoomLevel"
          :following="panW0 == null"
          @pick="onZoomPick"
          @pan="onZoomPan"
          @zoom="setZoomLevel"
          @seek="seekMs"
          @hide="setZoomOpen(false)"
        />
        <button
          v-else
          type="button"
          data-testid="zoom-toggle"
          :aria-expanded="false"
          class="mt-2 w-full min-h-[30px] flex items-center justify-center gap-1.5 text-[11px] text-slate-300 bg-[#111c33] border border-dashed border-slate-600 rounded-lg hover:border-violet-400"
          @click="setZoomOpen(true)"
        >
          <svg aria-hidden="true" width="34" height="10" viewBox="0 0 34 10"><g stroke="#94a3b8"><line x1="1" y1="0" x2="1" y2="10"/><line x1="9" y1="5" x2="9" y2="10"/><line x1="17" y1="0" x2="17" y2="10"/><line x1="25" y1="5" x2="25" y2="10"/><line x1="33" y1="0" x2="33" y2="10"/></g></svg>
          Show zoomed-in view ▾
        </button>
        </template>
      </div>
      <!-- Until the beat's length is known the timeline can't be drawn: hold its
           place with the same shape, so the lyrics don't jump down when it arrives. -->
      <div
        v-else-if="timelineOn && beatStatus !== 'none'"
        data-testid="timeline-skeleton"
        aria-hidden="true"
        class="sticky top-[53px] z-30 -mx-4 px-4 pt-2 pb-2 bg-surface border-b border-slate-800 animate-pulse motion-reduce:animate-none"
      >
        <div class="h-8 mb-1.5 flex items-center justify-end"><div class="h-7 w-24 rounded-full bg-slate-800" /></div>
        <div class="h-11 rounded bg-[#111c33]" />
        <div class="mt-2 rounded-lg bg-[#111c33]" :class="zoomOpen ? 'h-[72px]' : 'h-[30px]'" />
      </div>

      <!-- Quill Editor — click anywhere to focus. In the timeline view the
           overlay draws each line's time beside it, so the text shifts right. -->
      <div
        @click="focusEditor"
        data-testid="script-editor"
        class="relative bg-surface-elevated border border-slate-700 rounded-lg mt-2 min-h-[50vh] cursor-text"
        :class="timelineOn ? 'timeline-editor overflow-clip' : 'overflow-hidden'"
        :style="timelineOn ? { '--toolbar-top': toolbarTop + 'px' } : undefined"
      >
        <div ref="editorRef" />
        <LineTimeOverlay
          v-if="timelineOn && quill"
          :quill="quill"
          :playing="playingIdx"
          :target="targetLine"
          :describe="timeDescriber"
          @jump="jumpToLine"
        />
      </div>

      <BeatPickerDialog
        v-if="beatPickerOpen"
        :beats="beatStore.beats"
        :current-beat-id="sessionBeatId"
        :pinned-count="lineTimes.filter((l) => l.timeMs != null).length"
        :has-sections="hasStoredSections"
        @pick="changeBeat"
        @close="beatPickerOpen = false"
      />

      <!-- Pin feedback with Undo (same pattern as session delete) -->
      <div
        v-if="pinToast"
        role="status"
        data-testid="pin-toast"
        class="fixed left-4 right-4 bottom-44 z-50 mx-auto max-w-md flex items-center gap-3 rounded-xl border border-slate-700 bg-slate-800 text-slate-100 px-3 py-2 text-sm shadow-xl"
      >
        <span class="flex-1">{{ pinToast.text }}</span>
        <button v-if="pinToast.undo" type="button" data-testid="pin-undo" class="font-semibold text-violet-300 hover:text-violet-200 px-1" @click="undoToast">Undo</button>
      </div>

      <!-- Save Status -->
      <SaveStatus
        v-if="authStore.isAuthenticated && !inConflict && !inDeleted"
        :status="saveStatus"
        :lastSavedAt="lastSavedAt"
        :onRetry="handleRetry"
      />
      <div v-else-if="!authStore.isAuthenticated" class="mt-3 text-center">
        <router-link to="/login" class="text-amber-500 text-sm hover:text-amber-400">Sign in to edit</router-link>
      </div>
    </div>

    <!-- Beat Player: mounted once the beat is known. Until then a same-size
         placeholder, so the bar doesn't flash "No Song Selected" or change height.
         No bar at all for a session without a beat (the banner above says so). -->
    <BeatPlayer
      v-if="beatStatus === 'ready'"
      ref="playerRef"
      :beatUrl="sessionBeatUrl"
      :initialPosition="resumeState?.beatPlaybackPosition"
      :initialVolume="resumeState?.beatVolume"
      :initialLoop="resumeState?.beatLooping"
      :variant="timelineOn ? 'timeline' : 'classic'"
      :artwork-url="playerArtwork"
      :title="sessionBeat?.name"
      :subtitle="sessionBeat?.creator ? `prod. ${sessionBeat.creator}` : undefined"
      :jump-to="timelineOn ? jumpForPlayer : undefined"
      :jump-label="timelineOn && nowPos?.bar != null ? '2 bars' : '5 s'"
      :meter="playerMeter"
      :can-loop-section="timelineOn && timing.sections.length > 0"
      :loop-range="timelineOn ? loopRange : null"
      @beat-audible="onBeatAudible"
      @update:playbackState="onPlaybackStateUpdate"
      @time="onPlayerTime"
      @duration="onPlayerDuration"
      @section-loop="toggleSectionLoop"
    >
      <template v-if="timelineOn" #extra>
        <button
          v-if="targetIsPinned"
          type="button"
          data-testid="unpin-line"
          class="px-2 py-1 rounded-md text-[11px] text-slate-300 border border-slate-600 hover:border-violet-400 hover:text-violet-200 transition-colors"
          @click="unpinTarget"
        >
          Unpin
        </button>
      </template>
      <template v-if="timelineOn" #actions>
        <button
          type="button"
          data-testid="pin-line"
          :disabled="!targetHasText"
          :title="targetLine == null ? 'Write a line first' : !targetHasText ? 'Empty lines are spacing; they can’t be pinned' : 'Pin the outlined line where the beat is now'"
          class="w-14 h-14 rounded-2xl bg-violet-500 text-white flex flex-col items-center justify-center gap-0.5 hover:bg-violet-400 disabled:opacity-40 active:scale-95 transition"
          @click="pinTarget"
        >
          <svg aria-hidden="true" width="22" height="22" viewBox="0 0 24 24"><path d="M5 3h14l-7 8z" fill="currentColor"/><path d="M12 11v10" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"/></svg>
          <span class="text-[9px] font-bold tracking-wider">PIN</span>
        </button>
      </template>
    </BeatPlayer>
    <div
      v-else-if="beatStatus === 'unknown' && lifecycleState !== 'error' && route.params.id"
      data-testid="player-skeleton"
      aria-hidden="true"
      class="fixed bottom-0 left-0 right-0 bg-slate-900 border-t border-slate-700 px-4 pt-2 pb-[max(12px,env(safe-area-inset-bottom))] z-40 animate-pulse motion-reduce:animate-none"
    >
      <!-- Same shape as the player: name row, timeline row, five controls -->
      <div class="flex justify-between items-center min-h-[40px]">
        <div class="h-4 w-32 rounded bg-slate-700/60" />
        <div class="h-3 w-16 rounded bg-slate-700/50" />
      </div>
      <div class="h-1 my-2 w-full rounded bg-slate-700/60" />
      <div class="flex items-center justify-between">
        <div class="h-[52px] w-14 rounded-2xl bg-slate-700/40" />
        <div class="h-[52px] w-14 rounded-2xl bg-slate-700/60" />
        <div class="h-16 w-16 rounded-full bg-slate-700/70" />
        <div class="h-[52px] w-14 rounded-2xl bg-slate-700/60" />
        <div class="h-14 w-14 rounded-2xl bg-slate-700/40" />
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { onMounted, ref, shallowRef, computed, onUnmounted, watch, nextTick } from 'vue'
import { useRoute, useRouter, onBeforeRouteLeave } from 'vue-router'
import Quill from 'quill'
import 'quill/dist/quill.snow.css'
import { useSessionStore } from '@/stores/sessionStore'
import { useBeatStore } from '@/stores/beatStore'
import { useAuthStore } from '@/stores/authStore'
import { useSessionDeletionStore } from '@/stores/sessionDeletionStore'
import { useAutosave, type SaveStatus as SaveStatusType } from '@/composables/useAutosave'
import { useSessionLifecycle } from '@/composables/useSessionLifecycle'
import { useConnectivity } from '@/composables/useConnectivity'
import { useTimingMetrics } from '@/composables/useTimingMetrics'
import { localDraftService, type LocalDraft, type QuillDelta } from '@/services/localDraft'
import { decodeServerScript, resolveResume } from '@/services/resume'
import { registerLineTime, attachLineTimeGuards, readLineTimes, setLineTime, timeOrderTarget, moveLine, playingLine, nextUnplaced, followLine, cleanKeepingTimes, MAX_LINE_MS } from '@/services/lineTime'
import { getEditorMode, setEditorMode, type EditorMode } from '@/services/editorMode'
import {
  emptyTiming, defaultTiming, decodeTiming, splitAt, removeSection, updateSection, applyTempoToAll,
  snap, positionOf, sectionAt, setTempo, moveBoundary, withIntro, withOutro, barLines, zoomWindow, gridTicks, jumpBars, ZOOM_LEVELS, type Timing, type Section, type SectionEdit,
} from '@/services/timing'
import SongStrip from '@/components/SongStrip.vue'
import SectionPanel from '@/components/SectionPanel.vue'
import ZoomView from '@/components/ZoomView.vue'
import BeatPickerDialog from '@/components/BeatPickerDialog.vue'
import SongCover from '@/components/SongCover.vue'
import { shrinkCover, coverError } from '@/services/cover'
import LineTimeOverlay from '@/components/LineTimeOverlay.vue'
import BeatPlayer from '@/components/BeatPlayer.vue'
import SaveStatus from '@/components/SaveStatus.vue'

const sessionStore = useSessionStore()
const beatStore = useBeatStore()
const authStore = useAuthStore()
const route = useRoute()
const router = useRouter()
const deletion = useSessionDeletionStore()

// Composables
const { state: lifecycleState, transition } = useSessionLifecycle()
const { isOnline } = useConnectivity()
const { recordBeatAudible, recordEditorFocused, recordFirstSaveSuccess } = useTimingMetrics()

// Refs
const editorRef = ref<HTMLElement>()
// shallowRef, NOT ref: a deep reactive Proxy around Quill breaks its internal
// identity checks, so getSelection() throws "reading 'offset'" and the cursor
// jumps to 0 on the first edit.
const quill = shallowRef<Quill>()
const session = ref<typeof sessionStore.activeSession>(null)
const currentDelta = ref<any>(null)
const resumeState = ref<LocalDraft | null>(null)

// Title editing
const isEditingTitle = ref(false)
const editableTitle = ref('')
const titleInput = ref<HTMLInputElement>()

// Playback state tracking (for persist on save)
const latestPlaybackState = ref<{ position: number; volume: number; looping: boolean } | null>(null)

// Resolve beat audio URL from beat store by beatId
// GetSessionResponseContent lacks beatId (BACKLOG Batch D, one API contract):
// read it in this one place.
const sessionBeatId = computed(() => (session.value as { beatId?: string } | null)?.beatId)

const sessionBeatUrl = computed(() => {
  const beatId = sessionBeatId.value
  if (!beatId) return session.value?.beatUrl || '' // Legacy fallback
  const beat = beatStore.beats.find((b: any) => b.id === beatId)
  return beat?.path || ''
})

// --- Song cover ---
const coverBusy = ref(false)
async function changeCover(file: File) {
  const s = session.value
  if (!s || coverBusy.value) return
  coverBusy.value = true
  try {
    const small = await shrinkCover(file)
    await sessionStore.setSessionCover(s.id, small)
    session.value = sessionStore.activeSession
    showPinToast('Cover changed.')
  } catch (e) {
    console.error('Failed to change the cover:', e)
    showPinToast(coverError(e))
  } finally {
    coverBusy.value = false
  }
}
async function removeCover() {
  const s = session.value
  if (!s) return
  try {
    await sessionStore.setSessionCover(s.id, null)
    session.value = sessionStore.activeSession
    showPinToast('Using the beat’s picture as cover.')
  } catch (e) {
    console.error('Failed to remove the cover:', e)
    showPinToast(coverError(e))
  }
}

// --- Change the session's beat ---
const beatPickerOpen = ref(false)
/** Sections the writer set up (stored), as opposed to the unsaved defaults. */
const hasStoredSections = computed(() => {
  const id = session.value?.id
  const t = id ? (sessionStore.scriptExtras[id]?.timing as { sections?: unknown[] } | undefined) : undefined
  return Array.isArray(t?.sections) && t.sections.length > 0
})

/**
 * Switch the beat. Line times stay (rule 8 of the data model); sections and
 * tempos belong to the old beat, so they are cleared and the new beat starts
 * with the default Intro, Verse 1, Outro.
 */
async function changeBeat(beatId: string) {
  beatPickerOpen.value = false
  const s = session.value
  if (!s || beatId === sessionBeatId.value) return
  try {
    await sessionStore.changeSessionBeat(s.id, beatId)
  } catch (e) {
    console.error('Failed to change the beat:', e)
    return showPinToast('Couldn’t change the beat. Check your connection and try again.')
  }
  session.value = { ...s, beatId } as typeof s
  if (hasStoredSections.value) {
    sessionStore.setScriptExtra(s.id, 'timing', undefined)
    if (quill.value) currentDelta.value = quill.value.getContents() // autosave sends the cleared sections
  }
  loopSectionId.value = null
  durationMs.value = 0 // the timeline redraws once the new beat's length is known
  timing.value = emptyTiming(0)
  const name = (beatStore.beats.find((b: { id: string }) => b.id === beatId) as { name?: string } | undefined)?.name
  showPinToast(`Beat changed${name ? ` to “${name}”` : ''}.`)
}

/** The session's beat, for the timeline player's name, producer and artwork. */
const sessionBeat = computed(() => {
  const id = sessionBeatId.value
  const b = id ? (beatStore.beats.find((x: any) => x.id === id) as Record<string, unknown> | undefined) : undefined
  if (!b) return null
  return { name: String(b.name ?? ''), creator: typeof b.creator === 'string' ? b.creator : '', thumbnailUrl: typeof b.thumbnailUrl === 'string' ? b.thumbnailUrl : '' }
})
const playerArtwork = computed(() => sessionBeat.value?.thumbnailUrl || session.value?.artworkUrl || '')

// --- Opening without flashes ---

// The beat list loads in parallel with the session (onMounted). Until it
// settles, "this session's beat" and "no beat" look the same.
const beatsLoaded = ref(false)

/** 'unknown' until we can tell; drives the banner and the player area. */
const beatStatus = computed<'unknown' | 'none' | 'ready'>(() => {
  if (!session.value) return 'unknown'
  if (sessionBeatUrl.value) return 'ready'
  if (sessionBeatId.value && !beatsLoaded.value) return 'unknown'
  return 'none' // no beat, or its beat no longer exists
})

// The lifecycle starts 'idle' and only becomes 'loading' inside loadSession,
// so treat "idle with a session id" as opening too: skeleton from frame one.
const isOpening = computed(() =>
  lifecycleState.value === 'loading' || (lifecycleState.value === 'idle' && !!route.params.id),
)
const skeletonLineWidths = ['35%', '80%', '72%', '86%', '64%', '0%', '30%', '78%', '70%']

// Autosave integration
const { saveStatus, lastSavedAt, flush, destroy: destroyAutosave } = useAutosave({
  sessionId: computed(() => session.value?.id ?? ''),
  delta: currentDelta,
  saveFn: (id, delta) => sessionStore.saveScript(id, delta),
  getPlaybackState: () => ({
    cursorPosition: quill.value?.getSelection()?.index ?? 0,
    beatPlaybackPosition: latestPlaybackState.value?.position ?? 0,
    beatVolume: latestPlaybackState.value?.volume ?? 0.8,
    beatLooping: latestPlaybackState.value?.looping ?? true,
  }),
})

// Watch for first save success → record timing metric
watch(saveStatus, (status) => {
  if (status === 'saved') {
    recordFirstSaveSuccess()
  }
})

function onPlaybackStateUpdate(state: { position: number; volume: number; looping: boolean }) {
  latestPlaybackState.value = state
}

function onBeatAudible() {
  recordBeatAudible()
}

// --- Timeline view ("Try new"): line times, Pin, playing-line highlight ---
// Same Quill document as the classic view; only extra UI on top of it.

const editorMode = ref<EditorMode>(getEditorMode())
const timelineOn = computed(() => editorMode.value === 'timeline' && authStore.isAuthenticated)
const playerRef = ref<{ getPosition: () => number; seekTo: (s: number) => void } | null>(null)
const nowMs = ref(0)
const lineTimes = shallowRef<{ text: string; timeMs: number | null }[]>([])
/** The line Pin will place: the one last tapped, or the next unplaced line. */
const targetLine = ref<number | null>(null)
/** A short message after Pin and section changes; `undo` reverts that one change. */
/**
 * A short message after Pin and section changes. `undo` reverts that one
 * change. `kind` says what it reverts, so the Undo can be withdrawn the moment
 * it would revert the wrong thing (see commitTiming and the text-change hook).
 */
const pinToast = ref<{ text: string; undo?: () => void; kind: ToastKind } | null>(null)
type ToastKind = 'lyrics' | 'timing' | 'info'
let pinToastTimer: ReturnType<typeof setTimeout> | undefined

const playingIdx = computed(() => playingLine(lineTimes.value, nowMs.value))
/** Blank lines are spacing between verses, not lyrics: they can't be pinned. */
const targetHasText = computed(() => targetLine.value != null && !!lineTimes.value[targetLine.value]?.text.trim())
const targetIsPinned = computed(() => targetLine.value != null && lineTimes.value[targetLine.value]?.timeMs != null)

function toggleEditorMode() {
  editorMode.value = timelineOn.value ? 'classic' : 'timeline'
  setEditorMode(editorMode.value)
  if (timelineOn.value) refreshLines(true)
}

function onPlayerTime(seconds: number) {
  nowMs.value = Math.round(seconds * 1000)
}

/** Re-read line times; pick a target if none (or it no longer exists). */
function refreshLines(pickTarget = false) {
  if (!quill.value) return
  lineTimes.value = readLineTimes(quill.value)
  const t = targetLine.value
  if (pickTarget || t == null || t >= lineTimes.value.length) {
    targetLine.value = nextUnplaced(lineTimes.value, -1) ?? (t != null && t < lineTimes.value.length ? t : null)
  }
}

function onSelectionChange(range: { index: number } | null) {
  if (!range || !timelineOn.value) return
  targetCursorLine(range.index)
}

/** Make the line holding the cursor the Pin target (a tap, or typing a line). */
function targetCursorLine(index?: number) {
  const q = quill.value
  if (!q || !timelineOn.value) return
  const at = index ?? q.getSelection()?.index
  if (at == null) return
  const [line] = q.getLine(at)
  if (line) targetLine.value = q.getLines().indexOf(line)
}

const fmtMs = (ms: number) => `${Math.floor(ms / 60000)}:${String(Math.floor((ms / 1000) % 60)).padStart(2, '0')}`

/** A lyric's first words, for messages ("Pinned “Woke up with the…” at 0:42"). */
const snippet = (text = '') => (text.trim().length > 24 ? text.trim().slice(0, 23) + '…' : text.trim())

function showPinToast(text: string, undo?: () => void, kind: ToastKind = undo ? 'timing' : 'info') {
  pinToast.value = { text, undo, kind }
  clearTimeout(pinToastTimer)
  pinToastTimer = setTimeout(() => (pinToast.value = null), 5000)
}

/** Pin the target line at the playhead, keep placed lines in time order, move on. */
function pinTarget() {
  const q = quill.value
  const from = targetLine.value
  if (!q || from == null || !playerRef.value || !targetHasText.value) return
  // Snaps to the bar or beat when the section has a tempo (people tap late and unevenly).
  const ms = snapMs(Math.round(playerRef.value.getPosition() * 1000))
  const at = placeLine(from, ms)
  // Move on down the song, so a verse can be pinned line after line.
  targetLine.value = nextUnplaced(lineTimes.value, at) ?? at
  showPinToast(`Pinned “${snippet(lineTimes.value[at]?.text)}” at ${describeTime(ms).long}.`, undoLyricsEdit, 'lyrics')
}

/**
 * Give line `from` the time `ms` and move it into time order among the placed
 * lines, as one undoable edit (never merged with earlier typing). Returns
 * where the line is now.
 */
function placeLine(from: number, ms: number): number {
  const q = quill.value!
  q.history.cutoff()
  setLineTime(q, from, ms)
  const to = timeOrderTarget(readLineTimes(q), from)
  moveLine(q, from, to)
  q.history.cutoff()
  refreshLines()
  return to > from + 1 ? to - 1 : to === from + 1 ? from : to
}

/** Tap a block: pick that line, and move the beat to it so it sits in the middle of the view. */
function onZoomPick(line: number) {
  targetLine.value = line
  const ms = lineTimes.value[line]?.timeMs
  if (ms != null) seekMs(ms)
  followTo(line, true)
}

function unpinTarget() {
  const q = quill.value
  const i = targetLine.value
  if (!q || i == null) return
  q.history.cutoff()
  setLineTime(q, i, null)
  q.history.cutoff()
  refreshLines()
  showPinToast(`Unpinned “${snippet(lineTimes.value[i]?.text)}”.`, undoLyricsEdit, 'lyrics')
}

function undoLyricsEdit() {
  quill.value?.history.undo()
  refreshLines()
}

function undoToast() {
  pinToast.value?.undo?.()
  pinToast.value = null
}

// --- Sections and the song strip (timed lyrics, Step B) ---
// Stored as `timing` in script.json, beside the lyrics, saved by autosave.

const durationMs = ref(0)
const timing = shallowRef<Timing>(emptyTiming(0))
const sectionsOpen = ref(false)
const selectedSectionId = ref<string | null>(null)

/** Read the stored timing once both it and the beat's length are known. */
function loadTiming() {
  const id = session.value?.id
  if (!id || durationMs.value <= 0) return
  const raw = sessionStore.scriptExtras[id]?.timing
  const stored = decodeTiming(raw, durationMs.value)
  // A song that has never had sections starts with Intro, Verse 1 and Outro.
  // Not saved until the writer changes something, so just opening a session
  // writes nothing. A song whose sections were all removed on purpose stays empty.
  timing.value = stored ?? defaultTiming(durationMs.value)
}

function onPlayerDuration(seconds: number) {
  durationMs.value = Math.round(seconds * 1000)
  loadTiming()
}

/** Store a timing change and let autosave send it with the lyrics. */
function commitTiming(next: Timing) {
  const id = session.value?.id
  if (!id || !quill.value) return
  // An older section Undo would now revert this change too (it restores the
  // sections as they were before IT): withdraw it. A message that comes with
  // this change is shown right after, by the caller.
  dropTimingUndo()
  timing.value = next
  sessionStore.setScriptExtra(id, 'timing', next)
  // Autosave watches the lyrics; a fresh copy makes it save the new timing too.
  currentDelta.value = quill.value.getContents()
}

function dropTimingUndo() {
  if (pinToast.value?.kind === 'timing') pinToast.value = null
}

const snapMs = (ms: number) => (timing.value.sections.length ? snap(timing.value, ms) : ms)

/** How a time is shown beside a line and in messages. */
function describeTime(ms: number): { label: string; sub: string | null; color: string | null; long: string } {
  const p = positionOf(timing.value, ms)
  const label = fmtMs(ms)
  if (!p) return { label, sub: null, color: null, long: label }
  const sub = p.bar != null ? `bar ${p.bar}` : null
  return { label, sub, color: p.section.color, long: `${p.section.name}${sub ? `, ${sub}` : ''} (${label})` }
}

const nowPos = computed(() => positionOf(timing.value, nowMs.value))
/** A new function whenever the sections change, so the line labels redraw. */
const timeDescriber = computed(() => {
  void timing.value // dependency: recompute when the sections change
  return (ms: number) => describeTime(ms)
})

const stripBlocks = computed(() => {
  const placed = lineTimes.value
    .map((l, line) => ({ line, start: l.timeMs }))
    .filter((p): p is { line: number; start: number } => p.start != null)
    .sort((a, b) => a.start - b.start)
  return placed.map((p, i) => ({
    ...p,
    end: Math.min(placed[i + 1]?.start ?? Infinity, p.start + MAX_LINE_MS, durationMs.value),
    color: sectionAt(timing.value, p.start)?.color ?? '#8b5cf6',
  }))
})

// --- Zoomed-in view (Step C) ---
const ZOOM_KEY = 'fluxury.zoomOpen'
const ZOOM_LEVEL_KEY = 'fluxury.zoomLevel'
const zoomOpen = ref(readZoomOpen())
/** Index into ZOOM_LEVELS (1, 2, 4, 8, 16 bars); 4 bars unless changed on this device. */
const zoomLevel = ref(readZoomLevel())
function readZoomLevel() {
  try {
    const v = Number(localStorage.getItem(ZOOM_LEVEL_KEY))
    return Number.isInteger(v) && v >= 0 && v < ZOOM_LEVELS.length && localStorage.getItem(ZOOM_LEVEL_KEY) != null ? v : ZOOM_LEVELS.indexOf(4)
  } catch {
    return ZOOM_LEVELS.indexOf(4)
  }
}
function setZoomLevel(v: number) {
  zoomLevel.value = v
  try {
    localStorage.setItem(ZOOM_LEVEL_KEY, String(v))
  } catch {
    // not remembered on this device
  }
}
function readZoomOpen() {
  try {
    return localStorage.getItem(ZOOM_KEY) !== '0' // shown unless hidden on this device
  } catch {
    return true
  }
}
function setZoomOpen(v: boolean) {
  zoomOpen.value = v
  try {
    localStorage.setItem(ZOOM_KEY, v ? '1' : '0')
  } catch {
    // not remembered on this device
  }
}
const followRange = computed(() => zoomWindow(timing.value, nowMs.value, ZOOM_LEVELS[zoomLevel.value]))
// Dragging the zoomed-in view looks along the song without moving the beat.
// It follows the playhead again when the beat is moved, or 3 s after the last
// drag while the beat plays.
const PAN_HOLD_MS = 3000
const panW0 = ref<number | null>(null)
let lastPanAt = 0
const zoomRange = computed<[number, number]>(() => {
  const [f0, f1] = followRange.value
  if (panW0.value == null) return [f0, f1]
  const len = f1 - f0
  const w0 = Math.max(0, Math.min(panW0.value, Math.max(0, durationMs.value - len)))
  return [w0, w0 + len]
})
function onZoomPan(w0: number) {
  panW0.value = w0
  lastPanAt = Date.now()
}
watch(nowMs, () => {
  if (panW0.value != null && Date.now() - lastPanAt > PAN_HOLD_MS) panW0.value = null
})
const zoomTicks = computed(() => gridTicks(timing.value, zoomRange.value[0], zoomRange.value[1]))
const zoomBlocks = computed(() => stripBlocks.value.map((b) => ({ ...b, text: lineTimes.value[b.line]?.text ?? '' })))

/** Bar lines, at least ~1.2% of the strip apart so they stay readable on a phone. */
const stripBars = computed(() => barLines(timing.value, durationMs.value * 0.012))

/** Tap on the strip: a pinned line's block picks that line; with Sections open, the section opens. */
function onStripTap(ms: number) {
  seekMs(ms)
  const hit = stripBlocks.value.find((b) => ms >= b.start && ms < b.end)
  if (hit) {
    targetLine.value = hit.line
    followTo(hit.line, true)
  }
  const s = sectionAt(timing.value, ms)
  if (s && sectionsOpen.value) selectedSectionId.value = s.id
}

// Dragging an edge of the selected section. Always computed from the timing
// as it was when the drag began, shown live, stored once on release.
let edgeBefore: Timing | null = null
function onEdgeMove(edge: 'start' | 'end', ms: number) {
  const base = (edgeBefore ??= (dropTimingUndo(), timing.value))
  const i = base.sections.findIndex((s) => s.id === selectedSectionId.value)
  if (i < 0) return
  const last = base.sections.length - 1
  timing.value =
    edge === 'start'
      ? i === 0 ? withIntro(base, ms) : moveBoundary(base, i, ms)
      : i === last ? withOutro(base, ms) : moveBoundary(base, i + 1, ms)
}
function onEdgeEnd() {
  const before = edgeBefore
  edgeBefore = null
  if (!before || timing.value === before) return
  commitTiming(timing.value)
  const added = timing.value.sections.find((s) => !before.sections.some((b) => b.id === s.id))
  const sel = timing.value.sections.find((s) => s.id === selectedSectionId.value)
  const text = added
    ? `Added “${added.name}” (${fmtMs(added.startMs)}–${fmtMs(added.endMs)}).`
    : `“${sel?.name}” is now ${fmtMs(sel?.startMs ?? 0)}–${fmtMs(sel?.endMs ?? 0)}.`
  showPinToast(text, () => commitTiming(before))
}

function setSectionTempo(id: string, bpm: number | null) {
  const before = timing.value
  const filled = before.sections.filter((s) => s.id !== id && s.bpm == null).length
  commitTiming(setTempo(before, id, bpm))
  if (bpm != null && filled > 0) {
    showPinToast(`Tempo ${timing.value.sections.find((s) => s.id === id)?.bpm} BPM, also used for ${filled} other section${filled === 1 ? '' : 's'}.`, () => commitTiming(before))
  }
}

// --- Lyrics follow the beat ---
// While the beat moves (playing or scrubbing), keep the line being played in
// view: the latest placed line that has started, stopping at the last one.
// Scrolling or typing yourself pauses this for a few seconds.
const FOLLOW_PAUSE_MS = 3000
let followPausedUntil = 0
const pauseFollow = () => (followPausedUntil = Date.now() + FOLLOW_PAUSE_MS)
const followIdx = computed(() => followLine(lineTimes.value, nowMs.value))

function followTo(i: number | null, force = false) {
  if (i == null || !quill.value || !timelineOn.value) return
  if (!force && Date.now() < followPausedUntil) return
  const el = quill.value.getLines()[i]?.domNode as HTMLElement | undefined
  if (!el) return
  const r = el.getBoundingClientRect()
  // Below whatever stays on screen at the top: the timeline, and the editor's toolbar under it.
  const header = Math.max(
    document.querySelector('[data-testid="timeline-header"]')?.getBoundingClientRect().bottom ?? 0,
    document.querySelector('[data-testid="script-editor"] .ql-toolbar')?.getBoundingClientRect().bottom ?? 0,
  )
  const player = window.innerHeight - (document.querySelector('[data-testid="beat-player"]')?.getBoundingClientRect().height ?? 0)
  // Already comfortably in view: leave it, so the page doesn't twitch every line.
  if (r.top >= header + 8 && r.bottom <= player - 8) return
  const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
  window.scrollTo({ top: window.scrollY + r.top - header - 24, behavior: reduce ? 'auto' : 'smooth' })
}
watch(followIdx, (i) => followTo(i))
onMounted(() => {
  for (const ev of ['wheel', 'touchmove', 'keydown'] as const) window.addEventListener(ev, pauseFollow, { passive: true })
  window.addEventListener('wheel', onWheelIntent, { passive: true })
  window.addEventListener('touchstart', onTouchStart, { passive: true })
  window.addEventListener('touchmove', onTouchIntent, { passive: true })
  window.addEventListener('scroll', onScrollTop, { passive: true })
})
onUnmounted(() => {
  for (const ev of ['wheel', 'touchmove', 'keydown'] as const) window.removeEventListener(ev, pauseFollow)
  window.removeEventListener('wheel', onWheelIntent)
  window.removeEventListener('touchstart', onTouchStart)
  window.removeEventListener('touchmove', onTouchIntent)
  window.removeEventListener('scroll', onScrollTop)
  headerObserver?.disconnect()
})

// --- More room to write ---
// Scrolling down into the lyrics shrinks the timeline to just its strip;
// scrolling up (or back to the top) brings the rest back. The direction comes
// from the writer's own wheel and finger movement, not from scroll position:
// the header changing height moves the page by itself, and reading that as a
// scroll would make it flip back and forth. The lyrics following the beat
// scroll the page too, and also don't count.
const COMPACT_AFTER_PX = 120
const INTENT_PX = 30
const headerCompact = ref(false)
let intent = 0
let touchY: number | null = null
function onIntent(dy: number) {
  if (!timelineOn.value || dy === 0) return
  if (Math.sign(dy) !== Math.sign(intent)) intent = 0
  intent += dy
  if (intent > INTENT_PX && window.scrollY > COMPACT_AFTER_PX) headerCompact.value = true
  else if (intent < -INTENT_PX) headerCompact.value = false
}
const inTimeline = (t: EventTarget | null) => t instanceof Element && !!t.closest('[data-testid="timeline-header"]')
function onWheelIntent(e: WheelEvent) {
  if (!e.ctrlKey) onIntent(e.deltaY) // ctrl + wheel is a pinch zoom
}
function onTouchStart(e: TouchEvent) {
  // The strip and the zoomed-in view use their own drags: not page scrolling.
  touchY = e.touches.length === 1 && !inTimeline(e.target) ? e.touches[0].clientY : null
}
function onTouchIntent(e: TouchEvent) {
  if (touchY == null || e.touches.length !== 1) return
  const y = e.touches[0].clientY
  onIntent(touchY - y) // finger moving up scrolls down
  touchY = y
}
function onScrollTop() {
  if (window.scrollY < 40) headerCompact.value = false
}

// Where the editor's toolbar sticks: just under the timeline, whatever its height.
const APP_HEADER_PX = 53 // the timeline sticks at top-[53px], under the app header
const timelineHeaderEl = ref<HTMLElement>()
const toolbarTop = ref(APP_HEADER_PX)
let headerObserver: ResizeObserver | null = null
watch(timelineHeaderEl, (el) => {
  headerObserver?.disconnect()
  if (!el || typeof ResizeObserver === 'undefined') {
    toolbarTop.value = APP_HEADER_PX
    return
  }
  headerObserver = new ResizeObserver(() => (toolbarTop.value = APP_HEADER_PX + el.offsetHeight))
  headerObserver.observe(el)
  toolbarTop.value = APP_HEADER_PX + el.offsetHeight
})

function seekMs(ms: number) {
  playerRef.value?.seekTo(ms / 1000)
  nowMs.value = ms
  panW0.value = null // moving the beat brings the zoomed-in view back to it
}

// --- Player (Step D) ---
/** ⏮ / ⏭: 2 bars in the section's own tempo; null (seconds) where there's no tempo. */
const jumpForPlayer = (ms: number, dir: 1 | -1) => jumpBars(timing.value, ms, 2 * dir)
const playerMeter = computed(() => {
  const p = nowPos.value
  return p && p.bar != null ? { beats: p.section.beatsPerBar, beat: p.beat, color: p.section.color } : null
})
/** Loop repeats the section that was playing when Loop was tapped. */
const loopSectionId = ref<string | null>(null)
const loopRange = computed<[number, number] | null>(() => {
  const s = timing.value.sections.find((x) => x.id === loopSectionId.value)
  return s ? [s.startMs, s.endMs] : null
})
function toggleSectionLoop() {
  if (loopSectionId.value) {
    loopSectionId.value = null
    return showPinToast('Loop off.')
  }
  const s = sectionAt(timing.value, nowMs.value)
  if (!s) return
  loopSectionId.value = s.id
  showPinToast(`Looping “${s.name}”.`)
}
// Moving the beat outside the looped section (strip, ⏮ / ⏭, a line's time) ends
// the loop, or it would jump straight back. The margin lets the wrap itself,
// which can overshoot the end by one update (~100 ms), through.
const LOOP_EXIT_MARGIN_MS = 250
watch(nowMs, (ms) => {
  const r = loopRange.value
  if (r && (ms < r[0] - LOOP_EXIT_MARGIN_MS || ms > r[1] + LOOP_EXIT_MARGIN_MS)) {
    loopSectionId.value = null
    showPinToast('Loop off.')
  }
})

function selectSection(s: Section) {
  selectedSectionId.value = selectedSectionId.value === s.id ? null : s.id
  if (selectedSectionId.value) seekMs(s.startMs)
}

function splitHere() {
  const before = timing.value
  const r = splitAt(before, snapMs(nowMs.value))
  if ('error' in r) return showPinToast(r.error)
  commitTiming(r.timing)
  selectedSectionId.value = r.section.id
  showPinToast(`New section “${r.section.name}” from ${fmtMs(r.section.startMs)}.`, () => commitTiming(before))
}

function editSection(id: string, e: SectionEdit) {
  commitTiming(updateSection(timing.value, id, e))
}

function tempoToAll(id: string) {
  const before = timing.value
  commitTiming(applyTempoToAll(before, id))
  showPinToast('Tempo applied to all sections.', () => commitTiming(before))
}

function removeSectionWithUndo(id: string) {
  const before = timing.value
  const gone = before.sections.find((s) => s.id === id)
  commitTiming(removeSection(before, id))
  selectedSectionId.value = null
  showPinToast(`Removed “${gone?.name ?? 'section'}”.`, () => {
    commitTiming(before)
    selectedSectionId.value = id
  })
}

/** Tap a line's time: hear it from there, and make it the Pin target. */
function jumpToLine(i: number) {
  const ms = lineTimes.value[i]?.timeMs
  if (ms == null) return
  playerRef.value?.seekTo(ms / 1000)
  targetLine.value = i
}

// --- Title editing ---
function startEditTitle() {
  if (!authStore.isAuthenticated) return
  editableTitle.value = session.value?.name || ''
  isEditingTitle.value = true
  nextTick(() => titleInput.value?.focus())
}

async function saveTitle() {
  isEditingTitle.value = false
  const newTitle = editableTitle.value.trim()
  if (newTitle && session.value && newTitle !== session.value.name) {
    session.value.name = newTitle
    await sessionStore.updateSessionName(session.value.id, newTitle)
  }
}

// --- Focus editor helper ---
function focusEditor() {
  if (!quill.value || !authStore.isAuthenticated) return
  quill.value.focus()
}

// --- Session loading ---

async function loadSession() {
  const id = route.params.id as string
  if (!id) return

  transition('loading')

  try {
    // Fetch from server
    await sessionStore.loadSession(id)
    session.value = sessionStore.activeSession
    if (!session.value || session.value.id !== id) {
      transition('error')
      return
    }

    // Fetch local draft for comparison
    const localDraft = await localDraftService.get(id)
    resumeState.value = localDraft

    // Pick server copy vs this browser's local draft (rules in services/resume.ts).
    // A failed S3 download throws to the outer handler -> error state with retry;
    // falling back to an empty document would let autosave overwrite saved lyrics.
    const server = decodeServerScript(await sessionStore.loadScript(id, session.value.script))
    const resume = resolveResume(server, localDraft)
    const selectedDelta = resume.delta
    const cursorPosition = resume.cursorPosition

    // Transition to ready BEFORE mounting Quill so the v-else block renders the editor container
    transition('ready')
    await nextTick()

    // Initialize Quill with proper config for mobile
    const isReadOnly = !authStore.isAuthenticated
    // Line times (timed lyrics): this editor doesn't show them, but must keep
    // them. Without the registration Quill drops them and autosave erases them.
    registerLineTime()
    quill.value = new Quill(editorRef.value!, {
      theme: 'snow',
      readOnly: isReadOnly,
      placeholder: isReadOnly ? '' : 'Start writing your lyrics...',
      modules: {
        toolbar: isReadOnly ? false : {
          container: [
            ['bold', 'italic', 'underline'],
            [{ 'list': 'ordered'}, { 'list': 'bullet' }],
            ['clean']
          ],
          // Quill's own Clean deletes line times (toolbar assessment 2026-11-20).
          handlers: { clean: () => quill.value && cleanKeepingTimes(quill.value) },
        }
      }
    })

    // Lyrics keyboard: no autocorrect. Rap spelling is often deliberately
    // "wrong" and auto-replacing words breaks the flow. Keyboard suggestions
    // stay on: spellcheck is left alone because spellcheck="false" can also
    // hide the iPhone's suggestion bar (BACKLOG Release 1.1: verify on device).
    quill.value.root.setAttribute('autocorrect', 'off')
    attachLineTimeGuards(quill.value)
    // Timeline view: only Bold and Italic (toolbar assessment 2026-11-20).
    // Lists split or renumber when Pin reorders lines, underline is rarely
    // used in lyrics. Their buttons are hidden by CSS; this stops the keyboard
    // shortcut too. Lists and underlines already in a session still show.
    quill.value.root.addEventListener(
      'keydown',
      (e: KeyboardEvent) => {
        if (timelineOn.value && (e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'u') {
          e.preventDefault()
          e.stopImmediatePropagation()
        }
      },
      true,
    )

    // Set contents with selection disabled to prevent null offset crash
    // Quill 2.x fires selection-change during setContents which can crash on empty/complex deltas
    const safeDeltas = selectedDelta?.ops?.length > 0 ? selectedDelta : { ops: [{ insert: '\n' }] }
    quill.value.disable()
    // Our stored QuillDelta is plain JSON in Quill's Delta shape; Quill's own
    // Delta type is a class, so assert at this one boundary.
    quill.value.setContents(safeDeltas as unknown as Parameters<Quill['setContents']>[0])
    if (!isReadOnly) {
      quill.value.enable()
    }

    // If guest, skip autosave wiring
    if (isReadOnly) return

    // Defer cursor positioning to next tick to let DOM settle
    await nextTick()
    setTimeout(() => {
      if (!quill.value) return
      try {
        if (cursorPosition > 0) {
          quill.value.setSelection(cursorPosition, 0)
        } else {
          const length = quill.value.getLength()
          quill.value.setSelection(length > 0 ? length - 1 : 0, 0)
        }
        quill.value.focus()
        recordEditorFocused()
      } catch {
        // Quill selection can fail — non-critical
      }
    }, 100)

    // Wire Quill text-change to update currentDelta ref
    quill.value.on('text-change', (_d: unknown, _o: unknown, source: string) => {
      currentDelta.value = quill.value!.getContents()
      refreshLines()
      if (source === 'user') targetCursorLine() // the line being written is the one to pin
      // The Pin message's Undo is Quill's undo: after typing it would undo the
      // typing, not the pin. Withdraw it as soon as the writer types.
      if (source === 'user' && pinToast.value?.kind === 'lyrics') pinToast.value = null
    })
    quill.value.on('selection-change', onSelectionChange)
    // A tap where the cursor already is fires no selection-change.
    quill.value.root.addEventListener('click', () => targetCursorLine())
    refreshLines(true)
    loadTiming() // the beat may have loaded before the lyrics did

    // Expose test helper for E2E testing
    if (import.meta.env.VITE_DEMO_MODE === 'true') {
      ;(window as any).__simulateEdit = () => {
        currentDelta.value = { ops: [{ insert: 'e2e test content\n' }] }
      }
    }

  } catch (error) {
    console.error('Failed to load session:', error)
    transition('error')
  }
}

// --- Retry ---
function retryLoad() {
  loadSession()
}

function handleRetry() {
  flush()
}

// --- Deleted elsewhere (saving is paused) ---
const inDeleted = computed(() => !!session.value && sessionStore.deletedSessionId === session.value.id)
const restoringDeleted = ref(false)
const restoreError = ref<string | null>(null)

async function saveAsNewSession() {
  if (!session.value || !quill.value) return
  restoringDeleted.value = true
  restoreError.value = null
  try {
    const mine = quill.value.getContents() as unknown as QuillDelta
    const created = await sessionStore.saveDeletedAsNewSession(session.value.id, mine)
    // replace: the deleted session's URL shouldn't stay in Back history
    await router.replace(`/session/${created.id}`)
  } catch (e) {
    console.error('Failed to save lyrics as a new session:', e)
    restoreError.value = "Couldn't reach the server. Your lyrics are still here; try again."
  } finally {
    restoringDeleted.value = false
  }
}

// --- Conflict: another copy saved newer work (saving is paused) ---
const inConflict = computed(() => !!session.value && sessionStore.conflictSessionId === session.value.id)
const resolvingConflict = ref(false)
const conflictError = ref<string | null>(null)
const conflictNote = ref<string | null>(null)

async function resolveConflict(action: () => Promise<void>) {
  resolvingConflict.value = true
  conflictError.value = null
  try {
    await action()
  } catch (e) {
    console.error('Failed to resolve conflict:', e)
    conflictError.value = "Couldn't reach the server. Your lyrics are still here; try again."
  } finally {
    resolvingConflict.value = false
  }
}

function keepMyVersion() {
  return resolveConflict(async () => {
    await sessionStore.resolveConflictKeepMine(session.value!.id)
    await flush() // retries the refused save, now based on the latest version
  })
}

function useLatestVersion() {
  return resolveConflict(async () => {
    const mine = quill.value!.getContents() as unknown as QuillDelta
    const { latest, copyName } = await sessionStore.resolveConflictUseLatest(session.value!.id, mine)
    // Load the latest into the editor. The resulting text-change autosaves it
    // once more against the new version, which also marks the draft synced.
    quill.value!.setContents(decodeServerScript(latest).delta as unknown as Parameters<Quill['setContents']>[0])
    loadTiming() // the latest version's sections, too
    conflictNote.value = `Your version was saved as "${copyName}".`
  })
}

// --- Route leave flush ---
onBeforeRouteLeave(async () => {
  await flush()
})

// --- Lifecycle ---
// --- Session options menu (⋯) ---
const menuOpen = ref(false)
const menuRoot = ref<HTMLElement>()
const deleteItem = ref<HTMLButtonElement>()

function onPointerDownOutside(e: PointerEvent) {
  if (!menuRoot.value?.contains(e.target as Node)) closeMenu()
}

async function toggleMenu() {
  if (menuOpen.value) return closeMenu()
  menuOpen.value = true
  document.addEventListener('pointerdown', onPointerDownOutside)
  await nextTick()
  deleteItem.value?.focus() // keyboard users land on the first item
}

function closeMenu(restoreFocus = false) {
  if (!menuOpen.value) return
  menuOpen.value = false
  document.removeEventListener('pointerdown', onPointerDownOutside)
  if (restoreFocus) menuRoot.value?.querySelector<HTMLButtonElement>('[data-testid="session-menu"]')?.focus()
}

/**
 * Back to the list, where the session disappears and "Deleted … · Undo" shows
 * for 5 seconds (sessionDeletionStore). Leaving the editor flushes autosave
 * first (onBeforeRouteLeave), so an Undo restores the latest lyrics.
 */
function deleteThisSession() {
  closeMenu()
  if (!session.value) return
  deletion.request({ id: session.value.id, name: session.value.name })
  router.push('/sessions')
}

onMounted(async () => {
  // In parallel: the lyrics never wait for the beat list (fetchBeats handles
  // its own errors; a failure just means the beat shows as missing).
  const beats = beatStore.fetchBeats().catch(() => {}).finally(() => { beatsLoaded.value = true })
  await Promise.all([beats, loadSession()])
})

onUnmounted(() => {
  destroyAutosave()
  document.removeEventListener('pointerdown', onPointerDownOutside)
  clearTimeout(pinToastTimer)
})
</script>

<style>
/* Make Quill editor match dark theme */
.ql-snow .ql-editor {
  color: #e2e8f0;
  font-size: 16px;
  line-height: 1.8;
  min-height: 45vh;
  padding: 1rem;
}
.ql-snow .ql-editor.ql-blank::before {
  color: #64748b;
  font-style: normal;
}
/* Timeline view: room on the left for each line's time (LineTimeOverlay) */
.timeline-editor .ql-snow .ql-editor {
  padding-left: 3.5rem;
}
.timeline-editor .ql-snow .ql-editor.ql-blank::before {
  left: 3.5rem;
}
/* Timeline view toolbar: Bold and Italic only (see the keydown guard in loadSession). */
.timeline-editor .ql-toolbar .ql-underline,
.timeline-editor .ql-toolbar .ql-list,
.timeline-editor .ql-toolbar .ql-clean {
  display: none;
}
/* Timeline view: the toolbar stays in view under the timeline while the page
   scrolls, so the editor never looks cut off. Sticky needs the editor box to
   clip (overflow: clip), not scroll (overflow: hidden). Above the line times. */
.timeline-editor .ql-toolbar.ql-snow {
  position: sticky;
  top: var(--toolbar-top, 53px);
  z-index: 20;
}
.ql-snow .ql-toolbar {
  border: none !important;
  border-bottom: 1px solid #334155 !important;
  background: #1e293b;
}
.ql-snow .ql-toolbar .ql-stroke {
  stroke: #94a3b8;
}
.ql-snow .ql-toolbar .ql-fill {
  fill: #94a3b8;
}
.ql-snow .ql-toolbar button:hover .ql-stroke {
  stroke: #f59e0b;
}
.ql-snow .ql-toolbar button:hover .ql-fill {
  fill: #f59e0b;
}
.ql-snow .ql-toolbar button.ql-active .ql-stroke {
  stroke: #f59e0b;
}
.ql-container.ql-snow {
  border: none !important;
}
</style>
