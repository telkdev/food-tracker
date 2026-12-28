<script setup lang="ts">
/**
 * Week → Замеры: latest value per site with the change over ~4 weeks, the waist read with the weight trend
 * (recomp: waist down while the scale stands still), a sheet to save one, and the history (delete + undo).
 * Math in shared/measurements.ts.
 */
import type { MsgKey } from '~/utils/i18n'
import { errMsg, fmtDate, parseDecimal } from '~/utils/format'
import { SITES, type Site, type SiteSummary } from '~~/shared/measurements'

type Result = {
  today: string
  sites: SiteSummary[]
  waist: { verdict: 'recomp' | 'fat_loss' | 'waist_down' | 'waist_up' | 'steady', waist_cm: number, weight_kg: number | null, days: number } | null
  waist_due: boolean
  history: { date: string, site: Site, cm: number }[]
}

const { t, n, locale } = useT()
const toast = useToast()
const d = ref<Result | null>(null)
const failed = ref(false)
const open = ref(false)
const listOpen = ref(false)

async function load() {
  try { d.value = await $fetch<Result>('/api/measurements'); failed.value = false }
  catch { failed.value = true }
}
onMounted(load)

const cm = (v: number) => n(v, 1)
const signed = (v: number) => `${v > 0 ? '+' : v < 0 ? '−' : '±'}${n(Math.abs(v), 1)}`
const weeks = (days: number) => Math.max(1, Math.round(days / 7))
const siteKey = (s: Site) => `ms_${s}` as MsgKey
const dayLabel = (iso: string) => fmtDate(locale.value, iso, { day: 'numeric', month: 'short' })
const verdictKey = computed(() => d.value?.waist ? `msV_${d.value.waist.verdict}` as MsgKey : null)

// ---------- sheet ----------
const site = ref<Site>('waist')
const text = ref('')
const val = computed(() => parseDecimal(text.value))
const ok = computed(() => Number.isFinite(val.value) && val.value >= 15 && val.value <= 250)
const lastOf = (s: Site) => d.value?.sites.find(x => x.site === s)?.last.cm
function prefill() { const v = lastOf(site.value); text.value = v ? cm(v) : '' }
watch(site, prefill)
function openSheet(s: Site = 'waist') { site.value = s; prefill(); open.value = true }
function step(k: number) {
  const base = ok.value ? val.value : (lastOf(site.value) ?? 85)
  text.value = cm(Math.min(250, Math.max(15, Math.round((base + k) * 10) / 10)))
}

const busy = ref(false)
async function save() {
  if (!ok.value || busy.value) return
  busy.value = true
  try {
    const r = await $fetch<{ cm: number, site: Site }>('/api/measurements', { method: 'POST', body: { site: site.value, cm: val.value } })
    await load()
    open.value = false
    const s = d.value?.sites.find(x => x.site === r.site)
    toast.show(s?.change_cm != null && s.days
      ? t('msSavedChange', { site: t(siteKey(r.site)), cm: cm(r.cm), d: signed(s.change_cm), w: weeks(s.days) })
      : t('msSaved', { site: t(siteKey(r.site)), cm: cm(r.cm) }))
  }
  catch (e) { toast.show(errMsg(e, t('somethingWrong'))) }
  finally { busy.value = false }
}

async function remove(h: { date: string, site: Site }) {
  try {
    const r = await $fetch<{ date: string, site: Site, cm: number }>('/api/measurements', { method: 'DELETE', query: { date: h.date, site: h.site } })
    await load()
    toast.show(t('msDeleted', { site: t(siteKey(r.site)), cm: cm(r.cm) }), {
      action: { label: t('undo'), run: async () => { await $fetch('/api/measurements', { method: 'POST', body: r }); await load() } },
    })
  }
  catch (e) { toast.show(errMsg(e, t('somethingWrong'))) }
}
</script>

