// Weigh-ins with the smoothed trend, the rate against the goal and the real expenditure estimate (Week → Вес).
export default defineEventHandler(async event => getWeightSummary(uidOf(event)))
