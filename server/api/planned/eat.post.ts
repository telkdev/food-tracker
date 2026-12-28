// Eaten as planned: logs the items and removes them from the plan.
export default defineEventHandler(async event => eatPlanned(uidOf(event), parseOr400(eatPlannedSchema, await readBody(event))))
