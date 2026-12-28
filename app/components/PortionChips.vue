<script setup lang="ts">
/**
 * Named portions of a product ("1 яйцо" = 55 g). pick mode (add sheet): tap = one portion, tap again = one more;
 * "save as portion" stores the grams in the box under a name. manage mode (product sheet): list, delete, add.
 */
import { errMsg, parseDecimal } from '~/utils/format'

type Portion = { id: string, product_id: string, name: string, grams: number }
const props = withDefaults(defineProps<{ productId: string, manage?: boolean }>(), { manage: false })
const grams = defineModel<number>('grams', { default: 0 })
const { t, n } = useT()
const toast = useToast()

const list = ref<Portion[]>([])

// ---------- pick ----------
const active = ref<{ id: string, count: number } | null>(null)
function tap(p: Portion) {
  const count = active.value?.id === p.id && grams.value === Math.round(p.grams * active.value.count * 10) / 10 ? active.value.count + 1 : 1
  active.value = { id: p.id, count }
  grams.value = Math.round(p.grams * count * 10) / 10
}

// ---------- add ----------
const adding = ref(false)
const name = ref('')
const gText = ref('')
const addGrams = computed(() => props.manage ? parseDecimal(gText.value) : grams.value)
const canAdd = computed(() => name.value.trim().length > 0 && name.value.trim().length <= 40 && Number.isFinite(addGrams.value) && addGrams.value >= 1 && addGrams.value <= 5000)
function startAdd() { adding.value = true; name.value = ''; gText.value = '' }
async function add() {
  if (!canAdd.value) return
  try {
    const p = await $fetch<Portion>('/api/portions', { method: 'POST', body: { product_id: props.productId, name: name.value.trim(), grams: addGrams.value } })
    list.value = [...list.value.filter(x => x.id !== p.id && x.name.toLowerCase() !== p.name.toLowerCase()), p].sort((a, b) => a.grams - b.grams)
    adding.value = false
    toast.show(t('portionSaved', { name: p.name, g: n(p.grams) }))
  }
  catch (e) { toast.show(errMsg(e, t('somethingWrong'))) }
}
// after the refs it resets: immediate runs during setup
watch(() => props.productId, async (id) => {
  list.value = []; active.value = null; adding.value = false
  try { list.value = (await $fetch<{ portions: Portion[] }>('/api/portions', { query: { product_id: id } })).portions }
  catch { /* no chips */ }
}, { immediate: true })

async function remove(p: Portion) {
  try {
    await $fetch(`/api/portions/${p.id}`, { method: 'DELETE' })
    list.value = list.value.filter(x => x.id !== p.id)
  }
  catch (e) { toast.show(errMsg(e, t('somethingWrong'))) }
}
</script>

<template>
  <div class="portions" :class="{ manage }">
    <template v-if="manage">
      <p class="label">{{ t('portionsTitle') }}</p>
      <ul v-if="list.length" class="plist">
        <li v-for="p in list" :key="p.id">
          <span>{{ p.name }}</span><span class="num">{{ n(p.grams) }} {{ t('g') }}</span>
          <button type="button" class="icon-btn" :aria-label="`${t('delete')} ${p.name}`" @click="remove(p)"><Icon name="trash" :size="18" /></button>
        </li>
      </ul>
      <p v-else-if="!adding" class="hint">{{ t('portionsEmpty') }}</p>
    </template>
    <div v-else-if="list.length" class="chips" role="group" :aria-label="t('portionsTitle')">
      <button v-for="p in list" :key="p.id" type="button" class="chip" :aria-pressed="active?.id === p.id" @click="tap(p)">
        <span v-if="active?.id === p.id && active.count > 1" class="x num">{{ active.count }}×</span>{{ p.name }} <small class="num">{{ n(p.grams) }} {{ t('g') }}</small>
      </button>
    </div>

    <div v-if="adding" class="addrow">
      <input v-model="name" class="input" :placeholder="t('portionNamePh')" maxlength="40" autocomplete="off" :aria-label="t('portionNamePh')" @keydown.enter.prevent="add">
      <input v-if="manage" v-model="gText" class="input num g" inputmode="decimal" :placeholder="t('g')" :aria-label="t('g')" @keydown.enter.prevent="add">
      <button type="button" class="btn" :disabled="!canAdd" @click="add">{{ manage ? t('save') : t('portionSaveG', { g: n(grams) }) }}</button>
    </div>
    <button v-else type="button" class="more" @click="startAdd"><Icon name="plus" :size="16" />{{ manage ? t('portionAdd') : t('portionSaveAs') }}</button>
  </div>
</template>

<style scoped>
.portions { display: grid; gap: var(--s-2); }
.chips { display: flex; flex-wrap: wrap; gap: var(--s-2); }
.chip { display: inline-flex; align-items: center; gap: 4px; min-height: 36px; padding: 0 var(--s-3); font-size: var(--fs-sm); }
.chip small { color: var(--ink-3); font-size: var(--fs-xs); }
.chip .x { font-weight: var(--fw-bold); color: var(--accent); }
.plist { list-style: none; margin: 0; padding: 0; }
.plist li { display: grid; grid-template-columns: minmax(0, 1fr) auto auto; align-items: center; gap: var(--s-3); font-size: var(--fs-sm); border-top: var(--hair) solid var(--line); }
.plist li:first-child { border-top: 0; }
.addrow { display: flex; gap: var(--s-2); }
.addrow .input { flex: 1; min-width: 0; }
.addrow .g { flex: 0 0 5.5em; text-align: center; }
.addrow .btn { flex: none; }
.more { justify-self: start; display: inline-flex; align-items: center; gap: 4px; min-height: 32px; padding: 0; border: 0; background: none; color: var(--accent); font-size: var(--fs-sm); }
.hint { margin: 0; font-size: var(--fs-xs); color: var(--ink-3); }
.label { margin: 0; font-size: var(--fs-sm); color: var(--ink-2); }
</style>
