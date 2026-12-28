<script setup lang="ts">
/**
 * Inside the product sheet, for a home recipe: its ingredients and a new batch by the cooked weight.
 * The dish's per-100 g = ingredients / cooked weight (shared/recipe.ts); old diary entries keep their values.
 */
import type { Per100, ProductSource } from '~/utils/types'
import { errMsg, parseDecimal } from '~/utils/format'

type Recipe = { id: string, product_id: string, name: string, cooked_grams: number, per100: Per100, source: ProductSource, items: { name: string, grams: number, kcal: number }[] }
const props = defineProps<{ recipeId: string }>()
const emit = defineEmits<{ rebatched: [Recipe] }>()
const { t, n } = useT()

const r = ref<Recipe | null>(null)
const text = ref('')
const busy = ref(false)
const err = ref('')
watch(() => props.recipeId, async (id) => {
  r.value = null; err.value = ''
  try { r.value = await $fetch<Recipe>(`/api/recipes/${id}`); text.value = String(r.value.cooked_grams) }
  catch (e) { err.value = errMsg(e, t('somethingWrong')) }
}, { immediate: true })

const raw = computed(() => r.value ? Math.round(r.value.items.reduce((a, i) => a + i.grams, 0)) : 0)
const total = computed(() => r.value ? r.value.items.reduce((a, i) => a + i.kcal, 0) : 0)
const cooked = computed(() => parseDecimal(text.value))
const ok = computed(() => Number.isFinite(cooked.value) && cooked.value >= 20 && cooked.value <= 30000)
// live preview of the new kcal per 100 g
const preview = computed(() => ok.value ? Math.round(total.value / cooked.value * 100) : null)

async function rebatch() {
  if (!r.value || !ok.value || busy.value) return
  busy.value = true; err.value = ''
  try {
    const res = await $fetch<{ recipe: Recipe }>('/api/recipes', { method: 'POST', body: { recipe_id: r.value.id, cooked_grams: cooked.value } })
    r.value = res.recipe
    emit('rebatched', res.recipe)
  }
  catch (e) { err.value = errMsg(e, t('somethingWrong')) }
  finally { busy.value = false }
}
</script>

<template>
  <section class="recipe" :aria-label="t('recipeTitle')">
    <h3>{{ t('recipeTitle') }}</h3>
    <p v-if="!r && !err" class="muted">…</p>
    <template v-if="r">
      <ul class="ing">
        <li v-for="(i, k) in r.items" :key="k"><span>{{ i.name }}</span><span class="num">{{ n(i.grams) }} {{ t('g') }}</span><span class="num muted">{{ n(i.kcal) }}</span></li>
      </ul>
      <p class="sum num">{{ t('recipeSum', { raw: n(raw), kcal: n(total) }) }}</p>
      <label class="field">
        <span>{{ t('recipeCooked') }}</span>
        <span class="crow">
          <input v-model="text" class="input num" inputmode="decimal" autocomplete="off" :aria-invalid="!!text && !ok">
          <button type="button" class="btn" :disabled="!ok || busy || cooked === r.cooked_grams" @click="rebatch">{{ t('recipeRecalc') }}</button>
        </span>
      </label>
      <small class="hint">{{ preview != null ? t('recipeHint', { kcal: n(preview) }) : t('recipeHintEmpty') }}</small>
    </template>
    <p v-if="err" class="ferr">{{ err }}</p>
  </section>
</template>

<style scoped>
.recipe { display: grid; gap: var(--s-2); padding: var(--s-3); border-radius: var(--r-lg); background: var(--surface-2); }
.recipe h3 { font-size: var(--fs-md); font-weight: var(--fw-bold); }
.ing { list-style: none; margin: 0; padding: 0; }
.ing li { display: grid; grid-template-columns: minmax(0, 1fr) auto 3.5em; gap: var(--s-3); font-size: var(--fs-sm); padding: 4px 0; border-top: var(--hair) solid var(--line); }
.ing li:first-child { border-top: 0; }
.ing li > span:first-child { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.ing li > span:last-child { text-align: right; }
.sum { margin: 0; font-size: var(--fs-xs); color: var(--ink-2); }
.crow { display: flex; gap: var(--s-2); }
.crow .input { flex: 1; min-width: 0; }
.hint { font-size: var(--fs-2xs); color: var(--ink-3); }
.muted { color: var(--ink-3); }
.ferr { color: var(--danger); font-size: var(--fs-xs); margin: 0; }
.input[aria-invalid='true'] { border-color: var(--danger); }
</style>
