import { asc, eq, sql } from 'drizzle-orm'
import type { H3Event } from 'h3'
import { z } from 'zod'
import type { MedItem, MedSpot } from '../db/schema'
import { expiryState, hasMedkit, orderSpots, parseExpiry, placeOf, searchItems, whereRu } from '../../shared/medkit'

/** The drawer map is shared by MEDKIT_USERS only. Always the logged-in user, never x-diary-for. */
export function requireMedkit(event: H3Event): string {
  const uid = event.context.actorUid || uidOf(event)
  if (!hasMedkit(uid)) throw createError({ statusCode: 404, statusMessage: 'Not found' })
  return uid
}

const expires = z.string().trim().max(20).nullable().optional()
  .transform((s, ctx) => {
    if (s == null || s === '') return s === '' ? null : s
    const iso = parseExpiry(s)
    if (!iso) { ctx.addIssue({ code: 'custom', message: 'expires_on: expected a date like 2027-06 or 06.2027' }); return z.NEVER }
    return iso
  })
export const medItemSchema = z.object({
  spot_id: z.uuid(),
  name: z.string().trim().min(1).max(80),
  purpose: z.string().trim().max(120).nullable().optional(),
  expires_on: expires,
  note: z.string().trim().max(300).nullable().optional(),
})
export const medItemPatchSchema = medItemSchema.partial()
export const medSpotSchema = z.object({
  col: z.number().int().min(1).max(3),
  name: z.string().trim().min(1).max(60),
  note: z.string().trim().max(300).nullable().optional(),
  // place from the top inside the column; default = at the bottom
  pos: z.number().int().min(1).max(50).optional(),
})
export const medSpotPatchSchema = medSpotSchema.partial()
export type MedItemInput = z.infer<typeof medItemSchema>
export type MedSpotInput = z.infer<typeof medSpotSchema>

const S = () => schema.medSpots
const I = () => schema.medItems

const pubSpot = (s: MedSpot) => ({ id: s.id, col: s.col, pos: s.pos, name: s.name, note: s.note })
const pubItem = (i: MedItem) => ({ id: i.id, spot_id: i.spotId, name: i.name, purpose: i.purpose, expires_on: i.expiresOn, note: i.note, updated_at: i.updatedAt.toISOString() })
export type PubItem = ReturnType<typeof pubItem>
export type PubSpot = ReturnType<typeof pubSpot>

async function load() {
  const db = useDb()
  const [spots, items] = await Promise.all([
    db.select().from(S()).orderBy(asc(S().col), asc(S().pos)),
    db.select().from(I()).orderBy(asc(I().name)),
  ])
  return { spots: orderSpots(spots.map(pubSpot)), items: items.map(pubItem) }
}

/** The whole map for the tab: compartments in reading order, each with its items, plus today's date for expiry badges. */
export async function getMedkit(uid: string) {
  const [{ spots, items }, s] = await Promise.all([load(), getSettings(uid)])
  const today = localDate(s.timezone)
  return {
    today,
    spots: spots.map(sp => ({ ...sp, items: items.filter(i => i.spot_id === sp.id) })),
    expired: items.filter(i => expiryState(i.expires_on, today) === 'expired').length,
    soon: items.filter(i => expiryState(i.expires_on, today) === 'soon').length,
  }
}

async function spotOr404(id: string) {
  const [s] = await useDb().select().from(S()).where(eq(S().id, id))
  if (!s) throw createError({ statusCode: 404, statusMessage: 'Compartment not found' })
  return s
}
async function itemOr404(id: string) {
  const [i] = await useDb().select().from(I()).where(eq(I().id, id))
  if (!i) throw createError({ statusCode: 404, statusMessage: 'Item not found' })
  return i
}

export async function createItem(uid: string, b: MedItemInput) {
  await spotOr404(b.spot_id)
  const [i] = await useDb().insert(I()).values({
    spotId: b.spot_id, name: b.name, purpose: b.purpose || null, expiresOn: b.expires_on ?? null, note: b.note || null, addedBy: uid,
  }).returning()
  return pubItem(i!)
}

