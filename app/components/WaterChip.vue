<script setup lang="ts">
/**
 * Water on Today, one pill in the chips row: "+" adds a glass (250 ml) in one tap,
 * the amount opens a sheet with other volumes and the day's log (delete a mistaken tap).
 */
import type { Water } from '~/utils/types'
import { errMsg } from '~/utils/format'
import { intlTag } from '~/utils/i18n'

const props = defineProps<{ water: Water, date: string }>()
const emit = defineEmits<{ change: [w: Water] }>()
const { t, n, locale } = useT()
const toast = useToast()

const GLASS = 250
const MORE = [100, 150, 200, 330, 750, 1000]

const liters = (ml: number) => n(ml / 1000, ml % 100 ? 2 : 1)
const done = computed(() => props.water.ml >= props.water.goal_ml)

const busy = ref(false)
async function add(ml: number) {
  if (busy.value) return
  busy.value = true
  // optimistic: the bar moves on tap, the server answer replaces it
  const before = props.water
  emit('change', { ...before, ml: before.ml + ml })
  try {
    const r = await $fetch<{ created: { id: string }, water: Water }>('/api/water', { method: 'POST', body: { ml, date: props.date } })
    emit('change', r.water)
    toast.show(t('waterAdded', { ml: n(ml) }), { action: { label: t('undo'), run: () => remove(r.created.id, true) } })
  }
  catch (e) {
    emit('change', before)
    toast.show(errMsg(e, t('somethingWrong')))
  }
  finally { busy.value = false }
}
async function remove(id: string, quiet = false) {
  try {
    const r = await $fetch<{ water: Water }>(`/api/water/${id}`, { method: 'DELETE' })
    emit('change', r.water)
    if (!quiet) toast.show(t('waterRemoved'))
  }
  catch (e) { toast.show(errMsg(e, t('somethingWrong'))) }
}

// ---------- sheet ----------
const open = ref(false)
const custom = ref('')
const customMl = computed(() => Math.round(Number(custom.value.replace(',', '.'))))
const customOk = computed(() => Number.isInteger(customMl.value) && customMl.value >= 1 && customMl.value <= 3000)
async function addCustom(ml: number) {
  await add(ml)
  custom.value = ''
}
const time = (iso: string) => new Date(iso).toLocaleTimeString(intlTag[locale.value], { hour: '2-digit', minute: '2-digit' })
</script>

<template>
  <div class="wchip" :class="{ done }" :aria-label="t('water')" role="group">
    <button type="button" class="wopen" :aria-label="`${t('water')}: ${liters(water.ml)} / ${liters(water.goal_ml)} ${t('liter')}. ${t('waterMore')}`" @click="open = true">
      <Icon name="drop" :size="18" class="ic" />
      <span class="amt num"><b>{{ liters(water.ml) }}</b><span class="of"> / {{ liters(water.goal_ml) }} {{ t('liter') }}</span></span>
      <span class="wbar" aria-hidden="true"><i :style="{ transform: `scaleX(${Math.min(1, water.ml / water.goal_ml)})` }" /></span>
    </button>
    <button type="button" class="wplus" :disabled="busy" :aria-label="`+${n(GLASS)} ${t('ml')}`" @click="add(GLASS)"><Icon name="plus" :size="18" /></button>
  </div>

  <BottomSheet :open="open" :label="t('water')" @close="open = false">
    <template #header>
      <div class="head">
        <h2>{{ t('water') }} <span class="num muted">{{ liters(water.ml) }} / {{ liters(water.goal_ml) }} {{ t('liter') }}</span></h2>
        <button type="button" class="icon-btn" :aria-label="t('close')" @click="open = false"><Icon name="close" /></button>
      </div>
    </template>
    <div class="sheet">
      <div class="chips">
        <button v-for="q in [250, 500, ...MORE].sort((a, b) => a - b)" :key="q" type="button" class="chip num" :disabled="busy" @click="add(q)">+{{ n(q) }}</button>
      </div>
      <form class="custom" @submit.prevent="customOk && addCustom(customMl)">
        <input v-model="custom" class="input num" inputmode="numeric" :placeholder="t('waterCustom')" :aria-label="t('waterCustom')">
        <span class="u">{{ t('ml') }}</span>
        <button type="submit" class="btn btn-primary" :disabled="!customOk || busy">{{ t('add') }}</button>
      </form>
      <ul v-if="water.logs.length" class="logs">
        <li v-for="l in [...water.logs].reverse()" :key="l.id">
          <span class="num">{{ time(l.logged_at) }}</span>
          <b class="num">{{ n(l.ml) }} {{ t('ml') }}</b>
          <button type="button" class="icon-btn" :aria-label="t('delete')" @click="remove(l.id)"><Icon name="trash" :size="18" /></button>
        </li>
      </ul>
      <p class="hint">
        {{ water.goal_manual ? t('waterGoalManual') : t('waterGoalAutoHint') }}
        <NuxtLink to="/settings">{{ t('waterChangeGoal') }}</NuxtLink>
      </p>
    </div>
  </BottomSheet>
