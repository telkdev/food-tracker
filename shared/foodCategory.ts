/**
 * Food category: one per food, for "how much of today was healthy / fast food / sweets".
 *
 * Pure and read-time only, like the fiber/sugar/salt estimates: nothing is stored. The food type from the name
 * (shared/nutrientDefaults.ts) picks the category, fast-food dishes and chains are split off the generic "dish",
 * and a nutrient rule catches sweet foods the name doesn't give away (сгущёнка, глазированный сырок).
 */
import { estimateExtras, foodType, w } from './nutrientDefaults'

export type FoodCategory = 'healthy' | 'regular' | 'fastfood' | 'sweet' | 'processed'
export const FOOD_CATEGORIES: FoodCategory[] = ['healthy', 'regular', 'fastfood', 'sweet', 'processed']

export interface CategoryInput { name: string, kcal: number, c: number, sugar?: number | null }

// chains and delivery first: "McDonald's салат" is still fast food
const CHAIN = w('макдо|мак(?:дак|авто)|mcdonald|kfc|кфс|burger king|бургер кинг|subway|сабвей|домино|domino|pizza hut|пицца хат|max premium|popeyes|taco bell|wendy|five guys|дони?ер|döner|doner')
// fast-food dishes inside the generic "dish" type; soups, stews and plov stay regular
const FAST_DISH = w('пицц|бургер|чизбургер|smash|хот-?дог|шаурм|шаверм|кебаб|наггетс|стрипс|крылышк|pizz|burger|cheeseburger|hot ?dog|kebab|kebap|nugget|strips|wings|zapiekank|quesadill|кесадиль|начос|nachos')
const FRIES = w('фри(?!\\p{L})|картофель фри|frytk|fries')

const BY_TYPE: Record<string, FoodCategory> = {
  'drink0': 'healthy',
  'oil': 'healthy',
  'avocado': 'healthy',
  'guacamole': 'healthy',
  'fruit': 'healthy',
  'vegetable': 'healthy',
  'legumes': 'healthy',
  'nuts': 'healthy',
  'grain-whole': 'healthy',
  'bread-whole': 'healthy',
  'meat-fish': 'healthy',
  'egg': 'healthy',
  'dairy': 'healthy',
  'sweets': 'sweet',
  'sugar': 'sweet',
  'sweet-drink': 'sweet',
  'chips': 'processed',
  'cured-meat': 'processed',
}

/** Sugar is at least 20 g per 100 g and a third of the energy: a sweet, whatever the name says. */
function isSweet(f: CategoryInput) {
  const sugar = f.sugar ?? estimateExtras(f).sugar
  return f.kcal > 0 && sugar >= 20 && sugar * 4 / f.kcal >= 0.3
}

export function foodCategory(f: CategoryInput): FoodCategory {
  if (CHAIN.test(f.name) || FRIES.test(f.name)) return 'fastfood'
  const type = foodType(f.name).type
  if (type === 'dish' && FAST_DISH.test(f.name)) return 'fastfood'
  // dried fruit and juice-sweet fruit stay fruit
  if (type !== 'fruit' && isSweet(f)) return 'sweet'
  return BY_TYPE[type] ?? 'regular'
}

/** kcal eaten per category (rounded to whole kcal); every category is present. */
export function categoryKcal(rows: { kcal: number | null, category: FoodCategory }[]) {
  const out = Object.fromEntries(FOOD_CATEGORIES.map(c => [c, 0])) as Record<FoodCategory, number>
  for (const r of rows) out[r.category] += r.kcal ?? 0
  for (const c of FOOD_CATEGORIES) out[c] = Math.round(out[c])
  return out
}
