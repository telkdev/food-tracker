import { checkPer100, median, pieceWeight, quantile } from './foodMatch'

/**
 * Open Food Facts client. Server-side only: one place for the User-Agent, timeouts and caching.
 * Limits (2026-11): product reads 15/min/IP, search 10/min/IP. We cache and keep a local token bucket
 * so a burst of searches degrades to "My products only" instead of getting the IP blocked.
 */

export interface OffProduct {
  barcode: string
  name: string
  brand: string | null
  per100: { kcal: number, p: number, f: number, c: number, fiber?: number, sugar?: number, salt?: number } | null
}

const round2 = (n: number) => Math.round(n * 100) / 100

function cfg() {
  const c = useRuntimeConfig()
  return {
    base: c.offBaseUrl || 'https://world.openfoodfacts.org',
    searchBase: c.offSearchUrl || 'https://search.openfoodfacts.org',
    ua: `FoodTracker/0.2 (${c.offContact || 'no-contact-set'})`,
    auth: c.offBasicAuth ? `Basic ${Buffer.from(c.offBasicAuth).toString('base64')}` : undefined,
  }
}

// --- tiny per-minute limiter (per process) ---
const windows: Record<string, number[]> = {}
function allow(bucket: 'read' | 'search', perMin: number) {
  const now = Date.now()
  const w = (windows[bucket] ||= []).filter(t => now - t < 60_000)
  windows[bucket] = w
  if (w.length >= perMin) return false
  w.push(now)
  return true
}

// --- small TTL cache ---
const cache = new Map<string, { at: number, value: unknown }>()
function cached<T>(key: string, ttlMs: number, fn: () => Promise<T>): Promise<T> {
  const hit = cache.get(key)
  if (hit && Date.now() - hit.at < ttlMs) return Promise.resolve(hit.value as T)
  return fn().then((value) => {
    cache.set(key, { at: Date.now(), value })
    if (cache.size > 500) cache.delete(cache.keys().next().value!)
    return value
  })
}

async function offFetch(url: string) {
  const { ua, auth } = cfg()
  const res = await fetch(url, {
    headers: { 'User-Agent': ua, 'Accept': 'application/json', ...(auth ? { Authorization: auth } : {}) },
    signal: AbortSignal.timeout(8000),
  })
  if (res.status === 404) return null
  if (res.status === 429 || res.status === 503) throw createError({ statusCode: 503, statusMessage: 'Open Food Facts is rate-limiting us, try again in a minute' })
  if (!res.ok) throw createError({ statusCode: 502, statusMessage: `Open Food Facts error ${res.status}` })
  return res.json() as Promise<any>
}

export function mapNutriments(n: any): OffProduct['per100'] {
  if (!n) return null
  let kcal = Number(n['energy-kcal_100g'])
  if (!Number.isFinite(kcal) && Number.isFinite(Number(n.energy_100g))) kcal = Number(n.energy_100g) / 4.184 // kJ → kcal
  const p = Number(n.proteins_100g), f = Number(n.fat_100g), c = Number(n.carbohydrates_100g)
  if (![kcal, p, f, c].every(Number.isFinite)) return null
  return { kcal: round2(kcal), p: round2(p), f: round2(f), c: round2(c), ...mapExtras(n, c) }
}

/**
 * Fiber, sugars and salt when OFF has them. Salt falls back to sodium × 2.5.
 * Values that break our sanity rules (sugar above carbs, anything outside 0–100 g) are dropped, not clamped:
 * unknown is better than wrong.
 */
export function mapExtras(n: any, carbs: number) {
  const num = (k: string) => {
    if (n[k] === undefined || n[k] === null || n[k] === '') return undefined
    const v = Number(n[k])
    return Number.isFinite(v) && v >= 0 && v <= 100 ? round2(v) : undefined
  }
  const fiber = num('fiber_100g')
  let sugar = num('sugars_100g')
  if (sugar !== undefined && sugar > carbs + 1) sugar = undefined
  let salt = num('salt_100g')
  if (salt === undefined) { const na = num('sodium_100g'); if (na !== undefined && na * 2.5 <= 100) salt = round2(na * 2.5) }
  return {
    ...(fiber !== undefined ? { fiber } : {}),
    ...(sugar !== undefined ? { sugar } : {}),
    ...(salt !== undefined ? { salt } : {}),
  }
}

const asText = (v: unknown) => (Array.isArray(v) ? v.join(', ') : typeof v === 'string' ? v : '') || null

