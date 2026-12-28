import type { Report } from './reportSummary'

/**
 * Short digest of a period for chat ("как прошла неделя?"): the period against the goals, the change against the
 * period before it, best and worst day, and up to 3 highlights as codes Claude turns into words.
 * Descriptive only: no advice (the Tips tab and suggest_day_plan do that). Pure, built from two get_report results.
 * Idea from akutishevsky/nutrition-mcp (get_digest, MIT); written for this app's report model.
 */
export type DigestPeriod = 'yesterday' | 'today' | 'week' | 'month'
export const DIGEST_DAYS: Record<DigestPeriod, number> = { yesterday: 1, today: 1, week: 7, month: 30 }

const addDays = (d: string, k: number) => new Date(Date.parse(`${d}T12:00:00Z`) + k * 86400_000).toISOString().slice(0, 10)

/** [from, to] of the period and of the same-length period just before it. "week" = the last 7 days including today. */
export function digestRange(period: DigestPeriod, today: string) {
  const end = period === 'yesterday' ? addDays(today, -1) : today
  const n = DIGEST_DAYS[period]
  const from = addDays(end, -(n - 1))
  return { from, to: end, prevFrom: addDays(from, -n), prevTo: addDays(from, -1) }
}

export type DigestHighlight =
  | { code: 'streak', days: number }
  | { code: 'gaps', days: number }
  | { code: 'all_on_target' }
  | { code: 'protein_short', pct: number }
  | { code: 'kcal_over', avg_vs_goal: number }
  | { code: 'kcal_under', avg_vs_goal: number }
  | { code: 'fastfood', days: number }
  | { code: 'water_low', avg_ml: number, goal_ml: number }
  | { code: 'weight', change_kg: number }

const delta = (a: number | null | undefined, b: number | null | undefined, digits = 0) => {
  if (a == null || b == null) return null
  const k = 10 ** digits
  return Math.round((a - b) * k) / k
}

export function buildDigest(period: DigestPeriod, cur: Report, prev: Report | null, streakDays: number) {
  const g = cur.goal
  const full = cur.days.filter(d => d.logged && !d.partial)
  const off = (kcal: number) => Math.abs(kcal - g.kcal)
  const best = full.length > 1 ? [...full].sort((a, b) => off(a.kcal) - off(b.kcal))[0]! : null
  const worst = full.length > 1 ? [...full].sort((a, b) => off(b.kcal) - off(a.kcal))[0]! : null
  const a = cur.adherence

  // highlights, most important first; only facts from his log
  const h: DigestHighlight[] = []
  const gaps = cur.period_days - cur.logged_days
  if (period !== 'today' && gaps > 0) h.push({ code: 'gaps', days: gaps })
  if (cur.full_days >= 2 && a.kcal_on_target === cur.full_days && (a.protein_hit == null || a.protein_hit === cur.full_days)) h.push({ code: 'all_on_target' })
  if (a.avg_kcal_vs_goal != null && cur.full_days > 0) {
    if (a.avg_kcal_vs_goal > g.kcal * 0.1) h.push({ code: 'kcal_over', avg_vs_goal: a.avg_kcal_vs_goal })
    else if (a.avg_kcal_vs_goal < -g.kcal * 0.15 && period !== 'today') h.push({ code: 'kcal_under', avg_vs_goal: a.avg_kcal_vs_goal })
  }
  if (a.avg_p_pct != null && a.avg_p_pct < 85 && period !== 'today') h.push({ code: 'protein_short', pct: a.avg_p_pct })
  if (cur.categories.fastfood_days >= 2) h.push({ code: 'fastfood', days: cur.categories.fastfood_days })
  if (cur.weight?.change != null && cur.period_days >= 7) h.push({ code: 'weight', change_kg: cur.weight.change })
  if (cur.water.goal_ml && cur.water.avg_ml != null && cur.water.avg_ml < cur.water.goal_ml * 0.7) h.push({ code: 'water_low', avg_ml: cur.water.avg_ml, goal_ml: cur.water.goal_ml })
  if (streakDays >= 3) h.push({ code: 'streak', days: streakDays })

  return {
    period, from: cur.from, to: cur.to,
    logged_days: cur.logged_days, period_days: cur.period_days, partial_days: cur.partial_days,
    goal: { kcal: g.kcal, p: g.p, f: g.f, c: g.c },
    avg: cur.avg,
    kcal_on_target_days: a.kcal_on_target, protein_hit_days: a.protein_hit,
    water_avg_ml: cur.water.avg_ml,
    ...(cur.weight ? { weight: { now: cur.weight.end?.kg ?? null, change: cur.weight.change, per_week: cur.weight.per_week } } : {}),
    ...(best && worst && best.date !== worst.date ? { best_day: [best.date, best.kcal], worst_day: [worst.date, worst.kcal] } : {}),
    ...(prev && prev.full_days > 0 && cur.full_days > 0
      ? { vs_prev: { kcal: delta(cur.avg.kcal, prev.avg.kcal), p: delta(cur.avg.p, prev.avg.p, 1), logged_days: cur.logged_days - prev.logged_days } }
      : {}),
    highlights: h.slice(0, 3),
    estimate_pct: cur.estimate_pct,
  }
}
