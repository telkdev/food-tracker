/**
 * Google Health export: food entries and water logs are mirrored into the user's Google Health account
 * (cloud REST API, health.googleapis.com/v4). The Google Health app on the phone syncs that cloud with
 * Health Connect, and Samsung Health reads nutrition from Health Connect.
 *
 * One-way and per day: after any diary write, scheduleGoogleSync(uid, date) reconciles that day
 * (create new / changed rows, delete removed ones). google_sync remembers which data point mirrors which row.
 *
 * Env (read raw from process.env, see food-tracker-architecture notes on destr()):
 *   NUXT_GOOGLE_CLIENT_ID, NUXT_GOOGLE_CLIENT_SECRET — OAuth "Web application" client, redirect <site>/api/google/callback
 *   NUXT_APP_SECRET — also the key (via sha256) that encrypts stored refresh tokens.
 */
import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto'
import { and, eq, inArray, or, sql } from 'drizzle-orm'
import { hydrationPoint, nutritionPoint, pointHash } from './googleHealthMap'

export const GOOGLE_SCOPE = 'https://www.googleapis.com/auth/googlehealth.nutrition.writeonly'
// overridable only for local end-to-end tests against a mock (scripts/test-google-health.mjs)
const API = `${process.env.GOOGLE_HEALTH_API_ORIGIN || 'https://health.googleapis.com'}/v4/users/me/dataTypes`
const OAUTH = process.env.GOOGLE_OAUTH_ORIGIN || 'https://oauth2.googleapis.com'
const TOKEN_URL = `${OAUTH}/token`
const TYPE = { food: 'nutrition-log', water: 'hydration-log' } as const
type Kind = keyof typeof TYPE

export function googleConfig() {
  const clientId = process.env.NUXT_GOOGLE_CLIENT_ID?.trim() ?? ''
  const clientSecret = process.env.NUXT_GOOGLE_CLIENT_SECRET?.trim() ?? ''
  return { clientId, clientSecret, enabled: !!(clientId && clientSecret) }
}

// ---------- token encryption ----------

function key() {
  const s = process.env.NUXT_APP_SECRET
  if (!s) throw createError({ statusCode: 500, statusMessage: 'NUXT_APP_SECRET is not set' })
  return createHash('sha256').update(`google-health:${s}`).digest()
}
export function sealToken(plain: string) {
  const iv = randomBytes(12)
  const c = createCipheriv('aes-256-gcm', key(), iv)
  const enc = Buffer.concat([c.update(plain, 'utf8'), c.final()])
  return [iv, c.getAuthTag(), enc].map(b => b.toString('base64url')).join('.')
}
export function openToken(sealed: string) {
  const [iv, tag, enc] = sealed.split('.').map(s => Buffer.from(s, 'base64url'))
  const d = createDecipheriv('aes-256-gcm', key(), iv!)
  d.setAuthTag(tag!)
  return Buffer.concat([d.update(enc!), d.final()]).toString('utf8')
}

// ---------- OAuth ----------

export const googleRedirectUri = (origin: string) => `${origin}/api/google/callback`

export function googleAuthUrl(origin: string, state: string) {
  const { clientId } = googleConfig()
  const q = new URLSearchParams({
    client_id: clientId,
    redirect_uri: googleRedirectUri(origin),
    response_type: 'code',
    scope: GOOGLE_SCOPE,
    access_type: 'offline',
    // always ask, so Google returns a refresh token even on a re-connect
    prompt: 'consent',
    state,
  })
  return `https://accounts.google.com/o/oauth2/v2/auth?${q}`
}

async function tokenCall(body: Record<string, string>) {
  const { clientId, clientSecret } = googleConfig()
  const res = await fetch(TOKEN_URL, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ ...body, client_id: clientId, client_secret: clientSecret }),
    signal: AbortSignal.timeout(15_000),
  })
  const json = await res.json().catch(() => ({})) as Record<string, any>
  if (!res.ok) throw new GoogleError(`token: ${json.error ?? res.status} ${json.error_description ?? ''}`.trim(), json.error === 'invalid_grant')
  return json
}

export class GoogleError extends Error {
  constructor(message: string, public reconnect = false) { super(message) }
}

/** Code from the consent screen → stored link (refresh token). Returns the granted scope. */
export async function connectGoogle(uid: string, origin: string, code: string) {
  const t = await tokenCall({ grant_type: 'authorization_code', code, redirect_uri: googleRedirectUri(origin) })
  if (!t.refresh_token) throw new GoogleError('Google did not return a refresh token')
  const scope = String(t.scope ?? '')
  if (!scope.split(' ').includes(GOOGLE_SCOPE)) throw new GoogleError('nutrition permission was not granted')
  const row = { userId: uid, refreshTokenEnc: sealToken(t.refresh_token), scope, connectedAt: new Date(), lastError: null, lastErrorAt: null }
  await useDb().insert(schema.googleLinks).values(row).onConflictDoUpdate({ target: schema.googleLinks.userId, set: row })
  accessCache.set(uid, { token: t.access_token, exp: Date.now() + (Number(t.expires_in ?? 3600) - 120) * 1000 })
  return scope
}

