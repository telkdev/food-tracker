// Body measurements (Week → Замеры): latest per site, change over ~4 weeks, waist vs weight trend, history.
export default defineEventHandler(async event => getMeasurements(uidOf(event)))
