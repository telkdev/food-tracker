/**
 * Weight trend and real energy expenditure ("adaptive TDEE"). Pure; used by the server (API, MCP, insights).
 *
 * Trend: exponential moving average that knows about gaps (10 % a day, as in The Hacker's Diet): a weigh-in
 * after 3 days without one moves the line more than one after a day. Daily swings of ±1–1.5 kg are water and
 * salt, so the screen shows the trend, not the morning number.
 *
 * Expenditure: what the diary says he ate on complete days, minus the energy that went into or out of the
 * body (weight slope × 7700 kcal/kg). Both sides are in "diary kcal", so a steady under-count in logging
 * cancels out: the result is the goal that works for the way he logs. Uneven logging is what breaks it.
 */
import type { GoalType } from './targets'

export const KCAL_PER_KG = 7700
/** EMA: share of the gap closed per day */
export const EMA_DAILY = 0.1
/** a logged day counts as complete when it reaches this share of the kcal goal (same rule as the coach report) */
export const COMPLETE_DAY_SHARE = 0.4
/** look-back for the expenditure estimate */
export const WINDOW_DAYS = 28
/** minimum before any number is shown */
export const MIN_WEIGH_INS = 8
export const MIN_SPAN_DAYS = 14
export const MIN_COVERAGE = 0.6
/** day-to-day noise floor (kg): with few points the fit can look tighter than it is */
export const NOISE_FLOOR_KG = 0.5
/** half-width of the kcal range below which the estimate is called reliable */
export const RELIABLE_KCAL = 250
/** a suggested goal never moves more than this from the current one in one step */
export const MAX_STEP_KCAL = 300

/** Healthy weekly change, % of body weight, per goal type (also used by the Tips tab). */
export const RATE_BANDS: Record<GoalType, { lo: number, hi: number, target: number }> = {
  cut: { lo: -1, hi: -0.5, target: -0.75 },
  recomp: { lo: -0.25, hi: 0.25, target: 0 },
  bulk: { lo: 0.1, hi: 0.5, target: 0.3 },
}

export interface WeighIn { date: string, kg: number }

const DAY = 86400_000
const dayNo = (iso: string) => Math.round(Date.parse(`${iso}T12:00:00Z`) / DAY)
const isoOf = (n: number) => new Date(n * DAY).toISOString().slice(0, 10)
const r1 = (x: number) => Math.round(x * 10) / 10
const r2 = (x: number) => Math.round(x * 100) / 100
const round = (x: number, step: number) => Math.round(x / step) * step

/** Weigh-ins (any order) with the smoothed trend after each, oldest first. */
export function emaTrend(points: WeighIn[]): (WeighIn & { trend: number })[] {
  const pts = [...points].sort((a, b) => a.date.localeCompare(b.date))
  const out: (WeighIn & { trend: number })[] = []
  let trend = 0, last = 0
  for (const p of pts) {
    const d = dayNo(p.date)
    if (!out.length) trend = p.kg
    else trend += (1 - (1 - EMA_DAILY) ** Math.max(1, d - last)) * (p.kg - trend)
    last = d
    out.push({ ...p, trend: r2(trend) })
  }
  return out
}

/** Least-squares line through raw weigh-ins: slope kg/day and its standard error. null with < 3 points or < 7 days. */
export function fitSlope(points: WeighIn[]) {
  if (points.length < 3) return null
  const xs = points.map(p => dayNo(p.date)), ys = points.map(p => p.kg)
  const n = xs.length
  const mx = xs.reduce((a, x) => a + x, 0) / n, my = ys.reduce((a, y) => a + y, 0) / n
  const sxx = xs.reduce((a, x) => a + (x - mx) ** 2, 0)
  const span = Math.max(...xs) - Math.min(...xs)
  if (span < 7 || !sxx) return null
  const slope = xs.reduce((a, x, i) => a + (x - mx) * (ys[i]! - my), 0) / sxx
  const ssr = xs.reduce((a, x, i) => a + (ys[i]! - (my + slope * (x - mx))) ** 2, 0)
  const sigma = Math.max(NOISE_FLOOR_KG, Math.sqrt(ssr / Math.max(1, n - 2)))
  return { slope, se: sigma / Math.sqrt(sxx), n, span }
}

export interface IntakeDay { date: string, kcal: number }

export type Expenditure =
  | {
    status: 'collecting'
    weigh_ins: number, weigh_ins_need: number
    span_days: number, span_need: number
    complete_days: number, coverage_pct: number, coverage_need_pct: number
  }
  | {
    status: 'rough' | 'ready'
    /** kcal a day he burns, with a ~68 % range */
    kcal: number, lo: number, hi: number
    /** average logged kcal over complete days of the window */
    ate: number
    complete_days: number, window_days: number, weigh_ins: number
    from: string, to: string
  }