const accessCache = new Map<string, { token: string, exp: number }>()

async function accessToken(uid: string, link: typeof schema.googleLinks.$inferSelect) {
  const hit = accessCache.get(uid)
  if (hit && hit.exp > Date.now()) return hit.token
  const t = await tokenCall({ grant_type: 'refresh_token', refresh_token: openToken(link.refreshTokenEnc) })
  accessCache.set(uid, { token: t.access_token, exp: Date.now() + (Number(t.expires_in ?? 3600) - 120) * 1000 })
  return t.access_token as string
}

/** Forget the link and the mapping. Data already in Google stays there (the user can delete it in Google Health). */
export async function disconnectGoogle(uid: string) {
  const db = useDb()
  const [link] = await db.select().from(schema.googleLinks).where(eq(schema.googleLinks.userId, uid))
  if (link) {
    // best effort: revoke the refresh token at Google
    try {
      await fetch(`${OAUTH}/revoke?token=${encodeURIComponent(openToken(link.refreshTokenEnc))}`, { method: 'POST', signal: AbortSignal.timeout(10_000) })
    }
    catch (e) { console.warn('[google] revoke failed', e) }
  }
  accessCache.delete(uid)
  await db.delete(schema.googleSync).where(eq(schema.googleSync.userId, uid))
  await db.delete(schema.googleLinks).where(eq(schema.googleLinks.userId, uid))
}

export async function googleStatus(uid: string) {
  const { enabled } = googleConfig()
  const [link] = await useDb().select().from(schema.googleLinks).where(eq(schema.googleLinks.userId, uid))
  const [{ n } = { n: 0 }] = link
    ? await useDb().select({ n: sql<number>`count(*)::int` }).from(schema.googleSync).where(eq(schema.googleSync.userId, uid))
    : []
  return {
    enabled,
    connected: !!link,
    connected_at: link?.connectedAt ?? null,
    last_sync_at: link?.lastSyncAt ?? null,
    last_error: link?.lastError ?? null,
    last_error_at: link?.lastErrorAt ?? null,
    synced_points: n,
  }
}

// ---------- API calls ----------

