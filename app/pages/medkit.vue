<script setup lang="ts">
/**
 * Medicine drawer map («Аптечка»): the drawer drawn as columns of compartments, what lies in each,
 * search ("где нурофен?"), expiry badges. One map shared by Vasyl and Nadia (shared/medkit.ts MEDKIT_USERS);
 * /api/medkit answers 404 to everyone else.
 */
import { errMsg, fmtDate } from '~/utils/format'
import type { MsgKey } from '~/utils/i18n'
import { expiryState, hasMedkit, parseExpiry, searchItems, MEDKIT_COLS } from '~~/shared/medkit'

definePageMeta({
  middleware: () => {
    if (!hasMedkit((useUserSession().user.value as { id?: string } | null)?.id)) return navigateTo('/')
  },
})

interface Item { id: string, spot_id: string, name: string, purpose: string | null, expires_on: string | null, note: string | null }
interface Spot { id: string, col: number, pos: number, name: string, note: string | null, items: Item[] }
interface Medkit { today: string, spots: Spot[], expired: number, soon: number }

const { t, locale } = useT()
const toast = useToast()
const requestFetch = useRequestFetch()
const { data, error, refresh } = await useAsyncData('medkit', () => requestFetch<Medkit>('/api/medkit'))

const COL_KEYS: MsgKey[] = ['medkitColLeft', 'medkitColMid', 'medkitColRight']
const cols = computed(() => Array.from({ length: MEDKIT_COLS }, (_, k) => (data.value?.spots ?? []).filter(s => s.col === k + 1)))
const allItems = computed(() => (data.value?.spots ?? []).flatMap(s => s.items))
const spotById = computed(() => new Map((data.value?.spots ?? []).map(s => [s.id, s])))
const today = computed(() => data.value?.today ?? '')
const exp = (i: Item) => today.value ? expiryState(i.expires_on, today.value) : null
const spotExp = (s: Spot) => s.items.some(i => exp(i) === 'expired') ? 'expired' : s.items.some(i => exp(i) === 'soon') ? 'soon' : null
const fmtExp = (iso: string) => fmtDate(locale.value, iso, { month: 'short', year: 'numeric' })

// ---------- search ----------
const q = ref('')
const hits = computed(() => q.value.trim().length >= 2 ? searchItems(q.value, allItems.value, data.value?.spots ?? []) : [])
const lit = computed(() => {
  if (q.value.trim().length < 2) return null
  const ids = new Set(hits.value.map(h => h.spot.id))
  // a compartment named like the query lights up too, even when empty
  for (const s of data.value?.spots ?? []) {
    if (searchItems(q.value, [{ id: '', spot_id: s.id, name: '', purpose: null, expires_on: null }], [s]).length) ids.add(s.id)
  }
  return ids
})
const placeText = (s: Spot) => {
  const inCol = cols.value[s.col - 1] ?? []
  return `${t(COL_KEYS[s.col - 1]!)} · ${inCol.findIndex(x => x.id === s.id) + 1}/${inCol.length}`
}

// ---------- compartment sheet ----------
const editMap = ref(false)
const openSpotId = ref<string | null>(null)
const openSpot = computed(() => openSpotId.value ? spotById.value.get(openSpotId.value) ?? null : null)
function tapSpot(s: Spot) {
  if (editMap.value) return openSpotEdit(s)
  openSpotId.value = s.id
}

