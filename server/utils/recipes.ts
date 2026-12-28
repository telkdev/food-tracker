import { and, desc, eq, inArray } from 'drizzle-orm'
import { z } from 'zod'
import type { RecipeItemRow } from '../db/schema'
import { recipePer100 } from '../../shared/recipe'

export const saveRecipeSchema = z.object({
  /** re-cook / fix an existing recipe; without it a new recipe (and its product) is created */
  recipe_id: z.uuid().optional(),
  name: z.string().trim().min(1).max(200).optional(),
  cooked_grams: z.number().min(20).max(30000),
  /** required for a new recipe; for an existing one, omit to keep the ingredients (a new batch of the same dish) */
  items: z.array(logItemSchema).min(1).max(40).optional(),
}).refine(v => v.recipe_id || (v.name && v.items), 'a new recipe needs name and items')
export type SaveRecipeInput = z.infer<typeof saveRecipeSchema>

/** Resolve ingredients like log_food does: product_id, per100 + source, or name only (his products, past entries). */
async function resolveIngredients(uid: string, list: NonNullable<SaveRecipeInput['items']>) {
  const { items, needsChoice } = await resolveItems(uid, list)
  const ids = items.map(i => i.product_id).filter(Boolean) as string[]
  const prods = ids.length ? await useDb().select().from(schema.products).where(and(eq(schema.products.userId, uid), inArray(schema.products.id, ids))) : []
  const byId = new Map(prods.map(p => [p.id, p]))
  const rows: RecipeItemRow[] = items.map((item, i) => {
    const prod = item.product_id ? byId.get(item.product_id) : undefined
    if (item.product_id && !prod) throw createError({ statusCode: 400, statusMessage: `items[${i}]: product ${item.product_id} not found` })
    const per100 = prod ? per100Of(prod) : item.per100
    if (!per100) throw createError({ statusCode: 400, statusMessage: `items[${i}] (${item.name}): give product_id or per100` })
    const source = item.source ?? prod?.source
    if (!source) throw createError({ statusCode: 400, statusMessage: `items[${i}] (${item.name}): source is required without product_id` })
    return { name: item.name, grams: item.grams, product_id: prod?.id ?? null, per100, source }
  })
  return { rows, needsChoice }
}

/** The dish's product source: estimate if any ingredient was a guess, else generic (computed, not from a label). */
const dishSource = (rows: RecipeItemRow[]) => rows.some(r => r.source === 'estimate') ? 'estimate' as const : 'generic' as const

function computeOr400(rows: RecipeItemRow[], cooked: number) {
  const r = recipePer100(rows, cooked)
  const v = r.per100
  if (v.kcal > 950 || v.p > 100 || v.f > 100 || v.c > 100 || v.p + v.f + v.c > 105) {
    throw createError({ statusCode: 400, statusMessage: `cooked ${cooked} g is too little for these ingredients (${v.kcal} kcal per 100 g): check the cooked weight` })
  }
  return r
}

export async function saveRecipe(uid: string, input: SaveRecipeInput) {
  const db = useDb()
  const existing = input.recipe_id ? await getRecipeRow(uid, input.recipe_id) : null
  let rows = existing?.recipe.items ?? []
  if (input.items) {
    const res = await resolveIngredients(uid, input.items)
    if (res.needsChoice.length) {
      return { saved: false as const, needs_choice: res.needsChoice, hint: 'Nothing saved: resolve these ingredients (product_id, or per100 + source) and call save_recipe again with all items.' }
    }
    rows = res.rows
  }
  const calc = computeOr400(rows, input.cooked_grams)
  const name = input.name ?? existing!.product.name
  const productValues = { name, ...per100Cols(calc.per100), source: dishSource(rows), note: `Recipe: ${calc.raw_grams} g in, ${calc.cooked_grams} g cooked` }

  const result = await db.transaction(async (tx) => {
    if (existing) {
      const [p] = await tx.update(schema.products).set({ ...productValues, updatedAt: new Date() })
        .where(and(eq(schema.products.userId, uid), eq(schema.products.id, existing.product.id))).returning().catch(dbError)
      const [r] = await tx.update(schema.recipes).set({ cookedGrams: calc.cooked_grams, items: rows, updatedAt: new Date() })
        .where(eq(schema.recipes.id, existing.recipe.id)).returning()
      return { p: p!, r: r! }
    }
    const [p] = await tx.insert(schema.products).values({ userId: uid, brand: null, barcode: null, ...productValues }).returning().catch(dbError)
    const [r] = await tx.insert(schema.recipes).values({ userId: uid, productId: p!.id, cookedGrams: calc.cooked_grams, items: rows }).returning()
    return { p: p!, r: r! }
  })
  return {
    saved: true as const,
    recipe: publicRecipe(result.r, result.p),
    raw_grams: calc.raw_grams, yield: calc.yield, total_kcal: calc.total_kcal,
    ...(calc.warnings.length ? { warnings: calc.warnings } : {}),
  }
}

async function getRecipeRow(uid: string, id: string) {
  const [row] = await useDb().select({ recipe: schema.recipes, product: schema.products }).from(schema.recipes)
    .innerJoin(schema.products, eq(schema.products.id, schema.recipes.productId))
    .where(and(eq(schema.recipes.userId, uid), eq(schema.recipes.id, id)))
  if (!row) throw createError({ statusCode: 404, statusMessage: 'Recipe not found' })
  return row
}

function publicRecipe(r: typeof schema.recipes.$inferSelect, p: typeof schema.products.$inferSelect) {
  return {
    id: r.id, product_id: p.id, name: p.name, cooked_grams: r.cookedGrams,
    per100: per100Of(p), source: p.source,
    items: r.items.map(i => ({ name: i.name, grams: i.grams, product_id: i.product_id, kcal: Math.round(i.per100.kcal * i.grams / 100) })),
    updated_at: r.updatedAt,
  }
}

export async function getRecipe(uid: string, id: string) {
  const { recipe, product } = await getRecipeRow(uid, id)
  return publicRecipe(recipe, product)
}

export async function listRecipes(uid: string) {
  const rows = await useDb().select({ recipe: schema.recipes, product: schema.products }).from(schema.recipes)
    .innerJoin(schema.products, eq(schema.products.id, schema.recipes.productId))
    .where(eq(schema.recipes.userId, uid)).orderBy(desc(schema.recipes.updatedAt))
  return rows.map(r => publicRecipe(r.recipe, r.product))
}
