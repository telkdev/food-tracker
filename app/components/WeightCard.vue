<script setup lang="ts">
/**
 * Week → Вес: smoothed trend (big number), rate per week against the goal's band, 8-week chart
 * (dots = weigh-ins, line = trend, shaded = healthy band for the goal), real expenditure from diary + weight,
 * and the weigh-in list (fix or delete). Math in shared/weight.ts.
 */
import type { MsgKey } from '~/utils/i18n'
import { errMsg, fmtDate } from '~/utils/format'

const { t, n, locale } = useT()
const toast = useToast()
const { settings } = useSettings()
const w = useWeight()
const open = ref(false)
const listOpen = ref(false)

onMounted(() => { w.load().catch(() => { /* card shows the retry state */ }) })
const d = computed(() => w.data.value)
const kg = (v: number) => n(v, 1)
const signed = (v: number) => `${v > 0 ? '+' : v < 0 ? '−' : ''}${n(Math.abs(v), 2)}`

// ---------- chart: last 8 weeks, fixed viewBox; dots are zero-length round-capped lines so they stay round when stretched ----------
const W = 320, H = 120, DAYS = 56
const chart = computed(() => {
  const data = d.value
  if (!data || data.points.length < 2) return null
  const end = Date.parse(`${data.today}T12:00:00Z`)
  const x = (iso: string) => W * (1 - (end - Date.parse(`${iso}T12:00:00Z`)) / 86400_000 / DAYS)
  const pts = data.points.filter(p => x(p.date) >= 0)
  if (pts.length < 2) return null
  const last = pts.at(-1)!
  const band = data.check ? data.check.band_kg : null
  // shaded band: from the trend 4 weeks ago, where it could be today at the healthy rates for the goal
  const t0 = pts.find(p => x(p.date) >= W - W * 28 / DAYS) ?? pts[0]!
  const ys = [...pts.flatMap(p => [p.kg, p.trend]), ...(band ? [t0.trend + band[0] * 4, t0.trend + band[1] * 4] : [])]
  const lo = Math.floor(Math.min(...ys) - 0.2), hi = Math.ceil(Math.max(...ys) + 0.2)
  const y = (v: number) => 6 + (H - 12) * (hi - v) / (hi - lo)
  const cone = band
    ? `${x(t0.date)},${y(t0.trend)} ${x(last.date)},${y(t0.trend + band[0] * 4)} ${x(last.date)},${y(t0.trend + band[1] * 4)}`
    : ''
  return {
    dots: pts.map(p => ({ x: x(p.date), y: y(p.kg), k: p.date })),
    line: pts.map(p => `${x(p.date).toFixed(1)},${y(p.trend).toFixed(1)}`).join(' '),
    endX: x(last.date), endY: y(last.trend),
    grid: Array.from({ length: hi - lo + 1 }, (_, i) => ({ v: hi - i, y: y(hi - i) })),
    cone,
  }
})

const verdictKey = computed(() => d.value?.check ? `wVerdict_${d.value.check.verdict}` as MsgKey : null)
const exp = computed(() => d.value?.expenditure ?? null)
const ready = computed(() => exp.value && exp.value.status !== 'collecting' ? exp.value : null)
const collecting = computed(() => exp.value?.status === 'collecting' ? exp.value : null)
const pct = (a: number, b: number) => `${Math.min(100, Math.round(a / b * 100))}%`
// position on a strip from min(lo, goal) − 150 to max(hi, goal) + 150
const strip = computed(() => {
  const e = ready.value
  if (!e || !d.value) return null
  const g = d.value.goal_kcal
  const a = Math.min(e.lo, g) - 150, b = Math.max(e.hi, g) + 150
  const p = (v: number) => `${(v - a) / (b - a) * 100}%`
  return { lo: p(e.lo), w: `${(e.hi - e.lo) / (b - a) * 100}%`, mid: p(e.kcal), goal: p(g) }
})

