<script setup lang="ts">
/**
 * Weigh-in: one big number prefilled with the last weigh-in, ±0.1 steps, save. A second save the same day replaces it.
 * The morning reminder switch lives here too (per device).
 */
import { errMsg, parseDecimal } from '~/utils/format'

const props = defineProps<{ open: boolean }>()
const emit = defineEmits<{ close: [], saved: [] }>()
const { t, n } = useT()
const toast = useToast()
const w = useWeight()
const remind = useWeighRemind()

const text = ref('')
const kg = computed(() => parseDecimal(text.value))
const ok = computed(() => Number.isFinite(kg.value) && kg.value >= 30 && kg.value <= 300)
const fmt = (v: number) => n(Math.round(v * 10) / 10, 1)

watch(() => props.open, (o) => {
  if (!o) return
  const d = w.data.value
  const base = d?.weighed_today ? d.last?.kg : (d?.last?.kg ?? d?.trend_kg)
  text.value = base ? fmt(base) : ''
}, { immediate: true })

function step(d: number) {
  const base = ok.value ? kg.value : (w.data.value?.last?.kg ?? 80)
  text.value = fmt(Math.min(300, Math.max(30, base + d)))
}

const busy = ref(false)
async function save() {
  if (!ok.value || busy.value) return
  busy.value = true
  try {
    const d = await w.save(kg.value)
    emit('saved')
    emit('close')
    toast.show(d.trend_kg != null ? t('weighSaved', { kg: fmt(kg.value), trend: fmt(d.trend_kg) }) : t('weighSavedFirst', { kg: fmt(kg.value) }))
  }
  catch (e) { toast.show(errMsg(e, t('somethingWrong'))) }
  finally { busy.value = false }
}
</script>

<template>
  <BottomSheet :open="open" :label="t('weighTitle')" @close="emit('close')">
    <template #header>
      <div class="head">
        <h2>{{ w.data.value?.weighed_today ? t('weighTitleFix') : t('weighTitle') }}</h2>
        <button type="button" class="icon-btn" :aria-label="t('close')" @click="emit('close')"><Icon name="close" /></button>
      </div>
    </template>
    <form class="sheet" @submit.prevent="save">
      <div class="row">
        <button type="button" class="step" aria-label="−0,1" @click="step(-0.1)"><Icon name="minus" /></button>
        <label class="box">
          <span class="sr-only">{{ t('weighTitle') }}</span>
          <input v-model="text" class="val num" inputmode="decimal" enterkeyhint="done" autocomplete="off" :aria-invalid="!!text && !ok" @focus="($event.target as HTMLInputElement).select()">
          <span class="unit">{{ t('weightPh') }}</span>
        </label>
        <button type="button" class="step" aria-label="+0,1" @click="step(0.1)"><Icon name="plus" /></button>
      </div>
      <p class="hint">{{ w.data.value?.last ? t('weighHintLast') : t('weighHint') }}</p>
      <button type="submit" class="btn btn-primary btn-block" :disabled="!ok || busy">{{ t('save') }}</button>
      <div class="line">
        <span id="weigh-remind-label" class="ll">{{ t('weighRemind') }}</span>
        <button type="button" role="switch" class="switch" :aria-checked="remind === 'on'" aria-labelledby="weigh-remind-label" @click="remind = remind === 'on' ? 'off' : 'on'"><span /></button>
      </div>
    </form>
  </BottomSheet>
</template>

<style scoped>
.head { display: flex; align-items: center; gap: var(--s-2); padding: 6px 0 var(--s-2); }
.head h2 { flex: 1; font-size: var(--fs-xl); font-weight: var(--fw-bold); letter-spacing: -0.015em; }
.sheet { display: grid; gap: var(--s-3); padding-bottom: var(--s-4); }
.row { display: grid; grid-template-columns: var(--tap) minmax(0, 1fr) var(--tap); gap: var(--s-3); align-items: center; }
.step { height: var(--tap); border-radius: var(--r-md); border: 1px solid var(--line-strong); background: transparent; color: var(--ink); display: grid; place-items: center; }
.box { display: flex; align-items: baseline; justify-content: center; gap: 6px; }
.val {
  width: 5ch; min-width: 0; border: 0; border-bottom: 1.5px dashed var(--line-strong); background: none; padding: 0;
  text-align: center; color: var(--ink); font: inherit; font-size: var(--fs-hero); font-weight: var(--fw-light); letter-spacing: -0.04em;
}
.val:focus { outline: none; border-bottom-color: var(--accent); }
.unit { color: var(--ink-3); font-size: var(--fs-lg); }
.hint { margin: 0; text-align: center; font-size: var(--fs-xs); color: var(--ink-3); }
.line { display: flex; align-items: center; justify-content: space-between; gap: var(--s-3); padding-top: var(--s-2); border-top: var(--hair) solid var(--line); }
.ll { font-size: var(--fs-sm); color: var(--ink-2); }
.switch { flex: none; position: relative; width: 48px; height: 28px; border-radius: var(--r-pill); border: 0; padding: 0; background: var(--surface-3); transition: background var(--dur-fast); }
.switch span { position: absolute; top: 3px; left: 3px; width: 22px; height: 22px; border-radius: 50%; background: var(--surface); box-shadow: 0 1px 3px rgba(0, 0, 0, .25); transition: transform var(--dur-fast) var(--ease); }
.switch[aria-checked='true'] { background: var(--accent); }
.switch[aria-checked='true'] span { transform: translateX(20px); }
</style>
