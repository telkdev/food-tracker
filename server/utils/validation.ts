import { z } from 'zod'

export const isoDate = z.string().refine(isIsoDate, 'expected a date as YYYY-MM-DD')
export const mealSchema = z.enum(['breakfast', 'lunch', 'dinner', 'snack'])
export const entrySourceSchema = z.enum(['label', 'off', 'generic', 'estimate', 'lifesum'])
export const gramsBasisSchema = z.enum(['weighed', 'package', 'pieces', 'eyeball'])
export const productSourceSchema = z.enum(['label', 'off', 'generic', 'estimate'])
/** null = back to the category guessed from the name */
export const categorySchema = z.enum(['healthy', 'regular', 'fastfood', 'junk', 'sweet', 'processed'])

export const per100Schema = z.object({
  kcal: z.number().min(0).max(950).describe('kcal per 100 g'),
  p: z.number().min(0).max(100).describe('protein g per 100 g'),
  f: z.number().min(0).max(100).describe('fat g per 100 g'),
  c: z.number().min(0).max(100).describe('carbohydrates g per 100 g'),
  // optional extras; omitted = unknown
  fiber: z.number().min(0).max(100).optional().describe('fiber g per 100 g'),
  sugar: z.number().min(0).max(100).optional().describe('sugars (total) g per 100 g'),
  salt: z.number().min(0).max(100).optional().describe('salt g per 100 g (sodium × 2.5)'),
}).refine(v => v.p + v.f + v.c <= 105, 'protein + fat + carbs cannot exceed 100 g per 100 g')
  .refine(v => v.sugar === undefined || v.sugar <= v.c + 1, 'sugars are part of carbs: sugar cannot exceed carbs')

export const logItemSchema = z.object({
  name: z.string().trim().min(1).max(200),
  grams: z.number().positive().max(5000),
  product_id: z.uuid().optional(),
  // other names to look it up by when sent without product_id and per100 (e.g. Polish names of a Russian one)
  aliases: z.array(z.string().trim().min(2).max(100)).max(3).optional(),
  per100: per100Schema.optional(),
  source: entrySourceSchema.optional(),
  grams_basis: gramsBasisSchema.optional(),
  note: z.string().max(500).optional(),
  category: categorySchema.optional(),
})

export const logFoodSchema = z.object({
  date: isoDate.optional(),
  meal: mealSchema.optional(),
  items: z.array(logItemSchema).min(1).max(30),
})

export const updateEntrySchema = z.object({
  grams: z.number().positive().max(5000).optional(),
  meal: mealSchema.optional(),
  date: isoDate.optional(),
  note: z.string().max(500).nullable().optional(),
  name: z.string().trim().min(1).max(200).optional(),
  grams_basis: gramsBasisSchema.nullable().optional(),
  /** set by hand; null = guessed again. Also applies to the entry's product and its other entries (or same-name entries). */
  category: categorySchema.nullable().optional(),
})

export const upsertProductSchema = z.object({
  name: z.string().trim().min(1).max(200),
  brand: z.string().trim().max(200).optional(),
  barcode: z.string().optional(),
  per100: per100Schema,
  source: productSourceSchema,
  note: z.string().max(500).optional(),
  /** set by hand; null = guessed from the name; omitted = unchanged */
  category: categorySchema.nullable().optional(),
})

export const goalsSchema = z.object({
  kcal_goal: z.number().int().min(800).max(8000).optional(),
  p_goal: z.number().int().min(0).max(1000).nullable().optional(),
  f_goal: z.number().int().min(0).max(1000).nullable().optional(),
  c_goal: z.number().int().min(0).max(2000).nullable().optional(),
  /** null = suggested from the profile */
  water_goal_ml: z.number().int().min(500).max(6000).nullable().optional(),
  /** visible to other users in the Rating tab */
  show_in_rating: z.boolean().optional(),
  /** language of the coach PDF report */
  report_lang: z.enum(['uk', 'ru', 'en']).optional(),
})

export const prefKeySchema = z.string().regex(/^[a-z0-9_]{1,40}$/, 'key: 1–40 chars of a-z, 0-9, _')
export const setPreferenceSchema = z.object({
  key: prefKeySchema,
  text: z.string().trim().min(1).max(500).nullable(),
})

export const saveMealSchema = z.object({
  id: z.uuid().optional(),
  name: z.string().trim().min(1).max(100),
  default_meal: mealSchema.optional(),
  items: z.array(z.object({
    name: z.string().trim().min(1).max(200),
    grams: z.number().positive().max(5000),
    product_id: z.uuid().optional(),
    per100: per100Schema.optional(),
    source: entrySourceSchema.optional(),
  })).min(1).max(30).optional(),
  from: z.object({ date: isoDate, meal: mealSchema }).optional(),
}).refine(v => !!v.items !== !!v.from, 'give either items or from (date + meal)')

export const logMealSchema = z.object({
  meal_id: z.uuid(),
  date: isoDate.optional(),
  meal: mealSchema.optional(),
  scale: z.number().positive().max(5).optional(),
  // "as usual but 100 g rice, no bread": per-item grams that replace the (scaled) usual grams; 0 leaves the item out
  changes: z.array(z.object({ item: z.string().min(1).max(200), grams: z.number().min(0).max(5000) })).max(30).optional(),
})

export type SetPreferenceInput = z.infer<typeof setPreferenceSchema>
export type SaveMealInput = z.infer<typeof saveMealSchema>
export type LogMealInput = z.infer<typeof logMealSchema>
export type LogFoodInput = z.infer<typeof logFoodSchema>
export type UpdateEntryInput = z.infer<typeof updateEntrySchema>
export type UpsertProductInput = z.infer<typeof upsertProductSchema>
export type GoalsInput = z.infer<typeof goalsSchema>

/** Streak carried over from another app: `days` days ending on `until` (the last day logged there). days 0 clears it. */
export const streakCarrySchema = z.object({
  days: z.number().int().min(0).max(3650),
  until: isoDate.nullable(),
}).refine(c => c.days === 0 || c.until !== null, { message: 'until is required when days > 0', path: ['until'] })
export type StreakCarryInput = z.infer<typeof streakCarrySchema>

/** zod error → 400 */
export function parseOr400<T>(schema: z.ZodType<T>, data: unknown): T {
  const r = schema.safeParse(data)
  if (!r.success) throw createError({ statusCode: 400, statusMessage: 'Invalid input', data: z.treeifyError(r.error) })
  return r.data
}
