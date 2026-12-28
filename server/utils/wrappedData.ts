import { and, asc, between, eq } from 'drizzle-orm'
import { buildWrapped, defaultWrappedYear } from './wrapped'

/** Year recap for one user (see ./wrapped.ts). Years before the app existed simply come back empty. */
export async function getWrapped(uid: string, yearIn?: number) {
  const s = await getSettings(uid)
  const year = yearIn ?? defaultWrappedYear(localDate(s.timezone))
  if (!Number.isInteger(year) || year < 2020 || year > 2100) throw createError({ statusCode: 400, statusMessage: 'Invalid year' })
  const from = `${year}-01-01`
  const to = `${year}-12-31`
  const db = useDb()
  const e = schema.entries
  const [rows, water, weights] = await Promise.all([
    db.select().from(e).where(and(eq(e.userId, uid), between(e.date, from, to))).orderBy(asc(e.date)),
    db.select({ date: schema.water.date, ml: schema.water.ml }).from(schema.water).where(and(eq(schema.water.userId, uid), between(schema.water.date, from, to))),
    db.select({ date: schema.weights.date, kg: schema.weights.kg }).from(schema.weights).where(and(eq(schema.weights.userId, uid), between(schema.weights.date, from, to))),
  ])
  return buildWrapped({
    year, goalKcal: s.kcalGoal, water, weights,
    entries: rows.map(r => ({ date: r.date, meal: r.meal, name: r.name, key: r.productId, grams: r.grams, kcal: r.kcal ?? 0, p: r.p ?? 0, category: entryCategory(r) })),
  })
}
