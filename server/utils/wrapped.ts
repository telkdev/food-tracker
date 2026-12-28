/**
 * Year recap ("Wrapped"): a few fun, true numbers from one year of the diary. Pure: fed by getWrapped below.
 * Idea from akutishevsky/nutrition-mcp (MIT); the numbers are chosen for this app.
 */
export interface WrappedEntry { date: string, meal: string, name: string, key: string | null, grams: number, kcal: number, p: number, category: string }

const addDays = (d: string, k: number) => new Date(Date.parse(`${d}T12:00:00Z`) + k * 86400_000).toISOString().slice(0, 10)
const r0 = (x: number) => Math.round(x)
const r1 = (x: number) => Math.round(x * 10) / 10

export function longestStreak(dates: string[]) {
  const set = [...new Set(dates)].sort()
  let best = 0, bestEnd: string | null = null, run = 0, prev: string | null = null
  for (const d of set) {
    run = prev && addDays(prev, 1) === d ? run + 1 : 1
    if (run > best) { best = run; bestEnd = d }
    prev = d
  }
  return { days: best, from: bestEnd ? addDays(bestEnd, -(best - 1)) : null, to: bestEnd }
}

export function buildWrapped(input: {
  year: number, goalKcal: number, entries: WrappedEntry[], water: { date: string, ml: number }[], weights: { date: string, kg: number }[]
}) {
  const { entries: es } = input
  const byDay = new Map<string, number>()
  for (const e of es) byDay.set(e.date, (byDay.get(e.date) ?? 0) + e.kcal)
  const days = [...byDay.entries()].sort((a, b) => a[0].localeCompare(b[0]))
  const full = days.filter(([, k]) => k >= input.goalKcal * 0.4)
  const totalKcal = es.reduce((a, e) => a + e.kcal, 0)

  // foods grouped by product (or name when there is none)
  const foods = new Map<string, { name: string, times: number, grams: number, kcal: number, p: number }>()
  for (const e of es) {
    const k = e.key ?? `n:${e.name.trim().toLowerCase()}`
    const g = foods.get(k) ?? { name: e.name, times: 0, grams: 0, kcal: 0, p: 0 }
    g.times++; g.grams += e.grams; g.kcal += e.kcal; g.p += e.p
    foods.set(k, g)
  }
  const list = [...foods.values()]
  const top = [...list].sort((a, b) => b.times - a.times || b.kcal - a.kcal).slice(0, 5)
    .map(f => ({ name: f.name, times: f.times, kg: r1(f.grams / 1000), g: r0(f.grams) }))
  const proteinHero = [...list].sort((a, b) => b.p - a.p)[0]

  const mealKcal: Record<string, number> = {}
  for (const e of es) mealKcal[e.meal] = (mealKcal[e.meal] ?? 0) + e.kcal
  const catKcal: Record<string, number> = {}
  for (const e of es) catKcal[e.category] = (catKcal[e.category] ?? 0) + e.kcal
  const pct = (x: number) => totalKcal ? r0(x / totalKcal * 100) : 0

  const biggest = days.length ? days.reduce((a, b) => (b[1] > a[1] ? b : a)) : null
  const onTarget = full.filter(([, k]) => Math.abs(k - input.goalKcal) <= input.goalKcal * 0.1).length
  const ws = [...input.weights].sort((a, b) => a.date.localeCompare(b.date))
  const waterMl = input.water.reduce((a, w) => a + w.ml, 0)

  return {
    year: input.year,
    first_date: days[0]?.[0] ?? null,
    logged_days: days.length,
    entries: es.length,
    distinct_foods: list.length,
    total_kcal: r0(totalKcal),
    avg_kcal: full.length ? r0(full.reduce((a, [, k]) => a + k, 0) / full.length) : null,
    protein_kg: r1(es.reduce((a, e) => a + e.p, 0) / 1000),
    on_target_days: onTarget,
    full_days: full.length,
    longest_streak: longestStreak(days.map(([d]) => d)),
    top_foods: top,
    protein_hero: proteinHero && proteinHero.p > 0 ? { name: proteinHero.name, protein_g: r0(proteinHero.p) } : null,
    biggest_day: biggest ? { date: biggest[0], kcal: r0(biggest[1]) } : null,
    meal_pct: Object.fromEntries(Object.entries(mealKcal).map(([k, v]) => [k, pct(v)])),
    category_pct: Object.fromEntries(Object.entries(catKcal).map(([k, v]) => [k, pct(v)])),
    water_l: r1(waterMl / 1000),
    water_days: new Set(input.water.map(w => w.date)).size,
    weight: ws.length >= 2 ? { from: ws[0]!, to: ws.at(-1)!, change: r1(ws.at(-1)!.kg - ws[0]!.kg) } : null,
  }
}

export type Wrapped = ReturnType<typeof buildWrapped>

/** Year shown when none is asked for: in January the recap of the year that just ended (local date, YYYY-MM-DD). */
export function defaultWrappedYear(today: string) {
  const y = Number(today.slice(0, 4))
  return today.slice(5, 7) === '01' ? y - 1 : y
}