/**
 * Real expenditure over the last WINDOW_DAYS. `days` = logged days (date, kcal), any range;
 * days under COMPLETE_DAY_SHARE of the goal are partial and left out, unlogged days are not zero.
 */
export function expenditure(weights: WeighIn[], days: IntakeDay[], goalKcal: number, today: string): Expenditure {
  const from = isoOf(dayNo(today) - WINDOW_DAYS + 1)
  const ws = weights.filter(w => w.date >= from && w.date <= today).sort((a, b) => a.date.localeCompare(b.date))
  const first = ws[0]?.date ?? today
  const span = ws.length ? dayNo(ws.at(-1)!.date) - dayNo(first) : 0
  // intake from the first weigh-in of the window up to yesterday (the change being measured starts there; today is still open)
  const spanDays = Math.max(0, dayNo(today) - dayNo(first))
  const complete = days.filter(d => d.date >= first && d.date < today && d.kcal >= goalKcal * COMPLETE_DAY_SHARE)
  const coverage = spanDays > 0 ? complete.length / spanDays : 0
  const fit = fitSlope(ws)
  if (ws.length < MIN_WEIGH_INS || span < MIN_SPAN_DAYS || coverage < MIN_COVERAGE || !fit || !complete.length) {
    return {
      status: 'collecting',
      weigh_ins: ws.length, weigh_ins_need: MIN_WEIGH_INS,
      span_days: span, span_need: MIN_SPAN_DAYS,
      complete_days: complete.length, coverage_pct: Math.round(coverage * 100), coverage_need_pct: MIN_COVERAGE * 100,
    }
  }
  const ate = complete.reduce((a, d) => a + d.kcal, 0) / complete.length
  const kcal = ate - fit.slope * KCAL_PER_KG
  // slope uncertainty plus ~5 % for logging error
  const half = Math.sqrt((fit.se * KCAL_PER_KG) ** 2 + (0.05 * ate) ** 2)
  return {
    status: half <= RELIABLE_KCAL ? 'ready' : 'rough',
    kcal: round(kcal, 10), lo: round(kcal - half, 10), hi: round(kcal + half, 10),
    ate: Math.round(ate),
    complete_days: complete.length, window_days: spanDays, weigh_ins: ws.length,
    from: first, to: today,
  }
}

export interface GoalCheck {
  goal_type: GoalType
  /** trend over the window, kg and % of body weight a week */
  per_week_kg: number
  per_week_pct: number
  band_kg: [number, number]
  verdict: 'in' | 'below' | 'above'
  /** a new kcal goal, only when the estimate is reliable and the rate is clearly (beyond its error) out of the band */
  suggest_kcal: number | null
}

/** How the weight moves against the goal type's band, and a kcal goal to suggest when it's clearly off. */
export function checkGoal(weights: WeighIn[], exp: Expenditure, goalType: GoalType, goalKcal: number, today: string): GoalCheck | null {
  const from = isoOf(dayNo(today) - WINDOW_DAYS + 1)
  const ws = weights.filter(w => w.date >= from && w.date <= today)
  const fit = fitSlope(ws)
  if (!fit || fit.n < 4) return null
  const kg = emaTrend(ws).at(-1)!.trend
  const band = RATE_BANDS[goalType]
  const perWeek = fit.slope * 7
  const pct = perWeek / kg * 100
  const sePct = fit.se * 7 / kg * 100
  const verdict = pct < band.lo ? 'below' : pct > band.hi ? 'above' : 'in'
  // clearly out: the whole ±1 SE range of the rate is outside the band
  const clear = verdict === 'below' ? pct + sePct < band.lo : verdict === 'above' ? pct - sePct > band.hi : false
  let suggest: number | null = null
  if (exp.status === 'ready' && clear) {
    const want = exp.kcal + band.target / 100 * kg * KCAL_PER_KG / 7
    const capped = Math.max(goalKcal - MAX_STEP_KCAL, Math.min(goalKcal + MAX_STEP_KCAL, want))
    suggest = Math.max(1200, round(capped, 50))
    if (suggest === goalKcal) suggest = null
  }
  return {
    goal_type: goalType,
    per_week_kg: r2(perWeek), per_week_pct: r2(pct),
    band_kg: [r2(band.lo / 100 * kg), r2(band.hi / 100 * kg)],
    verdict, suggest_kcal: suggest,
  }
}

/** Trend value to show: the EMA at the latest weigh-in. */
export function trendNow(weights: WeighIn[]) {
  const t = emaTrend(weights).at(-1)
  return t ? r1(t.trend) : null
}
