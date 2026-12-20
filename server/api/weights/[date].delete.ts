// Delete a mistaken weigh-in.
export default defineEventHandler(async (event) => {
  const date = parseOr400(isoDate, getRouterParam(event, 'date'))
  return deleteWeight(uidOf(event), date)
})
