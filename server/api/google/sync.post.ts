// "Sync now": re-send the last 7 days and report what changed (errors surface as 502 with Google's message).
export default defineEventHandler(async (event) => {
  const uid = uidOf(event)
  const st = await googleStatus(uid)
  if (!st.connected) throw createError({ statusCode: 400, statusMessage: 'Google Health is not connected' })
  try { return await resyncGoogle(uid, 7) }
  catch (e: any) { throw createError({ statusCode: 502, statusMessage: String(e?.message ?? e).slice(0, 300) }) }
})
