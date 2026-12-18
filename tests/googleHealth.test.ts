import { describe, expect, it } from 'vitest'
import { entryTime, hydrationPoint, nutritionPoint, pointHash, tzOffsetMin, zonedToUtc } from '../server/utils/googleHealthMap'

const TZ = 'Europe/Warsaw'
const food = {
  name: 'Творог 5%', grams: 200, meal: 'breakfast' as const, date: '2026-12-18', loggedAt: new Date('2026-12-18T07:40:00Z'),
  kcal: 242, p: 34, f: 10, c: 6, fiber: null, sugar: 6, salt: 0.2,
}

describe('time zone helpers', () => {
  it('knows Warsaw winter and summer offsets', () => {
    expect(tzOffsetMin(TZ, new Date('2026-12-18T12:00:00Z'))).toBe(60)
    expect(tzOffsetMin(TZ, new Date('2026-07-01T12:00:00Z'))).toBe(120)
  })
  it('turns local wall time into UTC', () => {
    expect(zonedToUtc('2026-12-18', 8, 30, TZ).toISOString()).toBe('2026-12-18T07:30:00.000Z')
    expect(zonedToUtc('2026-07-01', 19, 0, TZ).toISOString()).toBe('2026-07-01T17:00:00.000Z')
  })
  it('uses the real log time on the same local day, else the meal hour', () => {
    expect(entryTime('2026-12-18', 'breakfast', food.loggedAt, TZ)).toEqual(food.loggedAt)
    // logged the next day for yesterday's dinner
    expect(entryTime('2026-12-17', 'dinner', food.loggedAt, TZ).toISOString()).toBe('2026-12-17T18:00:00.000Z')
    // 00:30 Warsaw on the 18th is still the 17th in UTC: local date wins
    expect(entryTime('2026-12-18', 'snack', new Date('2026-12-17T23:30:00Z'), TZ).toISOString()).toBe('2026-12-17T23:30:00.000Z')
  })
})

describe('nutritionPoint', () => {
  const p = nutritionPoint(food, TZ).nutritionLog
  it('carries kcal, macros, meal and grams in the name', () => {
    expect(p.foodDisplayName).toBe('Творог 5% · 200 г')
    expect(p.mealType).toBe('BREAKFAST')
    expect(p.energy).toEqual({ kcal: 242 })
    expect(p.totalFat).toEqual({ grams: 10 })
    expect(p.totalCarbohydrate).toEqual({ grams: 6 })
    expect(p.interval).toEqual({ startTime: '2026-12-18T07:40:00.000Z', startUtcOffset: '3600s', endTime: '2026-12-18T07:41:00.000Z', endUtcOffset: '3600s' })
  })
  it('sends only known extras, salt as sodium', () => {
    expect(p.nutrients).toEqual([
      { nutrient: 'PROTEIN', quantity: { grams: 34 } },
      { nutrient: 'SUGAR', quantity: { grams: 6 } },
      { nutrient: 'SODIUM', quantity: { grams: 0.08 } },
    ])
  })
  it('hash changes when grams change', () => {
    expect(pointHash(nutritionPoint(food, TZ))).toBe(pointHash(nutritionPoint({ ...food }, TZ)))
    expect(pointHash(nutritionPoint({ ...food, grams: 250, kcal: 302.5 }, TZ))).not.toBe(pointHash(nutritionPoint(food, TZ)))
  })
})

describe('hydrationPoint', () => {
  it('sends ml', () => {
    const h = hydrationPoint({ ml: 250, date: '2026-12-18', loggedAt: new Date('2026-12-18T10:00:00Z') }, TZ).hydrationLog
    expect(h.amountConsumed).toEqual({ milliliters: 250, userProvidedUnit: 'MILLILITER' })
    expect(h.interval.startTime).toBe('2026-12-18T10:00:00.000Z')
  })
})
