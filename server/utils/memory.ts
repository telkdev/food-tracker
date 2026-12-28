import { and, asc, desc, eq, gte, inArray, isNotNull, isNull, sql } from 'drizzle-orm'
import type { SavedMeal, SavedMealItem } from '../db/schema'

const r1 = (n: number) => Math.round(n * 10) / 10

// ---------- preferences ----------

export async function listPreferences(uid: string) {
  const rows = await useDb().select().from(schema.preferences).where(eq(schema.preferences.userId, uid)).orderBy(asc(schema.preferences.key))
  return rows.map(r => ({ key: r.key, text: r.text, updated_at: r.updatedAt }))
}

/** Upsert a rule; text null deletes it. */
export async function setPreference(uid: string, key: string, text: string | null) {
  const db = useDb()
  if (text === null) {
    const [row] = await db.delete(schema.preferences).where(and(eq(schema.preferences.userId, uid), eq(schema.preferences.key, key))).returning()
    if (!row) throw createError({ statusCode: 404, statusMessage: `Preference ${key} not found` })
    return { deleted: key }
  }
  const [row] = await db.insert(schema.preferences).values({ userId: uid, key, text })
    .onConflictDoUpdate({ target: [schema.preferences.userId, schema.preferences.key], set: { text, updatedAt: new Date() } }).returning()
  return { key: row!.key, text: row!.text }
}

// ---------- saved meals ----------

function mealKcal(items: SavedMealItem[]) {
  return r1(items.reduce((a, i) => a + i.grams * i.per100.kcal / 100, 0))
}

function publicMeal(m: SavedMeal) {
  return { id: m.id, name: m.name, default_meal: m.defaultMeal, items: m.items, kcal: mealKcal(m.items) }
}

export async function listSavedMeals(uid: string) {
  const rows = await useDb().select().from(schema.savedMeals).where(eq(schema.savedMeals.userId, uid)).orderBy(asc(sql`lower(${schema.savedMeals.name})`))
  return rows.map(publicMeal)
}

async function getSavedMeal(uid: string, id: string) {
  const [row] = await useDb().select().from(schema.savedMeals).where(and(eq(schema.savedMeals.userId, uid), eq(schema.savedMeals.id, id)))
  if (!row) throw createError({ statusCode: 404, statusMessage: 'Saved meal not found' })
  return row
}

/** Resolve items: product_id → that product's current values; otherwise per100 + source are required. */
async function resolveItems(uid: string, items: NonNullable<SaveMealInput['items']>): Promise<SavedMealItem[]> {
  const ids = items.map(i => i.product_id).filter(Boolean) as string[]
  const products = ids.length ? await useDb().select().from(schema.products).where(and(eq(schema.products.userId, uid), inArray(schema.products.id, ids))) : []
  const byId = new Map(products.map(p => [p.id, p]))
  return items.map((i, n) => {
    const p = i.product_id ? byId.get(i.product_id) : undefined
    if (i.product_id && !p) throw createError({ statusCode: 400, statusMessage: `items[${n}]: product ${i.product_id} not found` })
    const per100 = p ? per100Of(p) : i.per100
    const source = i.source ?? p?.source
    if (!per100 || !source) throw createError({ statusCode: 400, statusMessage: `items[${n}] (${i.name}): give product_id, or per100 and source` })
    return { name: i.name, grams: i.grams, product_id: p?.id ?? null, per100, source }
  })
}

/** Items from what was logged in one meal of one day ("save today's breakfast as my usual"). */
async function itemsFromDiary(uid: string, date: string, meal: string): Promise<SavedMealItem[]> {
  const e = schema.entries
  const rows = await useDb().select().from(e)
    .where(and(eq(e.userId, uid), eq(e.date, date), eq(e.meal, meal as any))).orderBy(asc(e.loggedAt))
  if (!rows.length) throw createError({ statusCode: 400, statusMessage: `Nothing logged for ${meal} on ${date}` })
  return rows.map(r => ({
    name: r.name, grams: r.grams, product_id: r.productId,
    per100: per100Of(r), source: r.source,
  }))
}

export async function saveMeal(uid: string, input: SaveMealInput) {
  const items = input.from ? await itemsFromDiary(uid, input.from.date, input.from.meal) : await resolveItems(uid, input.items!)
  const values = { userId: uid, name: input.name, defaultMeal: input.default_meal ?? input.from?.meal ?? null, items }
  const db = useDb()
  if (input.id) {
    const [row] = await db.update(schema.savedMeals).set({ ...values, updatedAt: new Date() }).where(and(eq(schema.savedMeals.userId, uid), eq(schema.savedMeals.id, input.id))).returning()
    if (!row) throw createError({ statusCode: 404, statusMessage: 'Saved meal not found' })
    return publicMeal(row)
  }
  const [row] = await db.insert(schema.savedMeals).values(values).returning()
  return publicMeal(row!)
}

export async function deleteSavedMeal(uid: string, id: string) {
  const [row] = await useDb().delete(schema.savedMeals).where(and(eq(schema.savedMeals.userId, uid), eq(schema.savedMeals.id, id))).returning()
  if (!row) throw createError({ statusCode: 404, statusMessage: 'Saved meal not found' })
  return { deleted: { id: row.id, name: row.name } }
}

