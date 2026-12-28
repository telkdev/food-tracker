import { asc, eq } from 'drizzle-orm'

/**
 * Everything stored about one user, for "download my data" (Settings) and as a personal backup.
 * JSON = all tables (hair photos as metadata only: the images stay in the app); CSV = the food diary,
 * one row per entry, for spreadsheets. OAuth tokens, passkeys and login data are never exported.
 */
export async function exportUserData(uid: string) {
  const db = useDb()
  const s = schema
  const strip = <T extends { userId?: unknown }>(rows: T[]) => rows.map(({ userId: _, ...r }) => r)
  const [entries, products, savedMeals, preferences, water, weights, measurements, recipes, portions, planned, settings, hairRoutines, hairLogs, hairPhotos] = await Promise.all([
    db.select().from(s.entries).where(eq(s.entries.userId, uid)).orderBy(asc(s.entries.date), asc(s.entries.loggedAt)),
    db.select().from(s.products).where(eq(s.products.userId, uid)).orderBy(asc(s.products.name)),
    db.select().from(s.savedMeals).where(eq(s.savedMeals.userId, uid)),
    db.select().from(s.preferences).where(eq(s.preferences.userId, uid)),
    db.select().from(s.water).where(eq(s.water.userId, uid)).orderBy(asc(s.water.date), asc(s.water.loggedAt)),
    db.select().from(s.weights).where(eq(s.weights.userId, uid)).orderBy(asc(s.weights.date)),
    db.select().from(s.bodyMeasurements).where(eq(s.bodyMeasurements.userId, uid)).orderBy(asc(s.bodyMeasurements.date), asc(s.bodyMeasurements.site)),
    db.select().from(s.recipes).where(eq(s.recipes.userId, uid)),
    db.select().from(s.productPortions).where(eq(s.productPortions.userId, uid)),
    db.select().from(s.plannedItems).where(eq(s.plannedItems.userId, uid)).orderBy(asc(s.plannedItems.date)),
    db.select().from(s.settings).where(eq(s.settings.userId, uid)),
    db.select().from(s.hairRoutines).where(eq(s.hairRoutines.userId, uid)),
    db.select().from(s.hairLogs).where(eq(s.hairLogs.userId, uid)),
    db.select({ id: s.hairPhotos.id, takenOn: s.hairPhotos.takenOn, note: s.hairPhotos.note, width: s.hairPhotos.width, height: s.hairPhotos.height, bytes: s.hairPhotos.bytes, createdAt: s.hairPhotos.createdAt })
      .from(s.hairPhotos).where(eq(s.hairPhotos.userId, uid)),
  ])
  return {
    format: 'food-tracker-export', version: 1, exported_at: new Date().toISOString(), user: uid,
    counts: { entries: entries.length, products: products.length, saved_meals: savedMeals.length, water: water.length, weights: weights.length, measurements: measurements.length },
    settings: strip(settings)[0] ?? null,
    entries: strip(entries), products: strip(products), saved_meals: strip(savedMeals), preferences: strip(preferences),
    water: strip(water), weights: strip(weights), measurements: strip(measurements), recipes: strip(recipes), portions: strip(portions), planned: strip(planned),
    hair: { routines: strip(hairRoutines), logs: strip(hairLogs), photos: hairPhotos },
  }
}

const CSV_COLS = ['date', 'meal', 'name', 'grams', 'kcal', 'protein_g', 'fat_g', 'carbs_g', 'fiber_g', 'sugar_g', 'salt_g', 'kcal_100g', 'protein_100g', 'fat_100g', 'carbs_100g', 'source', 'note', 'logged_at'] as const

/** RFC 4180 field: quote when it holds a comma, quote or line break; formula-looking text is defused for spreadsheets. */
export function csvField(v: unknown): string {
  if (v == null) return ''
  let s = v instanceof Date ? v.toISOString() : String(v)
  if (/^[=+\-@\t\r]/.test(s) && !/^-?\d/.test(s)) s = `'${s}`
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
}

type CsvEntry = {
  date: string, meal: string, name: string, grams: number, kcal: number | null, p: number | null, f: number | null, c: number | null,
  fiber: number | null, sugar: number | null, salt: number | null, kcal100: number, p100: number, f100: number, c100: number,
  source: string, note: string | null, loggedAt: Date | string
}

/** Food diary as CSV with a BOM, so Excel opens Cyrillic and Polish names correctly. */
export function entriesCsv(rows: CsvEntry[]): string {
  const lines = [CSV_COLS.join(',')]
  for (const e of rows) {
    lines.push([e.date, e.meal, e.name, e.grams, e.kcal, e.p, e.f, e.c, e.fiber, e.sugar, e.salt, e.kcal100, e.p100, e.f100, e.c100, e.source, e.note, e.loggedAt]
      .map(csvField).join(','))
  }
  return `\uFEFF${lines.join('\r\n')}\r\n`
}