// ---------- item add / edit ----------
const itemSheet = ref(false)
const editing = ref<Item | null>(null)
const form = reactive({ name: '', spot_id: '', purpose: '', expires: '', note: '' })
const saving = ref(false)
const isoToInput = (iso: string | null) => {
  if (!iso) return ''
  const [y, m, d] = iso.split('-')
  // month-only dates are stored as the month's last day; show them back as MM.YYYY
  const last = new Date(Date.UTC(+y!, +m!, 0)).getUTCDate()
  return +d! === last ? `${m}.${y}` : `${d}.${m}.${y}`
}
function openNew(spotId?: string) {
  editing.value = null
  Object.assign(form, { name: '', spot_id: spotId ?? openSpotId.value ?? data.value?.spots[0]?.id ?? '', purpose: '', expires: '', note: '' })
  itemSheet.value = true
}
function openItem(i: Item) {
  editing.value = i
  Object.assign(form, { name: i.name, spot_id: i.spot_id, purpose: i.purpose ?? '', expires: isoToInput(i.expires_on), note: i.note ?? '' })
  itemSheet.value = true
}
const expOk = computed(() => !form.expires.trim() || parseExpiry(form.expires) != null)
const formOk = computed(() => form.name.trim().length > 0 && form.name.trim().length <= 80 && !!form.spot_id && expOk.value)
async function saveItem() {
  if (!formOk.value || saving.value) return
  saving.value = true
  const body = { name: form.name.trim(), spot_id: form.spot_id, purpose: form.purpose.trim() || null, expires_on: form.expires.trim() || null, note: form.note.trim() || null }
  try {
    if (editing.value) await $fetch(`/api/medkit/items/${editing.value.id}`, { method: 'PATCH', body })
    else await $fetch('/api/medkit/items', { method: 'POST', body })
    itemSheet.value = false
    toast.show(t('medkitSaved'))
    await refresh()
  }
  catch (e) { toast.show(errMsg(e, t('somethingWrong'))) }
  finally { saving.value = false }
}
async function removeItem() {
  const i = editing.value
  if (!i || !confirm(t('medkitRemoveConfirm', { name: i.name }))) return
  try {
    await $fetch(`/api/medkit/items/${i.id}`, { method: 'DELETE' })
    itemSheet.value = false
    toast.show(t('medkitRemoved'))
    await refresh()
  }
  catch (e) { toast.show(errMsg(e, t('somethingWrong'))) }
}

// ---------- compartment edit (Edit map mode) ----------
const spotSheet = ref(false)
const spotEditing = ref<Spot | null>(null)
const sform = reactive({ name: '', col: 1, pos: 1 })
function openSpotEdit(s: Spot) {
  spotEditing.value = s
  Object.assign(sform, { name: s.name, col: s.col, pos: (cols.value[s.col - 1] ?? []).findIndex(x => x.id === s.id) + 1 })
  spotSheet.value = true
}
function openSpotNew(col: number) {
  spotEditing.value = null
  Object.assign(sform, { name: '', col, pos: (cols.value[col - 1]?.length ?? 0) + 1 })
  spotSheet.value = true
}
const maxPos = computed(() => (cols.value[sform.col - 1]?.filter(s => s.id !== spotEditing.value?.id).length ?? 0) + 1)
watch(() => sform.col, () => { if (sform.pos > maxPos.value) sform.pos = maxPos.value })
async function saveSpot() {
  if (!sform.name.trim() || saving.value) return
  saving.value = true
  const body = { name: sform.name.trim(), col: sform.col, pos: sform.pos }
  try {
    if (spotEditing.value) await $fetch(`/api/medkit/spots/${spotEditing.value.id}`, { method: 'PATCH', body })
    else await $fetch('/api/medkit/spots', { method: 'POST', body })
    spotSheet.value = false
    await refresh()
  }
  catch (e) { toast.show(errMsg(e, t('somethingWrong'))) }
  finally { saving.value = false }
}
async function removeSpot() {
  const s = spotEditing.value
  if (!s) return
  if (s.items.length) return toast.show(t('medkitSpotNotEmpty'))
  if (!confirm(t('medkitSpotRemoveConfirm', { name: s.name }))) return
  try {
    await $fetch(`/api/medkit/spots/${s.id}`, { method: 'DELETE' })
    spotSheet.value = false
    await refresh()
  }
  catch (e) { toast.show(errMsg(e, t('somethingWrong'))) }
}

useHead({ title: () => `${t('tabMedkit')} · ${t('appName')}` })
</script>

