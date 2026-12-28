<script setup lang="ts">
import type { Entry, Meal, PlannedItem, Totals } from '~/utils/types'
const props = defineProps<{ meal: Meal, data: { totals: Totals, entries: Entry[] }, planned?: PlannedItem[] }>()
defineEmits<{ add: [Meal], open: [Entry, Meal], save: [Meal], eatPlanned: [PlannedItem], dropPlanned: [PlannedItem] }>()
const { t, n } = useT()
const hasEstimate = computed(() => props.data.entries.some(e => e.source === 'estimate'))
</script>

<template>
  <section class="meal card" :aria-labelledby="`meal-${meal}`">
    <header class="mh">
      <div class="mt">
        <h2 :id="`meal-${meal}`">{{ t(meal) }}</h2>
        <span v-if="data.entries.length" class="mk num">{{ hasEstimate ? '≈ ' : '' }}{{ n(data.totals.kcal) }} {{ t('kcal') }}</span>
        <span v-else class="mk empty">{{ t('nothingYet') }}</span>
      </div>
      <button v-if="data.entries.length" type="button" class="save" :aria-label="t('saveAsUsual')" :title="t('saveAsUsual')" @click="$emit('save', meal)"><Icon name="bookmark" :size="20" /></button>
      <button type="button" class="add" :aria-label="t('addTo', { meal: t(meal) })" @click="$emit('add', meal)"><Icon name="plus" :size="22" /></button>
    </header>
    <div v-if="data.entries.length" class="entries">
      <EntryRow v-for="e in data.entries" :key="e.id" :entry="e" @open="$emit('open', $event, meal)" />
    </div>
    <ul v-if="planned?.length" class="planned" :aria-label="t('plannedTitle')">
      <li v-for="p in planned" :key="p.id">
        <span class="pl-tag">{{ t('plannedTag') }}</span>
        <span class="pl-name">{{ p.name }} <small class="num">{{ n(p.grams) }} {{ t('g') }}</small></span>
        <span class="pl-k num">{{ n(p.kcal) }}</span>
        <button type="button" class="pl-eat" :aria-label="t('plannedEat', { name: p.name })" @click="$emit('eatPlanned', p)"><Icon name="check" :size="18" />{{ t('plannedEatShort') }}</button>
        <button type="button" class="icon-btn pl-x" :aria-label="t('plannedDrop', { name: p.name })" @click="$emit('dropPlanned', p)"><Icon name="close" :size="18" /></button>
      </li>
    </ul>
  </section>
</template>

<style scoped>
.planned { list-style: none; margin: 0; padding: 0 0 0 var(--s-2); }
.planned li { display: grid; grid-template-columns: auto minmax(0, 1fr) auto auto auto; align-items: center; gap: var(--s-2); min-height: 44px; border-top: 1px dashed var(--line-strong); color: var(--ink-2); font-size: var(--fs-sm); }
.pl-tag { font-size: var(--fs-2xs); padding: 1px 6px; border-radius: var(--r-pill); border: 1px dashed var(--line-strong); color: var(--ink-3); }
.pl-name { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.pl-name small { color: var(--ink-3); }
.pl-k { color: var(--ink-3); }
.pl-eat { display: inline-flex; align-items: center; gap: 4px; min-height: 32px; padding: 0 10px 0 8px; border: 0; border-radius: var(--r-pill); background: var(--accent-soft); color: var(--accent-soft-ink); font-size: var(--fs-xs); font-weight: var(--fw-medium); }
.pl-x { width: 36px; height: 36px; color: var(--ink-3); }
.meal { overflow: hidden; }
/* meals sit flat on the page; rows bleed 8px past the text column so press states have room */
.meal.card { background: none; box-shadow: none; border-radius: 0; overflow: visible; margin-inline: calc(-1 * var(--s-2)); }
.mh { display: flex; align-items: center; gap: var(--s-1); padding: 0 0 var(--s-1) var(--s-2); min-height: 48px; }
.mt { flex: 1; min-width: 0; display: flex; align-items: baseline; gap: var(--s-2); flex-wrap: wrap; }
.mt h2 { font-size: var(--fs-lg); font-weight: var(--fw-bold); }
.mk { font-size: var(--fs-sm); color: var(--ink-2); font-weight: var(--fw-regular); }
.mk.empty { color: var(--ink-3); font-weight: var(--fw-regular); }
.add {
  flex: none; width: var(--tap); height: var(--tap); display: grid; place-items: center; border: 0; border-radius: 50%;
  /* 44px target, 32px visual disc */
  background: radial-gradient(circle, var(--accent-soft) 15.5px, transparent 16px); color: var(--accent-soft-ink); transition: transform var(--dur-fast), background var(--dur-fast);
}
.save {
  flex: none; width: var(--tap); height: var(--tap); display: grid; place-items: center; border: 0; border-radius: 50%;
  background: transparent; color: var(--ink-3);
}
.save:active { background: var(--surface-2); }
.add:active { transform: scale(.94); background: radial-gradient(circle, var(--accent) 15.5px, transparent 16px); color: var(--accent-ink); }
.entries { border-top: 1px solid var(--line); display: grid; }
.entries > :deep(.entry + .entry) { border-top: 1px solid var(--line); }
</style>
