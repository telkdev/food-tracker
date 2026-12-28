/**
 * GET /api/export?format=json|csv — download everything stored about the signed-in user (Settings → Мои данные).
 * json: all tables (see server/utils/export.ts); csv: the food diary, one row per entry.
 */
export default defineEventHandler(async (event) => {
  const format = getQuery(event).format === 'csv' ? 'csv' : 'json'
  const uid = uidOf(event)
  const data = await exportUserData(uid)
  const day = new Date().toISOString().slice(0, 10)
  setResponseHeaders(event, {
    'content-disposition': `attachment; filename="food-tracker_${uid}_${day}.${format}"`,
    'cache-control': 'private, no-store',
    'content-type': format === 'csv' ? 'text/csv; charset=utf-8' : 'application/json; charset=utf-8',
  })
  return format === 'csv' ? entriesCsv(data.entries as any) : JSON.stringify(data)
})
