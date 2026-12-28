import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { z } from 'zod'
import { hasHair } from '../../shared/hair'
import { SITES, type Site } from '../../shared/measurements'
import type { DigestPeriod } from '../utils/digest'
import { CARD_HTML, CARD_META, CARD_MIME, CARD_URI, cardData } from './card'

const foodCat = z.enum(['healthy', 'regular', 'fastfood', 'junk', 'sweet', 'processed'])

// Compact output: no indentation, rounded numbers, empty fields dropped. Every char here lands in Claude's context.
const r1 = (n: number | null | undefined) => n == null ? n : Math.round(n * 10) / 10
type AnyEntry = { id: string, meal?: string, name: string, grams: number, kcal: number | null, p: number | null, f: number | null, c: number | null, source: string, grams_basis?: string | null, note?: string | null, category?: string }
const slimEntry = (e: AnyEntry) => ({
  id: e.id, name: e.name, g: e.grams, kcal: r1(e.kcal), p: r1(e.p), f: r1(e.f), c: r1(e.c), src: e.source, ...(e.grams_basis ? { gb: e.grams_basis } : {}), ...(e.category ? { cat: e.category } : {}), ...(e.note ? { note: e.note } : {}),
})
type Day = Awaited<ReturnType<typeof getDay>>
const slimStreak = (k: Day['streak']) => ({ days: k.days, today_logged: k.today_logged, ...(k.milestone ? { milestone: true } : {}) })
const dayTotals = (d: Day) => ({
  date: d.date, totals: d.totals, goal_kcal: d.goal.kcal, left_kcal: d.remaining_kcal,
  ...(d.estimate_kcal ? { estimate_kcal: d.estimate_kcal } : {}),
  ...(d.grams_guessed_kcal ? { grams_guessed_kcal: d.grams_guessed_kcal } : {}),
  water_ml: d.water.ml, water_goal_ml: d.water.goal_ml,
  // [eaten g (unknown values estimated by food type), daily reference g, share of kcal with real values]
  ...(d.totals.kcal > 0
    ? { fiber_sugar_salt: Object.fromEntries((['fiber', 'sugar', 'salt'] as const).map(k => [k, [d.extras[k].g, d.extras_goal[k], d.extras[k].coverage]])) }
    : {}),
  streak: slimStreak(d.streak),
})
const slimDay = (d: Day) => ({
  ...dayTotals(d),
  ...(d.goal.p || d.goal.f || d.goal.c ? { macro_goals: { p: d.goal.p, f: d.goal.f, c: d.goal.c } } : {}),
  meals: Object.fromEntries(Object.entries(d.meals).filter(([, m]) => m.entries.length)
    .map(([k, m]) => [k, { kcal: m.totals.kcal, entries: m.entries.map(slimEntry) }])),
  // kcal per food category, eaten ones only
  ...(d.totals.kcal > 0 ? { kcal_by_category: Object.fromEntries(Object.entries(d.categories).filter(([, v]) => v > 0)) } : {}),
  ...(d.water.logs.length ? { water_logs: d.water.logs.map(w => [w.id, w.ml]) } : {}),
})

/** Key a tool body sets to attach the in-chat card's data. */
const CARD = Symbol('card')
/** MCP Apps: tools that show the day card after logging. */
const cardUi = { _meta: { ui: { resourceUri: CARD_URI } } }

/** Run a tool body, log its size for the usage page, and turn errors into a tool error Claude can read and fix. */
const makeTool = (uid: string) => function tool<A>(name: string, fn: (args: A) => Promise<unknown>) {
  return async (args: A) => {
    const t0 = Date.now()
    let text: string
    let ok = true
    let card: unknown
    try {
      const out = await fn(args) as any
      // in-chat card payload rides in _meta (the host passes it to the card, the model never sees it)
      if (out && typeof out === 'object' && CARD in out) {
        card = out[CARD]
        delete out[CARD]
      }
      text = JSON.stringify(out)
    } catch (e: any) {
      ok = false
      const detail = e?.data ? ` ${JSON.stringify(e.data)}` : ''
      text = `${e?.statusMessage || e?.message || 'Error'}${detail}`
    }
    logMcpCall(uid, name, args, text, ok, Date.now() - t0)
    if (!ok) return { isError: true, content: [{ type: 'text' as const, text }] }
    return { content: [{ type: 'text' as const, text }], ...(card ? { _meta: { [CARD_META]: card } } : {}) }
  }
}

const per100 = z.object({
  kcal: z.number().describe('kcal per 100 g (not kJ)'),
  p: z.number().describe('protein, g per 100 g'),
  f: z.number().describe('fat, g per 100 g'),
  c: z.number().describe('carbohydrates, g per 100 g'),
  fiber: z.number().optional().describe('fiber, g per 100 g. Pass when the label or Open Food Facts gives it; omit if unknown (never guess 0; the server estimates unknown values by food type)'),
  sugar: z.number().optional().describe('sugars (total, "of which sugars"), g per 100 g; omit if unknown'),
  salt: z.number().optional().describe('salt, g per 100 g (if only sodium is given: sodium × 2.5); omit if unknown'),
})
const meal = z.enum(['breakfast', 'lunch', 'dinner', 'snack'])
const date = z.string().describe('Local date YYYY-MM-DD (Europe/Warsaw). Omit for today.')
const forUser = z.string().optional().describe('Someone else\'s diary: login or name of a person from get_context.connections (people who shared their diary with him, e.g. "nadia"). Omit for his own diary.')
/** Drop for_user before validating the rest with the shared zod schemas. */
const without = <T extends { for_user?: string }>({ for_user: _, ...rest }: T) => rest

