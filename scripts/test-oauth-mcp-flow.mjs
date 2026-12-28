// End-to-end check of OAuth (DCR, PKCE, consent, refresh rotation) and all MCP tools against a running server.
// Writes test entries on 2026-11-07. Usage: BASE_URL=http://localhost:3000 APP_LOGIN=owner APP_PASSWORD=... node scripts/test-oauth-mcp-flow.mjs
import { createHash, randomBytes } from 'node:crypto'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js'

const B = process.env.BASE_URL || 'http://localhost:3000'
const ok = (c, m) => { if (!c) { console.error('FAIL', m); process.exit(1) } console.log('ok  ', m) }
const REDIRECT = 'https://claude.ai/api/mcp/auth_callback'

// 1. 401 + discovery
let r = await fetch(`${B}/mcp`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' })
const www = r.headers.get('www-authenticate')
ok(r.status === 401 && www.includes(`resource_metadata="${B}/.well-known/oauth-protected-resource"`), `401 with ${www}`)
const prm = await (await fetch(`${B}/.well-known/oauth-protected-resource`)).json()
ok(prm.resource === `${B}/mcp` && prm.authorization_servers[0] === B, 'protected resource metadata')
const as = await (await fetch(`${B}/.well-known/oauth-authorization-server`)).json()
ok(as.client_id_metadata_document_supported && as.token_endpoint_auth_methods_supported.includes('none') && as.code_challenge_methods_supported.includes('S256'), 'AS metadata advertises CIMD + none + S256')

// 2. DCR: bad redirect rejected, Claude's accepted
r = await fetch(as.registration_endpoint, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ redirect_uris: ['https://evil.example/cb'] }) })
ok(r.status === 400, 'DCR rejects foreign redirect_uri')
const client = await (await fetch(as.registration_endpoint, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ client_name: 'Claude', redirect_uris: [REDIRECT] }) })).json()
ok(client.client_id?.startsWith('dcr_'), `DCR client ${client.client_id}`)

// 3. authorize without login → login page
const verifier = randomBytes(32).toString('base64url')
const challenge = createHash('sha256').update(verifier).digest('base64url')
const q = new URLSearchParams({ response_type: 'code', client_id: client.client_id, redirect_uri: REDIRECT, code_challenge: challenge, code_challenge_method: 'S256', state: 'xyz', scope: 'diary offline_access', resource: `${B}/mcp` })
r = await fetch(`${as.authorization_endpoint}?${q}`, { redirect: 'manual' })
ok(r.status === 302 && r.headers.get('location').startsWith('/login?next=%2Foauth%2Fauthorize'), 'not logged in → /login?next=…')
// wrong redirect → error page, not a redirect
r = await fetch(`${as.authorization_endpoint}?${new URLSearchParams({ ...Object.fromEntries(q), redirect_uri: 'https://evil.example/cb' })}`, { redirect: 'manual' })
ok(r.status === 400, 'unregistered redirect_uri → error page, no redirect')

