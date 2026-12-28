export type Meal = 'breakfast' | 'lunch' | 'dinner' | 'snack'
export const MEALS: Meal[] = ['breakfast', 'lunch', 'dinner', 'snack']
export type EntrySource = 'label' | 'off' | 'generic' | 'estimate' | 'lifesum'
export type ProductSource = 'label' | 'off' | 'generic' | 'estimate'

/** fiber / sugar (total sugars) / salt are optional: left out when unknown */
export interface Per100 { kcal: number, p: number, f: number, c: number, fiber?: number, sugar?: number, salt?: number }
export type ExtraKey = 'fiber' | 'sugar' | 'salt'
export type FoodCategory = 'healthy' | 'regular' | 'fastfood' | 'junk' | 'sweet' | 'processed'
export const FOOD_CATEGORIES: FoodCategory[] = ['healthy', 'regular', 'fastfood', 'junk', 'sweet', 'processed']
export const CATEGORY_KEY = { healthy: 'catHealthy', regular: 'catRegular', fastfood: 'catFastfood', junk: 'catJunk', sweet: 'catSweet', processed: 'catProcessed' } as const
/** grams eaten and the share of the day's kcal they are known for (0–1) */
export type Extras = Record<ExtraKey, { g: number, coverage: number }>
export interface Totals { kcal: number, p: number, f: number, c: number }

export interface Entry {
  id: string
  /** user id of a connected person who wrote it into this diary */
  logged_by?: string
  date?: string
  meal?: Meal
  name: string
  grams: number
  per100: Per100
  kcal: number | null
  p: number | null
  f: number | null
  c: number | null
  /** grams; unknown values are estimated by food type on the server (listed in extras_est) */
  fiber?: number
  sugar?: number
  salt?: number
  /** which of fiber / sugar / salt are estimated by food type, not real values */
  extras_est?: ExtraKey[]
  /** healthy, regular, fast food, junk, sweet or processed: set by hand (category_manual) or guessed on the server */
  category?: FoodCategory
  /** where the grams came from; eyeball = guessed. Missing = not said */
  grams_basis?: 'weighed' | 'package' | 'pieces' | 'eyeball'
  category_manual?: boolean
  source: EntrySource
  note: string | null
  product_id: string | null
  logged_at: string
}

export interface Day {
  date: string
  goal: { kcal: number, p: number | null, f: number | null, c: number | null }
  totals: Totals
  extras?: Extras
  /** daily reference values: fiber minimum, sugar and salt limits */
  extras_goal?: Record<ExtraKey, number>
  /** kcal eaten per food category */
  categories?: Record<FoodCategory, number>
  remaining_kcal: number
  estimate_kcal?: number
  /** kcal from entries whose grams were guessed */
  grams_guessed_kcal?: number
  streak?: Streak
  water: Water
  meals: Record<Meal, { totals: Totals, entries: Entry[] }>
}

/** Water drunk on one day (sum of taps) and the goal in force. */
export interface Water {
  date: string
  ml: number
  goal_ml: number
  /** set by hand in Settings; false = suggested from weight and activity */
  goal_manual: boolean
  logs: { id: string, ml: number, logged_at: string }[]
}

/** Consecutive days with at least one entry, as of today. */
export interface Streak { days: number, today_logged: boolean, since: string | null, carried: number, milestone: boolean, next_milestone: number }

export interface RangeDay { date: string, kcal: number, p: number, f: number, c: number, entries: number }
export interface Range { from: string, to: string, goal_kcal: number, logged_days: number, avg_kcal_logged_days: number | null, days: RangeDay[] }

/** PATCH body that puts an entry back as it was before an edit (category only when the edit changed it). */
export type EntryUndo = { grams: number, meal: Meal, note: string | null, grams_basis: Entry['grams_basis'] | null, category?: FoodCategory | null }

export interface Product {
  id: string
  name: string
  brand: string | null
  barcode: string | null
  per100: Per100
  source: ProductSource
  note?: string | null
  category?: FoodCategory
  category_manual?: boolean
  /** set when the product is a home recipe (Products list only) */
  recipe_id?: string | null
}

