import { z } from 'zod'
export default defineEventHandler(async (event) => {
  const uid = requireHair(event)
  const q = getQuery(event)
  const days = parseOr400(z.coerce.number().int().min(7).max(365).default(28), q.days)
  const day = typeof q.day === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(q.day) ? q.day : undefined
  return getHair(uid, days, day)
})
