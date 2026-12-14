<template>
  <div class="p-4 max-w-md mx-auto pb-24">
    <h1 class="text-xl font-bold text-slate-100">Account</h1>
    <p class="text-sm text-slate-400 mt-1">
      Signed in as <span data-testid="account-username" class="text-slate-200 font-medium">{{ auth.user?.username }}</span>
    </p>

    <!-- Change password -->
    <form
      data-testid="change-password-form"
      class="mt-6 rounded-xl border border-slate-700 bg-surface-elevated p-4 space-y-4"
      novalidate
      @submit.prevent="submit"
    >
      <h2 class="text-base font-semibold text-slate-100">Change password</h2>

      <label class="block">
        <span class="text-sm text-slate-300">Current password</span>
        <input
          v-model="current"
          data-testid="current-password"
          :type="show ? 'text' : 'password'"
          autocomplete="current-password"
          class="mt-1 w-full rounded-lg border border-slate-600 bg-slate-900 px-3 py-2.5 text-base text-slate-100 focus:outline-none focus:border-amber-500"
        />
      </label>

      <label class="block">
        <span class="text-sm text-slate-300">New password</span>
        <input
          v-model="next"
          data-testid="new-password"
          :type="show ? 'text' : 'password'"
          autocomplete="new-password"
          class="mt-1 w-full rounded-lg border border-slate-600 bg-slate-900 px-3 py-2.5 text-base text-slate-100 focus:outline-none focus:border-amber-500"
        />
      </label>

      <!-- The rules, ticked off as you type -->
      <ul data-testid="password-rules" class="space-y-1 text-sm" aria-live="polite">
        <li v-for="r in rules" :key="r.id" class="flex items-center gap-2" :class="r.ok ? 'text-emerald-400' : 'text-slate-400'">
          <span aria-hidden="true" class="w-4 text-center">{{ r.ok ? '✓' : '•' }}</span>
          {{ r.label }}<span class="sr-only">{{ r.ok ? ' (done)' : ' (missing)' }}</span>
        </li>
      </ul>

      <label class="block">
        <span class="text-sm text-slate-300">New password again</span>
        <input
          v-model="again"
          data-testid="confirm-password"
          :type="show ? 'text' : 'password'"
          autocomplete="new-password"
          class="mt-1 w-full rounded-lg border border-slate-600 bg-slate-900 px-3 py-2.5 text-base text-slate-100 focus:outline-none focus:border-amber-500"
        />
        <span v-if="again && again !== next" data-testid="mismatch" class="mt-1 block text-sm text-amber-300">The two new passwords don’t match.</span>
      </label>

      <label class="flex items-center gap-2 text-sm text-slate-300 select-none">
        <input v-model="show" data-testid="show-passwords" type="checkbox" class="w-4 h-4 accent-amber-500" />
        Show passwords
      </label>

      <p v-if="error" data-testid="password-error" role="alert" class="text-sm text-red-300">{{ error }}</p>
      <p v-if="done" data-testid="password-changed" role="status" class="text-sm text-emerald-400">Password changed. Use the new one next time you sign in.</p>

      <button
        type="submit"
        data-testid="change-password"
        :disabled="!canSubmit || busy"
        class="w-full rounded-lg bg-amber-500 py-2.5 text-sm font-semibold text-black hover:bg-amber-400 disabled:opacity-40 transition-colors"
      >
        {{ busy ? 'Changing…' : 'Change password' }}
      </button>
    </form>

    <button
      type="button"
      data-testid="logout"
      class="mt-6 w-full rounded-lg border border-slate-600 py-2.5 text-sm text-slate-200 hover:border-slate-400"
      @click="logOut"
    >
      Log out
    </button>
  </div>
</template>

<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import { useAuthStore } from '@/stores/authStore'
import { passwordRules, meetsPasswordRules } from '@/services/passwordRules'

const auth = useAuthStore()
const router = useRouter()

const current = ref('')
const next = ref('')
const again = ref('')
const show = ref(false)
const busy = ref(false)
const error = ref('')
const done = ref(false)

const rules = computed(() => passwordRules(next.value))
const canSubmit = computed(() => !!current.value && meetsPasswordRules(next.value) && next.value === again.value)

// Typing again clears the last result, so an old message never sticks around.
watch([current, next, again], () => {
  error.value = ''
  done.value = false
})

async function submit() {
  if (!canSubmit.value || busy.value) return
  busy.value = true
  error.value = ''
  const r = await auth.changePassword(current.value, next.value)
  busy.value = false
  if (r.success) {
    current.value = next.value = again.value = ''
    show.value = false
    // after the watch above has run for the cleared fields
    setTimeout(() => (done.value = true))
  } else {
    error.value = r.error
  }
}

async function logOut() {
  await auth.logout()
  await router.replace('/login')
}
</script>