export interface SearchResult {
  origin: 'my_products' | 'open_food_facts'
  id: string | null
  name: string
  brand: string | null
  barcode: string | null
  per100: Per100 | null
  source: ProductSource
}

export interface Settings {
  kcalGoal: number
  pGoal: number | null
  fGoal: number | null
  cGoal: number | null
  timezone: string
  streakCarryDays: number
  streakCarryUntil: string | null
  today: string
  /** greeting name; null when none is set */
  name?: string | null
  /** manual water goal; null = the suggestion below */
  waterGoalMl?: number | null
  water_auto?: { ml: number, basis: 'weight' | 'sex' | 'default', training_day_extra_ml: number }
  /** others can see me in the Rating tab */
  showInRating?: boolean
  /** language of the coach PDF report */
  reportLang?: 'uk' | 'ru' | 'en'
}

export type RatingPeriod = 'today' | 'yesterday' | 'week'
export interface RatingUser {
  id: string
  name: string
  me: boolean
  rank: number | null
  /** 0–100; null = nothing logged */
  score: number | null
  streak: number
  today_logged: boolean
  kcal_goal: number
  p_goal: number
  p_goal_auto: boolean
  /** day: totals; week: average over logged days */
  kcal: number
  p: number
  entries?: number
  logged_days?: number
  on_target_days?: number
  days?: { date: string, score: number | null }[]
  top: string[]
}
export interface Rating { period: RatingPeriod, today: string, from: string, to: string, hidden_me: boolean, users: RatingUser[] }
export interface RatingPerson {
  id: string
  name: string
  me: boolean
  today: string
  date: string
  streak: number
  goal: { kcal: number, p: number, p_auto: boolean }
  totals: Totals
  score: number | null
  meals: { meal: Meal, kcal: number, entries: { name: string, grams: number, kcal: number, p: number, estimate: boolean }[] }[]
  days: { date: string, kcal: number, score: number | null }[]
}

/** Something that can be logged: a saved product, an OFF hit, a recent entry or a manual item. */
export interface Pickable {
  key: string
  name: string
  brand?: string | null
  barcode?: string | null
  per100: Per100
  source: EntrySource
  product_id?: string | null
  /** OFF hit or manual item that should be saved to My products before logging */
  saveAsProduct?: boolean
  lastGrams?: number
  origin: 'my_products' | 'open_food_facts' | 'recent' | 'manual'
}

/** Food planned ahead (GET /api/planned): not in day totals until eaten. */
export interface PlannedItem { id: string, date: string, meal: Meal, name: string, grams: number, product_id: string | null, per100: Per100, source: string, kcal: number }

export interface SavedMealItem { name: string, grams: number, product_id: string | null, per100: Per100, source: EntrySource }
export interface SavedMeal { id: string, name: string, default_meal: Meal | null, items: SavedMealItem[], kcal: number }
export interface Preference { key: string, text: string }

/** GET /api/weights: weigh-ins with the trend, rate vs the goal's band, real expenditure (shared/weight.ts). */
export interface WeightSummary {
  today: string
  last: { date: string, kg: number } | null
  weighed_today: boolean
  days_since: number | null
  trend_kg: number | null
  points: { date: string, kg: number, trend: number }[]
  goal_kcal: number
  goal_type: 'recomp' | 'cut' | 'bulk'
  check: {
    goal_type: 'recomp' | 'cut' | 'bulk'
    per_week_kg: number, per_week_pct: number, band_kg: [number, number]
    verdict: 'in' | 'below' | 'above'
    suggest_kcal: number | null
  } | null
  expenditure:
    | { status: 'collecting', weigh_ins: number, weigh_ins_need: number, span_days: number, span_need: number, complete_days: number, coverage_pct: number, coverage_need_pct: number }
    | { status: 'rough' | 'ready', kcal: number, lo: number, hi: number, ate: number, complete_days: number, window_days: number, weigh_ins: number, from: string, to: string }
}
