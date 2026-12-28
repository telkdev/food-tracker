<script setup lang="ts">
import { CATEGORY_KEY, FOOD_CATEGORIES, type FoodCategory } from '~/utils/types'

/**
 * Food category chips. v-model: the category set by hand, or null = auto (the server guesses it from the name).
 * `guess` is that automatic category, marked "авто" while nothing is set by hand.
 */
const model = defineModel<FoodCategory | null>({ required: true })
const props = defineProps<{ guess: FoodCategory, hint?: string }>()
const { t } = useT()
const current = computed(() => model.value ?? props.guess)
</script>

<template>
  <div class="field">
    <span class="lbl">
      {{ t('catPick') }}
      <button v-if="model" type="button" class="reset" @click="model = null">{{ t('catReset') }}</button>
    </span>
    <div class="cats" role="radiogroup" :aria-label="t('catPick')">
      <button
        v-for="c in FOOD_CATEGORIES" :key="c" type="button" role="radio" class="cat"
        :aria-checked="current === c" @click="model = c"
      >
        <i :class="`c-${c}`" aria-hidden="true" />{{ t(CATEGORY_KEY[c]) }}
        <small v-if="!model && c === guess" class="auto">{{ t('catAuto') }}</small>
      </button>
    </div>
    <small v-if="hint" class="hint">{{ hint }}</small>
  </div>
</template>

<style scoped>
.lbl { display: flex; align-items: baseline; justify-content: space-between; gap: var(--s-2); }
.reset { border: 0; background: none; padding: 0; color: var(--accent-soft-ink, var(--ink-2)); font-size: var(--fs-xs); text-decoration: underline; }
.cats { display: flex; flex-wrap: wrap; gap: var(--s-2); }
.cat {
  display: inline-flex; align-items: center; gap: 6px; min-height: 36px; padding: 0 var(--s-3);
  border: 1px solid var(--line); border-radius: var(--r-pill); background: var(--surface); color: var(--ink-2);
  font-size: var(--fs-sm); white-space: nowrap; transition: background var(--dur-fast), border-color var(--dur-fast);
}
.cat[aria-checked='true'] { background: var(--control-on); border-color: var(--line-strong); color: var(--ink); font-weight: var(--fw-medium); }
.cat i { width: 8px; height: 8px; border-radius: 50%; flex: none; }
.auto { font-size: var(--fs-2xs); color: var(--ink-3); font-weight: var(--fw-regular); }
.hint { color: var(--ink-3); font-size: var(--fs-2xs); }
.c-healthy { background: var(--cat-healthy); }
.c-regular { background: var(--cat-regular); }
.c-fastfood { background: var(--cat-fastfood); }
.c-junk { background: var(--cat-junk); }
.c-sweet { background: var(--cat-sweet); }
.c-processed { background: var(--cat-processed); }
</style>
