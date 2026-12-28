import { z } from 'zod'
// ?product_id=… (one product, for the add sheet) or nothing (all of his).
export default defineEventHandler(async (event) => {
  const { product_id } = parseOr400(z.object({ product_id: z.uuid().optional() }), getQuery(event))
  return { portions: await listPortions(uidOf(event), product_id ? [product_id] : undefined) }
})