<template>
  <section class="mcard card" :aria-label="t('msTitle')">
    <div class="top">
      <h2>{{ t('msTitle') }}</h2>
      <button type="button" class="chip" @click="openSheet()"><Icon name="ruler" :size="16" />{{ t('msAdd') }}</button>
    </div>

    <p v-if="failed" class="muted">{{ t('somethingWrong') }}</p>
    <p v-else-if="!d" class="muted">…</p>
    <p v-else-if="!d.sites.length" class="muted">{{ t('msEmpty') }}</p>
    <template v-else>
      <ul class="sites">
        <li v-for="s in d.sites" :key="s.site">
          <button type="button" class="row" @click="openSheet(s.site)">
            <span class="nm">{{ t(siteKey(s.site)) }}</span>
            <b class="num">{{ cm(s.last.cm) }} <small>{{ t('msCm') }}</small></b>
            <span v-if="s.change_cm != null && s.days" class="chg num" :class="{ down: s.change_cm <= -1, up: s.change_cm >= 1 }">
              {{ t('msChange', { d: signed(s.change_cm), w: weeks(s.days) }) }}
            </span>
            <span v-else class="chg muted">{{ dayLabel(s.last.date) }}</span>
          </button>
        </li>
      </ul>
      <p v-if="d.waist && verdictKey" class="verdict" :class="d.waist.verdict">
        {{ t(verdictKey, { cm: signed(d.waist.waist_cm), kg: d.waist.weight_kg != null ? signed(d.waist.weight_kg) : '—', w: weeks(d.waist.days) }) }}
      </p>
      <p v-if="d.waist_due" class="hint">{{ t('msDue') }}</p>

      <button type="button" class="more" :aria-expanded="listOpen" @click="listOpen = !listOpen">
        {{ t('msHistory', { n: d.history.length }) }} <Icon name="down" :size="16" :class="{ flip: listOpen }" />
      </button>
      <ul v-if="listOpen" class="hist">
        <li v-for="h in d.history" :key="`${h.date}-${h.site}`">
          <span>{{ dayLabel(h.date) }} · {{ t(siteKey(h.site)) }}</span><b class="num">{{ cm(h.cm) }}</b>
          <button type="button" class="icon-btn" :aria-label="`${t('delete')} ${t(siteKey(h.site))} ${dayLabel(h.date)}`" @click="remove(h)"><Icon name="trash" :size="18" /></button>
        </li>
      </ul>
    </template>

    <BottomSheet :open="open" :label="t('msTitle')" @close="open = false">
      <template #header>
        <div class="head">
          <h2>{{ t('msSheetTitle') }}</h2>
          <button type="button" class="icon-btn" :aria-label="t('close')" @click="open = false"><Icon name="close" /></button>
        </div>
      </template>
      <form class="sheet" @submit.prevent="save">
        <div class="seg sites3" role="group" :aria-label="t('msTitle')">
          <button v-for="s in SITES" :key="s" type="button" :aria-pressed="site === s" @click="site = s">{{ t(siteKey(s)) }}</button>
        </div>
        <div class="vrow">
          <button type="button" class="step" aria-label="−0,5" @click="step(-0.5)"><Icon name="minus" /></button>
          <label class="box">
            <span class="sr-only">{{ t(siteKey(site)) }}</span>
            <input v-model="text" class="val num" inputmode="decimal" enterkeyhint="done" autocomplete="off" :aria-invalid="!!text && !ok" @focus="($event.target as HTMLInputElement).select()">
            <span class="unit">{{ t('msCm') }}</span>
          </label>
          <button type="button" class="step" aria-label="+0,5" @click="step(0.5)"><Icon name="plus" /></button>
        </div>
        <p class="hint c">{{ site === 'waist' ? t('msHowWaist') : t('msHow') }}</p>
        <button type="submit" class="btn btn-primary btn-block" :disabled="!ok || busy">{{ t('save') }}</button>
      </form>
    </BottomSheet>
  </section>
