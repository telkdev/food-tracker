import { z } from 'zod'
export default defineEventHandler(async (event) => {
  requireMedkit(event)
  const id = parseOr400(z.uuid(), getRouterParam(event, 'id'))
  return updateItem(id, parseOr400(medItemPatchSchema, await readBody(event)))
})
