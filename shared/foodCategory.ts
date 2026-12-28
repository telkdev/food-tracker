/**
 * Food category: one per food, for "how much of today was healthy / fast food / sweets".
 *
 * Pure and read-time only, like the fiber/sugar/salt estimates: nothing is stored. The food type from the name
 * (shared/nutrientDefaults.ts) picks the category, fast-food dishes and chains are split off the generic "dish",
 * and a nutrient rule catches sweet foods the name doesn't give away (сгущёнка, глазированный сырок).
 */
import { estimateExtras, foodType, w } from './nutrientDefaults'

export type FoodCategory = 'healthy' | 'regular' | 'fastfood' | 'junk' | 'sweet' | 'processed'
/** Order = how they are shown, best first. */
export const FOOD_CATEGORIES: FoodCategory[] = ['healthy', 'regular', 'fastfood', 'junk', 'sweet', 'processed']
export const isFoodCategory = (v: unknown): v is FoodCategory => FOOD_CATEGORIES.includes(v as FoodCategory)

export interface CategoryInput { name: string, kcal: number, c: number, sugar?: number | null }

/*
 * fastfood = an ordinary fast-food meal: burger, pizza, shawarma, kebab, hot dog, a chain's sandwich.
 * junk     = deep-fried and ultra-processed snacks with little else: fries, nuggets, wings, chips, crackers,
 *            instant noodles. Sweets and sugary drinks are their own category (sweet).
 * processed = sausages, ham, bacon, pâté.
 */
const JUNK = w('фри(?!\\p{L})|картофель фри|frytk|fries|наггетс|nugget|стрипс|strips|крылышк|wings|скрыдл|чебурек|беляш|корн-?дог|corn ?dog|доширак|роллтон|ролтон|мівін|мивин|бп лапш|лапш\\p{L}* быстр|zupk\\p{L}* chińsk|vifon|instant noodle|cup noodle')
// chains: "McDonald's салат" is still fast food (fries and nuggets from them are junk, checked first)
const CHAIN = w('макдо|мак(?:дак|авто)|mcdonald|kfc|кфс|burger king|бургер кинг|subway|сабвей|домино|domino|pizza hut|пицца хат|max premium|popeyes|taco bell|wendy|five guys|дони?ер|döner|doner')
// fast-food dishes in Russian, Ukrainian, Polish and English, whatever food type the name also hits
// ("Піца з шинкою" is pizza, not ham); soups, stews, plov, pad thai stay regular
const FAST_DISH = w('пицц|піц|бургер|гамбургер|чизбургер|чізбургер|smash|хот-?дог|шаурм|шаверм|кебаб|pizz|burger|hamburger|cheeseburger|hot ?dog|kebab|kebap|zapiekank|quesadill|кесадиль|кесаділь|начос|nachos')
// an ingredient for one ("соус для пиццы", "ciasto do pizzy", "сир для піци") is not the dish
const FOR_DISH = /(?<!\p{L})(?:для|do|for)(?!\p{L})|(?<!\p{L})(?:соус|sos(?!\p{L})|sauce|тест|тіст|ciast|dough|мук|борошн|mąk|flour|приправ|przypraw|seasoning)/iu
// a croissant or puff pastry with ham, cheese or vegetables is a sandwich, not a sweet
const PASTRY = w('круассан|croissant|rogal|слойк|francuskie|ciasto francusk')
const SAVORY = w('ветчин|шинк|хамон|прошут|салям|чоризо|jamón|jamon|prosciutt|salami|chorizo|сыр|сир(?!о)|курин|куриц|индейк|бекон|лосос|тунец|яйц|овощ|шпинат|грибы|szynk|ser(?!ek|n)|kurczak|indyk|boczek|łosoś|szpinak|warzyw|ham|cheese|chicken|turkey|bacon|salmon|tuna|egg|spinach|vegetable')

// savoury pies and dumplings: the filling word (капуста, картошка) must not make them a vegetable
const PIE = w('пирож|пиріж|пирог|пиріг|вареник|пельмен|манты|хинкал|pierog|pieróg|uszk|kołdun|dumpling')
// glazed curd bars and the like: sweet even when sugar is unknown (dairy would win otherwise); processed cheese (плавленый сырок) is not
const SWEET_NAME = w('сырок|сирок|глазирован|глазурован|в глазури|в глазурі|w polewie|glazurowan|glazed')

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
  'chips': 'junk',
  'cured-meat': 'processed',
}

/** Sugar is at least 20 g per 100 g and a third of the energy: a sweet, whatever the name says. */
function isSweet(f: CategoryInput) {
  const sugar = f.sugar ?? estimateExtras(f).sugar
  return f.kcal > 0 && sugar >= 20 && sugar * 4 / f.kcal >= 0.3
}

/** Category guessed from the name and values. A category set by hand (entries/products.category) wins over this. */
export function foodCategory(f: CategoryInput): FoodCategory {
  if (JUNK.test(f.name)) return 'junk'
  if (CHAIN.test(f.name)) return 'fastfood'
  if (PASTRY.test(f.name) && SAVORY.test(f.name)) return 'regular'
  if (FAST_DISH.test(f.name) && !FOR_DISH.test(f.name)) return 'fastfood'
  if (SWEET_NAME.test(f.name) && !/плавлен|topion/iu.test(f.name)) return 'sweet'
  if (PIE.test(f.name)) return isSweet(f) ? 'sweet' : 'regular'
  const type = foodType(f.name).type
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
