<script setup lang="ts">
import { errMsg } from '~/utils/format'
import { intlTag } from '~/utils/i18n'

// Settings → Google Health: one-way export of food and water to the user's Google Health account
// (then Health Connect → Samsung Health on the phone). Server side: server/utils/googleHealth.ts.
interface Status {
  enabled: boolean
  connected: boolean
  connected_at: string | null
  last_sync_at: string | null
  last_error: string | null
  last_error_at: string | null
  synced_points: number
}

const { t, locale } = useT()
const toast = useToast()
const route = useRoute()
const st = ref<Status | null>(null)
const busy = ref(false)

async function load() {
  try { st.value = await $fetch<Status>('/api/google') }
  catch (e) { toast.show(errMsg(e, t('somethingWrong'))) }
}

onMounted(async () => {
  const r = route.query.google
  if (typeof r === 'string') {
    toast.show(r === 'ok' ? t('googleConnected') : r === 'denied' ? t('googleDenied') : r === 'noscope' ? t('googleNoScope') : t('somethingWrong'))
    // the first week is sent in the background right after connecting
    if (r === 'ok') setTimeout(load, 4000)
  }
  await load()
})

const when = (d: string | null) => d ? new Date(d).toLocaleString(intlTag[locale.value], { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '—'
// an error older than the last good sync is history
const showError = computed(() => !!st.value?.last_error && (!st.value.last_sync_at || (st.value.last_error_at ?? '') > st.value.last_sync_at))

async function syncNow() {
  if (busy.value) return
  busy.value = true
  try {
    const r = await $fetch<{ created: number, deleted: number }>('/api/google/sync', { method: 'POST' })
    toast.show(t('googleSynced', { created: r.created, deleted: r.deleted }))
  }
  catch (e) { toast.show(errMsg(e, t('somethingWrong'))) }
  finally { busy.value = false; await load() }
}

async function disconnect() {
  if (!confirm(t('googleDisconnectConfirm'))) return
  busy.value = true
  try { await $fetch('/api/google', { method: 'DELETE' }); toast.show(t('googleDisconnected')) }
  catch (e) { toast.show(errMsg(e, t('somethingWrong'))) }
  finally { busy.value = false; await load() }
}
</script>

<template>
  <section v-if="st && (st.enabled || st.connected)" id="google" class="card group">
    <h2 class="section-title">{{ t('googleTitle') }}</h2>
    <p class="hint">{{ t('googleHint') }}</p>
    <template v-if="st.connected">
      <p class="hint">
        {{ t('googleStatusOn') }} · {{ t('googleLastSync') }}: {{ when(st.last_sync_at) }} · {{ t('googlePoints', { n: st.synced_points }) }}
      </p>
      <p v-if="showError" class="err">{{ t('googleError') }}: {{ st.last_error }}</p>
      <div class="acts">
        <button type="button" class="btn btn-primary" :disabled="busy" @click="syncNow">{{ t('googleSyncNow') }}</button>
        <a v-if="showError" class="btn" href="/api/google/connect">{{ t('googleReconnect') }}</a>
        <button type="button" class="btn" :disabled="busy" @click="disconnect">{{ t('googleDisconnect') }}</button>
      </div>
    </template>
    <a v-else class="btn btn-primary btn-block" href="/api/google/connect">{{ t('googleConnect') }}</a>
  </section>
</template>

<style scoped>
.acts { display: flex; flex-wrap: wrap; gap: var(--s-2); }
</style>
