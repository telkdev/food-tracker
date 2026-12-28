import { describe, expect, it } from 'vitest'
import { recipePer100, recipeTotals } from '../shared/recipe'

const rice = { name: 'rice dry', grams: 300, per100: { kcal: 350, p: 7, f: 1, c: 78 } }
const oil = { name: 'oil', grams: 20, per100: { kcal: 884, p: 0, f: 100, c: 0, fiber: 0, sugar: 0, salt: 0 } }

describe('recipePer100', () => {
  it('divides the pot totals by the cooked weight', () => {
    const r = recipePer100([rice, oil], 900)
    // (1050 + 176.8) kcal / 900 g × 100
    expect(r.per100.kcal).toBe(136.3)
    expect(r.per100.f).toBe(2.56)
    expect(r.raw_grams).toBe(320)
    expect(r.yield).toBe(2.81)
    expect(r.total_kcal).toBe(1227)
    expect(r.warnings).toEqual([])
  })
  it('a new batch with more water only changes per 100 g, not the pot total', () => {
    const a = recipePer100([rice], 750), b = recipePer100([rice], 1000)
    expect(a.total_kcal).toBe(b.total_kcal)
    expect(a.per100.kcal).toBeGreaterThan(b.per100.kcal)
  })
  it('extras only when every ingredient has them', () => {
    expect(recipePer100([rice, oil], 900).per100.fiber).toBeUndefined()
    expect(recipePer100([oil], 20).per100.salt).toBe(0)
    expect(recipeTotals([oil]).fiber).toBe(0)
  })
  it('warns when the cooked weight is far below what went in, not for soups', () => {
    expect(recipePer100([rice], 50).warnings.length).toBe(1)
    const veg = { name: 'veg', grams: 400, per100: { kcal: 30, p: 1, f: 0, c: 6 } }
    expect(recipePer100([veg], 3000).warnings).toEqual([])
  })
  it('rejects empty recipes and zero weight', () => {
    expect(() => recipePer100([], 500)).toThrow()
    expect(() => recipePer100([rice], 0)).toThrow()
  })
})
