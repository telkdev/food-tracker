<script setup lang="ts">
/**
 * Morning weigh-in reminder on Today: a small chip next to the title, only before noon, only until today's weigh-in
 * is saved, and only while the reminder is on (switch in the sheet). Tap → weigh-in sheet.
 */
const { t } = useT()
const w = useWeight()
const remind = useWeighRemind()
const open = ref(false)
const morning = ref(false)

onMounted(() => {
  const h = new Date().getHours()
  morning.value = h >= 4 && h < 12
  if (remind.value === 'on' && morning.value) w.load().catch(() => { /* chip stays hidden */ })
})
const show = computed(() => remind.value === 'on' && morning.value && !!w.data.value && !w.data.value.weighed_today)
</script>

<template>
  <button v-if="show" type="button" class="weigh" @click="open = true">
    <Icon name="scale" :size="16" />{{ t('weighChip') }}
  </button>
  <WeightSheet :open="open" @close="open = false" />
</template>

<style scoped>
.weigh {
  display: inline-flex; align-items: center; gap: 6px; min-height: 32px; padding: 0 var(--s-3) 0 10px; border: 0;
  border-radius: var(--r-pill); background: var(--accent-soft); color: var(--accent-soft-ink);
  font-size: var(--fs-sm); font-weight: var(--fw-medium); position: relative; align-self: center;
}
.weigh::after { content: ''; position: absolute; inset: -6px -2px; }
</style>
