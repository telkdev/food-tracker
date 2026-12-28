// Food planned for a day (?date=YYYY-MM-DD, default today) with the projected total.
export default defineEventHandler(async (event) => {
  const uid = uidOf(event)
  const q = getQuery(event)
  const date = q.date ? parseOr400(isoDate, q.date) : localDate((await getSettings(uid)).timezone)
  return plannedDay(uid, date)
})
