import { and, eq } from 'drizzle-orm'
import { checkGoal, emaTrend, expenditure, trendNow, WINDOW_DAYS } from '../../shared/weight'

const addDaysIso = (d: string, k: number) => new Date(Date.parse(`${d}T12:00:00Z`) + k * 86400_000).toISOString().slice(0, 10)

/**
 * Everything the weight card, the weigh-in chip and the MCP need in one call:
 * weigh-ins with the trend (last `days` days), today's state, the rate against the goal, real expenditure.
 */
export async function getWeightSummary(uid: string, days = 120) {
  const s = await getSettings(uid)
  const today = localDate(s.timezone)
  const all = await getWeights(uid, today, days)
  // the expenditure window's intake; extra day back so the first weigh-in's day is in
  const range = await getRange(uid, addDaysIso(today, -WINDOW_DAYS), today)
  const exp = expenditure(all, range.days, s.kcalGoal, today)
  const check = checkGoal(all, exp, s.goalType, s.kcalGoal, today)
  const last = all.at(-1) ?? null
  return {
    today,
    last,
    weighed_today: last?.date === today,
    days_since: last ? Math.round((Date.parse(`${today}T12:00:00Z`) - Date.parse(`${last.date}T12:00:00Z`)) / 86400_000) : null,
    trend_kg: trendNow(all),
    points: emaTrend(all),
    goal_kcal: s.kcalGoal,
    goal_type: s.goalType,
    check,
    expenditure: exp,
  }
}
export type WeightSummary = Awaited<ReturnType<typeof getWeightSummary>>

export async function deleteWeight(uid: string, date: string) {
  const w = schema.weights
  const rows = await useDb().delete(w).where(and(eq(w.userId, uid), eq(w.date, date))).returning({ date: w.date, kg: w.kg })
  if (!rows.length) throw createError({ statusCode: 404, statusMessage: 'No weigh-in on that date' })
  return rows[0]!
}

/** Small block for MCP get_context: is a weigh-in due this morning, and the current trend. No diary queries. */
export async function weightContext(uid: string) {
  const s = await getSettings(uid)
  const today = localDate(s.timezone)
  const ws = await getWeights(uid, today, 120)
  const last = ws.at(-1) ?? null
  const hour = Number(new Intl.DateTimeFormat('en-GB', { timeZone: s.timezone, hour: '2-digit', hourCycle: 'h23' }).format(new Date()))
  return {
    last: last ? [last.date, last.kg] : null,
    trend_kg: trendNow(ws),
    due: last?.date !== today && hour >= 5 && hour < 12,
  }
}
