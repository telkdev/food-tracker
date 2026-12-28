import { and, asc, eq, inArray } from 'drizzle-orm'
import { z } from 'zod'

const r1 = (v: number) => Math.round(v * 10) / 10

export const planFoodSchema = z.object({
  date: isoDate,
  meal: mealSchema,
  items: z.array(logItemSchema).min(1).max(30),
})
export const eatPlannedSchema = z.object({
  ids: z.array(z.uuid()).min(1).max(30).optional(),
  /** or everything planned for this date + meal */
  date: isoDate.optional(),
  meal: mealSchema.optional(),
  /** log on another day (default: the planned day, or today if that day is still ahead) */
  log_date: isoDate.optional(),
}).refine(v => v.ids || (v.date && v.meal), 'give ids, or date and meal')

const pub = (r: typeof schema.plannedItems.$inferSelect) => ({
  id: r.id, date: r.date, meal: r.meal, name: r.name, grams: r.grams, product_id: r.productId,
  per100: r.per100, source: r.source, kcal: r1(r.per100.kcal * r.grams / 100),
})

/** Plan food for a day + meal. Items resolve like log_food; unclear ones come back in needs_choice and are not planned. */
export async function planFood(uid: string, input: z.infer<typeof planFoodSchema>) {
  const s = await getSettings(uid)
  if (input.date < localDate(s.timezone)) throw createError({ statusCode: 400, statusMessage: 'That day is over: log what was eaten with log_food instead' })
  const { items, needsChoice } = await resolveItems(uid, input.items)
  const ids = items.map(i => i.product_id).filter(Boolean) as string[]
  const prods = ids.length ? await useDb().select().from(schema.products).where(and(eq(schema.products.userId, uid), inArray(schema.products.id, ids))) : []
  const byId = new Map(prods.map(p => [p.id, p]))
  const rows = items.map((item, i) => {
    const prod = item.product_id ? byId.get(item.product_id) : undefined
    if (item.product_id && !prod) throw createError({ statusCode: 400, statusMessage: `items[${i}]: product ${item.product_id} not found` })
    const per100 = prod ? per100Of(prod) : item.per100
    if (!per100) throw createError({ statusCode: 400, statusMessage: `items[${i}] (${item.name}): give product_id or per100` })
    const source = item.source ?? prod?.source
    if (!source) throw createError({ statusCode: 400, statusMessage: `items[${i}] (${item.name}): source is required without product_id` })
    return { userId: uid, date: input.date, meal: input.meal, name: item.name, grams: item.grams, productId: prod?.id ?? null, per100, source }
  })
  const created = rows.length ? await useDb().insert(schema.plannedItems).values(rows).returning() : []
  return { planned: created.map(pub), ...(await plannedDay(uid, input.date)), ...(needsChoice.length ? { needs_choice: needsChoice } : {}) }
}

/** Planned items for a day, and the day's total if all of it is eaten. */
export async function plannedDay(uid: string, date: string) {
  const t = schema.plannedItems
  const rows = (await useDb().select().from(t).where(and(eq(t.userId, uid), eq(t.date, date))).orderBy(asc(t.createdAt))).map(pub)
  const day = await getDay(uid, date)
  const planned = r1(rows.reduce((a, r) => a + r.kcal, 0))
  return { date, items: rows, planned_kcal: planned, logged_kcal: day.totals.kcal, projected_kcal: r1(day.totals.kcal + planned), goal_kcal: day.goal.kcal }
}

/** Eaten as planned: log the items (with the planned values and grams) and delete the plan rows. */
export async function eatPlanned(uid: string, input: z.infer<typeof eatPlannedSchema>) {
  const t = schema.plannedItems
  const rows = await useDb().select().from(t).where(and(
    eq(t.userId, uid),
    input.ids ? inArray(t.id, input.ids) : and(eq(t.date, input.date!), eq(t.meal, input.meal!)),
  )).orderBy(asc(t.createdAt))
  if (!rows.length) throw createError({ statusCode: 404, statusMessage: 'Nothing planned there' })
  // one log_food call per planned day + meal
  const groups = new Map<string, typeof rows>()
  for (const r of rows) { const k = `${r.date}|${r.meal}`; groups.set(k, [...(groups.get(k) ?? []), r]) }
  // eaten now: a plan for a later day goes into today, not the future (log_date overrides)
  const today = localDate((await getSettings(uid)).timezone)
  let last: Awaited<ReturnType<typeof logFood>> | null = null
  const created: Awaited<ReturnType<typeof logFood>>['created'] = []
  for (const list of groups.values()) {
    last = await logFood(uid, {
      date: input.log_date ?? (list[0]!.date > today ? today : list[0]!.date), meal: list[0]!.meal,
      items: list.map(r => r.productId
        ? { name: r.name, grams: r.grams, product_id: r.productId }
        : { name: r.name, grams: r.grams, per100: r.per100, source: r.source as 'label' }),
    })
    created.push(...last.created)
  }
  await useDb().delete(t).where(and(eq(t.userId, uid), inArray(t.id, rows.map(r => r.id))))
  return { created, day: last!.day }
}

export async function deletePlanned(uid: string, id: string) {
  const t = schema.plannedItems
  const [row] = await useDb().delete(t).where(and(eq(t.userId, uid), eq(t.id, id))).returning()
  if (!row) throw createError({ statusCode: 404, statusMessage: 'Planned item not found' })
  return pub(row)
}