export async function updateItem(id: string, b: Partial<MedItemInput>) {
  await itemOr404(id)
  if (b.spot_id) await spotOr404(b.spot_id)
  const set: Partial<typeof schema.medItems.$inferInsert> = {}
  if (b.spot_id !== undefined) set.spotId = b.spot_id
  if (b.name !== undefined) set.name = b.name
  if (b.purpose !== undefined) set.purpose = b.purpose || null
  if (b.expires_on !== undefined) set.expiresOn = b.expires_on ?? null
  if (b.note !== undefined) set.note = b.note || null
  if (!Object.keys(set).length) return pubItem(await itemOr404(id))
  const [i] = await useDb().update(I()).set(set).where(eq(I().id, id)).returning()
  return pubItem(i!)
}

export async function deleteItem(id: string) {
  const i = await itemOr404(id)
  await useDb().delete(I()).where(eq(I().id, id))
  return { deleted: pubItem(i) }
}

/** Puts `id` at place `pos` (1-based) inside column `col` and renumbers that column (and the one it left). */
async function placeSpot(id: string, col: number, pos: number | undefined) {
  const db = useDb()
  const all = await db.select().from(S()).orderBy(asc(S().col), asc(S().pos))
  const me = all.find(s => s.id === id)!
  const from = me.col
  const target = all.filter(s => s.col === col && s.id !== id)
  const at = Math.max(0, Math.min(target.length, (pos ?? target.length + 1) - 1))
  target.splice(at, 0, { ...me, col })
  const left = from !== col ? all.filter(s => s.col === from && s.id !== id) : []
  const updates = [...target.map((s, k) => ({ id: s.id, col, pos: k + 1 })), ...left.map((s, k) => ({ id: s.id, col: from, pos: k + 1 }))]
  await db.transaction(async (tx) => {
    for (const u of updates) await tx.update(S()).set({ col: u.col, pos: u.pos }).where(eq(S().id, u.id))
  })
}

export async function createSpot(b: MedSpotInput) {
  const [n] = await useDb().select({ n: sql<number>`count(*)::int` }).from(S()).where(eq(S().col, b.col))
  const [s] = await useDb().insert(S()).values({ col: b.col, pos: (n?.n ?? 0) + 1, name: b.name, note: b.note || null }).returning()
  if (b.pos) await placeSpot(s!.id, b.col, b.pos)
  return pubSpot(await spotOr404(s!.id))
}

export async function updateSpot(id: string, b: Partial<MedSpotInput>) {
  const cur = await spotOr404(id)
  const set: Partial<typeof schema.medSpots.$inferInsert> = {}
  if (b.name !== undefined) set.name = b.name
  if (b.note !== undefined) set.note = b.note || null
  if (Object.keys(set).length) await useDb().update(S()).set(set).where(eq(S().id, id))
  if (b.col !== undefined || b.pos !== undefined) await placeSpot(id, b.col ?? cur.col, b.pos)
  return pubSpot(await spotOr404(id))
}

/** Only an empty compartment can go: move or delete its items first. */
export async function deleteSpot(id: string) {
  const s = await spotOr404(id)
  const [n] = await useDb().select({ n: sql<number>`count(*)::int` }).from(I()).where(eq(I().spotId, id))
  if (n?.n) throw createError({ statusCode: 409, statusMessage: `Compartment "${s.name}" is not empty (${n.n} items): move or delete them first` })
  await useDb().delete(S()).where(eq(S().id, id))
  // close the gap in that column
  const rest = await useDb().select().from(S()).where(eq(S().col, s.col)).orderBy(asc(S().pos))
  for (const [k, r] of rest.entries()) if (r.pos !== k + 1) await useDb().update(S()).set({ pos: k + 1 }).where(eq(S().id, r.id))
  return { deleted: pubSpot(s) }
}

