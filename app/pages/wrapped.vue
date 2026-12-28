<script setup lang="ts">
import type { MsgKey } from '~/utils/i18n'
import { fmtDate } from '~/utils/format'

// Year recap (server/utils/wrapped.ts). Read-only.
const { t, n, locale } = useT()
const route = useRoute()
// in January the recap of the year that just ended
const year = computed(() => Number(route.query.year) || (new Date().getMonth() === 0 ? new Date().getFullYear() - 1 : new Date().getFullYear()))
const requestFetch = useRequestFetch()
const { data, error, refresh } = await useAsyncData(() => `wrapped-${year.value}`, () => requestFetch<any>('/api/wrapped', { query: { year: year.value } }), { watch: [year] })
const d = (iso: string | null | undefined) => iso ? fmtDate(locale.value, iso, { day: 'numeric', month: 'long' }) : ''
const catKey: Record<string, MsgKey> = { healthy: 'catHealthy', regular: 'catRegular', fastfood: 'catFastfood', junk: 'catJunk', sweet: 'catSweet', processed: 'catProcessed' }
const mealKey: Record<string, MsgKey> = { breakfast: 'breakfast', lunch: 'lunch', dinner: 'dinner', snack: 'snack' }
const cats = computed(() => Object.entries((data.value?.category_pct ?? {}) as Record<string, number>).filter(([k, v]) => catKey[k] && v > 0).sort((a, b) => b[1] - a[1]))
const meals = computed(() => Object.entries((data.value?.meal_pct ?? {}) as Record<string, number>).filter(([k]) => mealKey[k]).sort((a, b) => b[1] - a[1]))
useHead({ title: () => `${t('wrTitle', { year: year.value })} · ${t('appName')}` })
</script>

<template>
  <div class="wr">
    <header class="top">
      <NuxtLink to="/week" class="icon-btn" :aria-label="t('tabWeek')"><Icon name="back" /></NuxtLink>
      <h1>{{ t('wrTitle', { year }) }}</h1>
    </header>

    <div v-if="error" class="card pad">
      <p>{{ t('loadFailed', { msg: error.statusMessage || error.message }) }}</p>
      <button class="btn" @click="refresh()">{{ t('retry') }}</button>
    </div>

    <p v-else-if="data && !data.logged_days" class="card pad muted">{{ t('wrEmpty') }}</p>

    <template v-else-if="data">
      <section class="hero card">
        <span class="big num">{{ n(data.logged_days) }}</span>
        <span class="lbl">{{ t('wrDays') }}</span>
        <span class="sub">{{ t('wrSince', { date: d(data.first_date), entries: n(data.entries), foods: n(data.distinct_foods) }) }}</span>
      </section>

      <div class="grid">
        <section class="card tile">
          <span class="lbl">{{ t('wrStreak') }}</span>
          <span class="val num">{{ n(data.longest_streak.days) }}</span>
          <span class="sub">{{ d(data.longest_streak.from) }} – {{ d(data.longest_streak.to) }}</span>
        </section>
        <section class="card tile">
          <span class="lbl">{{ t('wrOnTarget') }}</span>
          <span class="val num">{{ n(data.on_target_days) }}<small> / {{ n(data.full_days) }}</small></span>
          <span class="sub">{{ t('wrAvg', { kcal: n(data.avg_kcal) }) }}</span>
        </section>
        <section class="card tile">
          <span class="lbl">{{ t('wrEaten') }}</span>
          <span class="val num">{{ n(data.total_kcal) }}</span>
          <span class="sub">{{ t('wrProteinKg', { kg: n(data.protein_kg, 1) }) }}</span>
        </section>
        <section class="card tile">
          <span class="lbl">{{ t('wrWater') }}</span>
          <span class="val num">{{ n(data.water_l, 1) }} {{ t('wrLitres') }}</span>
          <span class="sub">{{ t('wrWaterDays', { n: n(data.water_days) }) }}</span>
        </section>
      </div>

      <section v-if="data.top_foods.length" class="card list">
        <h2 class="section-title">{{ t('wrTopFoods') }}</h2>
        <ol>
          <li v-for="f in data.top_foods" :key="f.name"><span class="nm">{{ f.name }}</span><span class="num muted">{{ f.g < 1000 ? t('wrTimesG', { n: n(f.times), g: n(f.g) }) : t('wrTimes', { n: n(f.times), kg: n(f.kg, 1) }) }}</span></li>
        </ol>
        <p v-if="data.protein_hero" class="hint">{{ t('wrProteinHero', { name: data.protein_hero.name, g: n(data.protein_hero.protein_g) }) }}</p>
      </section>

      <section v-if="data.biggest_day" class="card pad">
        <h2 class="section-title">{{ t('wrBiggest') }}</h2>
        <p><strong class="num">{{ n(data.biggest_day.kcal) }} {{ t('kcal') }}</strong> · {{ d(data.biggest_day.date) }}</p>
      </section>

      <section v-if="data.weight" class="card pad">
        <h2 class="section-title">{{ t('wrWeight') }}</h2>
        <p><strong class="num">{{ data.weight.change > 0 ? '+' : '' }}{{ n(data.weight.change, 1) }} {{ t('weightPh') }}</strong> · {{ n(data.weight.from.kg, 1) }} → {{ n(data.weight.to.kg, 1) }}</p>
      </section>

      <section v-if="cats.length || meals.length" class="card list">
        <h2 class="section-title">{{ t('wrShares') }}</h2>
        <div v-for="[k, v] in cats" :key="k" class="bar"><span>{{ t(catKey[k]!) }}</span><span class="track"><i :style="{ width: `${v}%` }" /></span><span class="num">{{ v }}%</span></div>
        <div v-for="[k, v] in meals" :key="k" class="bar meal"><span>{{ t(mealKey[k]!) }}</span><span class="track"><i :style="{ width: `${v}%` }" /></span><span class="num">{{ v }}%</span></div>
      </section>
    </template>
  </div>