async function api(token: string, method: string, path: string, body?: unknown) {
  const res = await fetch(`${API}/${path}`, {
    method,
    headers: { 'authorization': `Bearer ${token}`, 'accept': 'application/json', ...(body ? { 'content-type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(20_000),
  })
  const json = await res.json().catch(() => ({})) as Record<string, any>
  if (!res.ok) {
    const msg = json.error?.message ?? res.statusText
    throw Object.assign(new GoogleError(`${method} ${path}: ${res.status} ${msg}`, res.status === 401), { status: res.status })
  }
  return json
}

/** Create returns a long-running Operation; for data points it is done at once and `response` is the DataPoint. */
async function createPoint(token: string, kind: Kind, body: unknown) {
  const op = await api(token, 'POST', `${TYPE[kind]}/dataPoints`, body)
  if (op.error) throw new GoogleError(`create ${kind}: ${op.error.message ?? JSON.stringify(op.error)}`)
  const name = op.response?.name
  if (typeof name === 'string' && name.includes('/dataPoints/')) return name
  // Fallback if the Operation carries no DataPoint: find our own point by its exact start time.
  const found = await findOwnPoint(token, kind, body)
  if (found) return found
  throw new GoogleError(`create ${kind}: no data point name in ${JSON.stringify(op).slice(0, 300)}`)
}

async function findOwnPoint(token: string, kind: Kind, body: any) {
  const field = kind === 'food' ? 'nutrition_log' : 'hydration_log'
  const start: string | undefined = (body.nutritionLog ?? body.hydrationLog)?.interval?.startTime
  if (!start) return null
  const until = new Date(Date.parse(start) + 1000).toISOString()
  const q = new URLSearchParams({
    dataSourceFamily: 'users/me/dataSourceFamilies/self-sources',
    filter: `${field}.interval.start_time >= "${start}" AND ${field}.interval.start_time < "${until}"`,
  })
  const list = await api(token, 'GET', `${TYPE[kind]}/dataPoints?${q}`)
  const points: any[] = list.dataPoints ?? []
  const label = body.nutritionLog?.foodDisplayName
  const hit = points.reverse().find(p => !label || p.nutritionLog?.foodDisplayName === label)
  return typeof hit?.name === 'string' ? hit.name as string : null
}

async function deletePoints(token: string, kind: Kind, names: string[]) {
  if (!names.length) return
  try { await api(token, 'POST', `${TYPE[kind]}/dataPoints:batchDelete`, { names }) }
  catch (e: any) {
    // already gone (deleted in the Google Health app): nothing to do
    if (e?.status === 404) return
    throw e
  }
}

// ---------- day sync ----------

/** Make Google's copy of one diary day match the diary. */
export async function syncGoogleDay(uid: string, date: string) {
  const db = useDb()
  const [link] = await db.select().from(schema.googleLinks).where(eq(schema.googleLinks.userId, uid))
  if (!link || !googleConfig().enabled) return { skipped: true }
  const tz = (await getSettings(uid)).timezone
  const e = schema.entries
  const w = schema.water
  const [foods, waters] = await Promise.all([
    db.select().from(e).where(and(eq(e.userId, uid), eq(e.date, date))),
    db.select().from(w).where(and(eq(w.userId, uid), eq(w.date, date))),
  ])
  const want = [
    ...foods.map(f => ({ kind: 'food' as Kind, id: f.id, body: nutritionPoint({ ...f, meal: f.meal, loggedAt: f.loggedAt }, tz) })),
    ...waters.map(x => ({ kind: 'water' as Kind, id: x.id, body: hydrationPoint(x, tz) })),
  ].map(x => ({ ...x, hash: pointHash(x.body) }))

  const s = schema.googleSync
  const ids = want.map(x => x.id)
  const have = await db.select().from(s).where(and(eq(s.userId, uid), ids.length ? or(eq(s.date, date), inArray(s.localId, ids)) : eq(s.date, date)))
  const haveBy = new Map(have.map(h => [`${h.kind}:${h.localId}`, h]))

  try {
    const token = await accessToken(uid, link)
    const stale: Record<Kind, string[]> = { food: [], water: [] }
    let created = 0
    for (const x of want) {
      const h = haveBy.get(`${x.kind}:${x.id}`)
      if (h && h.hash === x.hash && h.date === date) continue
      // create first, then drop the old copy: a failure never leaves the day with the entry missing
      const name = await createPoint(token, x.kind, x.body)
      created++
      if (h) stale[x.kind].push(h.remoteName)
      const row = { userId: uid, kind: x.kind, localId: x.id, date, remoteName: name, hash: x.hash, syncedAt: new Date() }
      await db.insert(s).values(row).onConflictDoUpdate({ target: [s.userId, s.kind, s.localId], set: row })
    }
    // rows gone from this day (deleted, or moved to another day and already re-sent there)
    const wanted = new Set(want.map(x => `${x.kind}:${x.id}`))
    const gone = have.filter(h => h.date === date && !wanted.has(`${h.kind}:${h.localId}`))
    for (const h of gone) stale[h.kind as Kind].push(h.remoteName)
    await deletePoints(token, 'food', stale.food)
    await deletePoints(token, 'water', stale.water)
    for (const h of gone) await db.delete(s).where(and(eq(s.userId, uid), eq(s.kind, h.kind), eq(s.localId, h.localId)))
    await db.update(schema.googleLinks).set({ lastSyncAt: new Date(), lastError: null, lastErrorAt: null }).where(eq(schema.googleLinks.userId, uid))
    return { created, deleted: gone.length }
  }
  catch (err: any) {
    if (err instanceof GoogleError && err.reconnect) accessCache.delete(uid)
    const msg = String(err?.message ?? err).slice(0, 500)
    console.warn(`[google] sync ${uid} ${date} failed:`, msg)
    await db.update(schema.googleLinks).set({ lastError: msg, lastErrorAt: new Date() }).where(eq(schema.googleLinks.userId, uid))
    throw err
  }
}

// Debounced, one run at a time per user: a meal of 5 items logged in one call syncs once.
const pending = new Map<string, Set<string>>()
const running = new Map<string, Promise<void>>()
const timers = new Map<string, ReturnType<typeof setTimeout>>()

/** Fire-and-forget: call after any write to uid's food or water on `date`. Never throws. */
export function scheduleGoogleSync(uid: string, ...dates: (string | null | undefined)[]) {
  if (!googleConfig().enabled) return
  const set = pending.get(uid) ?? new Set<string>()
  for (const d of dates) if (d) set.add(d)
  if (!set.size) return
  pending.set(uid, set)
  clearTimeout(timers.get(uid))
  timers.set(uid, setTimeout(() => { void flush(uid) }, 1500))
}

async function flush(uid: string) {
  timers.delete(uid)
  const prev = running.get(uid) ?? Promise.resolve()
  const run = prev.then(async () => {
    const dates = [...(pending.get(uid) ?? [])]
    pending.delete(uid)
    for (const d of dates) {
      try { await syncGoogleDay(uid, d) }
      catch { /* recorded in google_links.last_error */ }
    }
  })
  running.set(uid, run)
  await run
  if (running.get(uid) === run) running.delete(uid)
}

/** Re-send the last `days` days (today included). Used right after connecting and by the "Sync now" button. */
export async function resyncGoogle(uid: string, days = 7) {
  const tz = (await getSettings(uid)).timezone
  const today = localDate(tz)
  let created = 0
  let deleted = 0
  for (let i = days - 1; i >= 0; i--) {
    const d = new Date(Date.parse(`${today}T12:00:00Z`) - i * 86400_000).toISOString().slice(0, 10)
    const r = await syncGoogleDay(uid, d)
    created += r.created ?? 0
    deleted += r.deleted ?? 0
  }
  return { days, created, deleted }
}