/** Search-a-licious returns brands as taxonomy tags ("xx:SM Gostyń"): drop the language prefix and repeats. */
export const brandText = (v: unknown) => {
  const list = (Array.isArray(v) ? v : typeof v === 'string' ? v.split(',') : [])
    .map(b => String(b).trim().replace(/^[a-z]{2}:/, '').replace(/&quot;/g, '"').replace(/&amp;/g, '&').replace(/&#39;|&apos;/g, "'").trim()).filter(Boolean)
  return [...new Set(list)].join(', ') || null
}

export async function offProductByBarcode(barcode: string): Promise<OffProduct | null> {
  return cached(`bc:${barcode}`, 24 * 3600_000, async () => {
    if (!allow('read', 14)) throw createError({ statusCode: 503, statusMessage: 'Open Food Facts lookup limit reached, try again in a minute' })
    const { base } = cfg()
    const json = await offFetch(`${base}/api/v2/product/${barcode}.json?fields=code,product_name,product_name_pl,product_name_en,brands,nutriments`)
    if (!json || json.status === 0 || !json.product) return null
    const p = json.product
    return {
      barcode,
      name: p.product_name || p.product_name_pl || p.product_name_en || `Product ${barcode}`,
      brand: brandText(p.brands),
      per100: mapNutriments(p.nutriments),
    }
  })
}

/**
 * Full-text search via Search-a-licious (the v2 /api/v2/search endpoint has no full-text search).
 * Only products sold in Poland.
 * Cards without per-100 g kcal are dropped, so we ask for more than we show.
 */
export async function offSearch(query: string, limit = 10): Promise<OffProduct[]> {
  const q = query.trim().toLowerCase()
  return cached(`q:${q}:${limit}`, 3600_000, async () => {
    if (!allow('search', 9)) return [] // degrade quietly: My products results still come back
    const { searchBase } = cfg()
    // strip query-language characters so user text can't change the filter
    const words = q.replace(/[^\p{L}\p{N}\s'-]/gu, ' ').split(/\s+/).map(w => w.replace(/^[-']+/, '')).filter(Boolean).slice(0, 6)
    if (!words.length) return []
    // Checked live 2026-11-07 on Search-a-licious: "word*" prefixes and "word~" fuzzy both return 0 hits,
    // and diacritics are not folded ("twarog" → 4 hits, "twaróg" → 10). So OFF gets the words as typed;
    // parts of words, typos and missing diacritics are handled by My products search.
    // The index field is `countries` (it used to be `countries_tags`; that name now gets a 400 QueryCheckError
    // on every query, checked 2026-12-20). If the filter breaks again, search without it rather than return nothing.
    const url = (filter: string) => `${searchBase}/search?q=${encodeURIComponent(`${words.join(' ')}${filter}`)}&langs=pl,en&page_size=${limit * 2}&fields=code,product_name,brands,nutriments`
    let json: any
    try {
      json = await offFetch(url(' countries:"en:poland"'))
    } catch (e: any) {
      if (e?.statusCode !== 502 || !String(e?.statusMessage).includes('400')) throw e
      console.warn('[off] Poland filter rejected by Search-a-licious, searching without it')
      json = await offFetch(url(''))
    }
    return (json?.hits ?? []).map((h: any) => ({
      barcode: String(h.code ?? ''),
      name: asText(h.product_name) || `Product ${h.code}`,
      brand: brandText(h.brands),
      per100: mapNutriments(h.nutriments),
    })).filter((p: OffProduct) => p.per100 && !p.name.startsWith('Product ')).slice(0, limit)
  })
}

/**
 * "Similar products" for food without its own card (store bakery, a café dish): Open Food Facts products of one
 * category, from any country, whose kcal fit their macros. Returns the median per 100 g, the kcal range of the middle
 * 80 % and a typical piece weight. An estimate, but a reproducible one, instead of a number from memory.
 * category = an Open Food Facts category tag without the "en:" prefix, e.g. "cinnamon-rolls", "croissants".
 */
export async function offSimilar(category: string) {
  const cat = category.trim().toLowerCase().replace(/^en:/, '').replace(/\s+/g, '-')
  if (!/^[a-z0-9][a-z0-9-]{1,60}$/.test(cat)) throw createError({ statusCode: 400, statusMessage: 'category: an Open Food Facts category tag like "cinnamon-rolls"' })
  return cached(`sim:${cat}`, 24 * 3600_000, async () => {
    if (!allow('search', 9)) throw createError({ statusCode: 503, statusMessage: 'Open Food Facts search limit reached, try again in a minute' })
    const { searchBase } = cfg()
    const json: any = await offFetch(`${searchBase}/search?q=${encodeURIComponent(`categories:"en:${cat}"`)}&page_size=60&fields=code,product_name,brands,nutriments,quantity,serving_quantity,product_quantity`)
    const items = (json?.hits ?? []).map((h: any) => ({
      name: asText(h.product_name) || '', brand: brandText(h.brands), per100: mapNutriments(h.nutriments), piece_g: pieceWeight(h),
    })).filter((x: any) => x.name && x.per100 && x.per100.kcal > 0 && !checkPer100(x.name, x.per100).length)
    const kcals = items.map((x: any) => x.per100.kcal as number)
    const med = (k: string) => median(items.map((x: any) => x.per100[k]))
    const kcal = median(kcals)
    if (!items.length || kcal == null) return { category: cat, n: 0 }
    const extra = (k: 'fiber' | 'sugar' | 'salt') => {
      const have = items.filter((x: any) => x.per100[k] != null)
      return have.length >= 3 ? { [k]: round2(median(have.map((x: any) => x.per100[k]))!) } : {}
    }
    const pieces = items.map((x: any) => x.piece_g).filter((g: number | null) => g != null)
    const near = [...items].sort((a: any, b: any) => Math.abs(a.per100.kcal - kcal) - Math.abs(b.per100.kcal - kcal)).slice(0, 5)
    return {
      category: cat,
      n: items.length,
      per100: { kcal: round2(kcal), p: round2(med('p')!), f: round2(med('f')!), c: round2(med('c')!), ...extra('fiber'), ...extra('sugar'), ...extra('salt') },
      kcal_range: [quantile(kcals, 0.1), quantile(kcals, 0.9)] as [number, number],
      // pieces vary a lot inside a category (mini and full-size buns): give the spread too, so Claude asks instead of trusting it
      ...(pieces.length >= 2 ? { typical_piece_g: Math.round(median(pieces)!), piece_g_range: [quantile(pieces, 0.25), quantile(pieces, 0.75)], pieces_known: pieces.length } : {}),
      examples: near.map((x: any) => [x.name, x.brand, x.per100.kcal, x.piece_g]),
    }
  })
}