<template>
  <div class="medkit">
    <header class="top">
      <div>
        <h1>{{ t('tabMedkit') }}</h1>
        <p class="sub">{{ t('medkitTitle') }}</p>
      </div>
      <button type="button" class="add-btn" @click="openNew()"><Icon name="plus" :size="18" /><span>{{ t('medkitAddItem') }}</span></button>
    </header>

    <div v-if="error" class="card pad">
      <p>{{ t('loadFailed', { msg: error.statusMessage || error.message }) }}</p>
      <button class="btn" @click="refresh()">{{ t('retry') }}</button>
    </div>

    <template v-else-if="data">
      <label class="search">
        <Icon name="search" :size="18" />
        <input v-model="q" type="search" class="sinput" :placeholder="t('medkitSearchPh')" :aria-label="t('medkitSearchPh')" enterkeyhint="search">
        <button v-if="q" type="button" class="clear" :aria-label="t('close')" @click="q = ''"><Icon name="close" :size="16" /></button>
      </label>

      <p v-if="data.expired || data.soon" class="banner" :class="{ bad: data.expired }">
        <Icon name="info" :size="16" />{{ [data.expired ? t('medkitExpiredN', { n: data.expired }) : '', data.soon ? t('medkitSoonN', { n: data.soon }) : ''].filter(Boolean).join(' · ') }}
      </p>

      <!-- search results -->
      <section v-if="q.trim().length >= 2" class="card res" aria-live="polite">
        <p v-if="!hits.length && !lit?.size" class="muted">{{ t('medkitNoMatch') }}</p>
        <template v-else>
          <p class="res-h">{{ t('medkitFound', { n: hits.length }) }}</p>
          <ul class="rows">
            <li v-for="h in hits" :key="h.item.id">
              <button type="button" class="row" @click="openItem(h.item)">
                <span class="nm">{{ h.item.name }}<span v-if="exp(h.item)" class="dot" :class="exp(h.item)!" /></span>
                <span class="where"><b>{{ h.spot.name }}</b> · {{ placeText(h.spot) }}</span>
              </button>
            </li>
          </ul>
        </template>
      </section>

      <!-- the drawer -->
      <section class="drawer card" :class="{ editing: editMap }" :aria-label="t('medkitTitle')">
        <div v-for="(col, k) in cols" :key="k" class="col">
          <span class="col-h">{{ t(COL_KEYS[k]!) }}</span>
          <button
            v-for="s in col" :key="s.id" type="button" class="spot"
            :class="{ lit: lit?.has(s.id), dim: lit && !lit.has(s.id), [spotExp(s) ?? '']: !!spotExp(s) }"
            :style="{ flexGrow: Math.max(1, Math.min(3, s.items.length)) }"
            @click="tapSpot(s)"
          >
            <span class="sn">{{ s.name }}</span>
            <span v-if="s.items.length" class="si">{{ s.items.map(i => i.name).join(', ') }}</span>
            <span v-else class="si empty">{{ t('medkitEmptySpot') }}</span>
            <span v-if="s.items.length" class="cnt num">{{ s.items.length }}</span>
          </button>
          <button v-if="editMap" type="button" class="spot add" :aria-label="`${t('medkitAddSpot')}: ${t(COL_KEYS[k]!)}`" @click="openSpotNew(k + 1)">
            <Icon name="plus" :size="16" />
          </button>
        </div>
      </section>
      <div class="tools">
        <button type="button" class="link" @click="editMap = !editMap">{{ editMap ? t('medkitDone') : t('medkitEditMap') }}</button>
      </div>

      <p class="muted foot">{{ t('medkitChatHint') }}</p>
    </template>

    <!-- what lies in a compartment -->
    <BottomSheet :open="!!openSpot && !itemSheet" :label="openSpot?.name ?? ''" @close="openSpotId = null">
      <template #header>
        <div class="head">
          <div class="hh">
            <h2>{{ openSpot?.name }}</h2>
            <span v-if="openSpot" class="muted hs">{{ placeText(openSpot) }}</span>
          </div>
          <button type="button" class="icon-btn" :aria-label="t('close')" @click="openSpotId = null"><Icon name="close" /></button>
        </div>
      </template>
      <div v-if="openSpot" class="spot-body">
        <p v-if="!openSpot.items.length" class="muted">{{ t('medkitEmptySpot') }}</p>
        <ul v-else class="rows">
          <li v-for="i in openSpot.items" :key="i.id">
            <button type="button" class="row" @click="openItem(i)">
              <span class="nm">{{ i.name }}</span>
              <span class="meta">
                <span v-if="i.purpose" class="tag">{{ i.purpose }}</span>
                <span v-if="i.expires_on" class="tag" :class="exp(i) ?? ''">{{ exp(i) === 'expired' ? t('medkitExpired') : exp(i) === 'soon' ? t('medkitSoon') : t('medkitExpires') }} · {{ fmtExp(i.expires_on) }}</span>
                <span v-if="i.note" class="tag note">{{ i.note }}</span>
              </span>
            </button>
          </li>
        </ul>
        <button type="button" class="btn btn-primary btn-block" @click="openNew(openSpot.id)"><Icon name="plus" :size="18" />{{ t('medkitAddItem') }}</button>
      </div>
    </BottomSheet>

    <!-- add / edit an item -->
    <BottomSheet :open="itemSheet" :label="editing ? editing.name : t('medkitNewItem')" @close="itemSheet = false">
      <template #header>
        <div class="head">
          <h2>{{ editing ? editing.name : t('medkitNewItem') }}</h2>
          <button type="button" class="icon-btn" :aria-label="t('close')" @click="itemSheet = false"><Icon name="close" /></button>
        </div>
      </template>
      <form class="form" @submit.prevent="saveItem">
        <label class="field">
          <span>{{ t('medkitName') }}</span>
          <input v-model="form.name" class="input" maxlength="80" :placeholder="t('medkitNamePh')">
        </label>
        <label class="field">
          <span>{{ t('medkitSpot') }}</span>
          <select v-model="form.spot_id" class="input">
            <option v-for="s in data?.spots ?? []" :key="s.id" :value="s.id">{{ s.name }} ({{ placeText(s) }})</option>
          </select>
        </label>
        <label class="field">
          <span>{{ t('medkitPurpose') }}</span>
          <input v-model="form.purpose" class="input" maxlength="120" :placeholder="t('medkitPurposePh')">
        </label>
        <label class="field">
          <span>{{ t('medkitExpires') }}</span>
          <input v-model="form.expires" class="input num" inputmode="decimal" maxlength="20" :placeholder="t('medkitExpiresPh')" :aria-invalid="!expOk">
          <small v-if="!expOk" class="err">{{ t('medkitBadExpiry') }}</small>
        </label>
        <label class="field">
          <span>{{ t('medkitNote') }}</span>
          <input v-model="form.note" class="input" maxlength="300" :placeholder="t('medkitNotePh')">
        </label>
        <button type="submit" class="btn btn-primary btn-lg btn-block" :disabled="!formOk || saving">{{ t('save') }}</button>
        <button v-if="editing" type="button" class="btn btn-danger btn-block" @click="removeItem"><Icon name="trash" :size="18" />{{ t('medkitRemove') }}</button>
      </form>
    </BottomSheet>

    <!-- add / edit a compartment -->
    <BottomSheet :open="spotSheet" :label="t('medkitEditSpot')" @close="spotSheet = false">
      <template #header>
        <div class="head">
          <h2>{{ spotEditing ? t('medkitEditSpot') : t('medkitAddSpot') }}</h2>
          <button type="button" class="icon-btn" :aria-label="t('close')" @click="spotSheet = false"><Icon name="close" /></button>
        </div>
      </template>
      <form class="form" @submit.prevent="saveSpot">
        <label class="field">
          <span>{{ t('medkitSpotName') }}</span>
          <input v-model="sform.name" class="input" maxlength="60">
        </label>
        <div class="field">
          <span>{{ t('medkitColumn') }}</span>
          <div class="seg" role="group" :aria-label="t('medkitColumn')">
            <button v-for="(k, ix) in COL_KEYS" :key="k" type="button" :aria-pressed="sform.col === ix + 1" @click="sform.col = ix + 1">{{ t(k) }}</button>
          </div>
        </div>
        <div class="field">
          <span>{{ t('medkitPlace') }}</span>
          <div class="chips">
            <button v-for="p in maxPos" :key="p" type="button" class="chip" :aria-pressed="sform.pos === p" @click="sform.pos = p">{{ p }}</button>
          </div>
        </div>
        <button type="submit" class="btn btn-primary btn-lg btn-block" :disabled="!sform.name.trim() || saving">{{ t('save') }}</button>
        <button v-if="spotEditing" type="button" class="btn btn-danger btn-block" @click="removeSpot"><Icon name="trash" :size="18" />{{ t('medkitSpotRemove') }}</button>
      </form>
    </BottomSheet>
  </div>
