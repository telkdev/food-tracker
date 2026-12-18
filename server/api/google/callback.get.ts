// Google redirects here after the consent screen. Always ends on Settings with ?google=<result>.
export default defineEventHandler(async (event) => {
  const uid = uidOf(event)
  const q = getQuery(event)
  const back = (result: string) => sendRedirect(event, `/settings?google=${result}#google`)
  const cookie = getCookie(event, 'ft_google_state') ?? ''
  deleteCookie(event, 'ft_google_state', { path: '/api/google' })
  if (q.error) return back(q.error === 'access_denied' ? 'denied' : 'error')
  const [state, owner] = cookie.split('.')
  if (!state || typeof q.state !== 'string' || q.state !== state || owner !== uid || typeof q.code !== 'string') return back('error')
  try {
    await connectGoogle(uid, baseUrl(event), q.code)
  }
  catch (e: any) {
    console.warn('[google] connect failed', e?.message ?? e)
    return back(String(e?.message ?? '').includes('permission') ? 'noscope' : 'error')
  }
  // send the last week in the background; the page shows progress via status
  resyncGoogle(uid, 7).catch(e => console.warn('[google] first sync failed', e?.message ?? e))
  return back('ok')
})
