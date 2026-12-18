import { z } from 'zod'
// only an empty compartment (409 otherwise)
export default defineEventHandler(async (event) => {
  requireMedkit(event)
  return deleteSpot(parseOr400(z.uuid(), getRouterParam(event, 'id')))
})
