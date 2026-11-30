/**
 * GET /api/report.pdf?from=YYYY-MM-DD&to=YYYY-MM-DD&lang=uk|ru|en&details=1 (lang defaults to the user's report language setting)
 * A4 PDF for a coach: summary, charts, daily table, top foods, weight, optional food diary.
 */
export default defineEventHandler(async (event) => {
  const q = parseOr400(reportQuerySchema, getQuery(event))
  const uid = uidOf(event)
  const [{ report, entries, meta }, fonts] = await Promise.all([getReport(uid, q.from, q.to), reportFonts()])
  const pdf = await renderReportPdf(report, {
    locale: q.lang ?? meta.report_lang,
    name: meta.name,
    goalType: meta.goal_type,
    details: q.details === '1',
    entries,
    fonts,
  })
  const file = `food-report_${report.from}_${report.to}.pdf`
  setResponseHeaders(event, {
    'content-type': 'application/pdf',
    'content-disposition': `attachment; filename="${file}"`,
    'cache-control': 'private, no-store',
  })
  return pdf
})
