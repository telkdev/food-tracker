<script setup lang="ts">
import { FOOD_CATEGORIES, type FoodCategory } from '~/utils/types'

/**
 * How the day's kcal split across food categories (healthy, regular, fast food, sweets, snacks/sausages).
 * The server guesses each food's category from its name and sugar (shared/foodCategory.ts).
 */
const props = defineProps<{ categories: Record<FoodCategory, number> }>()
const { t } = useT()

const KEY: Record<FoodCategory, 'catHealthy' | 'catRegular' | 'catFastfood' | 'catSweet' | 'catProcessed'> = {
  healthy: 'catHealthy', regular: 'catRegular', fastfood: 'catFastfood', sweet: 'catSweet', processed: 'catProcessed',
}
const total = computed(() => FOOD_CATEGORIES.reduce((a, c) => a + (props.categories[c] ?? 0), 0))
const parts = computed(() => FOOD_CATEGORIES
  .map(c => ({ c, kcal: props.categories[c] ?? 0, label: t(KEY[c]) }))
  .filter(p => p.kcal > 0)
  .map(p => ({ ...p, pct: Math.round(p.kcal / total.value * 100) })))
</script>

<template>
  <section v-if="total > 0" class="cats" :aria-label="t('catTitle')">
    <h3 class="ttl">{{ t('catTitle') }}</h3>
    <div class="bar" role="img" :aria-label="parts.map(p => `${p.label} ${p.pct}%`).join(', ')">
      <span v-for="p in parts" :key="p.c" :class="`c-${p.c}`" :style="{ flexGrow: p.kcal }" />
    </div>
    <ul class="legend">
      <li v-for="p in parts" :key="p.c">
        <i :class="`c-${p.c}`" aria-hidden="true" />{{ p.label }} <b class="num">{{ p.pct }}%</b>
      </li>
    </ul>
    <p class="hint">{{ t('catHint') }}</p>
  </section>
</template>

<style scoped>
.cats { padding-top: var(--s-4); border-top: 1px solid var(--line); display: grid; gap: var(--s-3); }
.ttl { margin: 0; font-size: var(--fs-sm); font-weight: var(--fw-medium); }
.bar { display: flex; gap: 2px; height: 8px; border-radius: 4px; overflow: hidden; }
.bar span { flex-basis: 0; min-width: 3px; }
.legend { list-style: none; margin: 0; padding: 0; display: flex; flex-wrap: wrap; gap: var(--s-2) var(--s-4); font-size: var(--fs-xs); color: var(--ink-2); }
.legend li { display: inline-flex; align-items: center; gap: 6px; white-space: nowrap; }
.legend b { font-weight: var(--fw-medium); color: var(--ink); }
.legend i { width: 8px; height: 8px; border-radius: 50%; display: inline-block; }
.hint { margin: 0; font-size: var(--fs-2xs); color: var(--ink-3); }
.c-healthy { background: var(--cat-healthy); }
.c-regular { background: var(--cat-regular); }
.c-fastfood { background: var(--cat-fastfood); }
.c-sweet { background: var(--cat-sweet); }
.c-processed { background: var(--cat-processed); }
</style>
