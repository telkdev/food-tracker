import { and, eq, gte, sql } from 'drizzle-orm'

/**
 * Past entries by keyword, grouped into recurring foods (idea from nutrition-mcp search_meals, MIT):
 * how many times, when last, usual grams, usual meal and values per 100 g. For "когда я последний раз ел гречку",
 * "сколько я обычно кладу творога", or finding a food eaten once months ago that is not a saved product.
 */
export async function searchHistory(uid: string, query: string, days = 180) {
  const raw = query.trim().toLowerCase()
  if (raw.length < 2) throw createError({ statusCode: 400, statusMessage: 'Query must be at least 2 characters' })
  const words = raw.split(/[\s,]+/).filter(Boolean).slice(0, 6).map(w => w.replace(/[\\%_]/g, m => `\\${m}`))
  const e = schema.entries
  const s = await getSettings(uid)
  const since = new Date(Date.parse(`${localDate(s.timezone)}T12:00:00Z`) - Math.min(Math.max(days, 1), 730) * 86400_000).toISOString().slice(0, 10)
  const hay = sql`f_unaccent(lower(${e.name}))`
  const allWords = sql.join(words.map(w => sql`${hay} like '%' || f_unaccent(${w}) || '%'`), sql` and `)
  const sim = sql`word_similarity(f_unaccent(${raw}), ${hay})`
  // same food written with or without commas / extra spaces groups together
  const key = sql`coalesce(${e.productId}::text, regexp_replace(f_unaccent(lower(${e.name})), '[^[:alnum:]]+', ' ', 'g'))`
  const rows = await useDb().select({
    product_id: sql<string | null>`(array_agg(${e.productId}::text order by ${e.loggedAt} desc))[1]`,
    name: sql<string>`(array_agg(${e.name} order by ${e.loggedAt} desc))[1]`,
    times: sql<number>`count(*)::int`,
    last: sql<string>`max(${e.date})::text`,
    first: sql<string>`min(${e.date})::text`,
    usual_g: sql<number>`round(percentile_cont(0.5) within group (order by ${e.grams})::numeric, 0)::float8`,
    meal: sql<string>`mode() within group (order by ${e.meal})`,
    kcal100: sql<number>`(array_agg(${e.kcal100} order by ${e.loggedAt} desc))[1]::float8`,
    p100: sql<number>`(array_agg(${e.p100} order by ${e.loggedAt} desc))[1]::float8`,
    f100: sql<number>`(array_agg(${e.f100} order by ${e.loggedAt} desc))[1]::float8`,
    c100: sql<number>`(array_agg(${e.c100} order by ${e.loggedAt} desc))[1]::float8`,
    source: sql<string>`(array_agg(${e.source}::text order by ${e.loggedAt} desc))[1]`,
  }).from(e)
    .where(and(eq(e.userId, uid), gte(e.date, since), sql`((${allWords}) or ${sim} >= 0.5)`))
    .groupBy(key)
    .orderBy(sql`count(*) desc`, sql`max(${e.date}) desc`)
    .limit(10)
  return { since, query, results: rows }
}
