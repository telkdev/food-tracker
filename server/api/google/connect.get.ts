import { randomBytes } from 'node:crypto'

// Settings → Google Health → Connect: send the browser to Google's consent screen.
export default defineEventHandler((event) => {
  const uid = uidOf(event)
  if (!googleConfig().enabled) throw createError({ statusCode: 503, statusMessage: 'Google Health is not configured on the server' })
  const state = randomBytes(24).toString('base64url')
  // bound to this user and checked in the callback (CSRF); lax so it comes back on Google's top-level redirect
  setCookie(event, 'ft_google_state', `${state}.${uid}`, { httpOnly: true, secure: !import.meta.dev, sameSite: 'lax', path: '/api/google', maxAge: 600 })
  return sendRedirect(event, googleAuthUrl(baseUrl(event), state))
})
