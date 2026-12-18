export default defineEventHandler(async (event) => {
  requireMedkit(event)
  return createSpot(parseOr400(medSpotSchema, await readBody(event)))
})
