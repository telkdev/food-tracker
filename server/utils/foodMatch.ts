/**
 * Pure helpers for matching a food name to a known product and for sanity checks on per-100 g values.
 * DB lookups live in diary.ts (resolveItems); everything here is testable without a database.
 */

export interface Per100Like { kcal: number, p: number, f: number, c: number }

/** Lowercase, no diacritics, punctuation to spaces: "Twaróg chudy (Piątnica)" → "twarog chudy piatnica". */
export function normName(s: string) {
  return s.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '').replace(/ł/g, 'l')
    .replace(/[^\p{L}\p{N}%]+/gu, ' ').trim().replace(/\s+/g, ' ')
}

/** Words that carry meaning for matching (2+ letters or any number, e.g. "0%"). */
export function nameWords(s: string) {
  return normName(s).split(' ').filter(w => w.length >= 2 || /\d/.test(w))
}

/** Every word of the asked name is found in the candidate's name + brand (as a part of a word). */
export function coversAllWords(asked: string, candidate: string) {
  const words = nameWords(asked)
  if (!words.length) return false
  const hay = normName(candidate)
  return words.every(w => hay.includes(w))
}

const close = (a: number, b: number) => Math.abs(a - b) <= Math.max(3, 0.03 * Math.max(a, b))

/**
 * Choose a candidate without asking only when it is unambiguous:
 * - a candidate whose name is the asked name exactly (after normalising), or
 * - candidates covering every asked word all have practically the same values (then the first one).
 * Otherwise null: the caller returns the candidates for Claude or the user to pick.
 */
export function pickConfident<T extends { name: string, brand?: string | null, per100: Per100Like }>(asked: string, candidates: T[]): T | null {
  const n = normName(asked)
  const exact = candidates.find(c => normName(c.name) === n)
  if (exact) return exact
  const covering = candidates.filter(c => coversAllWords(asked, `${c.name} ${c.brand ?? ''}`))
  if (!covering.length) return null
  // one asked word ("творог") is too vague to pick for him, unless only one product matches it
  if (nameWords(asked).length < 2 && covering.length > 1) return null
  const first = covering[0]!
  return covering.every(c => close(c.per100.kcal, first.per100.kcal) && Math.abs(c.per100.p - first.per100.p) <= 1.5) ? first : null
}

const COOKED = /(варен|варён|отвар|готов|сварен|зварен|відвар|cooked|boiled|gotowan|ugotowan)/
const RAW = /(сух|сыр(ая|ой|ые)|сир(ий|а|і)( |$)|raw|dry|such|surow)/
const GRAIN = /(греч|рис|макарон|паст|спагет|овсян|вівсян|булгур|киноа|кіноа|перлов|пшен|кус ?кус|kasz|ryz|makaron|pasta|spaghetti|rice|buckwheat|oat|quinoa|bulgur|couscous)/

/**
 * Warnings (not errors) for per-100 g values that look wrong:
 * - kcal far from 4·protein + 4·carbs + 9·fat (labels round, fibre and polyols shift it, so 20 % or 30 kcal is allowed);
 * - a grain named cooked with dry-grain kcal, or named dry with cooked kcal.
 */
export function checkPer100(name: string, v: Per100Like): string[] {
  const out: string[] = []
  const est = 4 * v.p + 4 * v.c + 9 * v.f
  if (Math.abs(v.kcal - est) > Math.max(30, 0.2 * Math.max(v.kcal, est))) {
    out.push(`kcal ${v.kcal} per 100 g does not fit the macros (4·P + 4·C + 9·F ≈ ${Math.round(est)}): check the values`)
  }
  const n = normName(name)
  if (GRAIN.test(n)) {
    if (COOKED.test(n) && v.kcal > 250) out.push(`named cooked, but ${v.kcal} kcal per 100 g is the dry value (cooked grains are about 90–180): use cooked values or fix the name`)
    else if (RAW.test(n) && !COOKED.test(n) && v.kcal < 200) out.push(`named dry/raw, but ${v.kcal} kcal per 100 g is a cooked value (dry grains are about 330–390)`)
  }
  return out
}

/** Median of the finite numbers (null when none). */
export function median(xs: (number | null | undefined)[]) {
  const v = xs.filter((x): x is number => typeof x === 'number' && Number.isFinite(x)).sort((a, b) => a - b)
  if (!v.length) return null
  const m = Math.floor(v.length / 2)
  return v.length % 2 ? v[m]! : (v[m - 1]! + v[m]!) / 2
}

/** Value at a quantile (0–1) by nearest rank, for a "from–to" range that ignores outliers. */
export function quantile(xs: number[], q: number) {
  const v = [...xs].sort((a, b) => a - b)
  if (!v.length) return null
  return v[Math.min(v.length - 1, Math.max(0, Math.round(q * (v.length - 1))))]!
}

/**
 * Weight of one piece in grams from Open Food Facts fields:
 * serving_quantity when it looks like one piece, else the pack weight divided by a piece count in `quantity`
 * ("320 g (4 stk.)", "4 szt. 240 g", "2 x 45 g"). Null when it can't be told.
 */
export function pieceWeight(h: { serving_quantity?: unknown, product_quantity?: unknown, quantity?: unknown }) {
  const serving = Number(h.serving_quantity)
  if (Number.isFinite(serving) && serving >= 10 && serving <= 500) return serving
  const q = typeof h.quantity === 'string' ? h.quantity.toLowerCase() : ''
  const times = q.match(/(\d+)\s*[x×]\s*(\d+(?:[.,]\d+)?)\s*g/)
  if (times) return Number(times[2]!.replace(',', '.'))
  const count = q.match(/(\d+)\s*(szt|stk|pcs|pieces|piece|units|unit|st\b|шт)/)
  const total = Number(h.product_quantity) || Number(q.match(/(\d+(?:[.,]\d+)?)\s*g\b/)?.[1]?.replace(',', '.'))
  if (count && Number(count[1]) > 0 && Number.isFinite(total) && total > 0) {
    const g = total / Number(count[1])
    return g >= 10 && g <= 500 ? Math.round(g) : null
  }
  return null
}
