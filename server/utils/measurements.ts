import { and, asc, eq, gte } from 'drizzle-orm'
import { z } from 'zod'
import { measurementSummary, SITES, type Site } from '../../shared/measurements'

const addDaysIso = (d: string, k: number) => new Date(Date.parse(`${d}T12:00:00Z`) + k * 86400_000).toISOString().slice(0, 10)

export const measurementSchema = z.object({
  site: z.enum(SITES),
  cm: z.number().min(15).max(250),
  date: isoDate.optional(),
})

/** Measurements of the last `days` days with the per-site change and the waist read against the weight trend. */
export async function getMeasurements(uid: string, days = 365) {
  const s = await getSettings(uid)
  const today = localDate(s.timezone)
  const m = schema.bodyMeasurements
  const [rows, weights] = await Promise.all([
    useDb().select({ date: m.date, site: m.site, cm: m.cm }).from(m)
      .where(and(eq(m.userId, uid), gte(m.date, addDaysIso(today, -days)))).orderBy(asc(m.date), asc(m.site)),
    getWeights(uid, today, days),
  ])
  return { ...measurementSummary(rows, weights, today), history: rows.slice(-60).reverse() }
}
export type MeasurementsResult = Awaited<ReturnType<typeof getMeasurements>>

export async function setMeasurement(uid: string, site: Site, cm: number, date?: string) {
  const s = await getSettings(uid)
  const d = date ?? localDate(s.timezone)
  if (d > localDate(s.timezone)) throw createError({ statusCode: 400, statusMessage: 'Date is in the future' })
  const cm1 = Math.round(cm * 10) / 10
  const m = schema.bodyMeasurements
  await useDb().insert(m).values({ userId: uid, date: d, site, cm: cm1 })
    .onConflictDoUpdate({ target: [m.userId, m.date, m.site], set: { cm: cm1, updatedAt: new Date() } })
  return { date: d, site, cm: cm1 }
}

export async function deleteMeasurement(uid: string, date: string, site: Site) {
  const m = schema.bodyMeasurements
  const rows = await useDb().delete(m).where(and(eq(m.userId, uid), eq(m.date, date), eq(m.site, site)))
    .returning({ date: m.date, site: m.site, cm: m.cm })
  if (!rows.length) throw createError({ statusCode: 404, statusMessage: 'No measurement on that date' })
  return rows[0]!
}
