import { z } from 'zod'
export default defineEventHandler(async (event) => {
  requireMedkit(event)
  const id = parseOr400(z.uuid(), getRouterParam(event, 'id'))
  return updateSpot(id, parseOr400(medSpotPatchSchema, await readBody(event)))
})
