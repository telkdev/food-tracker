<script setup lang="ts">
import type { Entry } from '~/utils/types'
const props = defineProps<{ entry: Entry }>()
defineEmits<{ open: [Entry] }>()
const { t, n } = useT()
const CAT = { healthy: 'catHealthy', regular: 'catRegular', fastfood: 'catFastfood', sweet: 'catSweet', processed: 'catProcessed' } as const
const catLabel = computed(() => props.entry.category ? t(CAT[props.entry.category]) : '')
const approx = computed(() => props.entry.source === 'estimate')
// written by a connected person (or by me into their diary)
const conns = useConnections()
const me = useUserSession().user
const by = computed(() => {
  const id = props.entry.logged_by
  if (!id) return ''
  return id === (me.value as { id?: string } | null)?.id ? t('loggedByMe') : t('loggedBy', { name: conns.nameOf(id) })
})
</script>

<template>
  <button class="entry" type="button" @click="$emit('open', entry)">
    <span class="main">
      <span class="name">{{ entry.name }}</span>
      <span class="meta">
        <i v-if="entry.category" class="cdot" :class="`c-${entry.category}`" :title="catLabel" :aria-label="catLabel" role="img" />
        <span class="num grams" :class="{ guess: entry.grams_basis === 'eyeball' }" :title="entry.grams_basis === 'eyeball' ? t('gramsGuessed') : undefined"><span v-if="entry.grams_basis === 'eyeball'" aria-hidden="true">≈</span>{{ n(entry.grams, 1) }} {{ t('g') }}<span v-if="entry.grams_basis === 'eyeball'" class="sr-only">, {{ t('gramsGuessed') }}</span></span>
        <SourceBadge :source="entry.source" />
        <span v-if="by" class="by">{{ by }}</span>
        <span v-if="entry.note" class="note">{{ entry.note }}</span>
      </span>
      <MacroSplit :p="entry.p" :f="entry.f" :c="entry.c" />
    </span>
    <span class="kcal num" :class="{ approx }"><span v-if="approx" aria-hidden="true">≈</span>{{ n(entry.kcal) }}<small>{{ t('kcal') }}</small></span>
  </button>
</template>

<style scoped>
.entry {
  display: flex; align-items: center; gap: var(--s-4); width: 100%; min-height: 56px;
  padding: var(--s-3) var(--s-2); border: 0; background: transparent; text-align: left; border-radius: 0;
  transition: background var(--dur-fast);
}
.entry:hover { background: color-mix(in srgb, var(--ink) 3%, transparent); }
.entry:active { background: color-mix(in srgb, var(--ink) 6%, transparent); }
.entry:focus-visible { outline-offset: -2px; border-radius: var(--r-sm); }
.main { flex: 1; min-width: 0; display: grid; gap: 4px; }
.name { font-weight: var(--fw-book); overflow-wrap: anywhere; display: -webkit-box; -webkit-line-clamp: 2; line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
.meta { display: flex; align-items: center; gap: var(--s-2); color: var(--ink-3); font-size: var(--fs-xs); min-width: 0; }
.cdot { flex: none; width: 7px; height: 7px; border-radius: 50%; }
.c-healthy { background: var(--cat-healthy); }
.c-regular { background: var(--cat-regular); }
.c-fastfood { background: var(--cat-fastfood); }
.c-sweet { background: var(--cat-sweet); }
.c-processed { background: var(--cat-processed); }
.grams { white-space: nowrap; flex: none; color: var(--ink-2); }
.grams.guess { color: var(--estimate); }
.by { white-space: nowrap; flex: none; color: var(--accent-soft-ink); }
.note { font-style: italic; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; min-width: 0; }
.kcal { flex: none; font-weight: var(--fw-medium); font-size: var(--fs-md); display: flex; align-items: baseline; gap: 2px; }
.kcal small { font-size: var(--fs-2xs); font-weight: var(--fw-regular); color: var(--ink-3); margin-left: 3px; }
.kcal.approx { color: var(--estimate); }
</style>