</template>

<style scoped>
.mcard { padding: var(--s-4); display: grid; gap: var(--s-3); }
.top { display: flex; align-items: center; justify-content: space-between; gap: var(--s-2); }
.top h2 { font-size: var(--fs-lg); font-weight: var(--fw-bold); }
.chip { display: inline-flex; align-items: center; gap: 6px; min-height: 36px; padding: 0 var(--s-3) 0 10px; font-size: var(--fs-sm); }
.sites { list-style: none; margin: 0; padding: 0; }
.row {
  width: 100%; display: grid; grid-template-columns: 6.5em minmax(0, 1fr) auto; align-items: baseline; gap: var(--s-3);
  min-height: 40px; padding: 6px 0; border: 0; border-top: var(--hair) solid var(--line); background: none; color: var(--ink); text-align: left; font: inherit;
}
.sites li:first-child .row { border-top: 0; }
.nm { font-size: var(--fs-sm); color: var(--ink-2); }
.row b { font-size: var(--fs-lg); font-weight: var(--fw-regular); letter-spacing: -0.02em; }
.row small { font-size: var(--fs-xs); color: var(--ink-3); letter-spacing: 0; }
.chg { font-size: var(--fs-xs); color: var(--ink-2); text-align: right; }
.chg.down { color: var(--accent); }
.chg.up { color: var(--over); }
.verdict { margin: 0; padding: 10px var(--s-3); border-radius: var(--r-md); background: var(--surface-2); color: var(--ink-2); font-size: var(--fs-sm); }
.verdict.recomp, .verdict.fat_loss, .verdict.waist_down { background: var(--accent-soft); color: var(--accent-soft-ink); }
.verdict.waist_up { background: var(--over-soft); color: var(--over); }
.hint { margin: 0; font-size: var(--fs-xs); color: var(--ink-3); }
.hint.c { text-align: center; }
.more { justify-self: start; display: inline-flex; align-items: center; gap: 4px; min-height: 36px; padding: 0; border: 0; background: none; color: var(--ink-2); font-size: var(--fs-sm); }
.flip { transform: rotate(180deg); }
.hist { list-style: none; margin: 0; padding: 0; }
.hist li { display: grid; grid-template-columns: minmax(0, 1fr) auto auto; align-items: center; gap: var(--s-3); font-size: var(--fs-sm); border-top: var(--hair) solid var(--line); }
.hist li > span:first-child { color: var(--ink-2); }
.muted { color: var(--ink-3); }
.head { display: flex; align-items: center; gap: var(--s-2); padding: 6px 0 var(--s-2); }
.head h2 { flex: 1; font-size: var(--fs-xl); font-weight: var(--fw-bold); letter-spacing: -0.015em; }
.sheet { display: grid; gap: var(--s-3); padding-bottom: var(--s-4); }
.sites3 { grid-auto-flow: row; grid-template-columns: repeat(3, 1fr); border-radius: var(--r-md); }
.sites3 button { border-radius: calc(var(--r-md) - 2px); }
.vrow { display: grid; grid-template-columns: var(--tap) minmax(0, 1fr) var(--tap); gap: var(--s-3); align-items: center; }
.step { height: var(--tap); border-radius: var(--r-md); border: 1px solid var(--line-strong); background: transparent; color: var(--ink); display: grid; place-items: center; }
.box { display: flex; align-items: baseline; justify-content: center; gap: 6px; }
.val {
  width: 5ch; min-width: 0; border: 0; border-bottom: 1.5px dashed var(--line-strong); background: none; padding: 0;
  text-align: center; color: var(--ink); font: inherit; font-size: var(--fs-hero); font-weight: var(--fw-light); letter-spacing: -0.04em;
}
.val:focus { outline: none; border-bottom-color: var(--accent); }
.unit { color: var(--ink-3); font-size: var(--fs-lg); }
</style>