const applying = ref(false)
async function applyGoal(kcal: number) {
  applying.value = true
  try {
    await $fetch('/api/settings', { method: 'PATCH', body: { kcal_goal: kcal } })
    if (settings.value) settings.value = { ...settings.value, kcalGoal: kcal }
    await w.load()
    toast.show(t('wGoalApplied', { kcal: n(kcal) }))
  }
  catch (e) { toast.show(errMsg(e, t('somethingWrong'))) }
  finally { applying.value = false }
}

async function remove(date: string) {
  try {
    const r = await w.remove(date)
    toast.show(t('wDeleted', { kg: kg(r.kg) }), { action: { label: t('undo'), run: async () => { await w.save(r.kg, r.date) } } })
  }
  catch (e) { toast.show(errMsg(e, t('somethingWrong'))) }
}
const history = computed(() => [...(d.value?.points ?? [])].reverse().slice(0, 30))
const dayLabel = (iso: string) => fmtDate(locale.value, iso, { weekday: 'short', day: 'numeric', month: 'short' })
</script>

<template>
  <section class="wcard card" :aria-label="t('wTitle')">
    <div class="top">
      <h2>{{ t('wTitle') }}</h2>
      <button type="button" class="chip" @click="open = true"><Icon name="scale" :size="16" />{{ d?.weighed_today ? t('weighFix') : t('weighChip') }}</button>
    </div>

    <p v-if="!d" class="muted">…</p>
    <p v-else-if="!d.last" class="muted">{{ t('wEmpty') }}</p>
    <template v-else>
      <div class="big">
        <b class="num">{{ kg(d.trend_kg ?? d.last.kg) }} <small>{{ t('weightPh') }}</small></b>
        <span v-if="d.check" class="rate num" :class="d.check.verdict">{{ t('wPerWeek', { kg: signed(d.check.per_week_kg) }) }}</span>
      </div>
      <p class="sub">{{ t('wTrendNote', { kg: kg(d.last.kg), date: d.weighed_today ? t('today').toLowerCase() : dayLabel(d.last.date) }) }}</p>

      <svg v-if="chart" class="plot" :viewBox="`0 0 ${W} ${H}`" preserveAspectRatio="none" role="img" :aria-label="t('wChartLabel')">
        <line v-for="g in chart.grid" :key="g.v" x1="0" :x2="W" :y1="g.y" :y2="g.y" class="grid" vector-effect="non-scaling-stroke" />
        <polygon v-if="chart.cone" :points="chart.cone" class="cone" />
        <line v-for="p in chart.dots" :key="p.k" :x1="p.x" :x2="p.x" :y1="p.y" :y2="p.y" class="dot" vector-effect="non-scaling-stroke" />
        <polyline :points="chart.line" class="trend" vector-effect="non-scaling-stroke" />
        <line :x1="chart.endX" :x2="chart.endX" :y1="chart.endY" :y2="chart.endY" class="end" vector-effect="non-scaling-stroke" />
      </svg>
      <div v-if="chart" class="axis"><span>{{ t('wWeeksAgo') }}</span><span v-if="chart.grid.length" class="num">{{ chart.grid.at(-1)!.v }}–{{ chart.grid[0]!.v }} {{ t('weightPh') }}</span><span>{{ t('today') }}</span></div>

      <div v-if="d.check" class="rows">
        <div class="r"><span>{{ t('wGoalBand', { goal: t(`goal_${d.check.goal_type}` as MsgKey) }) }}</span><span class="num">{{ signed(d.check.band_kg[0]) }} … {{ signed(d.check.band_kg[1]) }}</span></div>
        <div class="r"><span>{{ t('wNow') }}</span><span class="tag" :class="d.check.verdict">{{ t(verdictKey!) }}</span></div>
      </div>
      <p v-else class="hint">{{ t('wNeedMore') }}</p>
    </template>

    <!-- real expenditure -->
    <div v-if="exp" class="exp">
      <h3>{{ t('wExpTitle') }}</h3>
      <template v-if="collecting">
        <p class="hint">{{ t('wExpCollecting') }}</p>
        <div class="prog"><span>{{ t('wExpWeighIns') }}</span><span class="num">{{ collecting.weigh_ins }} / {{ collecting.weigh_ins_need }}</span><i><b :style="{ width: pct(collecting.weigh_ins, collecting.weigh_ins_need) }" /></i></div>
        <div class="prog"><span>{{ t('wExpSpan') }}</span><span class="num">{{ collecting.span_days }} / {{ collecting.span_need }}</span><i><b :style="{ width: pct(collecting.span_days, collecting.span_need) }" /></i></div>
        <div class="prog"><span>{{ t('wExpCoverage') }}</span><span class="num">{{ collecting.coverage_pct }}% / {{ collecting.coverage_need_pct }}%</span><i><b :style="{ width: pct(collecting.coverage_pct, collecting.coverage_need_pct) }" /></i></div>
      </template>
      <template v-else-if="ready && strip">
        <p class="kc"><b class="num">{{ n(ready.kcal) }}</b> {{ t('wKcalDay') }} <span v-if="ready.status === 'rough'" class="tag rough">{{ t('wRough') }}</span></p>
        <div class="strip" aria-hidden="true">
          <span class="tr" /><span class="ci" :style="{ left: strip.lo, width: strip.w }" /><span class="m" :style="{ left: strip.mid }" />
          <span class="g" :style="{ left: strip.goal }"><em>{{ t('goal') }}</em></span>
        </div>
        <p class="hint num">{{ t('wExpRange', { lo: n(ready.lo), hi: n(ready.hi), ate: n(ready.ate), days: ready.complete_days, goal: n(d!.goal_kcal) }) }}</p>
        <p v-if="ready.status === 'rough'" class="hint">{{ t('wRoughHint') }}</p>
        <div v-else-if="d?.check?.suggest_kcal" class="sug over">
          <p>{{ t(d.check.verdict === 'below' ? 'wSugUp' : 'wSugDown', { kcal: n(d.check.suggest_kcal) }) }}</p>
          <button type="button" class="btn btn-primary" :disabled="applying" @click="applyGoal(d.check.suggest_kcal)">{{ t('wApply', { kcal: n(d.check.suggest_kcal) }) }}</button>
        </div>
        <p v-else-if="d?.check" class="sug">{{ d.check.verdict === 'in' ? t('wSugKeep', { kcal: n(d.goal_kcal) }) : t('wSugWait') }}</p>
      </template>
    </div>

    <template v-if="d?.points.length">
      <button type="button" class="more" :aria-expanded="listOpen" @click="listOpen = !listOpen">
        {{ t('wHistory', { n: d.points.length }) }} <Icon name="down" :size="16" :class="{ flip: listOpen }" />
      </button>
      <ul v-if="listOpen" class="hist">
        <li v-for="p in history" :key="p.date">
          <span>{{ dayLabel(p.date) }}</span><b class="num">{{ kg(p.kg) }}</b><span class="num muted">{{ kg(p.trend) }}</span>
          <button type="button" class="icon-btn" :aria-label="`${t('delete')} ${dayLabel(p.date)}`" @click="remove(p.date)"><Icon name="trash" :size="18" /></button>
        </li>
      </ul>
    </template>

    <WeightSheet :open="open" @close="open = false" />
  </section>
