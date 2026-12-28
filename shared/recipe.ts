/**
 * Home recipes by the weight of the cooked pot. Pure; used by the server and tests.
 *
 * Raw ingredients are weighed as they go in; the finished dish is weighed once (pot minus the empty pot).
 * Per-100 g of the dish = sum of the ingredients' nutrients / cooked weight. Water that boils off or soaks
 * in changes the weight, not the nutrients, so this is right for soups, stews, rice and pasta alike, as long
 * as the cooked weight is the whole batch. A portion is then logged by its own weight on the plate.
 */

export type Per100 = { kcal: number, p: number, f: number, c: number, fiber?: number, sugar?: number, salt?: number }
export type RecipeItem = { name: string, grams: number, per100: Per100 }

const r1 = (v: number) => Math.round(v * 10) / 10
const r2 = (v: number) => Math.round(v * 100) / 100

/**
 * cooked / raw below this is almost always a typo (a missing zero, the dish weighed half-eaten).
 * No upper bound: water is usually not listed, so a soup is 5–8× its listed ingredients.
 */
export const YIELD_MIN = 0.3

export function recipeTotals(items: RecipeItem[]) {
  const sum = (k: keyof Per100) => items.reduce((a, i) => a + (i.per100[k] ?? 0) * i.grams / 100, 0)
  // an extra counts only when every ingredient has it; otherwise it would look smaller than it is
  const known = (k: 'fiber' | 'sugar' | 'salt') => items.every(i => i.per100[k] != null)
  return {
    raw_grams: r1(items.reduce((a, i) => a + i.grams, 0)),
    kcal: sum('kcal'), p: sum('p'), f: sum('f'), c: sum('c'),
    fiber: known('fiber') ? sum('fiber') : undefined,
    sugar: known('sugar') ? sum('sugar') : undefined,
    salt: known('salt') ? sum('salt') : undefined,
  }
}

export function recipePer100(items: RecipeItem[], cookedGrams: number) {
  if (!items.length) throw new Error('A recipe needs at least one ingredient')
  if (!(cookedGrams > 0)) throw new Error('Cooked weight must be above 0')
  const t = recipeTotals(items)
  const k = 100 / cookedGrams
  const per100: Per100 = {
    kcal: r1(t.kcal * k), p: r2(t.p * k), f: r2(t.f * k), c: r2(t.c * k),
    ...(t.fiber !== undefined ? { fiber: r2(t.fiber * k) } : {}),
    ...(t.sugar !== undefined ? { sugar: r2(t.sugar * k) } : {}),
    ...(t.salt !== undefined ? { salt: r2(t.salt * k) } : {}),
  }
  const ratio = t.raw_grams > 0 ? cookedGrams / t.raw_grams : 0
  const warnings: string[] = []
  if (ratio < YIELD_MIN) warnings.push(`cooked ${cookedGrams} g is only ${Math.round(ratio * 100)}% of the ${t.raw_grams} g that went in: check the cooked weight`)
  return {
    per100,
    raw_grams: t.raw_grams,
    cooked_grams: r1(cookedGrams),
    yield: r2(ratio),
    total_kcal: Math.round(t.kcal),
    warnings,
  }
}
