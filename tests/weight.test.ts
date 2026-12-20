import { describe, expect, it } from 'vitest'
import { checkGoal, emaTrend, expenditure, fitSlope, trendNow } from '../shared/weight'

const iso = (start: string, k: number) => new Date(Date.parse(`${start}T12:00:00Z`) + k * 86400_000).toISOString().slice(0, 10)
// deterministic "water" noise, ±0.6 kg
const noise = (i: number) => [0.4, -0.3, 0.6, -0.5, 0.1, -0.2, 0.5, -0.6, 0.2, 0][i % 10]!

/** daily weigh-ins from `start` for `n` days: kg0 + perDay·i + noise */
function series(start: string, n: number, kg0: number, perDay: number, every = 1) {
  return Array.from({ length: n }, (_, i) => i).filter(i => i % every === 0)
    .map(i => ({ date: iso(start, i), kg: Math.round((kg0 + perDay * i + noise(i)) * 10) / 10 }))
}
const eating = (start: string, n: number, kcal: number) => Array.from({ length: n }, (_, i) => ({ date: iso(start, i), kcal }))

describe('emaTrend', () => {
  it('starts at the first weigh-in and moves 10 % of the gap a day', () => {
    const t = emaTrend([{ date: '2026-01-01', kg: 90 }, { date: '2026-01-02', kg: 91 }])
    expect(t[0]!.trend).toBe(90)
    expect(t[1]!.trend).toBeCloseTo(90.1, 5)
  })
  it('a weigh-in after a gap moves the line more', () => {
    const t = emaTrend([{ date: '2026-01-01', kg: 90 }, { date: '2026-01-04', kg: 91 }])
    expect(t[1]!.trend).toBeCloseTo(90 + (1 - 0.9 ** 3), 2)
  })
  it('sorts input', () => {
    expect(trendNow([{ date: '2026-01-02', kg: 91 }, { date: '2026-01-01', kg: 90 }])).toBe(90.1)
  })
})

describe('fitSlope', () => {
  it('finds the real slope through the noise', () => {
    const f = fitSlope(series('2026-01-01', 28, 93, -0.05))!
    expect(f.slope).toBeCloseTo(-0.05, 2)
    expect(f.se).toBeGreaterThan(0)
  })
  it('needs 7+ days', () => {
    expect(fitSlope(series('2026-01-01', 5, 93, -0.05))).toBeNull()
  })
})

describe('expenditure', () => {
  const today = '2026-01-28'
  it('collects until there are enough weigh-ins and days', () => {
    const e = expenditure(series('2026-01-21', 8, 93, -0.05), eating('2026-01-21', 8, 2100), 2150, today)
    expect(e.status).toBe('collecting')
    if (e.status === 'collecting') {
      expect(e.weigh_ins).toBe(8)
      expect(e.span_days).toBe(7)
      expect(e.span_need).toBe(14)
    }
  })
  it('with 4 weeks of daily weigh-ins: ate − slope·7700, reliable', () => {
    // losing 0.05 kg/day = 385 kcal/day deficit, eating 2100 → burns ~2485
    const e = expenditure(series('2026-01-01', 28, 93, -0.05), eating('2026-01-01', 28, 2100), 2150, today)
    expect(e.status).toBe('ready')
    if (e.status !== 'collecting') {
      expect(e.kcal).toBeGreaterThan(2400)
      expect(e.kcal).toBeLessThan(2580)
      expect(e.lo).toBeLessThan(e.kcal)
      expect(e.hi).toBeGreaterThan(e.kcal)
      expect(e.ate).toBe(2100)
    }
  })
  it('after 2 weeks the estimate is only rough', () => {
    const e = expenditure(series('2026-01-14', 15, 93, -0.05), eating('2026-01-14', 15, 2100), 2150, today)
    expect(e.status).toBe('rough')
  })
  it('partial days (under 40 % of goal) are left out, unlogged days are not zero', () => {
    const days = eating('2026-01-01', 28, 2100).filter((_, i) => i % 7 !== 3)
    days.push({ date: '2026-01-04', kcal: 300 })
    const e = expenditure(series('2026-01-01', 28, 93, 0), days, 2150, today)
    expect(e.status).not.toBe('collecting')
    if (e.status !== 'collecting') expect(e.ate).toBe(2100)
  })
  it('too few logged days: still collecting', () => {
    const days = eating('2026-01-01', 28, 2100).filter((_, i) => i % 2 === 0)
    expect(expenditure(series('2026-01-01', 28, 93, 0), days, 2150, today).status).toBe('collecting')
  })
})

describe('checkGoal', () => {
  const today = '2026-01-28'
  it('recomp losing ~0.5 kg/week clearly: suggests eating more, capped', () => {
    const w = series('2026-01-01', 28, 93, -0.07)
    const e = expenditure(w, eating('2026-01-01', 28, 2150), 2150, today)
    const c = checkGoal(w, e, 'recomp', 2150, today)!
    expect(c.verdict).toBe('below')
    expect(c.per_week_kg).toBeCloseTo(-0.49, 1)
    expect(c.suggest_kcal).not.toBeNull()
    expect(c.suggest_kcal!).toBeGreaterThan(2150)
    expect(c.suggest_kcal!).toBeLessThanOrEqual(2450)
  })
  it('in the band: no suggestion', () => {
    const w = series('2026-01-01', 28, 93, -0.01)
    const e = expenditure(w, eating('2026-01-01', 28, 2150), 2150, today)
    const c = checkGoal(w, e, 'recomp', 2150, today)!
    expect(c.verdict).toBe('in')
    expect(c.suggest_kcal).toBeNull()
  })
  it('no suggestion while the estimate is rough', () => {
    const w = series('2026-01-14', 15, 93, -0.1)
    const e = expenditure(w, eating('2026-01-14', 15, 2150), 2150, today)
    expect(checkGoal(w, e, 'recomp', 2150, today)!.suggest_kcal).toBeNull()
  })
})
