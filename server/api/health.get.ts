import { sql } from 'drizzle-orm'

/**
 * Render calls this as its health check every few seconds, all day. Querying the DB here kept Neon's compute
 * awake around the clock and used up the free 100 CU-hours a month (quota hit on 2026-12-28), so the default
 * answer is DB-free like /api/ping. `?db=1` still checks the database for a manual look.
 */
export default defineEventHandler(async (event) => {
  if (getQuery(event).db === undefined) return { ok: true }
  await useDb().execute(sql`select 1`)
  return { ok: true, db: true }
})
