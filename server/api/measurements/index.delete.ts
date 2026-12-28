import { z } from 'zod'
import { SITES } from '../../../shared/measurements'

// Delete a mistaken measurement: ?date=YYYY-MM-DD&site=waist
export default defineEventHandler(async (event) => {
  const { date, site } = parseOr400(z.object({ date: isoDate, site: z.enum(SITES) }), getQuery(event))
  return deleteMeasurement(uidOf(event), date, site)
})