// 4. login, consent
r = await fetch(`${B}/api/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ login: process.env.APP_LOGIN || 'owner', password: process.env.APP_PASSWORD }) })
let cookie = r.headers.getSetCookie().map(c => c.split(';')[0]).join('; ')
r = await fetch(`${as.authorization_endpoint}?${q}`, { headers: { cookie } })
const html = await r.text()
cookie = [cookie, ...r.headers.getSetCookie().map(c => c.split(';')[0])].reduce((acc, c) => { const [k] = c.split('='); acc[k] = c; return acc }, {})
cookie = Object.values(cookie).join('; ')
ok(r.status === 200 && html.includes('Connect to your food diary?') && html.includes('claude.ai'), 'consent page shows redirect host')
const fields = Object.fromEntries([...html.matchAll(/name="([^"]+)" value="([^"]*)"/g)].map(m => [m[1], m[2].replace(/&amp;/g, '&')]))
// CSRF: tampered token rejected
r = await fetch(`${B}/oauth/authorize`, { method: 'POST', redirect: 'manual', headers: { cookie, 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ ...fields, csrf: 'x'.repeat(fields.csrf.length), action: 'approve' }) })
ok(r.status === 400, 'bad CSRF token rejected')
r = await fetch(`${B}/oauth/authorize`, { method: 'POST', redirect: 'manual', headers: { cookie, 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ ...fields, action: 'approve' }) })
const loc = new URL(r.headers.get('location'))
ok(r.status === 303 && loc.origin + loc.pathname === REDIRECT && loc.searchParams.get('state') === 'xyz', `approve → ${loc.origin}${loc.pathname}?code=…&state=xyz`)
const code = loc.searchParams.get('code')

// 5. token exchange (form-urlencoded)
const tok = body => fetch(as.token_endpoint, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(body) })
r = await tok({ grant_type: 'authorization_code', code, redirect_uri: REDIRECT, client_id: client.client_id, code_verifier: 'wrong'.padEnd(43, 'x') })
ok(r.status === 400 && (await r.json()).error === 'invalid_grant', 'wrong PKCE verifier → invalid_grant (and burns the code)')
// get a fresh code (code is single-use)
r = await fetch(`${as.authorization_endpoint}?${q}`, { headers: { cookie } })
const html2 = await r.text()
cookie = [cookie, ...r.headers.getSetCookie().map(c => c.split(';')[0])].reduce((acc, c) => { const [k] = c.split('='); acc[k] = c; return acc }, {}); cookie = Object.values(cookie).join('; ')
const f2 = Object.fromEntries([...html2.matchAll(/name="([^"]+)" value="([^"]*)"/g)].map(m => [m[1], m[2].replace(/&amp;/g, '&')]))
r = await fetch(`${B}/oauth/authorize`, { method: 'POST', redirect: 'manual', headers: { cookie, 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ ...f2, action: 'approve' }) })
const code2 = new URL(r.headers.get('location')).searchParams.get('code')
r = await tok({ grant_type: 'authorization_code', code: code2, redirect_uri: REDIRECT, client_id: client.client_id, code_verifier: verifier })
const t1 = await r.json()
ok(r.status === 200 && t1.access_token && t1.refresh_token && t1.expires_in === 3600, 'code + PKCE → access + refresh token')
r = await tok({ grant_type: 'authorization_code', code: code2, redirect_uri: REDIRECT, client_id: client.client_id, code_verifier: verifier })
ok(r.status === 400, 'code reuse rejected')

// 6. MCP with the token, through the official SDK client
const mcp = new Client({ name: 'flow-test', version: '1' })
await mcp.connect(new StreamableHTTPClientTransport(new URL(`${B}/mcp`), { requestInit: { headers: { Authorization: `Bearer ${t1.access_token}` } } }))
const tools = (await mcp.listTools()).tools.map(t => t.name)
ok(tools.length >= 22 && tools.includes('log_weight') && tools.includes('get_weight') && tools.includes('suggest_day_plan') && tools.includes('log_water') && tools.includes('get_report'), `tools: ${tools.join(', ')}`)
const call = async (name, args) => { const res = await mcp.callTool({ name, arguments: args }); return { err: res.isError, data: res.isError ? res.content[0].text : JSON.parse(res.content[0].text) } }
let res = await call('get_report', { from: '2026-11-01', to: '2026-11-07' })
ok(!res.err && res.data.period_days === 7 && res.data.pdf_url.includes('/api/report.pdf?from=2026-11-01'), `get_report: ${res.data.logged_days} days logged, avg ${res.data.avg?.kcal} kcal`)
res = await call('get_day', { date: '2026-11-07' })
ok(!res.err && res.data.totals.kcal > 0, `get_day: ${res.data.totals.kcal} kcal, ${res.data.left_kcal} left`)
// water: a date with no real data, removed again
res = await call('log_water', { ml: 330, date: '2020-01-01' })
ok(!res.err && res.data.water_ml >= 330 && res.data.water_goal_ml >= 1500, `log_water: ${res.data.water_ml} of ${res.data.water_goal_ml} ml`)
const waterId = res.data.id
res = await call('log_water', { ml: 0 })
ok(res.err, 'log_water rejects 0 ml')
res = await call('get_day', { date: '2020-01-01' })
ok(!res.err && res.data.water_logs?.some(w => w[0] === waterId), 'get_day lists water logs')
res = await call('delete_water', { id: waterId })
ok(!res.err && res.data.deleted_ml === 330, 'delete_water')
// make sure a Skyr exists in My products (a fresh local database has none)
await call('upsert_product', { name: 'Skyr naturalny', per100: { kcal: 64, p: 11, f: 0, c: 4 }, source: 'label' })
res = await call('search_products', { query: 'skyr' })
ok(!res.err && res.data.results[0].from === 'mine' && res.data.results[0].id, `search_products: ${res.data.results.map(r => `${r.from}:${r.name}`).join(' | ')}`)
const skyrId = res.data.results[0].id
res = await call('log_food', { date: '2026-11-07', meal: 'snack', items: [{ name: 'Skyr naturalny', grams: 150, product_id: skyrId }] })
ok(!res.err && res.data.created[0].kcal === 96, `log_food via product_id: ${res.data.created[0].kcal} kcal (64 × 1.5)`)
const entryId = res.data.created[0].id
res = await call('update_entry', { id: entryId, grams: 200 })
ok(!res.err && res.data.kcal === 128, `update_entry recomputes: ${res.data.kcal} kcal`)
res = await call('log_food', { items: [{ name: 'per serving mistake', grams: 30, per100: { kcal: 2000, p: 1, f: 1, c: 1 }, source: 'estimate' }] })
ok(res.err, `bad values rejected as tool error: ${res.data.slice(0, 80)}`)
res = await call('log_food', { items: [{ name: 'no values', grams: 30 }] })
ok(!res.err && res.data.created.length === 0 && res.data.needs_choice?.length === 1, 'unknown food without values → needs_choice, nothing logged')
res = await call('upsert_product', { name: 'Twaróg półtłusty', brand: 'Mlekovita', barcode: '5900512320618', per100: { kcal: 133, p: 18, f: 5, c: 3.7 }, source: 'label' })
ok(!res.err && res.data.id, 'upsert_product from label')
res = await call('lookup_barcode', { barcode: '5900512320618' })
ok(!res.err && res.data.origin === 'my_products', 'lookup_barcode finds saved label product locally')
res = await call('lookup_barcode', { barcode: '5900512320619' })
ok(res.err && res.data.includes('check digit'), 'misread barcode digit → tool error asking to re-read')
res = await call('get_range', { from: '2026-11-01', to: '2026-11-07' })
ok(!res.err && res.data.logged_days === 1, `get_range avg ${res.data.avg_kcal}, days ${JSON.stringify(res.data.days[0])}`)
res = await call('delete_entry', { id: entryId })
ok(!res.err && res.data.deleted.id === entryId, 'delete_entry')
res = await call('suggest_day_plan', { days: 2 })
ok(!res.err && Array.isArray(res.data.items) && res.data.left_now && res.data.plan, `suggest_day_plan: ${res.data.items?.length} items, plan ${res.data.plan?.kcal} kcal`)
res = await call('set_goals', { kcal_goal: 2500 })
ok(!res.err, 'set_goals')
// memory: rules, usual meals, frequent products
res = await call('get_context', {})
ok(!res.err && res.data.prefs.weighing && res.data.prefs.oil_and_sauce, `get_context: prefs ${Object.keys(res.data.prefs).join(', ')}, ${res.data.frequent.length} frequent, ${res.data.meals.length} meals`)
res = await call('set_preference', { key: 'flow_test', text: 'test rule' })
ok(!res.err && res.data.key === 'flow_test', 'set_preference saves')
res = await call('set_preference', { key: 'Bad Key!', text: 'x' })
ok(res.err, 'set_preference rejects a bad key')
res = await call('set_preference', { key: 'flow_test', text: null })
ok(!res.err && res.data.deleted === 'flow_test', 'set_preference null deletes')
res = await call('save_meal', { name: 'flow test meal', default_meal: 'breakfast', items: [{ name: 'Skyr naturalny', grams: 150, product_id: skyrId }, { name: 'olive oil', grams: 5, per100: { kcal: 884, p: 0, f: 100, c: 0 }, source: 'generic' }] })
ok(!res.err && res.data.kcal === 140, `save_meal from items: ${res.data.kcal} kcal (96 + 44)`)
const mealId = res.data.id
// a date with no real diary data, cleaned up afterwards
res = await call('log_meal', { meal_id: mealId, date: '2020-01-01', scale: 2 })
ok(!res.err && res.data.created.length === 2 && res.data.created[0].g === 300 && Math.round(res.data.created.reduce((a, e) => a + e.kcal, 0)) === 280, `log_meal ×2: ${res.data.created.map(e => `${e.name} ${e.g} g`).join(', ')}`)
const mealEntries = res.data.created.map(e => e.id)
res = await call('save_meal', { name: 'copied', from: { date: '2020-01-01', meal: 'breakfast' } })
ok(!res.err && res.data.items.length === 2, 'save_meal from diary')
await call('delete_meal', { id: res.data.id })
for (const id of mealEntries) await call('delete_entry', { id })
res = await call('delete_meal', { id: mealId })
ok(!res.err && res.data.deleted.id === mealId, 'delete_meal')
await mcp.close()
r = await fetch(`${B}/api/usage?days=1`, { headers: { cookie } })
const usage = await r.json()
ok(r.status === 200 && usage.total.calls >= 12, `usage logged: ${usage.total.calls} calls, ~${usage.total.tokens} tokens; top ${usage.by_tool.slice(0, 3).map(t => `${t.tool}≈${t.avg_tokens}`).join(', ')}`)

// 7. refresh rotation + reuse detection
r = await tok({ grant_type: 'refresh_token', refresh_token: t1.refresh_token, client_id: client.client_id })
const t2 = await r.json()
ok(r.status === 200 && t2.refresh_token !== t1.refresh_token, 'refresh rotates the refresh token')
r = await fetch(`${B}/mcp`, { method: 'POST', headers: { Authorization: `Bearer ${t1.access_token}`, 'content-type': 'application/json', accept: 'application/json, text/event-stream' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' }) })
ok(r.status === 401, 'old access token revoked after refresh')
r = await tok({ grant_type: 'refresh_token', refresh_token: t1.refresh_token, client_id: client.client_id })
ok(r.status === 400 && (await r.json()).error === 'invalid_grant', 'reused refresh token → invalid_grant')
r = await fetch(`${B}/mcp`, { method: 'POST', headers: { Authorization: `Bearer ${t2.access_token}`, 'content-type': 'application/json', accept: 'application/json, text/event-stream' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' }) })
ok(r.status === 401, 'reuse revoked the whole token family')
console.log('\nALL PASSED')
