/**
 * Pure mapping from diary rows to Google Health API data points (no IO; tested in tests/googleHealth.test.ts).
 * API shapes: health.googleapis.com/$discovery/rest?version=v4 (NutritionLog, HydrationLog, SessionTimeInterval).
 */
import { createHash } from 'node:crypto'
import { localDate } from './dates'

export type GMeal = 'breakfast' | 'lunch' | 'dinner' | 'snack'

/** When a past-day entry has no real time (logged on another day), it is placed at a typical hour for its meal. */
const MEAL_TIME: Record<GMeal, [number, number]> = { breakfast: [8, 30], lunch: [13, 0], dinner: [19, 0], snack: [16, 30] }
const MEAL_TYPE: Record<GMeal, string> = { breakfast: 'BREAKFAST', lunch: 'LUNCH', dinner: 'DINNER', snack: 'SNACK' }

/** UTC offset of a time zone at an instant, in minutes (Warsaw: 60 in winter, 120 in summer). */
export function tzOffsetMin(timeZone: string, at: Date): number {
  const name = new Intl.DateTimeFormat('en-US', { timeZone, timeZoneName: 'longOffset' }).formatToParts(at)
    .find(p => p.type === 'timeZoneName')?.value ?? 'GMT'
  const m = /GMT([+-])(\d{2}):?(\d{2})?/.exec(name)
  if (!m) return 0
  return (m[1] === '-' ? -1 : 1) * (Number(m[2]) * 60 + Number(m[3] ?? 0))
}

/** Instant of a local wall-clock time on a local date in timeZone. */
export function zonedToUtc(date: string, h: number, min: number, timeZone: string): Date {
  const guess = Date.parse(`${date}T${String(h).padStart(2, '0')}:${String(min).padStart(2, '0')}:00Z`)
  let t = guess - tzOffsetMin(timeZone, new Date(guess)) * 60_000
  const off2 = tzOffsetMin(timeZone, new Date(t))
  t = guess - off2 * 60_000
  return new Date(t)
}

/** Real log time if it falls on the entry's date, else the meal's typical hour on that date. */
export function entryTime(date: string, meal: GMeal | null, loggedAt: Date, timeZone: string): Date {
  if (localDate(timeZone, loggedAt) === date) return loggedAt
  const [h, m] = MEAL_TIME[meal ?? 'snack']
  return zonedToUtc(date, h, m, timeZone)
}

const dur = (min: number) => `${min * 60}s`
const r = (n: number, d = 2) => Math.round(n * 10 ** d) / 10 ** d

/** SessionTimeInterval of `minutes` starting at `start`, with the user's UTC offsets. */
export function sessionInterval(start: Date, minutes: number, timeZone: string) {
  const end = new Date(start.getTime() + minutes * 60_000)
  return {
    startTime: start.toISOString(),
    startUtcOffset: dur(tzOffsetMin(timeZone, start)),
    endTime: end.toISOString(),
    endUtcOffset: dur(tzOffsetMin(timeZone, end)),
  }
}

export interface FoodRow {
  name: string
  grams: number
  meal: GMeal
  date: string
  loggedAt: Date
  kcal: number | null
  p: number | null
  f: number | null
  c: number | null
  fiber: number | null
  sugar: number | null
  salt: number | null
}

/**
 * One diary entry → nutrition-log data point. Name carries the grams ("Творог 5% · 200 г") because an anonymous
 * log has no serving in grams. Only stored fiber/sugar/salt are sent, never our read-time estimates.
 * Salt → sodium: sodium = salt / 2.5.
 */
export function nutritionPoint(e: FoodRow, timeZone: string) {
  const nutrients: { nutrient: string, quantity: { grams: number } }[] = [{ nutrient: 'PROTEIN', quantity: { grams: r(e.p ?? 0) } }]
  if (e.fiber != null) nutrients.push({ nutrient: 'DIETARY_FIBER', quantity: { grams: r(e.fiber) } })
  if (e.sugar != null) nutrients.push({ nutrient: 'SUGAR', quantity: { grams: r(e.sugar) } })
  if (e.salt != null) nutrients.push({ nutrient: 'SODIUM', quantity: { grams: r(e.salt / 2.5, 3) } })
  const grams = Number.isInteger(e.grams) ? e.grams : r(e.grams, 1)
  return {
    nutritionLog: {
      interval: sessionInterval(entryTime(e.date, e.meal, e.loggedAt, timeZone), 1, timeZone),
      foodDisplayName: `${e.name.trim().slice(0, 120)} · ${grams} г`,
      mealType: MEAL_TYPE[e.meal],
      energy: { kcal: r(e.kcal ?? 0) },
      totalCarbohydrate: { grams: r(e.c ?? 0) },
      totalFat: { grams: r(e.f ?? 0) },
      nutrients,
    },
  }
}

export interface WaterRow { ml: number, date: string, loggedAt: Date }

/** One water log → hydration-log data point. */
export function hydrationPoint(w: WaterRow, timeZone: string) {
  return {
    hydrationLog: {
      interval: sessionInterval(entryTime(w.date, null, w.loggedAt, timeZone), 1, timeZone),
      amountConsumed: { milliliters: w.ml, userProvidedUnit: 'MILLILITER' },
    },
  }
}

/** Fingerprint of what was sent: a changed entry (grams, meal, date, values) gets a new hash and is re-sent. */
export const pointHash = (body: unknown) => createHash('sha256').update(JSON.stringify(body)).digest('hex').slice(0, 32)
