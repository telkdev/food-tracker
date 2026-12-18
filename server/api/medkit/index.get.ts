export default defineEventHandler(async (event) => {
  const uid = requireMedkit(event)
  return getMedkit(uid)
})
