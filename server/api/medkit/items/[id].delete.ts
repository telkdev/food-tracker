import { z } from 'zod'
// thrown away or used up: the row goes (nothing else refers to it)
export default defineEventHandler(async (event) => {
  requireMedkit(event)
  return deleteItem(parseOr400(z.uuid(), getRouterParam(event, 'id')))
})
