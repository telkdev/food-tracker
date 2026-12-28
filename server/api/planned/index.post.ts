// Plan food for a day + meal.
export default defineEventHandler(async event => planFood(uidOf(event), parseOr400(planFoodSchema, await readBody(event))))