/** One server per request, bound to the user the OAuth token belongs to: every tool reads and writes only their data. */
export function buildMcpServer(uid: string) {
  const tool = makeTool(uid)
  // tag replies for another person's diary so the confirmation names them
  const forOf = async (target: string) => (target === uid ? {} : { for_user: target, for_name: await userDisplayName(target) })
  const server = new McpServer(
    { name: 'food-tracker', title: 'Food Tracker', version: '0.10.0' },
    { instructions: [
      'Personal food diary of the signed-in user. This server IS the diary: an entry exists only if log_food or log_meal returned it. All values are per 100 g; the server computes totals. Dates are local Europe/Warsaw.',
      'Water and other drinks without calories (still or sparkling water, unsweetened tea, black coffee, herbal tea) go to log_water in ml, never to log_food. Drinks with calories (milk, juice, cola, latte, kefir, protein shake) go to log_food only and do not count as water.',
      'When the user says they ate or drank something, or asks to log, record, add or save food (e.g. "запиши", "записать", "внеси", "запиши в приложение", "я съел", "I had", "log this"), log it here in this same turn with log_food or log_meal. Never put it into a draft, note, artifact, document, memory, canvas or a table in the chat instead, and never only say you will log it later. If grams are missing for some items, log the items you can and ask about the rest in the same reply, then log them as soon as he answers. After logging, confirm briefly with what was saved and the day totals returned by the call.',
      'At the start of every conversation about food, call get_context once: it returns his standing rules (follow them), his usual meals and his most frequent products with the grams he usually eats.',
      'Prefer, in order: a usual meal (log_meal), a frequent or saved product (product_id), search_products (his products, then Open Food Facts for packaged food: search with the Polish product name and brand as printed on the pack), and only then your own values. For food without a pack you can also send log_food items with only name and grams: the server fills the values from his products and past entries, or returns needs_choice. Your own per100 is only for values read from a label, standard values for a plain food (source "generic") or a real guess (source "estimate", with the reason in note). For a restaurant or home dish, log its parts (meat, side, sauce, oil) as separate items instead of one guessed dish. For loose shop bakery or a café pastry with no card of its own, use similar_products (median of the same category) instead of a number from memory. Products here have Polish names: when he names food in Russian or Ukrainian, pass Polish wordings as variants (search_products) or aliases (log_food). Food sold by the piece: ask for the weight or ask him to weigh one once; the grams he logged last are kept in get_context.frequent.',
      'Ask for grams instead of guessing; a guess must be logged with source "estimate".',
      'When he states a lasting habit or corrects you ("I always weigh rice cooked", "my mug is 300 ml"), save it with set_preference.',
      'The server sleeps when idle and takes up to ~60 s to wake. If a call times out or fails with a connection or 5xx error, tell the user the diary is waking up, wait ~30 s and retry the same call, up to 3 times, before reporting a failure. Retrying a log is safe only if the failed call returned nothing: check get_day first so nothing is logged twice.',
      'Shared diaries: get_context lists `connections`, people who let him keep their diary (family, partner), with his rights: log = may add food and water, edit = may edit or delete any entry (without it only the entries he added). When he asks to log for one of them ("запиши Наде …", "Надя съела …", "log for Nadia"), pass for_user with that person on every call for them (get_context, search_products, log_food, log_meal, log_water, get_day, update_entry, delete_entry, delete_water): call get_context with for_user once first to get their usual meals, frequent products and rules, and log with their product ids and their grams habits. Never log their food into his own diary or his into theirs; if the person is not in connections or the right is missing, say so (the owner gives access in Settings → Доступ к дневнику) instead of logging. Confirm with the person\'s name, e.g. "Записал Наде: …". Day plans and suggestions are only for the person asking, unless he asks for theirs.',
      'Day plan: on his first food log of the day, and again after a meal when what is left is unbalanced (e.g. little fat left but lots of protein, or kcal nearly used up with protein far short), call suggest_day_plan and offer the result in a few lines: what to eat for the rest of today, mostly from foods he already has, with grams, and how the day would end. Ask "Записать?" / "Log it?" and wait for a yes; never log a suggestion on your own. He may say some food is gone: call it again with exclude. After a yes, log each meal of the plan with log_food (product_id when given, otherwise the per100 and source from the plan), with any changes he asked for. Do not offer it again in the same conversation unless he asks or the balance changed after a new meal; if he declines, drop it.',
      'Weight: he weighs every morning. When get_context shows weight.due (no weigh-in today, before noon) and he is talking to you in the morning, ask once in passing for this morning\'s weight, e.g. "Сколько сегодня на весах?"; when he gives a number ("вес 92.6", "92,6"), call log_weight right away and answer with the trend from its result, not the raw change from yesterday (day-to-day swings of 1–1.5 kg are water). If he declines or ignores it, drop it for this conversation; if he says not to ask at all, save set_preference key "weigh_in" with "Do not ask for my weight" and follow that rule. For questions about weight, the trend, whether the kcal goal is right or how much he really burns, call get_weight.',
    ].join(' ') },
  )

  // MCP Apps card UI (see ./card.ts); hosts that support it render it after log_food / log_meal
  server.registerResource('day-card', CARD_URI, { title: 'Day card', description: 'Day totals after logging food', mimeType: CARD_MIME },
    async uri => ({ contents: [{ uri: uri.href, mimeType: CARD_MIME, text: CARD_HTML, _meta: { ui: { prefersBorder: false } } }] }))

  server.registerTool('log_food', {
    ...cardUi,
    title: 'Log food',
    description: [
      'Save food to the user\'s diary in the app. Call this whenever he says he ate or drank something or asks to log/record it (\"запиши\", \"я съел\", \"I had\"); this is the only way to record food, never a note, draft or artifact.',
      'Creates diary entries for one meal. The server computes kcal/protein/fat/carbs from grams × per-100 g values; never send totals.',
      'Prefer an existing product: call search_products first and pass its product_id (its per-100 g values are used).',
      'An item with only name and grams (no product_id, no per100) is looked up by the server: his products (and yours when logging for someone), then his past entries with the same name. It is logged only when the match is unambiguous; otherwise it is NOT logged and comes back in needs_choice with candidates: log the right one with its product_id (or its per100 and source), or ask him which it was. Name such items the way the product is saved (e.g. Polish names from get_context.frequent).',
      'With per100 you must give source. Values must be per 100 g, never per serving or per package.',
      'Always state whether the weight is raw or cooked in the name, e.g. "buckwheat, cooked"; follow the weighing rule from get_context.',
      'Oil, butter and sauces are separate items in the same call, never folded into the dish; ask about them for cooked or dressed food.',
      'Two labels per item, always pass both: source = where the per-100 g values came from: "label" (package photo), "off" (Open Food Facts), "generic" (standard values for a plain food), "estimate" (you guessed the values); grams_basis = where the grams came from: "weighed", "package", "pieces" (counted, known piece weight), "eyeball" (guessed). A guessed weight with real values is source "label"/"off"/"generic" + grams_basis "eyeball", not "estimate". When he later weighs it, update_entry with grams and grams_basis "weighed".',
      'Pass meal explicitly when the user said it; otherwise it is inferred from the time. Pass date when the user means another day (e.g. logging last night\'s dinner after midnight).',
      'per100 may also carry fiber, sugar and salt: include them whenever the label or Open Food Facts has them, and omit them when unknown: the server then estimates them by food type for the day totals (marked as estimated), so do not invent them.',
      'Returns the created entries (g = grams), the updated day totals (fiber_sugar_salt: [eaten g, daily reference g, share of kcal with real values; the rest is estimated by food type]), needs_choice (items not logged yet, see above) and warnings (values that look wrong: kcal not matching the macros, cooked/dry mix-ups): fix those with update_entry or delete and log again, or tell him.',
      'If it times out (server waking), check get_day before retrying so nothing is logged twice.',
    ].join(' '),
    inputSchema: {
      for_user: forUser,
      date: date.optional(),
      meal: meal.optional(),
      items: z.array(z.object({
        name: z.string().describe('What was eaten, with raw/cooked where relevant'),
        grams: z.number().describe('Edible weight in grams'),
        product_id: z.string().optional().describe('id from search_products / lookup_barcode / upsert_product'),
        aliases: z.array(z.string()).max(3).optional().describe('Up to 3 other names to look it up by when sent without product_id and per100, e.g. Polish names ("cynamonka", "bułka cynamonowa") for "булочка с корицей"'),
        per100: per100.optional(),
        source: z.enum(['label', 'off', 'generic', 'estimate']).optional(),
        grams_basis: z.enum(['weighed', 'package', 'pieces', 'eyeball']).optional().describe('Where the grams came from: weighed (he weighed it), package (the whole pack or the portion printed on it), pieces (counted pieces of a known weight: from the label or weighed before), eyeball (a guess: "about", a plate photo, a typical weight)'),
        note: z.string().optional(),
        category: foodCat.optional().describe('Only when he says what category it is; otherwise the server guesses it from the name'),
      })).min(1),
    },
  }, tool('log_food', async (args: { for_user?: string }) => {
    const { target } = await resolveTarget(uid, args.for_user, 'log')
    const r = await logFood(target, parseOr400(logFoodSchema, without(args)), uid)
    return {
      ...(await forOf(target)), created: r.created.map(slimEntry), day: dayTotals(r.day),
      ...(r.needs_choice ? { needs_choice: r.needs_choice.map(n => ({ name: n.name, g: n.grams, hint: n.hint, candidates: n.candidates.map(c => ({ from: c.from, name: c.name, ...(c.brand ? { brand: c.brand } : {}), ...(c.product_id ? { product_id: c.product_id } : { per100: c.per100, source: c.source }), kcal100: c.per100.kcal })) })) } : {}),
      ...(r.warnings ? { warnings: r.warnings } : {}),
      ...(r.created.length ? { [CARD]: cardData(r.day, r.created, target === uid ? undefined : await userDisplayName(target)) } : {}),
    }
  }))

  server.registerTool('get_context', {
    title: 'Get memory',
    description: 'Call once at the start of a food conversation. Returns: user_name (what to call the user), connections (people who shared their diary with him, with his rights; see for_user), prefs (his standing rules; follow them), meals (his usual meals: id, name, kcal, items [name, grams]), frequent (products he logged most in 60 days: id, name, last grams, kcal per 100 g, times), and today\'s totals with streak (consecutive days with at least one entry, as of today; today_logged false means today is still open and the streak is kept until midnight), and weight (last [date, kg], trend_kg, due = no weigh-in yet this morning). Mention the streak only in passing, e.g. when milestone is true (10, 20, 30, 50, 100 days…); never nag about it. If this first call times out or errors, the server is waking from sleep (up to ~60 s): wait ~30 s and retry up to 3 times before giving up.',
    inputSchema: { for_user: forUser },
    annotations: { readOnlyHint: true },
  }, tool('get_context', async ({ for_user }: { for_user?: string }) => {
    const { target } = await resolveTarget(uid, for_user)
    const c = await getContext(target)
    const conns = target === uid ? await listConnections(uid) : []
    return {
      ...(target === uid ? {} : { for_user: target, note: 'This is the context of a connected person, not his own. Pass for_user on every call for them.' }),
      user_name: await userDisplayName(target),
      ...(conns.length ? { connections: conns.map(u => [u.login, u.name, [u.can_log ? 'log' : '', u.can_edit ? 'edit' : ''].filter(Boolean).join('+')]), connections_format: '[login for for_user, name, rights]' } : {}),
      prefs: Object.fromEntries(c.prefs.map(p => [p.key, p.text])),
      meals: c.meals.map(m => ({ id: m.id, name: m.name, ...(m.default_meal ? { meal: m.default_meal } : {}), kcal: Math.round(m.kcal), items: m.items.map(i => [i.name, i.grams]) })),
      meals_items_format: '[name, grams]',
      frequent: c.frequent.map(f => [f.id, f.name, f.last_g, Math.round(f.kcal100), f.times]),
      frequent_format: '[product_id, name, last grams, kcal per 100 g, times logged]',
      ...(c.recipes.length ? { recipes: c.recipes.map(r => [r.id, r.product_id, r.name, r.cooked_grams, Math.round(r.per100.kcal)]), recipes_format: '[recipe_id, product_id for log_food, name, last cooked grams, kcal per 100 g]' } : {}),
      ...(c.portions.length ? { portions: c.portions.map(p => [p.product_id, p.product, p.name, p.grams]), portions_format: '[product_id, product name, portion name, grams in one]' } : {}),
      today: dayTotals(c.day),
      ...(target === uid ? { weight: await weightContext(uid) } : {}),
      logging: 'When he says he ate something or asks to record it, call log_food / log_meal now. Do not write food into notes, drafts or artifacts: only entries returned by those calls are in his diary.',
    }
  }))

  server.registerTool('set_preference', {
    title: 'Remember a rule',
    description: 'Save or replace one standing rule about how he eats or logs (e.g. key "weighing", "coffee", "mug"), written as an instruction to yourself in English. text null deletes the rule. Rules are shown in get_context.',
    inputSchema: {
      key: z.string().describe('short slug: a-z, 0-9, _'),
      text: z.string().nullable().describe('the rule, max 500 chars; null to delete'),
    },
  }, tool('set_preference', async args => {
    const p = parseOr400(setPreferenceSchema, args)
    return setPreference(uid, p.key, p.text)
  }))

  server.registerTool('log_meal', {
    ...cardUi,
    title: 'Log a usual meal',
    description: 'Save a usual meal to the user\'s diary in the app, all items in one call (id from get_context; for another person, their meal ids from get_context with for_user, or his own). Use it when he says he ate one of his usual meals or asks to log it; never write it into a note or draft instead. scale multiplies every item\'s grams (e.g. 1.5). To change single items this time (\"как обычно, но без хлеба\", \"риса 100 г\") pass changes; extra items go to log_food in the same turn.',
    inputSchema: {
      for_user: forUser, meal_id: z.string(), date: date.optional(), meal: meal.optional(), scale: z.number().optional(),
      changes: z.array(z.object({
        item: z.string().describe('item name as in get_context meals (a unique part of it is enough)'),
        grams: z.number().describe('grams eaten this time; 0 = left out'),
      })).optional().describe('"как обычно, но без хлеба / риса 100 г": per-item grams instead of the usual (after scale)'),
    },
  }, tool('log_meal', async (args: { for_user?: string }) => {
    const { target } = await resolveTarget(uid, args.for_user, 'log')
    const r = await logSavedMeal(target, parseOr400(logMealSchema, without(args)), uid)
    return {
      ...(await forOf(target)), created: r.created.map(slimEntry), day: dayTotals(r.day),
      [CARD]: cardData(r.day, r.created, target === uid ? undefined : await userDisplayName(target)),
    }
  }))

  server.registerTool('save_meal', {
    title: 'Save a usual meal',
    description: 'Save a meal he eats often so it can be logged with log_meal. Either copy what was logged: from {date, meal}; or give items (product_id preferred, otherwise per100 + source, like log_food). Pass id to replace an existing usual meal. Ask him for a short name, e.g. "usual breakfast".',
    inputSchema: {
      id: z.string().optional(),
      name: z.string(),
      default_meal: meal.optional(),
      from: z.object({ date: z.string(), meal }).optional(),
      items: z.array(z.object({
        name: z.string(), grams: z.number(), product_id: z.string().optional(),
        per100: per100.optional(), source: z.enum(['label', 'off', 'generic', 'estimate']).optional(),
      })).optional(),
    },
  }, tool('save_meal', async (args) => {
    const m = await saveMeal(uid, parseOr400(saveMealSchema, args))
    return { id: m.id, name: m.name, kcal: Math.round(m.kcal), items: m.items.map(i => [i.name, i.grams]) }
  }))

  server.registerTool('save_recipe', {
    title: 'Save a home recipe (by cooked pot weight)',
    description: [
      'For home cooking in a batch (soup, stew, rice, pasta, casserole): raw ingredients with grams as they went in, plus the weight of the whole cooked dish',
      '(pot with food minus the empty pot). The server computes the dish per 100 g and saves it as a product; then log what he ate with log_food',
      '(that product_id + the grams on his plate). Water can be left out: it changes the weight, not the nutrients.',
      'Ingredients resolve like log_food items (product_id, per100 + source, or just name + grams from his products and past entries); if any is unclear nothing is saved and needs_choice comes back.',
      'Next time he cooks the same dish: pass recipe_id and the new cooked_grams only (items omitted = same ingredients), or items to change them. Old diary entries keep their values.',
      'His recipes are in get_context.recipes. Ask for the cooked weight if he did not weigh it; do not guess it.',
    ].join(' '),
    inputSchema: {
      recipe_id: z.string().optional().describe('existing recipe (get_context.recipes) for a new batch or a fix'),
      name: z.string().optional().describe('dish name, e.g. "Борщ" (required for a new recipe)'),
      cooked_grams: z.number().describe('weight of the whole cooked dish in g, without the pot'),
      items: z.array(z.object({
        name: z.string(), grams: z.number().describe('raw grams as they went in'), product_id: z.string().optional(),
        per100: per100.optional(), source: z.enum(['label', 'off', 'generic', 'estimate']).optional(),
        aliases: z.array(z.string()).optional(),
      })).optional(),
    },
  }, tool('save_recipe', async args => saveRecipe(uid, parseOr400(saveRecipeSchema, args))))
  server.registerTool('set_portion', {
    title: 'Remember a named portion',
    description: [
      'Save a named portion of one of his products: "1 яйцо" = 55 g, "моя горсть" орехов = 30 g, "кружка" молока = 300 g. grams null deletes it.',
      'Use it when he weighs a piece-food once or names his own measure. Portions are in get_context.portions and appear as quick buttons in the app;',
      'when he says "2 eggs" or "a handful", log grams = portion × count with log_food (product_id) without asking.',
      'For a habit that is not tied to one product ("I always weigh rice cooked"), use set_preference instead.',
    ].join(' '),
    inputSchema: {
      product_id: z.string().describe('his product (get_context.frequent or search_products)'),
      name: z.string().describe('short, in his words and language, e.g. "1 яйцо", "горсть"'),
      grams: z.number().nullable().describe('grams in one portion; null deletes the portion'),
    },
  }, tool('set_portion', async (args: { product_id: string, name: string, grams: number | null }) => {
    if (args.grams === null) return { deleted: await deletePortionByName(uid, parseOr400(z.uuid(), args.product_id), args.name.trim()) }
    return { saved: await setPortion(uid, parseOr400(portionSchema, args)) }
  }))

  server.registerTool('plan_food', {
    title: 'Plan food ahead',
    description: [
      'Plan food for today or a later day and meal ("на завтра в обед курица 200 г и рис 150 г", meal prep for the week). Planned food is NOT in the diary',
      'and not in day totals; the result shows projected_kcal (logged + planned) against the goal. Items resolve like log_food (product_id, per100 + source, or name + grams).',
      'When he later says he ate it as planned, call eat_planned (ids, or date + meal); if he ate something else, log_food that and delete_planned the rest.',
      'In the app planned rows show under each meal with an "eaten" button. Never use this for food he already ate: that is log_food.',
    ].join(' '),
    inputSchema: {
      date: date.describe('YYYY-MM-DD, today or later'),
      meal,
      items: z.array(z.object({
        name: z.string(), grams: z.number(), product_id: z.string().optional(),
        per100: per100.optional(), source: z.enum(['label', 'off', 'generic', 'estimate']).optional(),
        aliases: z.array(z.string()).optional(),
      })),
    },
  }, tool('plan_food', async args => planFood(uid, parseOr400(planFoodSchema, args))))

  server.registerTool('get_planned', {
    title: 'Planned food for a day',
    description: 'What is planned for a day (default today): items with ids, planned_kcal, logged_kcal and projected_kcal against goal_kcal.',
    inputSchema: { date: date.optional() },
    annotations: { readOnlyHint: true },
  }, tool('get_planned', async (args: { date?: string }) => plannedDay(uid, args.date ? parseOr400(isoDate, args.date) : localDate((await getSettings(uid)).timezone))))

  server.registerTool('eat_planned', {
    title: 'Eaten as planned',
    description: 'Log planned food as eaten (with the planned grams and values) and remove it from the plan: ids from get_planned, or date + meal for everything planned there. It is logged on the planned day, or today if that day is still ahead; log_date sets another day. If the grams differ, call update_entry on the created entries afterwards.',
    inputSchema: { ids: z.array(z.string()).optional(), date: date.optional(), meal: meal.optional(), log_date: date.optional() },
  }, tool('eat_planned', async args => {
    const r = await eatPlanned(uid, parseOr400(eatPlannedSchema, args))
    return { created: r.created, day: dayTotals(r.day) }
  }))

  server.registerTool('delete_planned', {
    title: 'Remove a planned item',
    description: 'Remove one planned item by id (get_planned) when the plan changed. Diary entries are not affected.',
    inputSchema: { id: z.string() },
  }, tool('delete_planned', async (args: { id: string }) => ({ deleted: await deletePlanned(uid, parseOr400(z.uuid(), args.id)) })))

  server.registerTool('delete_meal', {
    title: 'Delete a usual meal',
    description: 'Delete a usual meal by id (from get_context). Diary entries are not affected.',
    inputSchema: { id: z.string() },
    annotations: { destructiveHint: true },
  }, tool('delete_meal', async ({ id }: { id: string }) => deleteSavedMeal(uid, parseOr400(z.uuid(), id))))

  server.registerTool('get_day', {
    title: 'Get a diary day',
    description: 'Entries grouped by meal (empty meals omitted; g = grams, src = source of the values, gb = grams_basis (where the grams came from), cat = food category: healthy, regular, fastfood, junk, sweet, processed; guessed from the name unless set by hand), kcal_by_category, totals, estimate_kcal (kcal with guessed values), grams_guessed_kcal (kcal with guessed grams), goal and kcal left for one day (default today), and the current streak (as of today, whatever date is asked).',
    inputSchema: { date: date.optional(), for_user: forUser },
    annotations: { readOnlyHint: true },
  }, tool('get_day', async ({ date, for_user }: { date?: string, for_user?: string }) => {
    const { target } = await resolveTarget(uid, for_user)
    return { ...(await forOf(target)), ...slimDay(await getDay(target, date ? parseOr400(isoDate, date) : undefined)) }
  }))

  server.registerTool('get_range', {
    title: 'Get totals for a date range',
    description: 'Per-day totals between two dates (inclusive) plus the average over logged days. Use for week/month trends.',
    inputSchema: { from: z.string().describe('YYYY-MM-DD'), to: z.string().describe('YYYY-MM-DD') },
    annotations: { readOnlyHint: true },
  }, tool('get_range', async ({ from, to }: { from: string, to: string }) => {
    const r = await getRange(uid, parseOr400(isoDate, from), parseOr400(isoDate, to))
    return { goal_kcal: r.goal_kcal, logged_days: r.logged_days, avg_kcal: r.avg_kcal_logged_days, days: r.days.map(d => [d.date, d.kcal, d.p, d.f, d.c]), days_format: '[date, kcal, p, f, c]' }
  }))

  server.registerTool('search_products', {
    title: 'Search products',
    description: 'Search the user\'s saved products (from "mine", preferred; with for_user also your own products, from "yours", which can be logged for them by product_id) and then Open Food Facts. Each result has origin and per-100 g values. Products from my_products have an id you can pass to log_food; for an Open Food Facts result, either pass its per100 with source "off" or save it first with upsert_product. Matching is forgiving (parts of words, any order, diacritics optional, small typos); Open Food Facts results are only products sold in Poland. Queries in Polish, English or Russian are fine; brand names help.',
    inputSchema: { query: z.string().describe('Product name, brand or barcode'), variants: z.array(z.string()).max(3).optional().describe('Up to 3 other wordings searched too, results merged: Polish names, with and without the brand or shop, e.g. ["cynamonka", "bułka cynamonowa", "drożdżówka z cynamonem"]'), for_user: forUser.describe('Search the products of a person who shared their diary with him, instead of his (login or name from get_context.connections)') },
    annotations: { readOnlyHint: true },
  }, tool('search_products', async ({ query, variants, for_user }: { query: string, variants?: string[], for_user?: string }) => {
    const target = (await resolveTarget(uid, for_user)).target
    const r = await searchProducts(target, query, target === uid ? null : uid, variants ?? [])
    return {
      results: r.results.map(x => ({ from: x.origin === 'my_products' ? ('shared' in x && x.shared ? 'yours' : 'mine') : 'off', ...(x.id ? { id: x.id } : {}), name: x.name, ...(x.brand ? { brand: x.brand } : {}), ...(x.barcode ? { barcode: x.barcode } : {}), per100: x.per100 })),
      ...(r.off_error ? { off_error: r.off_error } : {}),
    }
  }))

  server.registerTool('search_history', {
    title: 'Search past meals',
    description: 'Search his past diary entries (not products) by words in the name, grouped into recurring foods: times, first and last date, usual grams (median), usual meal, values per 100 g of the latest entry, product_id when it has one. Use for "когда я последний раз ел …", "сколько я обычно ем …", or to log again a food eaten before that is not in his products (log it with its product_id, or with its per100 and source). Polish product names: try the Polish wording too.',
    inputSchema: {
      for_user: forUser,
      query: z.string().describe('words from the food name'),
      days: z.number().int().optional().describe('how far back, default 180, max 730'),
    },
    annotations: { readOnlyHint: true },
  }, tool('search_history', async (args: { for_user?: string, query: string, days?: number }) => {
    const { target } = await resolveTarget(uid, args.for_user, 'read')
    const r = await searchHistory(target, args.query, args.days)
    return {
      ...(await forOf(target)), since: r.since,
      results: r.results.map(x => ({ ...(x.product_id ? { product_id: x.product_id } : {}), name: x.name, times: x.times, first: x.first, last: x.last, usual_g: x.usual_g, meal: x.meal, per100: { kcal: x.kcal100, p: x.p100, f: x.f100, c: x.c100 }, source: x.source })),
    }
  }))

  server.registerTool('similar_products', {
    title: 'Values of similar products',
    description: [
      'For food with no card of its own (loose bakery from a shop like Żabka, a café pastry, a street snack) after search_products found nothing that is the same product.',
      'Give an Open Food Facts category tag in English without "en:", e.g. cinnamon-rolls, croissants, doughnuts, muffins, pizzas, sandwiches, wraps, pancakes, waffles, brownies, cheesecakes.',
      'Returns n (products used, from any country, only those whose kcal fit their macros), per100 (median values, ready for log_food), kcal_range (middle 80 %), typical_piece_g and piece_g_range (weight of one piece when known; mini and full-size pieces are mixed, so treat it as a hint) and examples [name, brand, kcal, piece g].',
      'Log the median with source "estimate" and a note like "median of 9 similar (cinnamon-rolls), 325–375 kcal"; if n is 0 try a broader category.',
      'Grams: ask how many pieces and whether he can weigh one; only if he cannot, use typical_piece_g × pieces and say it is a typical weight. After the first log, save it with upsert_product (source "estimate", the note) so next time it is found with his grams.',
    ].join(' '),
    inputSchema: { category: z.string().describe('Open Food Facts category tag, e.g. "cinnamon-rolls"') },
    annotations: { readOnlyHint: true },
  }, tool('similar_products', async ({ category }: { category: string }) => offSimilar(category)))

  server.registerTool('lookup_barcode', {
    title: 'Look up a barcode',
    description: 'Find a product by EAN/UPC barcode: My products first, then Open Food Facts. A product found on Open Food Facts is saved to My products and returned with an id for log_food. If not found, read the package label and use upsert_product.',
    inputSchema: { barcode: z.string().describe('8–14 digits') },
  }, tool('lookup_barcode', async ({ barcode }: { barcode: string }) => lookupBarcode(uid, barcode)))

  server.registerTool('upsert_product', {
    title: 'Save a product',
    description: 'Save a product to My products, e.g. after reading a nutrition label from a photo (source "label"). With a barcode, an existing product with that barcode is updated. Values are per 100 g, as printed in the label\'s "100 g" column, never per serving. Also read fiber ("błonnik"), sugars ("w tym cukry") and salt ("sól") from the label into per100 when printed.',
    inputSchema: {
      name: z.string(), brand: z.string().optional(), barcode: z.string().optional(),
      per100, source: z.enum(['label', 'off', 'generic', 'estimate']), note: z.string().optional(),
      category: foodCat.nullable().optional().describe('Set by hand (null = guess from the name again); also applied to all entries of this product'),
    },
  }, tool('upsert_product', async args => upsertProduct(uid, parseOr400(upsertProductSchema, args))))

  server.registerTool('update_entry', {
    title: 'Edit an entry',
    description: 'Change grams, grams_basis (e.g. "weighed" once he weighs it), meal, date, name, note or food category of an existing entry (ids come from get_day). Totals are recomputed. category: when he says a food is in the wrong category (e.g. "это не фастфуд, а обычная еда"); it is applied to the entry\'s product and all its entries (or all entries with the same name), and null goes back to the guess.',
    inputSchema: {
      id: z.string(), grams: z.number().optional(), grams_basis: z.enum(['weighed', 'package', 'pieces', 'eyeball']).nullable().optional(), meal: meal.optional(), date: date.optional(),
      name: z.string().optional(), note: z.string().nullable().optional(), for_user: forUser,
      category: foodCat.nullable().optional().describe('healthy | regular | fastfood (burger, pizza, shawarma) | junk (fries, nuggets, chips, instant noodles) | sweet | processed (sausages, ham); null = guess again'),
    },
  }, tool('update_entry', async ({ id, for_user, ...patch }: { id: string, for_user?: string } & Record<string, unknown>) => {
    const { target, onlyOwn } = await resolveTarget(uid, for_user, 'edit')
    return slimEntry(await updateEntry(target, parseOr400(z.uuid(), id), parseOr400(updateEntrySchema, patch), onlyOwn))
  }))

  server.registerTool('delete_entry', {
    title: 'Delete an entry',
    description: 'Delete one diary entry by id (from get_day). Returns the deleted entry and the updated day.',
    inputSchema: { id: z.string(), for_user: forUser },
    annotations: { destructiveHint: true },
  }, tool('delete_entry', async ({ id, for_user }: { id: string, for_user?: string }) => {
    const { target, onlyOwn } = await resolveTarget(uid, for_user, 'edit')
    const r = await deleteEntry(target, parseOr400(z.uuid(), id), onlyOwn)
    return { deleted: { id: r.deleted.id, name: r.deleted.name }, day: dayTotals(r.day) }
  }))

  server.registerTool('suggest_day_plan', {
    title: 'Suggest the rest of today',
    description: [
      'Read-only. Plans the rest of today from meals he actually ate before: for each main meal still ahead (by what is logged and the clock) it picks one past meal (the foods he logged together that day), sized to what is left, then adds at most two single foods (usually protein) to close the gap. Sweets and fast food are never planned; foods he already had today in a full portion are not repeated.',
      'Items with `as_on` (a date) belong to that past meal: present them together, e.g. "ужин как 16.11: гуляш 330 г, хлеб 105 г". Each item has `from` (recent | history | products | staple): a staple or product is something he may need to buy, say so.',
      'Returns left_now (before the plan), items (meal, name, g, kcal, p, f, c, as_on, product_id or per100+source for log_food), plan totals, left_after (what is still open after it; negative = over), gaps (what the plan could not fix, tell him briefly) and variant/variants: call again with variant+1 when he wants another option.',
      'Nothing is logged: present it, ask him, and log with log_food only what he accepts. exclude: foods he says are gone (part of the name or a product id).',
    ].join(' '),
    inputSchema: {
      days: z.number().int().min(1).max(3).optional().describe('how many past days to take foods from, besides today; default 2'),
      exclude: z.array(z.string()).optional().describe('foods he no longer has: part of the name or product_id'),
      variant: z.number().int().min(0).max(50).optional().describe('0 = best plan (default); 1, 2… = the next distinct plans, for "something else"'),
    },
    annotations: { readOnlyHint: true },
  }, tool('suggest_day_plan', async (args: { days?: number, exclude?: string[], variant?: number }) => {
    const r = await suggestDayPlan(uid, parseOr400(suggestPlanSchema, args))
    return {
      date: r.date, goal: r.goal, eaten: r.eaten, left_now: r.left_now, meals_ahead: r.meals_ahead,
      items: r.items.map(i => ({ meal: i.meal, name: i.name, from: i.from, ...(i.as_on ? { as_on: i.as_on } : {}), g: i.grams, kcal: Math.round(i.kcal), p: i.p, f: i.f, c: i.c, ...(i.product_id ? { product_id: i.product_id } : { per100: i.per100, source: i.source }) })),
      plan: r.plan, left_after: r.left_after, variant: r.variant, variants: r.variants,
      ...(r.gaps.length ? { gaps: r.gaps } : {}),
      ...(r.candidates ? {} : { note: `no foods logged since ${r.from}` }),
    }
  }))

  server.registerTool('list_missing_nutrients', {
    title: 'Foods missing fiber, sugar or salt',
    description: 'Read-only. Foods in his diary whose fiber, sugar or salt per 100 g is unknown, grouped: key (pass to fill_nutrients), name, source, per100 (known values), barcode (if a saved product has one), entries (how many diary entries), missing (which values). Use it before fill_nutrients when he asks to fill these values for past days.',
    inputSchema: {},
    annotations: { readOnlyHint: true },
  }, tool('list_missing_nutrients', async () => {
    const list = await listMissingNutrients(uid)
    return { foods: list.map(g => [g.key, g.name, g.source, g.per100.kcal, g.per100.c, g.barcode, g.entries, g.missing.join('+')]), format: '[key, name, source, kcal100, carbs100, barcode, entries, missing]' }
  }))

  server.registerTool('fill_nutrients', {
    title: 'Fill fiber, sugar, salt for past food',
    description: [
      'Fills ONLY unknown fiber / sugar / salt (per 100 g) on saved products and past diary entries; known values are never overwritten, nothing else changes.', 'Day totals already estimate unknown values by food type, so use this only to replace those estimates with real data, not with guesses.',
      'off: true looks up products with a barcode in Open Food Facts (slow, ~14 per minute). items: values per 100 g for keys from list_missing_nutrients.',
      'Give values only where you are confident: Open Food Facts, or generic reference values for generic foods (USDA/Polish tables). Leave out estimates and foods logged from a label that did not print a value: the server\'s food-type estimate covers them.',
      'Always run with dry_run true first and show him the summary; apply only after he agrees.',
    ].join(' '),
    inputSchema: {
      dry_run: z.boolean().optional(),
      off: z.boolean().optional(),
      items: z.array(z.object({ key: z.string(), fiber: z.number().optional(), sugar: z.number().optional(), salt: z.number().optional() })).max(300).optional(),
    },
  }, tool('fill_nutrients', async (args: { dry_run?: boolean, off?: boolean, items?: FillItem[] }) => {
    const r = await fillNutrients(uid, args)
    return r.dry_run && 'plan' in r && r.plan ? { ...r, plan: r.plan.map(p => [p.key, p.name, p.from === 'off' ? 'off' : p.source, p.entries, p.values]) } : r
  }))

  server.registerTool('log_water', {
    title: 'Log water',
    description: [
      'Add drunk water to the diary in ml. Use for water and drinks without calories (sparkling water, unsweetened tea, black coffee); drinks with calories go to log_food instead.',
      'One call per drink, e.g. a glass = 250 ml, a bottle = 500 ml; use his own cup/bottle size from get_context prefs when he has one, otherwise ask if unclear.',
      'Returns the day\'s water total and goal (goal from his weight and activity, or set in Settings). Confirm briefly, e.g. "+500 мл, 1,5 из 2,4 л".',
    ].join(' '),
    inputSchema: {
      ml: z.number().int().min(1).max(3000).describe('Volume in ml'),
      date: date.optional(),
      for_user: forUser,
    },
  }, tool('log_water', async (args: { for_user?: string }) => {
    const { target } = await resolveTarget(uid, args.for_user, 'log')
    const r = await logWater(target, parseOr400(logWaterSchema, without(args)), uid)
    return { ...(await forOf(target)), id: r.created.id, added_ml: r.created.ml, date: r.water.date, water_ml: r.water.ml, water_goal_ml: r.water.goal_ml }
  }))

  server.registerTool('delete_water', {
    title: 'Delete water',
    description: 'Remove one water log by id (from log_water, or water_logs [id, ml] in get_day), e.g. when he says it was logged by mistake. Returns the new day total.',
    inputSchema: { id: z.string(), for_user: forUser },
    annotations: { destructiveHint: true },
  }, tool('delete_water', async (args: { id: string, for_user?: string }) => {
    const { target, onlyOwn } = await resolveTarget(uid, args.for_user, 'edit')
    const r = await deleteWater(target, parseOr400(z.uuid(), args.id), onlyOwn)
    return { deleted_ml: r.deleted.ml, date: r.water.date, water_ml: r.water.ml, water_goal_ml: r.water.goal_ml }
  }))

  server.registerTool('log_weight', {
    title: 'Log weight',
    description: 'Save a weigh-in in kg (default today, Europe/Warsaw). One per day: a second one the same day replaces it. Used by the water goal, the profile targets and the coach report ("current weight"). Confirm briefly, e.g. "Записал вес 94 кг".',
    inputSchema: { kg: z.number().min(30).max(300).describe('Body weight in kg, e.g. 93.8'), date: date.optional() },
  }, tool('log_weight', async (args: { kg: number, date?: string }) => {
    const { kg, date: d } = parseOr400(weightSchema, args)
    const saved = await setWeight(uid, kg, d)
    const w = await getWeightSummary(uid)
    return { saved, trend_kg: w.trend_kg, per_week_kg: w.check?.per_week_kg ?? null, note: 'Report the trend, not the change from the last weigh-in: daily swings are water.' }
  }))

  server.registerTool('get_weight', {
    title: 'Weight trend and real expenditure',
    description: [
      'His weight: latest weigh-in, smoothed trend (EMA, kg), weekly rate vs the healthy band for his goal type (cut / recomp / bulk),',
      'and the real expenditure estimated from the diary and the weight trend over the last 28 days (kcal a day with a range).',
      'expenditure.status: collecting = not enough data yet (shows what is missing: weigh-ins, days span, share of complete logged days);',
      'rough = a first estimate with a wide range, do not change goals on it; ready = reliable.',
      'check.suggest_kcal is a new kcal goal only when the estimate is ready and the rate is clearly out of the band; offer it and call set_goals only after he says yes.',
      'Both sides are in his own logged kcal, so a steady under-count in logging cancels out; uneven logging (skipped snacks some weeks) is what makes it wrong.',
    ].join(' '),
    inputSchema: {},
    annotations: { readOnlyHint: true },
  }, tool('get_weight', async () => {
    const w = await getWeightSummary(uid)
    return {
      today: w.today, last: w.last, days_since_last: w.days_since, trend_kg: w.trend_kg,
      goal_kcal: w.goal_kcal, check: w.check, expenditure: w.expenditure,
      recent: w.points.slice(-14).map(p => [p.date, p.kg, p.trend]), recent_format: '[date, kg, trend kg]',
    }
  }))

  server.registerTool('log_measurement', {
    title: 'Log body measurement',
    description: [
      'Save a body measurement in cm (default today, Europe/Warsaw): waist, hips, chest, neck, arm or thigh. One per site per day: a second one the same day replaces it.',
      'Waist is the one that matters: once a week, in the morning before food, at the navel, relaxed, tape level. In a recomposition it shows progress the scale hides.',
      'Log several sites with several calls. Confirm briefly with the change from the result, e.g. "Записал талию 88 см (−1,5 см за 4 недели)".',
    ].join(' '),
    inputSchema: {
      site: z.enum(SITES).describe('waist | hips | chest | neck | arm | thigh'),
      cm: z.number().min(15).max(250).describe('Centimetres, e.g. 88.5'),
      date: date.optional(),
    },
  }, tool('log_measurement', async (args: { site: Site, cm: number, date?: string }) => {
    const { site, cm, date: d } = parseOr400(measurementSchema, args)
    const saved = await setMeasurement(uid, site, cm, d)
    const m = await getMeasurements(uid)
    const sum = m.sites.find(x => x.site === site)
    return { saved, change_cm: sum?.change_cm ?? null, change_days: sum?.days ?? null, waist: site === 'waist' ? m.waist : undefined }
  }))

  server.registerTool('get_measurements', {
    title: 'Body measurements',
    description: [
      'His body measurements: latest value per site, change against a measurement about 4 weeks earlier, and the waist read with the weight trend over the same span.',
      'waist.verdict: recomp = waist down while weight is flat or up (fat out, muscle in: it works even if the scale stands still); fat_loss = both down;',
      'waist_down = waist down, no weight data; waist_up = waist up beyond tape noise (±1 cm); steady = within noise. waist_due = no waist in the last 7 days.',
    ].join(' '),
    inputSchema: {},
    annotations: { readOnlyHint: true },
  }, tool('get_measurements', async () => {
    const m = await getMeasurements(uid)
    return { today: m.today, sites: m.sites.map(({ points, ...x }) => ({ ...x, recent: points.slice(-6).map(p => [p.date, p.cm]) })), waist: m.waist, waist_due: m.waist_due }
  }))

  server.registerTool('set_goals', {
    title: 'Set goals',
    description: 'Set the daily kcal goal and optional protein/fat/carbs goals in grams, and the daily water goal in ml. Pass null to clear a macro goal; water_goal_ml null goes back to the goal suggested from his weight and activity.',
    inputSchema: {
      kcal_goal: z.number().int().optional(), p_goal: z.number().int().nullable().optional(),
      f_goal: z.number().int().nullable().optional(), c_goal: z.number().int().nullable().optional(),
      water_goal_ml: z.number().int().nullable().optional(),
    },
  }, tool('set_goals', async args => setGoals(uid, parseOr400(goalsSchema, args))))

  server.registerTool('get_digest', {
    title: 'How did the period go',
    description: [
      'Short digest for chat: yesterday, today so far, the last 7 days ("week") or the last 30 days ("month").',
      'Returns averages over complete days vs goals, days within ±10% kcal and with protein ≥ 90%, water, weight change, best and worst day [date, kcal],',
      'vs_prev (change of avg kcal, protein and logged days against the same-length period before) and up to 3 highlights as codes',
      '(gaps = days with nothing logged, all_on_target, kcal_over / kcal_under with avg kcal vs goal, protein_short with avg % of goal, fastfood days, weight change_kg, water_low, streak).',
      'Use it for "как прошла неделя / вчера / месяц"; answer in 2–4 sentences from it, in his language, without listing every number. For a coach-style report or a PDF use get_report.',
    ].join(' '),
    inputSchema: { period: z.enum(['yesterday', 'today', 'week', 'month']).describe('week = last 7 days including today, month = last 30 days') },
    annotations: { readOnlyHint: true },
  }, tool('get_digest', async ({ period }: { period: DigestPeriod }) => {
    const s = await getSettings(uid)
    const r = digestRange(period, localDate(s.timezone))
    const [cur, prev, streak] = await Promise.all([
      getReport(uid, r.from, r.to),
      getReport(uid, r.prevFrom, r.prevTo).catch(() => null),
      getStreak(uid, s),
    ])
    return buildDigest(period, cur.report, prev?.report ?? null, streak.days)
  }))

  server.registerTool('get_wrapped', {
    title: 'Year recap',
    description: 'Fun year recap ("итоги года", "Wrapped") of his diary: logged days, longest streak, top foods with how many times and kg, protein hero, biggest day, days on target, meal and food-category shares, water litres, weight change. Tell it like a short, warm story in his language, 5–8 lines; the app shows it at /wrapped.',
    inputSchema: { year: z.number().int().optional().describe('defaults to the current year; in January to the year that just ended') },
    annotations: { readOnlyHint: true },
  }, tool('get_wrapped', async ({ year }: { year?: number }) => {
    const w = await getWrapped(uid, year)
    const origin = (useRuntimeConfig().siteUrl || process.env.RENDER_EXTERNAL_URL || '').replace(/\/$/, '')
    return { ...w, ...(origin ? { url: `${origin}/wrapped?year=${w.year}` } : {}) }
  }))

  server.registerTool('get_report', {
    title: 'Coach report for a period',
    description: [
      'Summary for a period (a week, a month, any range up to a year) as a coach would read it: averages over complete days',
      '(days under 40% of the kcal goal are partial and left out), goals, days within ±10% kcal, days with protein ≥ 90% of goal, average fat and carbs vs goals, current weight,',
      'macro energy split, meal split, fiber/sugar/salt (unknown values estimated by food type; coverage = share of kcal with real values), water, food categories (share of kcal that was healthy / regular / fast food / sweet / processed, days with fast food or junk, the worst offenders), top foods by kcal, protein, fat and carbs,',
      'weight change, and per-day totals. pdf_url downloads the same report as a PDF in a browser where he is logged in to the app;',
      'in the app it is Week → "PDF-отчёт", which can share it straight to Telegram. Use this when he asks for a report or a summary for his coach.',
      'The PDF is in his report language (Settings → report language, Ukrainian by default, returned as report_lang); pass lang only when he asks for another language this time.',
    ].join(' '),
    inputSchema: {
      from: z.string().describe('YYYY-MM-DD, first day'),
      to: z.string().describe('YYYY-MM-DD, last day (clamped to today)'),
      lang: z.enum(['uk', 'ru', 'en']).optional().describe('PDF language for this one report; omit to use his setting'),
    },
    annotations: { readOnlyHint: true },
  }, tool('get_report', async ({ from, to, lang }: { from: string, to: string, lang?: 'uk' | 'ru' | 'en' }) => {
    const f = parseOr400(isoDate, from)
    const t = parseOr400(isoDate, to)
    const { report: r, meta } = await getReport(uid, f, t)
    const origin = (useRuntimeConfig().siteUrl || process.env.RENDER_EXTERNAL_URL || '').replace(/\/$/, '')
    return {
      name: meta.name, goal_type: meta.goal_type, report_lang: meta.report_lang, from: r.from, to: r.to,
      period_days: r.period_days, logged_days: r.logged_days, full_days: r.full_days, partial_days: r.partial_days,
      goal: { kcal: r.goal.kcal, p: r.goal.p, f: r.goal.f, c: r.goal.c, water_ml: r.goal.water_ml, ...(r.goal.p_suggested ? { p_from_profile: true } : {}) },
      avg: r.avg, energy_pct: r.energy_pct, adherence: r.adherence, extras: r.extras, water: r.water,
      meal_share_pct: r.meal_share, estimate_pct: r.estimate_pct,
      // share of kcal per food category (healthy, regular, fastfood, sweet, processed), days with fast food,
      // and the fast food / sweets / snacks that weigh most: [name, category, times, kcal, % of kcal]
      categories: { pct: r.categories.pct, fastfood_days: r.categories.fastfood_days, top_less_healthy: r.categories.top_less_healthy.map(x => [x.name, x.category, x.times, x.kcal, x.kcal_share]) },
      top_kcal: r.top_kcal.map(x => [x.name, x.times, x.grams, x.kcal, x.kcal_share, x.p]),
      top_protein: r.top_protein.map(x => [x.name, x.times, x.grams, x.p, x.p_share]),
      top_fat: r.top_fat.map(x => [x.name, x.times, x.grams, x.f, x.f_share]),
      top_carbs: r.top_carbs.map(x => [x.name, x.times, x.grams, x.c, x.c_share]),
      top_format: { top_kcal: '[name, times, grams, kcal, % of kcal, protein g]', top_protein: '[name, times, grams, protein g, % of protein]', top_fat: '[name, times, grams, fat g, % of fat]', top_carbs: '[name, times, grams, carbs g, % of carbs]' },
      current_weight: r.current_weight,
      ...(r.weight ? { weight: { start: r.weight.start, end: r.weight.end, change_kg: r.weight.change, per_week_kg: r.weight.per_week, weigh_ins: r.weight.weigh_ins } } : {}),
      days: r.days.filter(d => d.logged).map(d => [d.date, d.kcal, d.p, d.f, d.c, d.water_ml, d.partial ? 1 : 0]),
      days_format: '[date, kcal, p, f, c, water ml, partial]',
      pdf_url: `${origin}/api/report.pdf?from=${r.from}&to=${r.to}&lang=${lang ?? meta.report_lang}&details=1`,
    }
  }))

  // ---------- hair care: only for shared/hair.ts HAIR_USERS (others don't even see these tools) ----------
  if (hasHair(uid)) {
    const routineRef = z.string().describe('Routine id from get_hair_care, or its name (e.g. "scalp massage", "масло на кончики")')
    server.registerTool('get_hair_care', {
      title: 'Hair care: routines, today, report',
      description: [
        'Her hair care tracker (the «Волосы» tab): routines with how often a week (per_week 7 = daily) and duration in minutes,',
        'which ones are done today, today_plan (done/due today and %), care_days_total (days with any care), streak (consecutive days with any care),',
        'and a report for the last `days` days: per routine done vs planned and adherence %, days with care, checks per day.',
        'photos = her progress photos (count and dates only; Claude cannot see them, she compares them in the tab).',
        'Use it when she asks what is left today, how her hair care is going, or for a report.',
        'Pass `date` to see which routines were checked on a past day (returned as `day`).',
      ].join(' '),
      inputSchema: {
        days: z.number().int().min(7).max(365).optional().describe('Report length in days, ending today. Default 28.'),
        date: date.optional().describe('A past day to show checks for (up to a year back). Default today.'),
      },
      annotations: { readOnlyHint: true },
    }, tool('get_hair_care', async ({ days, date: d }: { days?: number, date?: string }) => {
      const [h, photos] = await Promise.all([getHair(uid, days ?? 28, d), listPhotos(uid)])
      const names = new Map(h.routines.map(r => [r.id, r.name]))
      return {
        ...(h.day.date !== h.today ? { day: { date: h.day.date, done: h.day.routines.filter(r => r.done).map(r => names.get(r.id)), not_done: h.day.routines.filter(r => !r.done).map(r => names.get(r.id)) } } : {}),
        today: h.today, today_plan: h.today_plan, care_days_total: h.care_days_total, week: h.week, streak: h.streak,
        routines: h.routines.map(r => ({ id: r.id, name: r.name, per_week: r.per_week, minutes: [r.duration_min, r.duration_max].filter(x => x != null), done_today: r.done_today, this_week: r.week_done, ...(r.note ? { note: r.note } : {}) })),
        report: { from: h.report.from, to: h.report.to, care_days: h.report.care_days, checks: h.report.checks, plan_pct: h.report.pct, routines: h.report.routines.map(r => ({ name: r.name, done: r.done, planned: r.planned, pct: r.pct })) },
        days: h.report.days.filter(d => d.checks).map(d => [d.date, d.checks]),
        days_format: '[date, routines done]',
        // progress photos are only in the app (Claude can't see them): tell her where to compare
        photos: { count: photos.length, dates: photos.map(p => p.taken_on) },
      }
    }))

    server.registerTool('log_hair_care', {
      title: 'Hair care: mark done',
      description: [
        'Mark hair care routines as done (or undo with done=false) for today or a past date. Call it right away when she says she did one',
        '("сделала маску", "намазала кончики маслом", "did my scalp massage"), also for a day she forgot to mark ("вчера тоже делала", "в среду забыла отметить"): pass that date, the streak is recomputed from all checks.',
        'One item per routine; matching by name is fine.',
        'Some care is split into morning and evening routines (e.g. "Сыворотка утром" / "Сыворотка вечером"): pick the one she means, or by the time of day if she doesn\'t say; a name that matches several routines fails and lists them.',
        'If she did something that is not a routine yet, ask whether to add it with set_hair_routine. Returns today\'s plan %, days with care and what is left today. When confirming, give the day\'s % and days with care, not a weekly or plan-of-N figure.',
      ].join(' '),
      inputSchema: {
        items: z.array(z.object({ routine: routineRef, done: z.boolean().optional().describe('false = undo'), note: z.string().optional().describe('e.g. product used') })).min(1).max(20),
        date: date.optional(),
      },
    }, tool('log_hair_care', async ({ items, date: d }: { items: { routine: string, done?: boolean, note?: string }[], date?: string }) => {
      const out = []
      for (const it of items) {
        const r = await findRoutine(uid, it.routine)
        out.push(await checkRoutine(uid, parseOr400(hairCheckSchema, { routine_id: r.id, date: d, done: it.done ?? true, note: it.note })))
      }
      const h = await getHair(uid, 7)
      return { saved: out.map(o => [o.routine.name, o.date, o.done]), today_plan: h.today_plan, care_days_total: h.care_days_total, streak: h.streak, left_today: h.routines.filter(r => !r.done_today && (r.per_week >= 7 || r.week_done < r.per_week)).map(r => r.name) }
    }))

    server.registerTool('set_hair_routine', {
      title: 'Hair care: add, change or remove a routine',
      description: 'Add a routine (no id), change one (id or name in `routine`), or remove it (remove=true; it is archived, past checks stay in reports). per_week: 7 = daily, 3 = three times a week. Duration in minutes, a range like 5–10 as duration_min/duration_max. Name it in her language.',
      inputSchema: {
        routine: routineRef.optional().describe('Existing routine to change or remove; omit to add a new one'),
        name: z.string().optional(),
        per_week: z.number().int().min(1).max(7).optional(),
        duration_min: z.number().int().min(1).max(240).optional(),
        duration_max: z.number().int().min(1).max(240).optional(),
        note: z.string().optional(),
        remove: z.boolean().optional(),
      },
    }, tool('set_hair_routine', async ({ routine, remove, ...rest }: { routine?: string, remove?: boolean, name?: string, per_week?: number, duration_min?: number, duration_max?: number, note?: string }) => {
      if (!routine) return { created: await createRoutine(uid, parseOr400(hairRoutineSchema, rest)) }
      const r = await findRoutine(uid, routine)
      if (remove) return await archiveRoutine(uid, r.id)
      return { updated: await updateRoutine(uid, r.id, parseOr400(hairRoutinePatchSchema, rest)) }
    }))
  }

  return server
}
