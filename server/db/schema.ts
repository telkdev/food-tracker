import { sql } from 'drizzle-orm'
import {
  bigint, boolean, check, customType, date, index, integer, jsonb, numeric, pgEnum, pgTable, primaryKey, text, timestamp, unique, uniqueIndex, uuid,
} from 'drizzle-orm/pg-core'
import type { Site } from '../../shared/measurements'

/**
 * All nutrition values are per 100 g.
 * numeric (exact decimal) instead of real/float, read as JS numbers.
 * Entry totals are Postgres GENERATED columns: nobody (client, Claude, server bug) can write them.
 */

export const productSource = pgEnum('product_source', ['label', 'off', 'generic', 'estimate'])
export const entrySource = pgEnum('entry_source', ['label', 'off', 'generic', 'estimate', 'lifesum'])
export const GRAMS_BASIS = ['weighed', 'package', 'pieces', 'eyeball'] as const
export type GramsBasis = typeof GRAMS_BASIS[number]
export const mealEnum = pgEnum('meal', ['breakfast', 'lunch', 'dinner', 'snack'])

// per-100 g value: up to 9999.99
const per100 = (name: string) => numeric(name, { precision: 6, scale: 2, mode: 'number' })

// Owner of a row: users.id ("owner" is Vasyl, who had the app before multi-user). Every query filters by it.
const userId = () => text('user_id').notNull()

const timestamps = {
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow().$onUpdate(() => new Date()),
}

// Sanity limits: catch kJ-in-kcal mistakes and broken OFF records before they hit the diary.
// Pure fat is ~900 kcal/100 g; protein + fat + carbs can't exceed 100 g per 100 g (small rounding slack).
const nutritionChecks = (prefix: string, t: { kcal100: any, p100: any, f100: any, c100: any, fiber100: any, sugar100: any, salt100: any }) => [
  check(`${prefix}_kcal100_range`, sql`${t.kcal100} >= 0 and ${t.kcal100} <= 950`),
  check(`${prefix}_macros_nonneg`, sql`${t.p100} >= 0 and ${t.f100} >= 0 and ${t.c100} >= 0`),
  check(`${prefix}_macros_sum`, sql`${t.p100} + ${t.f100} + ${t.c100} <= 105`),
  // optional extras (NULL = unknown, e.g. old entries and estimates). Fiber is not part of carbs on EU labels,
  // so it is not bounded by c100; sugar is a part of carbs.
  check(`${prefix}_extras_range`, sql`coalesce(${t.fiber100}, 0) between 0 and 100 and coalesce(${t.sugar100}, 0) between 0 and 100 and coalesce(${t.salt100}, 0) between 0 and 100`),
  check(`${prefix}_sugar_in_carbs`, sql`${t.sugar100} is null or ${t.sugar100} <= ${t.c100} + 1`),
]

// Fiber, sugars (total, not only added) and salt per 100 g, as on EU labels and in Open Food Facts. Nullable.
const extras100 = () => ({
  fiber100: per100('fiber100'),
  sugar100: per100('sugar100'),
  salt100: per100('salt100'),
})

export const products = pgTable('products', {
  id: uuid('id').primaryKey().defaultRandom(),
  userId: userId(),
  name: text('name').notNull(),
  brand: text('brand'),
  // Normalised GTIN (digits only). EAN-13/UPC-A normalisation happens in the app layer.
  barcode: text('barcode'),
  kcal100: per100('kcal100').notNull(),
  p100: per100('p100').notNull(),
  f100: per100('f100').notNull(),
  c100: per100('c100').notNull(),
  ...extras100(),
  source: productSource('source').notNull(),
  // food category set by hand (shared/foodCategory.ts); null = guessed from the name at read time
  category: text('category'),
  note: text('note'),
  ...timestamps,
}, t => [
  ...nutritionChecks('products', t),
  check('products_category', sql`${t.category} in ('healthy', 'regular', 'fastfood', 'junk', 'sweet', 'processed')`),
  check('products_barcode_digits', sql`${t.barcode} ~ '^[0-9]{8,14}$'`),
  index('products_name_lower_idx').on(sql`lower(${t.name})`),
  // one product per barcode per user (Postgres allows many NULL barcodes)
  unique('products_user_barcode_unique').on(t.userId, t.barcode),
])

