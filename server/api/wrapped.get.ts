/** GET /api/wrapped?year=2026 — year recap of the signed-in user's diary (page /wrapped, MCP get_wrapped). */
export default defineEventHandler(async (event) => {
  const y = Number(getQuery(event).year ?? new Date().getFullYear())
  return getWrapped(uidOf(event), y)
})
