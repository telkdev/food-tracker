// Save a measurement (default: today); one per site per day, a second one the same day replaces it.
export default defineEventHandler(async (event) => {
  const { site, cm, date } = parseOr400(measurementSchema, await readBody(event))
  return setMeasurement(uidOf(event), site, cm, date)
})