// ---------- for the MCP tools ----------

/** A compartment by id, by name, or by "column/place" like "2/3" (middle column, 3rd from the top). */
export async function findSpot(q: string) {
  const { spots } = await load()
  const byId = spots.find(s => s.id === q)
  if (byId) return byId
  const cp = q.trim().match(/^(\d)\s*[/.,:]\s*(\d{1,2})$/)
  if (cp) {
    const hit = spots.find(s => s.col === +cp[1]! && s.pos === +cp[2]!)
    if (hit) return hit
  }
  const nm = (s: string) => s.normalize('NFC').trim().toLowerCase().replace(/ё/g, 'е')
  const n = nm(q)
  const exact = spots.filter(s => nm(s.name) === n)
  if (exact.length === 1) return exact[0]!
  const part = spots.filter(s => nm(s.name).includes(n) || n.includes(nm(s.name)))
  if (part.length === 1) return part[0]!
  throw createError({
    statusCode: 404,
    statusMessage: `${part.length > 1 ? 'Several' : 'No'} compartments match "${q}". Compartments: ${spots.map(s => `${s.name} (${s.col}/${s.pos})`).join(', ')}`,
  })
}

export async function findItem(q: string) {
  const { spots, items } = await load()
  const byId = items.find(i => i.id === q)
  if (byId) return byId
  const hits = searchItems(q, items, spots)
  const top = hits.filter(h => h.score === hits[0]?.score)
  if (top.length === 1) return top[0]!.item
  throw createError({
    statusCode: 404,
    statusMessage: hits.length ? `Several items match "${q}": ${top.map(h => `${h.item.name} (${h.item.id})`).join(', ')}` : `No item matches "${q}"`,
  })
}

/** Search for the chat: matches with where they are; or the whole map when there is no query. */
export async function lookupMedkit(uid: string, query?: string) {
  const [{ spots, items }, s] = await Promise.all([load(), getSettings(uid)])
  const today = localDate(s.timezone)
  const slim = (i: PubItem) => ({
    id: i.id, name: i.name, ...(i.purpose ? { for: i.purpose } : {}), ...(i.expires_on ? { expires: i.expires_on } : {}),
    ...(expiryState(i.expires_on, today) ? { expiry: expiryState(i.expires_on, today) } : {}), ...(i.note ? { note: i.note } : {}),
  })
  const spotOut = (sp: PubSpot) => ({ compartment: sp.name, where: whereRu(sp, spots), ...placeOf(sp, spots), ...(sp.note ? { note: sp.note } : {}) })
  if (query?.trim()) {
    const hits = searchItems(query, items, spots).slice(0, 15)
    const spotHits = spots.filter(sp => searchItems(query, [{ id: '', spot_id: sp.id, name: '', purpose: null, expires_on: null }], [sp]).length)
    return {
      query,
      found: hits.map(h => ({ ...slim(h.item), ...spotOut(h.spot) })),
      // a compartment named like the query, even if it is empty or its items don't say so
      ...(spotHits.length ? { compartments: spotHits.map(sp => ({ ...spotOut(sp), items: items.filter(i => i.spot_id === sp.id).map(i => i.name) })) } : {}),
      ...(!hits.length && !spotHits.length ? { note: 'Nothing matches. It may not be written down yet: ask where it is and add it with set_medicine.' } : {}),
    }
  }
  return {
    today,
    layout: `${spots.length} compartments in 3 columns, read left column top to bottom, then middle, then right`,
    compartments: spots.map(sp => ({ id: sp.id, ...spotOut(sp), items: items.filter(i => i.spot_id === sp.id).map(slim) })),
  }
}

/** Name and "where" of one compartment, for confirmations. */
export async function spotWhere(spotId: string) {
  const { spots } = await load()
  const sp = spots.find(s => s.id === spotId)
  return sp ? { compartment: sp.name, where: whereRu(sp, spots) } : {}
}
