export default defineEventHandler(async (event) => {
  const uid = requireMedkit(event)
  return createItem(uid, parseOr400(medItemSchema, await readBody(event)))
})