export const entries = pgTable('entries', {
  id: uuid('id').primaryKey().defaultRandom(),
  userId: userId(),
  // Local calendar date in settings.timezone. Computed on the server, never from UTC "now".
  date: date('date', { mode: 'string' }).notNull(),
  meal: mealEnum('meal').notNull(),
  productId: uuid('product_id').references(() => products.id, { onDelete: 'set null' }),
  name: text('name').notNull(),
  grams: numeric('grams', { precision: 7, scale: 1, mode: 'number' }).notNull(),
  // snapshot of per-100 g values at log time
  kcal100: per100('kcal100').notNull(),
  p100: per100('p100').notNull(),
  f100: per100('f100').notNull(),
  c100: per100('c100').notNull(),
  // computed by Postgres
  kcal: numeric('kcal', { precision: 9, scale: 2, mode: 'number' }).generatedAlwaysAs(sql`round(grams * kcal100 / 100, 2)`),
  p: numeric('p', { precision: 9, scale: 2, mode: 'number' }).generatedAlwaysAs(sql`round(grams * p100 / 100, 2)`),
  f: numeric('f', { precision: 9, scale: 2, mode: 'number' }).generatedAlwaysAs(sql`round(grams * f100 / 100, 2)`),
  c: numeric('c', { precision: 9, scale: 2, mode: 'number' }).generatedAlwaysAs(sql`round(grams * c100 / 100, 2)`),
  ...extras100(),
  // NULL when the per-100 g value is unknown
  fiber: numeric('fiber', { precision: 9, scale: 2, mode: 'number' }).generatedAlwaysAs(sql`round(grams * fiber100 / 100, 2)`),
  sugar: numeric('sugar', { precision: 9, scale: 2, mode: 'number' }).generatedAlwaysAs(sql`round(grams * sugar100 / 100, 2)`),
  salt: numeric('salt', { precision: 9, scale: 3, mode: 'number' }).generatedAlwaysAs(sql`round(grams * salt100 / 100, 3)`),
  source: entrySource('source').notNull(),
  // food category set by hand (or copied from the product); null = guessed from the name at read time
  category: text('category'),
  // where the grams came from (migration 0023): weighed, package (whole pack or its stated portion),
  // pieces (counted pieces of a known weight), eyeball (a guess). NULL = not said (older entries, app entries)
  gramsBasis: text('grams_basis').$type<GramsBasis>(),
  note: text('note'),
  // user who wrote the entry when it is not the diary's owner (a connected user); null = the owner
  loggedBy: text('logged_by'),
  loggedAt: timestamp('logged_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow().$onUpdate(() => new Date()),
}, t => [
  ...nutritionChecks('entries', t),
  check('entries_category', sql`${t.category} in ('healthy', 'regular', 'fastfood', 'junk', 'sweet', 'processed')`),
  check('entries_grams_positive', sql`${t.grams} > 0 and ${t.grams} <= 5000`),
  index('entries_user_date_idx').on(t.userId, t.date),
  index('entries_product_idx').on(t.productId),
])

// One row per user, created on first use with kcal_goal = 2500.
export const settings = pgTable('settings', {
  userId: text('user_id').primaryKey(),
  kcalGoal: integer('kcal_goal').notNull().default(2500),
  pGoal: integer('p_goal'),
  fGoal: integer('f_goal'),
  cGoal: integer('c_goal'),
  timezone: text('timezone').notNull().default('Europe/Warsaw'),
  // Streak carried over from another app (e.g. FatSecret): this many days, ending on streak_carry_until.
  // Not diary entries; see server/utils/streak.ts.
  streakCarryDays: integer('streak_carry_days').notNull().default(0),
  streakCarryUntil: date('streak_carry_until', { mode: 'string' }),
  // Profile from the Tips questionnaire (all optional). Used for advice and suggested goals, never for auth.
  goalType: text('goal_type', { enum: ['recomp', 'cut', 'bulk'] }).notNull().default('recomp'),
  sex: text('sex', { enum: ['m', 'f'] }),
  birthYear: integer('birth_year'),
  heightCm: integer('height_cm'),
  // daily activity outside training: sitting job / some walking / on feet most of the day / physical work
  activity: text('activity', { enum: ['sitting', 'light', 'active', 'physical'] }),
  trainingDays: integer('training_days'),
  experience: text('experience', { enum: ['new', 'returning', 'trained'] }),
  profileDoneAt: timestamp('profile_done_at', { withTimezone: true }),
  // daily drinking goal in ml; null = suggested from the profile (shared/water.ts)
  waterGoalMl: integer('water_goal_ml'),
  // Rating tab: others can see my day totals and foods. Default on (Vasyl's call); each user can turn it off.
  showInRating: boolean('show_in_rating').notNull().default(true),
  // Language of the coach PDF report (and MCP get_report's pdf_url), independent of the UI language. Vasyl, 2026-11-30: Ukrainian by default.
  reportLang: text('report_lang', { enum: ['uk', 'ru', 'en'] }).notNull().default('uk'),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow().$onUpdate(() => new Date()),
}, t => [
  check('settings_kcal_goal_range', sql`${t.kcalGoal} between 800 and 8000`),
  check('settings_streak_carry_range', sql`${t.streakCarryDays} between 0 and 3650`),
  check('settings_goal_type', sql`${t.goalType} in ('recomp', 'cut', 'bulk')`),
  check('settings_sex', sql`${t.sex} in ('m', 'f')`),
  check('settings_birth_year', sql`${t.birthYear} between 1920 and 2015`),
  check('settings_height', sql`${t.heightCm} between 120 and 230`),
  check('settings_activity', sql`${t.activity} in ('sitting', 'light', 'active', 'physical')`),
  check('settings_training_days', sql`${t.trainingDays} between 0 and 7`),
  check('settings_experience', sql`${t.experience} in ('new', 'returning', 'trained')`),
  check('settings_water_goal', sql`${t.waterGoalMl} between 500 and 6000`),
  check('settings_report_lang', sql`${t.reportLang} in ('uk', 'ru', 'en')`),
])

/** Body weight, one value per local day (a new weigh-in the same day replaces it). */
export const weights = pgTable('weights', {
  userId: userId(),
  date: date('date', { mode: 'string' }).notNull(),
  kg: numeric('kg', { precision: 5, scale: 1, mode: 'number' }).notNull(),
  ...timestamps,
}, t => [
  primaryKey({ name: 'weights_pkey', columns: [t.userId, t.date] }),
  check('weights_kg_range', sql`${t.kg} between 30 and 300`),
])

/** Body measurements in cm (waist first), one value per site per local day; a second one the same day replaces it. */
export const bodyMeasurements = pgTable('body_measurements', {
  userId: userId(),
  date: date('date', { mode: 'string' }).notNull(),
  site: text('site').$type<Site>().notNull(),
  cm: numeric('cm', { precision: 5, scale: 1, mode: 'number' }).notNull(),
  ...timestamps,
}, t => [
  primaryKey({ name: 'body_measurements_pkey', columns: [t.userId, t.date, t.site] }),
  check('body_measurements_site', sql`${t.site} in ('waist', 'hips', 'chest', 'neck', 'arm', 'thigh')`),
  check('body_measurements_cm_range', sql`${t.cm} between 15 and 250`),
])

/** Drinks, one row per tap / log ("+250 ml"). The day total is the sum; undo deletes the row. */
export const water = pgTable('water', {
  id: uuid('id').primaryKey().defaultRandom(),
  userId: userId(),
  // local date in settings.timezone, like entries.date
  date: date('date', { mode: 'string' }).notNull(),
  ml: integer('ml').notNull(),
  loggedBy: text('logged_by'),
  loggedAt: timestamp('logged_at', { withTimezone: true }).notNull().defaultNow(),
}, t => [
  check('water_ml_range', sql`${t.ml} between 1 and 3000`),
  index('water_user_date_idx').on(t.userId, t.date),
])

export type Water = typeof water.$inferSelect

// ---------- Hair care (tab «Волосы», only shared/hair.ts HAIR_USERS for now) ----------

/** A care routine with a weekly frequency (7 = daily). Removing one archives it so reports keep its history. */
export const hairRoutines = pgTable('hair_routines', {
  id: uuid('id').primaryKey().defaultRandom(),
  userId: userId(),
  name: text('name').notNull(),
  perWeek: integer('per_week').notNull(),
  durationMin: integer('duration_min'),
  durationMax: integer('duration_max'),
  note: text('note'),
  sort: integer('sort').notNull().default(0),
  // local date it was added: the plan for reports counts from here
  createdOn: date('created_on', { mode: 'string' }).notNull(),
  archivedAt: timestamp('archived_at', { withTimezone: true }),
  ...timestamps,
}, t => [
  check('hair_routines_per_week', sql`${t.perWeek} between 1 and 7`),
  check('hair_routines_duration', sql`(${t.durationMin} is null or ${t.durationMin} between 1 and 240) and (${t.durationMax} is null or ${t.durationMax} between 1 and 240)`),
  check('hair_routines_name', sql`length(${t.name}) between 1 and 80`),
  index('hair_routines_user_idx').on(t.userId),
])

/** One check = a routine done on a local day. Unchecking deletes the row. */
export const hairLogs = pgTable('hair_logs', {
  id: uuid('id').primaryKey().defaultRandom(),
  userId: userId(),
  routineId: uuid('routine_id').notNull().references(() => hairRoutines.id, { onDelete: 'cascade' }),
  date: date('date', { mode: 'string' }).notNull(),
  note: text('note'),
  loggedAt: timestamp('logged_at', { withTimezone: true }).notNull().defaultNow(),
}, t => [
  unique('hair_logs_routine_date').on(t.routineId, t.date),
  index('hair_logs_user_date_idx').on(t.userId, t.date),
])

export type HairRoutine = typeof hairRoutines.$inferSelect
export type HairLog = typeof hairLogs.$inferSelect

const bytea = customType<{ data: Buffer, driverData: Buffer }>({ dataType: () => 'bytea' })

/**
 * Progress photo for the «Волосы» tab. Stored in Postgres (Render's disk is wiped on every deploy):
 * the browser shrinks it to a ~1600 px JPEG (~250 KB, EXIF incl. GPS dropped) plus a ~480 px thumbnail.
 * taken_on = the day the photo shows (defaults to the day it was added; can be set back for older photos).
 */
export const hairPhotos = pgTable('hair_photos', {
  id: uuid('id').primaryKey().defaultRandom(),
  userId: userId(),
  takenOn: date('taken_on', { mode: 'string' }).notNull(),
  note: text('note'),
  width: integer('width').notNull(),
  height: integer('height').notNull(),
  bytes: integer('bytes').notNull(),
  image: bytea('image').notNull(),
  thumb: bytea('thumb').notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
}, t => [
  check('hair_photos_size', sql`octet_length(${t.image}) <= 1048576 and octet_length(${t.thumb}) <= 131072`),
  check('hair_photos_dims', sql`${t.width} between 1 and 4096 and ${t.height} between 1 and 4096`),
  check('hair_photos_note', sql`${t.note} is null or length(${t.note}) <= 300`),
  index('hair_photos_user_idx').on(t.userId, t.takenOn),
])
export type HairPhoto = typeof hairPhotos.$inferSelect

// ---------- Memory for Claude: preferences and "my usual" meals ----------

/** Free-text rules Claude must follow (how food is weighed, oil/sauce habits...). Returned by get_context. */
export const preferences = pgTable('preferences', {
  userId: userId(),
  key: text('key').notNull(),
  text: text('text').notNull(),
  ...timestamps,
}, t => [
  primaryKey({ name: 'preferences_pkey', columns: [t.userId, t.key] }),
  check('preferences_key_slug', sql`${t.key} ~ '^[a-z0-9_]{1,40}$'`),
])

export type SavedMealItem = {
  name: string
  grams: number
  product_id: string | null
  // snapshot, used when the product was deleted or for items without a product
  per100: { kcal: number, p: number, f: number, c: number, fiber?: number, sugar?: number, salt?: number }
  source: 'label' | 'off' | 'generic' | 'estimate' | 'lifesum'
}

/** A meal the user eats often ("my usual breakfast"), logged in one go. */
export const savedMeals = pgTable('saved_meals', {
  id: uuid('id').primaryKey().defaultRandom(),
  userId: userId(),
  name: text('name').notNull(),
  defaultMeal: mealEnum('default_meal'),
  items: jsonb('items').$type<SavedMealItem[]>().notNull(),
  ...timestamps,
}, t => [index('saved_meals_name_lower_idx').on(sql`lower(${t.name})`), index('saved_meals_user_idx').on(t.userId)])

/**
 * Home recipe by the weight of the cooked pot. The dish itself is a product (its per-100 g = ingredients / cooked
 * weight), so logging a portion is the ordinary product path; this row keeps the ingredients to re-cook or fix.
 */
export type RecipeItemRow = { name: string, grams: number, product_id: string | null, per100: Nutrition100Json, source: string }
type Nutrition100Json = { kcal: number, p: number, f: number, c: number, fiber?: number, sugar?: number, salt?: number }
export const recipes = pgTable('recipes', {
  id: uuid('id').primaryKey().defaultRandom(),
  userId: userId(),
  productId: uuid('product_id').notNull().references(() => products.id, { onDelete: 'cascade' }),
  cookedGrams: numeric('cooked_grams', { precision: 7, scale: 1, mode: 'number' }).notNull(),
  items: jsonb('items').$type<RecipeItemRow[]>().notNull(),
  ...timestamps,
}, t => [
  unique('recipes_product_unique').on(t.productId),
  index('recipes_user_idx').on(t.userId),
  check('recipes_cooked_grams', sql`${t.cookedGrams} between 20 and 30000`),
])
export type Recipe = typeof recipes.$inferSelect
/** Named portions of a product: "1 яйцо" = 55 g, "моя горсть" = 30 g. Shown as quick buttons when logging it. */
export const productPortions = pgTable('product_portions', {
  id: uuid('id').primaryKey().defaultRandom(),
  userId: userId(),
  productId: uuid('product_id').notNull().references(() => products.id, { onDelete: 'cascade' }),
  name: text('name').notNull(),
  grams: numeric('grams', { precision: 7, scale: 1, mode: 'number' }).notNull(),
  ...timestamps,
}, t => [
  // one name per product, any case ("1 яйцо" = "1 Яйцо")
  uniqueIndex('product_portions_product_name_unique').on(t.productId, sql`lower(${t.name})`),
  index('product_portions_user_idx').on(t.userId),
  check('product_portions_grams', sql`${t.grams} between 1 and 5000`),
  check('product_portions_name', sql`char_length(${t.name}) between 1 and 40`),
])
export type ProductPortion = typeof productPortions.$inferSelect
/**
 * Food planned ahead ("tomorrow lunch: chicken 200 g, rice 150 g"). Not part of any day total until eaten:
 * "eat" logs it as an ordinary entry (with the plan's values) and deletes the plan row.
 */
export const plannedItems = pgTable('planned_items', {
  id: uuid('id').primaryKey().defaultRandom(),
  userId: userId(),
  date: date('date', { mode: 'string' }).notNull(),
  meal: mealEnum('meal').notNull(),
  name: text('name').notNull(),
  grams: numeric('grams', { precision: 7, scale: 1, mode: 'number' }).notNull(),
  productId: uuid('product_id').references(() => products.id, { onDelete: 'set null' }),
  per100: jsonb('per100').$type<{ kcal: number, p: number, f: number, c: number, fiber?: number, sugar?: number, salt?: number }>().notNull(),
  source: text('source').notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
}, t => [
  index('planned_items_user_date_idx').on(t.userId, t.date),
  check('planned_items_grams', sql`${t.grams} > 0 and ${t.grams} <= 5000`),
])
export type PlannedItem = typeof plannedItems.$inferSelect

export type Product = typeof products.$inferSelect
export type Entry = typeof entries.$inferSelect
export type Settings = typeof settings.$inferSelect
export type SavedMeal = typeof savedMeals.$inferSelect
export type Preference = typeof preferences.$inferSelect

// ---------- OAuth (authorization server for the claude.ai connector; tokens belong to one user) ----------

export const oauthClients = pgTable('oauth_clients', {
  // DCR: random id we issue. CIMD: the https URL of the client's metadata document.
  id: text('id').primaryKey(),
  kind: text('kind', { enum: ['dcr', 'cimd'] }).notNull(),
  name: text('name'),
  redirectUris: text('redirect_uris').array().notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  refreshedAt: timestamp('refreshed_at', { withTimezone: true }).notNull().defaultNow(),
})

export const oauthCodes = pgTable('oauth_codes', {
  codeHash: text('code_hash').primaryKey(),
  userId: userId(),
  clientId: text('client_id').notNull(),
  redirectUri: text('redirect_uri').notNull(),
  codeChallenge: text('code_challenge').notNull(),
  scope: text('scope').notNull(),
  resource: text('resource').notNull(),
  expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
  usedAt: timestamp('used_at', { withTimezone: true }),
})

export const oauthTokens = pgTable('oauth_tokens', {
  id: uuid('id').primaryKey().defaultRandom(),
  tokenHash: text('token_hash').notNull().unique(),
  // the user who approved the connection; every MCP call acts as this user
  userId: userId(),
  kind: text('kind', { enum: ['access', 'refresh'] }).notNull(),
  // all tokens issued from one authorization share a family; refresh-token reuse revokes the family
  familyId: uuid('family_id').notNull(),
  clientId: text('client_id').notNull(),
  scope: text('scope').notNull(),
  resource: text('resource').notNull(),
  expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
  revokedAt: timestamp('revoked_at', { withTimezone: true }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
}, t => [index('oauth_tokens_family_idx').on(t.familyId)])

// ---------- MCP usage log (how much context the connector adds to Claude chats) ----------

export const mcpCalls = pgTable('mcp_calls', {
  id: uuid('id').primaryKey().defaultRandom(),
  userId: userId(),
  at: timestamp('at', { withTimezone: true }).notNull().defaultNow(),
  tool: text('tool').notNull(),
  ok: boolean('ok').notNull(),
  inChars: integer('in_chars').notNull(),
  outChars: integer('out_chars').notNull(),
  // rough: ASCII ≈ 3.5 chars/token, other scripts (Cyrillic, Polish diacritics) ≈ 2 chars/token
  inTokens: integer('in_tokens').notNull(),
  outTokens: integer('out_tokens').notNull(),
  ms: integer('ms').notNull(),
}, t => [index('mcp_calls_user_at_idx').on(t.userId, t.at)])

// ---------- Users and passkeys (until migration 0008 users lived in env) ----------

export const users = pgTable('users', {
  // stable key used as user_id everywhere; never changes ("owner", "nadia"...)
  id: text('id').primaryKey(),
  // what you type to log in; can be renamed without touching data
  login: text('login').notNull().unique('users_login_unique'),
  // greeting name ("Надя"); null → capitalised login, "Вася" for owner
  name: text('name'),
  // scrypt (nuxt-auth-utils hashPassword); null = can't log in with a password (invite pending or passkey only)
  passwordHash: text('password_hash'),
  isAdmin: boolean('is_admin').notNull().default(false),
  // bumped by "log out everywhere" and password resets; session cookies carry it as `sv`
  sessionVersion: integer('session_version').notNull().default(1),
  // one-time link to set a password (new user or reset): sha256 of the token
  inviteHash: text('invite_hash').unique('users_invite_hash_unique'),
  inviteExpiresAt: timestamp('invite_expires_at', { withTimezone: true }),
  disabledAt: timestamp('disabled_at', { withTimezone: true }),
  ...timestamps,
}, t => [
  check('users_login_format', sql`${t.login} ~ '^[a-z0-9_]{1,30}$'`),
  check('users_id_format', sql`${t.id} ~ '^[a-z0-9_]{1,30}$'`),
])

export const passkeys = pgTable('passkeys', {
  // WebAuthn credential id (base64url)
  id: text('id').primaryKey(),
  userId: text('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  publicKey: text('public_key').notNull(),
  counter: bigint('counter', { mode: 'number' }).notNull().default(0),
  backedUp: boolean('backed_up').notNull().default(false),
  transports: text('transports').array(),
  name: text('name'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  lastUsedAt: timestamp('last_used_at', { withTimezone: true }),
}, t => [index('passkeys_user_idx').on(t.userId)])

export type User = typeof users.$inferSelect
export type Passkey = typeof passkeys.$inferSelect

/**
 * Access to someone's diary, granted by its owner. status 'requested' = asked by the grantee, not yet answered.
 * Any active row = may see the diary; can_log = add food/water; can_edit = edit/delete any entry (otherwise only own).
 */
export const diaryAccess = pgTable('diary_access', {
  ownerId: text('owner_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  granteeId: text('grantee_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  status: text('status', { enum: ['active', 'requested'] }).notNull().default('active'),
  canLog: boolean('can_log').notNull().default(true),
  canEdit: boolean('can_edit').notNull().default(false),
  ...timestamps,
}, t => [
  primaryKey({ name: 'diary_access_pkey', columns: [t.ownerId, t.granteeId] }),
  check('diary_access_not_self', sql`${t.ownerId} <> ${t.granteeId}`),
  check('diary_access_status', sql`${t.status} in ('active', 'requested')`),
  index('diary_access_grantee_idx').on(t.granteeId),
])

// ---------- Google Health export (server/utils/googleHealth.ts) ----------

/** A user's Google account link. Refresh token encrypted (AES-256-GCM, key from NUXT_APP_SECRET). */
export const googleLinks = pgTable('google_links', {
  userId: text('user_id').primaryKey(),
  refreshTokenEnc: text('refresh_token_enc').notNull(),
  scope: text('scope').notNull(),
  connectedAt: timestamp('connected_at', { withTimezone: true }).notNull().defaultNow(),
  lastSyncAt: timestamp('last_sync_at', { withTimezone: true }),
  lastError: text('last_error'),
  lastErrorAt: timestamp('last_error_at', { withTimezone: true }),
})

/** Diary row (food entry / water log) → Google data point it was sent as. hash = what was sent, to skip unchanged rows. */
export const googleSync = pgTable('google_sync', {
  userId: text('user_id').notNull(),
  kind: text('kind', { enum: ['food', 'water'] }).notNull(),
  localId: uuid('local_id').notNull(),
  date: date('date', { mode: 'string' }).notNull(),
  remoteName: text('remote_name').notNull(),
  hash: text('hash').notNull(),
  syncedAt: timestamp('synced_at', { withTimezone: true }).notNull().defaultNow(),
}, t => [
  primaryKey({ name: 'google_sync_pkey', columns: [t.userId, t.kind, t.localId] }),
  check('google_sync_kind', sql`${t.kind} in ('food', 'water')`),
  index('google_sync_user_date_idx').on(t.userId, t.date),
])