</template>

<style scoped>
.wcard { padding: var(--s-4); display: grid; gap: var(--s-3); }
.top { display: flex; align-items: center; justify-content: space-between; gap: var(--s-2); }
.top h2 { font-size: var(--fs-lg); font-weight: var(--fw-bold); }
.chip { display: inline-flex; align-items: center; gap: 6px; min-height: 36px; padding: 0 var(--s-3) 0 10px; font-size: var(--fs-sm); }
.big { display: flex; align-items: baseline; gap: var(--s-3); flex-wrap: wrap; }
.big b { font-size: var(--fs-2xl); font-weight: var(--fw-light); letter-spacing: -0.03em; }
.big small { font-size: var(--fs-sm); color: var(--ink-3); letter-spacing: 0; }
.rate { font-size: var(--fs-sm); font-weight: var(--fw-medium); color: var(--accent); }
.rate.below, .rate.above { color: var(--over); }
.sub { margin: -8px 0 0; font-size: var(--fs-xs); color: var(--ink-3); }
.plot { width: 100%; height: 120px; display: block; overflow: visible; }
.grid { stroke: var(--line); stroke-width: 1; }
.cone { fill: var(--accent); opacity: .12; }
.dot { stroke: var(--ink-3); stroke-opacity: .45; stroke-width: 5; stroke-linecap: round; }
.trend { fill: none; stroke: var(--accent); stroke-width: 2.4; stroke-linejoin: round; stroke-linecap: round; }
.end { stroke: var(--accent); stroke-width: 8; stroke-linecap: round; }
.axis { display: flex; justify-content: space-between; font-size: var(--fs-2xs); color: var(--ink-3); margin-top: -6px; }
.rows { display: grid; }
.r { display: flex; justify-content: space-between; gap: var(--s-3); font-size: var(--fs-sm); padding: 7px 0; border-top: var(--hair) solid var(--line); }
.r > span:first-child { color: var(--ink-2); }
.tag { font-size: var(--fs-xs); padding: 2px var(--s-2); border-radius: var(--r-pill); background: var(--accent-soft); color: var(--accent-soft-ink); white-space: nowrap; }
.tag.below, .tag.above { background: var(--over-soft); color: var(--over); }
.tag.rough { background: var(--estimate-soft); color: var(--estimate); vertical-align: .2em; }
.hint { margin: 0; font-size: var(--fs-xs); color: var(--ink-3); }
.exp { display: grid; gap: var(--s-2); padding-top: var(--s-3); border-top: var(--hair) solid var(--line); }
.exp h3 { font-size: var(--fs-md); font-weight: var(--fw-bold); }
.prog { display: grid; grid-template-columns: minmax(0, 1fr) auto; gap: 4px var(--s-2); font-size: var(--fs-sm); }
.prog > span:first-child { color: var(--ink-2); }
.prog i { grid-column: 1 / -1; height: 6px; border-radius: 3px; background: var(--track); overflow: hidden; }
.prog i b { display: block; height: 100%; background: var(--accent); border-radius: 3px; }
.kc { margin: 0; font-size: var(--fs-sm); color: var(--ink-2); }
.kc b { font-size: var(--fs-xl); font-weight: var(--fw-regular); color: var(--ink); letter-spacing: -0.02em; }
.strip { position: relative; height: 30px; margin-top: 8px; }
.strip .tr { position: absolute; left: 0; right: 0; top: 13px; height: 4px; border-radius: 2px; background: var(--track); }
.strip .ci { position: absolute; top: 9px; height: 12px; border-radius: 6px; background: var(--accent-soft); border: 1px solid var(--accent); }
.strip .m { position: absolute; top: 7px; width: 16px; height: 16px; margin-left: -8px; border-radius: 50%; background: var(--accent); }
.strip .g { position: absolute; top: 2px; width: 2px; height: 26px; margin-left: -1px; background: var(--over); }
.strip .g em { position: absolute; bottom: 100%; left: 50%; transform: translateX(-50%); font-style: normal; font-size: var(--fs-2xs); color: var(--over); white-space: nowrap; }
.sug { margin: 0; padding: 10px var(--s-3); border-radius: var(--r-md); background: var(--accent-soft); color: var(--accent-soft-ink); font-size: var(--fs-sm); display: grid; gap: var(--s-2); }
.sug p { margin: 0; }
.sug.over { background: var(--over-soft); color: var(--over); }
.more { justify-self: start; display: inline-flex; align-items: center; gap: 4px; min-height: 36px; padding: 0; border: 0; background: none; color: var(--ink-2); font-size: var(--fs-sm); }
.flip { transform: rotate(180deg); }
.hist { list-style: none; margin: 0; padding: 0; }
.hist li { display: grid; grid-template-columns: minmax(0, 1fr) auto 4.5ch auto; align-items: center; gap: var(--s-3); font-size: var(--fs-sm); border-top: var(--hair) solid var(--line); }
.hist li > span:first-child { color: var(--ink-2); }
.muted { color: var(--ink-3); }
</style>
