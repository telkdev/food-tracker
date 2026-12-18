/**
 * Home first-aid drawer map (tab «Аптечка»): compartments laid out in columns, and what lies in each one.
 * One map shared by the household (Vasyl and Nadia see and edit the same drawer).
 * Pure helpers shared by the server, the MCP tools and the page. No DB, no Nuxt auto-imports.
 *
 * Who sees it: only MEDKIT_USERS (Vasyl, 2026-12-18: "чисто для меня и для Нади").
 * The server checks this on every /api/medkit call and when building MCP tools; the tab bar only hides the tab.
 */
export const MEDKIT_USERS: readonly string[] = ['owner', 'nadia']
export const hasMedkit = (uid: string | null | undefined) => !!uid && MEDKIT_USERS.includes(uid)

/** Columns of the drawer, left to right. */
export const MEDKIT_COLS = 3

export interface MedSpotLike { id: string, col: number, pos: number, name: string }
export interface MedItemLike { id: string, spot_id: string, name: string, purpose: string | null, expires_on: string | null }

/** Lowercase, ё → е, і/ї → и, є → е, dashes and dots → spaces: "Но-шпа" finds "ношпа", Ukrainian finds Russian. */
export function norm(s: string) {
  return s.normalize('NFC').toLowerCase()
    .replace(/ё/g, 'е').replace(/[іїы]/g, 'и').replace(/є/g, 'е').replace(/[ʼ'’`]/g, '')
    .replace(/[^\p{L}\p{N}]+/gu, ' ').trim()
}
const squash = (s: string) => s.replace(/ /g, '')

/** Spots ordered the way he reads the drawer: left column top to bottom, then the middle, then the right. */
export function orderSpots<T extends MedSpotLike>(spots: T[]): T[] {
  return [...spots].sort((a, b) => a.col - b.col || a.pos - b.pos)
}

/** Where a spot is, as numbers: column 1..3, place from the top and how many places that column has. */
export function placeOf(spot: MedSpotLike, spots: MedSpotLike[]) {
  const inCol = spots.filter(s => s.col === spot.col).sort((a, b) => a.pos - b.pos)
  return { col: spot.col, from_top: inCol.findIndex(s => s.id === spot.id) + 1, of: inCol.length }
}

const COL_RU = ['левая колонка', 'средняя колонка', 'правая колонка']
/** "левая колонка, 2-й отсек сверху (из 3)" — for Claude's answer and the MCP tool. */
export function whereRu(spot: MedSpotLike, spots: MedSpotLike[]) {
  const p = placeOf(spot, spots)
  const col = MEDKIT_COLS === 3 ? COL_RU[p.col - 1] : `колонка ${p.col}`
  const place = p.of <= 1 ? 'единственный отсек' : p.from_top === p.of ? `нижний отсек (${p.from_top}-й сверху из ${p.of})` : `${p.from_top}-й отсек сверху (из ${p.of})`
  return `${col}, ${place}`
}

/**
 * Items matching a free-text query, best first: by item name, what it is for, or the compartment name
 * ("аллергия" finds everything in «Аллергия» and anything whose purpose says allergy).
 * Each query word must match somewhere (prefix match on words, or a substring of the squashed name).
 */
export function searchItems<I extends MedItemLike, S extends MedSpotLike>(q: string, items: I[], spots: S[]): { item: I, spot: S, score: number }[] {
  const words = norm(q).split(' ').filter(w => w.length >= 2)
  if (!words.length) return []
  const byId = new Map(spots.map(s => [s.id, s]))
  const out: { item: I, spot: S, score: number }[] = []
  for (const item of items) {
    const spot = byId.get(item.spot_id)
    if (!spot) continue
    const fields: [string, number][] = [[norm(item.name), 3], [norm(item.purpose ?? ''), 2], [norm(spot.name), 1]]
    let score = 0
    let all = true
    for (const w of words) {
      // a stem: "аллергии" should hit "аллергия", "горла" hit "горло"
      const stem = w.length > 5 ? w.slice(0, -2) : w.length > 3 ? w.slice(0, -1) : w
      let best = 0
      for (const [f, weight] of fields) {
        if (!f) continue
        const hit = f === w ? 3 : f.split(' ').some(t => t.startsWith(w)) ? 2 : squash(f).includes(squash(w)) || f.split(' ').some(t => t.startsWith(stem)) ? 1 : 0
        best = Math.max(best, hit * weight)
      }
      if (!best) { all = false; break }
      score += best
    }
    if (all) out.push({ item, spot, score })
  }
  return out.sort((a, b) => b.score - a.score || a.item.name.localeCompare(b.item.name))
}

/** Days until the expiry date (negative = expired), or null when unknown. */
export function daysLeft(expires: string | null, today: string) {
  if (!expires) return null
  const ms = (iso: string) => Date.UTC(+iso.slice(0, 4), +iso.slice(5, 7) - 1, +iso.slice(8, 10))
  return Math.round((ms(expires) - ms(today)) / 86_400_000)
}
/** expired: past the date; soon: within 30 days. */
export function expiryState(expires: string | null, today: string): 'expired' | 'soon' | null {
  const d = daysLeft(expires, today)
  if (d == null) return null
  return d < 0 ? 'expired' : d <= 30 ? 'soon' : null
}

/** Accepts "2027-06-30", "2027-06", "06.2027", "6/27", "30.06.2027". A month-only date means the end of that month. */
export function parseExpiry(s: string): string | null {
  const t = s.trim()
  if (!t) return null
  const end = (y: number, m: number) => {
    if (y < 100) y += 2000
    if (m < 1 || m > 12 || y < 2000 || y > 2100) return null
    const d = new Date(Date.UTC(y, m, 0)).getUTCDate()
    return `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`
  }
  let m = t.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/)
  if (m) {
    const [y, mo, d] = [+m[1]!, +m[2]!, +m[3]!]
    const last = new Date(Date.UTC(y, mo, 0)).getUTCDate()
    return mo >= 1 && mo <= 12 && d >= 1 && d <= last ? `${y}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}` : null
  }
  m = t.match(/^(\d{1,2})[./-](\d{1,2})[./-](\d{2,4})$/)
  if (m) {
    let y = +m[3]!
    if (y < 100) y += 2000
    return parseExpiry(`${y}-${m[2]}-${m[1]}`)
  }
  m = t.match(/^(\d{4})[./-](\d{1,2})$/)
  if (m) return end(+m[1]!, +m[2]!)
  m = t.match(/^(\d{1,2})[./-](\d{2,4})$/)
  if (m) return end(+m[2]!, +m[1]!)
  return null
}
