/**
 * Body measurements (waist first). Pure; used by the API, the Week card and MCP.
 *
 * Why: in a recomposition the scale can stand still for weeks while fat goes and muscle comes. The waist,
 * measured once a week the same way (morning, before food, at the navel, relaxed), shows it. So each site gets
 * its latest value and the change against a measurement about 4 weeks earlier; the waist change is read
 * together with the weight trend over the same span.
 */
import { emaTrend, type WeighIn } from './weight'

export const SITES = ['waist', 'hips', 'chest', 'neck', 'arm', 'thigh'] as const
export type Site = typeof SITES[number]
export type Measurement = { date: string, site: Site, cm: number }

/** compare with the latest measurement at least this many days before the last one */
export const COMPARE_DAYS = 28
/** a weekly habit: the waist is "due" after this many days */
export const DUE_DAYS = 7
/** below this the change is tape noise (a different breath, a slightly different spot) */
export const NOISE_CM = 1

const dayNo = (iso: string) => Math.round(Date.parse(`${iso}T12:00:00Z`) / 86400_000)
const r1 = (v: number) => Math.round(v * 10) / 10

export type SiteSummary = {
  site: Site
  last: { date: string, cm: number }
  /** the measurement the change is counted from (≥ COMPARE_DAYS earlier if there is one, else the first) */
  base: { date: string, cm: number } | null
  change_cm: number | null
  days: number | null
  count: number
  /** oldest first, at most 12 */
  points: { date: string, cm: number }[]
}

export function siteSummary(site: Site, rows: Measurement[]): SiteSummary | null {
  const pts = rows.filter(r => r.site === site).sort((a, b) => a.date.localeCompare(b.date))
  const last = pts.at(-1)
  if (!last) return null
  const before = pts.filter(p => p.date < last.date)
  const base = [...before].reverse().find(p => dayNo(last.date) - dayNo(p.date) >= COMPARE_DAYS) ?? before[0] ?? null
  return {
    site,
    last: { date: last.date, cm: last.cm },
    base: base ? { date: base.date, cm: base.cm } : null,
    change_cm: base ? r1(last.cm - base.cm) : null,
    days: base ? dayNo(last.date) - dayNo(base.date) : null,
    count: pts.length,
    points: pts.slice(-12).map(p => ({ date: p.date, cm: p.cm })),
  }
}

/** Trend weight on a date: the EMA at the last weigh-in on or before it (null if none within 7 days). */
function trendAt(trend: ReturnType<typeof emaTrend>, iso: string) {
  const p = [...trend].reverse().find(t => t.date <= iso)
  return p && dayNo(iso) - dayNo(p.date) <= 7 ? p.trend : null
}

export type WaistVerdict = 'recomp' | 'fat_loss' | 'waist_down' | 'waist_up' | 'steady'

/**
 * Waist change read with the weight trend over the same span (needs ≥ 14 days between the two measurements).
 * recomp = waist down while the weight trend is flat or up (fat out, muscle in); fat_loss = both down;
 * waist_down = waist down, no weight data; waist_up = waist up beyond noise; steady = within noise.
 */
export function waistVerdict(waist: SiteSummary | null, weights: WeighIn[]) {
  if (!waist?.base || waist.change_cm == null || (waist.days ?? 0) < 14) return null
  const trend = emaTrend(weights)
  const a = trendAt(trend, waist.base.date), b = trendAt(trend, waist.last.date)
  const weightChange = a != null && b != null ? r1(b - a) : null
  const dw = waist.change_cm
  const verdict: WaistVerdict = dw <= -NOISE_CM
    ? (weightChange == null ? 'waist_down' : weightChange < -1 ? 'fat_loss' : 'recomp')
    : dw >= NOISE_CM ? 'waist_up' : 'steady'
  return { verdict, waist_cm: dw, weight_kg: weightChange, days: waist.days! }
}

export function measurementSummary(rows: Measurement[], weights: WeighIn[], today: string) {
  const sites = SITES.map(s => siteSummary(s, rows)).filter((s): s is SiteSummary => !!s)
  const waist = sites.find(s => s.site === 'waist') ?? null
  return {
    today,
    sites,
    waist: waistVerdict(waist, weights),
    waist_due: !waist || dayNo(today) - dayNo(waist.last.date) >= DUE_DAYS,
  }
}
export type MeasurementSummary = ReturnType<typeof measurementSummary>