</template>

<style scoped>
.wr { display: grid; gap: var(--s-3); padding-bottom: var(--s-6); }
.top { display: flex; align-items: center; gap: var(--s-2); }
.top h1 { font-size: var(--fs-lg); margin: 0; }
.pad { padding: var(--s-4); }
.hero { padding: var(--s-5) var(--s-4); display: grid; justify-items: center; text-align: center; gap: 2px; background: var(--accent-soft); color: var(--accent-soft-ink); }
.hero .big { font-size: 56px; font-weight: var(--fw-bold); line-height: 1; letter-spacing: -0.02em; }
.hero .lbl { font-weight: var(--fw-medium); }
.hero .sub { font-size: var(--fs-sm); opacity: .85; }
.grid { display: grid; grid-template-columns: 1fr 1fr; gap: var(--s-3); }
.tile { padding: var(--s-4); display: grid; gap: 4px; }
.lbl { font-size: var(--fs-xs); color: var(--ink-2); }
.hero .lbl { color: inherit; }
.val { font-size: 26px; font-weight: var(--fw-bold); }
.val small { font-size: var(--fs-sm); color: var(--ink-2); font-weight: var(--fw-regular); }
.sub { font-size: var(--fs-xs); color: var(--ink-2); }
.list { padding: var(--s-4); display: grid; gap: var(--s-2); }
.list ol { margin: 0; padding-left: 1.2em; display: grid; gap: 6px; }
.list li { display: list-item; }
.list li .nm { margin-right: 8px; }
.bar { display: grid; grid-template-columns: 9em 1fr 3em; align-items: center; gap: 8px; font-size: var(--fs-sm); }
.track { height: 6px; border-radius: 3px; background: var(--line, #e4ded2); overflow: hidden; }
.track i { display: block; height: 100%; background: var(--accent); border-radius: 3px; }
.bar.meal .track i { background: var(--ink-3, #8a8478); }
.bar .num { text-align: right; }
</style>
