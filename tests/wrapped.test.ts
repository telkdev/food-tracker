import { describe, expect, it } from 'vitest'
import { buildWrapped, defaultWrappedYear, longestStreak } from '../server/utils/wrapped'

const e = (date: string, name: string, kcal: number, key: string | null = null) => ({ date, meal: 'lunch', name, key, grams: 100, kcal, p: 10, category: 'regular' })

describe('wrapped', () => {
  it('longest streak over gaps', () => {
    expect(longestStreak(['2026-11-01', '2026-11-02', '2026-11-04', '2026-11-05', '2026-11-06'])).toEqual({ days: 3, from: '2026-11-04', to: '2026-11-06' })
    expect(longestStreak([])).toEqual({ days: 0, from: null, to: null })
  })
  it('top foods, biggest day, water and weight', () => {
    const w = buildWrapped({
      year: 2026, goalKcal: 2000,
      entries: [e('2026-11-07', 'Skyr', 1000, 'p1'), e('2026-11-07', 'Skyr', 1000, 'p1'), e('2026-11-08', 'Banan', 2600), e('2026-11-09', 'Skyr', 300, 'p1')],
      water: [{ date: '2026-11-07', ml: 1500 }, { date: '2026-11-08', ml: 1000 }],
      weights: [{ date: '2026-11-07', kg: 92.4 }, { date: '2026-12-20', kg: 90.1 }],
    })
    expect(w.logged_days).toBe(3)
    expect(w.top_foods[0]).toEqual({ name: 'Skyr', times: 3, kg: 0.3, g: 300 })
    expect(w.biggest_day).toEqual({ date: '2026-11-08', kcal: 2600 })
    expect(w.full_days).toBe(2)
    expect(w.on_target_days).toBe(1)
    expect(w.water_l).toBe(2.5)
    expect(w.weight?.change).toBe(-2.3)
    expect(w.longest_streak.days).toBe(3)
  })
  it('default year: in January the year that just ended', () => {
    expect(defaultWrappedYear('2026-12-28')).toBe(2026)
    expect(defaultWrappedYear('2027-01-03')).toBe(2026)
    expect(defaultWrappedYear('2027-02-01')).toBe(2027)
  })
})