</template>

<style scoped>
.ic { color: var(--water); }
.of { color: var(--ink-3); }

.head { display: flex; align-items: center; gap: var(--s-2); padding: 6px 0 var(--s-2); }
.head h2 { flex: 1; font-size: var(--fs-xl); font-weight: var(--fw-bold); letter-spacing: -0.015em; }
.head h2 span { font-size: var(--fs-sm); font-weight: var(--fw-regular); }
.sheet { display: grid; gap: var(--s-4); padding-bottom: var(--s-4); }
.custom { display: flex; align-items: center; gap: var(--s-2); }
.custom .input { flex: 1; min-width: 0; }
.u { color: var(--ink-3); font-size: var(--fs-sm); }
.logs { list-style: none; margin: 0; padding: 0; border-top: 1px solid var(--line); }
.logs li { display: flex; align-items: center; gap: var(--s-3); min-height: 48px; border-bottom: 1px solid var(--line); }
.logs li span { color: var(--ink-3); font-size: var(--fs-sm); width: 3.5em; }
.logs li b { flex: 1; font-weight: var(--fw-book); }
.hint { font-size: var(--fs-xs); color: var(--ink-2); }
.hint a { color: var(--accent); }
.wchip {
  display: flex; align-items: center; min-width: 0; height: 48px; padding: 0 4px 0 0;
  border: 1px solid var(--line); border-radius: var(--r-pill); background: var(--surface);
}
.wopen {
  flex: 1; min-width: 0; height: 100%; display: grid; grid-template-columns: auto minmax(0, 1fr); grid-template-rows: 1fr auto; column-gap: 6px;
  align-items: center; padding: 6px 4px 8px var(--s-4); border: 0; background: none; color: inherit; font: inherit; text-align: left; border-radius: var(--r-pill) 0 0 var(--r-pill);
  -webkit-tap-highlight-color: transparent;
}
.wopen .ic { grid-row: 1 / 3; }
.amt { margin: 0; font-size: var(--fs-sm); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.wopen .amt b { font-size: var(--fs-md); }
.wchip.done .amt b { color: var(--water); }
.wbar { height: 3px; border-radius: 2px; background: var(--track); overflow: hidden; margin-right: var(--s-2); }
.wbar i { display: block; height: 100%; background: var(--water); transform-origin: left; transition: transform var(--dur-slow) var(--ease); }
.wplus {
  flex: none; width: 38px; height: 38px; display: grid; place-items: center; border-radius: 50%;
  border: 1px solid color-mix(in srgb, var(--water) 45%, transparent); background: none; color: var(--water-ink);
}
.wplus:active:not(:disabled) { background: var(--water-soft); }
</style>
