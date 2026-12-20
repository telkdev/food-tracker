<script setup lang="ts">
import type { ExtraKey, Extras, FoodCategory } from '~/utils/types'

/**
 * Today chips row, right pill: fiber / sugar / salt at a glance. Tap opens the day details sheet
 * with the full fiber/sugar/salt rows and the food quality split (they used to be two cards on Today).
 */
const props = defineProps<{ extras: Extras, goal: Record<ExtraKey, number>, kcal: number, categories?: Record<FoodCategory, number> | null }>()
const emit = defineEmits<{ open: [key: ExtraKey] }>()
const { t, n } = useT()

const items = computed(() => (['fiber', 'sugar', 'salt'] as const).map(k => ({
  key: k,
  g: props.extras[k].g,
  goal: props.goal[k],
  digits: k === 'salt' ? 1 : 0,
  over: k !== 'fiber' && props.extras[k].g > props.goal[k],
})))
const summary = computed(() => items.value.map(i => `${t(i.key)} ${n(i.g, i.digits)} / ${n(i.goal)} ${t('g')}`).join(', '))

const open = ref(false)
// a row opens the "which foods" sheet: close this one first so the two never stack
function pick(k: ExtraKey) {
  open.value = false
  emit('open', k)
}
</script>

<template>
  <button type="button" class="dchip" :aria-label="`${t('dayDetails')}: ${summary}`" @click="open = true">
    <span v-for="i in items" :key="i.key" class="di num" :class="{ over: i.over }">
      <Icon :name="i.key" :size="16" :style="{ color: `var(--${i.key})` }" />
      <b>{{ n(i.g, i.digits) }}</b><span class="of">/{{ n(i.goal) }}</span>
    </span>
    <Icon name="right" :size="16" class="chev" />
  </button>

  <BottomSheet :open="open" :label="t('dayDetails')" @close="open = false">
    <template #header>
      <div class="head">
        <h2>{{ t('dayDetails') }}</h2>
        <button type="button" class="icon-btn" :aria-label="t('close')" @click="open = false"><Icon name="close" /></button>
      </div>
    </template>
    <div class="sheet">
      <NutrientExtras :extras="extras" :goal="goal" :kcal="kcal" @open="pick" />
      <FoodCategories v-if="categories" :categories="categories" />
    </div>
  </BottomSheet>
</template>

<style scoped>
.dchip {
  flex: 1; min-width: 0; height: 48px; display: flex; align-items: center; justify-content: space-between; gap: var(--s-2);
  padding: 0 var(--s-3) 0 var(--s-4); border: 1px solid var(--line); border-radius: var(--r-pill); background: var(--surface);
  color: inherit; font: inherit; text-align: left; -webkit-tap-highlight-color: transparent;
  container-type: inline-size;
  transition: background var(--dur-fast) var(--ease);
}
.dchip:active { background: var(--surface-2); }
.di { display: inline-flex; align-items: center; gap: 3px; font-size: var(--fs-2xs); white-space: nowrap; min-width: 0; }
.di :deep(svg) { flex: none; }
.di b { font-size: var(--fs-sm); font-weight: var(--fw-medium); }
.di.over b { color: var(--over); }
.of { color: var(--ink-3); }
.chev { flex: none; color: var(--ink-3); }
/* narrow phones: values only, the sheet has the goals */
@container (max-width: 190px) { .of { display: none; } }
.head { display: flex; align-items: center; gap: var(--s-2); padding: 6px 0 var(--s-2); }
.head h2 { flex: 1; font-size: var(--fs-xl); font-weight: var(--fw-bold); letter-spacing: -0.015em; }
.sheet { display: grid; gap: var(--s-5); padding-bottom: var(--s-5); }
</style>
