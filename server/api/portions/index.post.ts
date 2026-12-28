// Add or replace a named portion of one of his products.
export default defineEventHandler(async event => setPortion(uidOf(event), parseOr400(portionSchema, await readBody(event))))
