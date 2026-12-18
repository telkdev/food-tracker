export default defineEventHandler(async (event) => {
  await disconnectGoogle(uidOf(event))
  return { ok: true }
})
