/** GET /api/wrapped?year=2026 — year recap of the signed-in user's diary (page /wrapped, MCP get_wrapped). */
export default defineEventHandler(async (event) => {
  const q = getQuery(event).year
  return getWrapped(uidOf(event), q == null || q === '' ? undefined : Number(q))
})