/** Log every item of a saved meal; scale multiplies all grams (e.g. 1.5 for a bigger portion), changes sets single items. */
/** `by`: a connected user logging into uid's diary; their own usual meals can be used too. */
export async function logSavedMeal(uid: string, input: LogMealInput, by?: string | null) {
  const other = by && by !== uid ? by : null
  const m = await getSavedMeal(uid, input.meal_id).catch((e) => {
    if (!other) throw e
    return getSavedMeal(other, input.meal_id)
  })
  const scale = input.scale ?? 1
  // products that still exist are logged by id (their current values); deleted ones fall back to the snapshot
  const ids = m.items.map(i => i.product_id).filter(Boolean) as string[]
  const alive = new Set(ids.length
    ? (await useDb().select({ id: schema.products.id }).from(schema.products).where(and(inArray(schema.products.userId, other ? [uid, other] : [uid]), inArray(schema.products.id, ids)))).map(r => r.id)
    : [])
  const grams = applyMealChanges(m.items.map(i => ({ name: i.name, grams: r1(i.grams * scale) })), input.changes)
  const items: LogFoodInput['items'] = []
  m.items.forEach((i, k) => {
    const g = grams[k]!
    if (g <= 0) return
    items.push(i.product_id && alive.has(i.product_id)
      ? { name: i.name, grams: g, product_id: i.product_id }
      : { name: i.name, grams: g, per100: i.per100, source: i.source })
  })
  if (!items.length) throw createError({ statusCode: 400, statusMessage: 'Every item of the meal was left out: nothing to log' })
  return logFood(uid, { date: input.date, meal: input.meal ?? m.defaultMeal ?? undefined, items }, other)
}

// ---------- context for Claude ----------

/** Frequently logged products over the last 60 days, with the grams used most recently. */
export async function frequentProducts(uid: string, today: string, limit = 20) {
  const e = schema.entries
  const since = new Date(Date.parse(`${today}T00:00:00Z`) - 60 * 86400_000).toISOString().slice(0, 10)
  const rows = await useDb().select({
    id: e.productId,
    name: sql<string>`(array_agg(${e.name} order by ${e.loggedAt} desc))[1]`,
    last_g: sql<number>`(array_agg(${e.grams} order by ${e.loggedAt} desc))[1]::float8`,
    kcal100: sql<number>`(array_agg(${e.kcal100} order by ${e.loggedAt} desc))[1]::float8`,
    times: sql<number>`count(*)::int`,
  }).from(e).where(and(eq(e.userId, uid), isNotNull(e.productId), gte(e.date, since)))
    .groupBy(e.productId).orderBy(desc(sql`count(*)`)).limit(limit)
  return rows
}

/**
 * Entries logged 2+ times in 60 days under the same name and values without a product (label, OFF or standard values,
 * never estimates) become a product, and those entries are linked to it. That puts them into `frequent` and
 * search, so the next time the same food is matched instead of being typed or guessed again. Values on the entries
 * do not change. Skipped when he already has a product with that name.
 */
export async function promoteRepeatedEntries(uid: string, today: string) {
  const e = schema.entries
  const p = schema.products
  const since = new Date(Date.parse(`${today}T00:00:00Z`) - 60 * 86400_000).toISOString().slice(0, 10)
  const db = useDb()
  const groups = await db.select({
    key: sql<string>`lower(trim(${e.name}))`,
    name: sql<string>`(array_agg(${e.name} order by ${e.loggedAt} desc))[1]`,
    source: sql<string>`(array_agg(${e.source}::text order by ${e.loggedAt} desc))[1]`,
    kcal100: e.kcal100, p100: e.p100, f100: e.f100, c100: e.c100,
    fiber100: sql<number | null>`(array_agg(${e.fiber100} order by ${e.loggedAt} desc))[1]::float8`,
    sugar100: sql<number | null>`(array_agg(${e.sugar100} order by ${e.loggedAt} desc))[1]::float8`,
    salt100: sql<number | null>`(array_agg(${e.salt100} order by ${e.loggedAt} desc))[1]::float8`,
  }).from(e)
    .where(and(eq(e.userId, uid), isNull(e.productId), gte(e.date, since), inArray(e.source, ['label', 'off', 'generic']),
      sql`not exists (select 1 from ${p} where ${p.userId} = ${uid} and lower(trim(${p.name})) = lower(trim(${e.name})))`))
    .groupBy(sql`lower(trim(${e.name}))`, e.kcal100, e.p100, e.f100, e.c100)
    .having(sql`count(*) >= 2`)
    .limit(20)
  let made = 0
  for (const g of groups) {
    await db.transaction(async (tx) => {
      const [prod] = await tx.insert(p).values({
        userId: uid, name: g.name, brand: null, barcode: null,
        kcal100: g.kcal100, p100: g.p100, f100: g.f100, c100: g.c100,
        fiber100: g.fiber100, sugar100: g.sugar100, salt100: g.salt100,
        source: g.source as 'label' | 'off' | 'generic', note: 'made from repeated diary entries',
      }).returning()
      await tx.update(e).set({ productId: prod!.id })
        .where(and(eq(e.userId, uid), isNull(e.productId), sql`lower(trim(${e.name})) = ${g.key}`,
          eq(e.kcal100, g.kcal100), eq(e.p100, g.p100), eq(e.f100, g.f100), eq(e.c100, g.c100)))
    })
    made++
  }
  return made
}

export async function getContext(uid: string) {
  const [prefs, meals, day] = await Promise.all([listPreferences(uid), listSavedMeals(uid), getDay(uid)])
  // best effort: a failure here must never block get_context
  await promoteRepeatedEntries(uid, day.date).catch(err => console.warn('[memory] promoteRepeatedEntries failed', err))
  const [frequent, recipes, portions] = await Promise.all([frequentProducts(uid, day.date), listRecipes(uid), listPortionsWithProduct(uid)])
  return { prefs, meals, frequent, recipes: recipes.slice(0, 15), portions, day }
}
