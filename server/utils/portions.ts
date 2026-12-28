import { and, asc, eq, inArray } from 'drizzle-orm'
import { z } from 'zod'

export const portionSchema = z.object({
  product_id: z.uuid(),
  name: z.string().trim().min(1).max(40),
  grams: z.number().min(1).max(5000),
})

const pub = (p: typeof schema.productPortions.$inferSelect) => ({ id: p.id, product_id: p.productId, name: p.name, grams: p.grams })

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
  const [row] = await useDb().insert(t).values({ userId: uid, productId: input.product_id, name: input.name, grams })
    .onConflictDoUpdate({ target: [t.productId, t.name], set: { grams, updatedAt: new Date() } }).returning()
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
  const [row] = await useDb().delete(t).where(and(eq(t.userId, uid), eq(t.productId, productId), eq(t.name, name))).returning()
  if (!row) throw createError({ statusCode: 404, statusMessage: 'Portion not found' })
  return pub(row)
}