</template>

<style scoped>
.medkit { display: grid; gap: var(--s-4); }
.top { padding-top: var(--s-2); min-height: 56px; display: flex; align-items: center; justify-content: space-between; gap: var(--s-3); }
.top h1 { font-size: var(--fs-2xl); font-weight: var(--fw-black); letter-spacing: -0.025em; }
.sub { font-size: var(--fs-xs); color: var(--ink-2); }
.add-btn {
  display: inline-flex; align-items: center; gap: 6px; min-height: 36px; padding: 0 12px 0 10px; border: 0; border-radius: var(--r-pill);
  background: var(--accent-soft); color: var(--accent-soft-ink); font: inherit; font-size: var(--fs-sm); font-weight: var(--fw-medium); white-space: nowrap; cursor: pointer;
}
.pad { padding: var(--s-4); display: grid; gap: var(--s-3); justify-items: start; }
h2 { font-size: var(--fs-lg); font-weight: var(--fw-bold); letter-spacing: -0.01em; }

.search {
  display: flex; align-items: center; gap: var(--s-2); min-height: 44px; padding: 0 var(--s-2) 0 var(--s-3);
  border-radius: var(--r-pill); background: var(--surface); border: 1px solid var(--line); color: var(--ink-3);
}
.sinput { flex: 1; min-width: 0; border: 0; background: none; font: inherit; font-size: var(--fs-md); color: var(--ink); outline: none; }
.sinput::-webkit-search-cancel-button { display: none; }
.clear { display: grid; place-items: center; width: 32px; height: 32px; border: 0; border-radius: 50%; background: none; color: var(--ink-3); cursor: pointer; }

