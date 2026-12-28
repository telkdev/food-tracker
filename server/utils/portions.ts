import { and, asc, eq, inArray, sql } from 'drizzle-orm'
import { z } from 'zod'

export const portionSchema = z.object({
  product_id: z.uuid(),
  name: z.string().trim().min(1).max(40),
  grams: z.number().min(1).max(5000),
})

const pub = (p: typeof schema.productPortions.$inferSelect) => ({ id: p.id, product_id: p.productId, name: p.name, grams: p.grams })

/** All his portions with the product's name, for get_context (Claude may need one of a product not in frequent). */
export async function listPortionsWithProduct(uid: string, limit = 60) {
  const t = schema.productPortions
  const rows = await useDb().select({ p: t, product: schema.products.name }).from(t)
    .innerJoin(schema.products, eq(schema.products.id, t.productId))
    .where(eq(t.userId, uid)).orderBy(asc(schema.products.name), asc(t.grams)).limit(limit)
  return rows.map(r => ({ ...pub(r.p), product: r.product }))
}

/** Portions of the given products (or all of his), ordered by grams. */
export async function listPortions(uid: string, productIds?: string[]) {
  const t = schema.productPortions
  if (productIds && !productIds.length) return []
  const rows = await useDb().select().from(t)
    .where(and(eq(t.userId, uid), productIds ? inArray(t.productId, productIds) : undefined))
    .orderBy(asc(t.productId), asc(t.grams)).limit(300)
  return rows.map(pub)
}

/** Add or replace a portion (same product + name replaces the grams). Only on his own products. */
export async function setPortion(uid: string, input: z.infer<typeof portionSchema>) {
  const [prod] = await useDb().select({ id: schema.products.id }).from(schema.products)
    .where(and(eq(schema.products.userId, uid), eq(schema.products.id, input.product_id)))
  if (!prod) throw createError({ statusCode: 404, statusMessage: 'Product not found' })
  const t = schema.productPortions
  const grams = Math.round(input.grams * 10) / 10
  // same name in any case replaces the grams (and takes the new spelling)
  const [same] = await useDb().select({ id: t.id }).from(t)
    .where(and(eq(t.userId, uid), eq(t.productId, input.product_id), sql`lower(${t.name}) = lower(${input.name})`))
  const [row] = same
    ? await useDb().update(t).set({ name: input.name, grams, updatedAt: new Date() }).where(eq(t.id, same.id)).returning()
    : await useDb().insert(t).values({ userId: uid, productId: input.product_id, name: input.name, grams }).returning()
  return pub(row!)
}

export async function deletePortion(uid: string, id: string) {
  const t = schema.productPortions
  const [row] = await useDb().delete(t).where(and(eq(t.userId, uid), eq(t.id, id))).returning()
  if (!row) throw createError({ statusCode: 404, statusMessage: 'Portion not found' })
  return pub(row)
}

/** Delete by product + name (MCP: "forget my handful"). */
export async function deletePortionByName(uid: string, productId: string, name: string) {
  const t = schema.productPortions
  const [row] = await useDb().delete(t).where(and(eq(t.userId, uid), eq(t.productId, productId), sql`lower(${t.name}) = lower(${name})`)).returning()
  if (!row) throw createError({ statusCode: 404, statusMessage: 'Portion not found' })
  return pub(row)
}