.banner { display: flex; align-items: center; gap: var(--s-2); padding: var(--s-2) var(--s-3); border-radius: var(--r-md); background: var(--estimate-soft); color: var(--estimate); font-size: var(--fs-xs); }
.banner.bad { background: color-mix(in srgb, var(--danger, #c0392b) 12%, transparent); color: var(--danger, #c0392b); }

.res { padding: var(--s-3) var(--s-4); display: grid; gap: var(--s-1); }
.res-h { font-size: var(--fs-xs); color: var(--ink-2); }

/* the drawer: columns side by side, compartments stacked */
.drawer {
  display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 6px; padding: var(--s-2);
  background: color-mix(in srgb, var(--ink) 4%, var(--surface));
}
.col { display: flex; flex-direction: column; gap: 6px; min-width: 0; }
.col-h { font-size: var(--fs-2xs); color: var(--ink-3); text-align: center; text-transform: uppercase; letter-spacing: .06em; padding-top: 2px; }
.spot {
  position: relative; flex: 1 1 auto; min-height: 88px; display: flex; flex-direction: column; gap: 4px; align-items: stretch;
  padding: var(--s-2); border: 1px solid var(--line); border-radius: var(--r-md); background: var(--surface);
  text-align: left; font: inherit; color: inherit; cursor: pointer; overflow: hidden;
  transition: opacity var(--dur-fast), border-color var(--dur-fast), background var(--dur-fast);
}
.sn { font-size: var(--fs-sm); font-weight: var(--fw-bold); line-height: 1.2; padding-right: 18px; overflow-wrap: break-word; hyphens: auto; }
.si { font-size: var(--fs-2xs); color: var(--ink-2); line-height: 1.3; display: -webkit-box; -webkit-line-clamp: 3; -webkit-box-orient: vertical; overflow: hidden; }
.si.empty { color: var(--ink-3); font-style: italic; }
.cnt { position: absolute; top: 6px; right: 6px; min-width: 18px; height: 18px; padding: 0 4px; border-radius: 9px; background: var(--surface-2); color: var(--ink-2); font-size: 11px; line-height: 18px; text-align: center; }
.spot.soon { border-color: var(--estimate); }
.spot.expired { border-color: var(--danger, #c0392b); }
.spot.lit { border: 2px solid var(--accent); background: var(--accent-soft); }
.spot.dim { opacity: .35; }
.spot.add { flex: none; min-height: 36px; align-items: center; justify-content: center; border-style: dashed; color: var(--ink-3); background: none; }
.drawer.editing .spot:not(.add) { border-style: dashed; }
.tools { display: flex; justify-content: flex-end; margin-top: calc(-1 * var(--s-2)); }
.link { border: 0; background: none; color: var(--accent); font: inherit; font-size: var(--fs-sm); padding: var(--s-1) var(--s-2); cursor: pointer; }

.rows { list-style: none; margin: 0; padding: 0; }
.row { width: 100%; display: grid; gap: 4px; padding: var(--s-3) 0; border: 0; border-top: 1px solid var(--line); background: none; text-align: left; font: inherit; color: inherit; cursor: pointer; }
.rows li:first-child .row { border-top: 0; }
.nm { font-size: var(--fs-md); font-weight: var(--fw-book); display: inline-flex; align-items: center; gap: 6px; }
.where { font-size: var(--fs-xs); color: var(--ink-2); }
.where b { color: var(--accent-soft-ink); font-weight: var(--fw-medium); }
.dot { width: 8px; height: 8px; border-radius: 50%; background: var(--estimate); }
.dot.expired { background: var(--danger, #c0392b); }
.meta { display: flex; flex-wrap: wrap; gap: 6px; }
.tag { display: inline-flex; align-items: center; padding: 2px 8px; border-radius: var(--r-pill); background: var(--surface-2); color: var(--ink-2); font-size: var(--fs-2xs); }
.tag.soon { background: var(--estimate-soft); color: var(--estimate); }
.tag.expired { background: color-mix(in srgb, var(--danger, #c0392b) 12%, transparent); color: var(--danger, #c0392b); }
.tag.note { font-style: italic; }
.foot { font-size: var(--fs-xs); text-align: center; padding: 0 var(--s-4); }

.head { display: flex; align-items: center; gap: var(--s-2); padding: 6px 0 var(--s-2); }
.head h2 { flex: 1; font-size: var(--fs-xl); min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.hh { flex: 1; min-width: 0; display: grid; }
.hh h2 { flex: none; }
.hs { font-size: var(--fs-xs); }
.spot-body { display: grid; gap: var(--s-3); padding-bottom: var(--s-4); }
.spot-body .btn { display: inline-flex; align-items: center; justify-content: center; gap: 6px; }
.form { display: grid; gap: var(--s-4); padding-bottom: var(--s-4); }
.err { color: var(--danger, #c0392b); font-size: var(--fs-2xs); }
.chips { display: flex; flex-wrap: wrap; gap: 6px; }
.chips .chip { min-width: 44px; min-height: 36px; padding: 0 var(--s-3); font-size: var(--fs-sm); }
.btn-danger { display: inline-flex; align-items: center; justify-content: center; gap: 6px; }
</style>
