import { describe, expect, it } from 'vitest'
import { buildDigest, digestRange } from '../server/utils/digest'
import { buildReport } from '../server/utils/reportSummary'

const day = (date: string, kcal: number, p: number) => ({ date, meal: 'lunch' as const, name: 'x', key: null, grams: 100, kcal, p, f: 10, c: 50, fiber: null, sugar: null, salt: null, est: [], category: 'regular' as any, source: 'label' })
const rep = (from: string, to: string, rows: ReturnType<typeof day>[]) => buildReport({
  from, to, today: '2026-12-28', goal: { kcal: 2000, p: 150, f: 70, c: 200 }, suggested: null, waterGoalMl: 2000,
  entries: rows as any, water: [], weights: [], currentWeight: null,
} as any)

describe('digestRange', () => {
  it('week = last 7 days incl. today, prev = the 7 before', () => {
    expect(digestRange('week', '2026-12-28')).toEqual({ from: '2026-12-22', to: '2026-12-28', prevFrom: '2026-12-15', prevTo: '2026-12-21' })
    expect(digestRange('yesterday', '2026-12-28')).toEqual({ from: '2026-12-27', to: '2026-12-27', prevFrom: '2026-12-26', prevTo: '2026-12-26' })
  })
})

describe('buildDigest', () => {
  it('gaps, protein short, best/worst day and change vs previous week', () => {
    const cur = rep('2026-12-22', '2026-12-28', [day('2026-12-22', 2000, 100), day('2026-12-23', 2600, 110), day('2026-12-25', 1900, 105)])
    const prev = rep('2026-12-15', '2026-12-21', [day('2026-12-15', 2400, 150)])
    const d = buildDigest('week', cur, prev, 5)
    expect(d.logged_days).toBe(3)
    expect(d.highlights[0]).toEqual({ code: 'gaps', days: 4 })
    expect(d.highlights.map(h => h.code)).toContain('protein_short')
    expect(d.best_day).toEqual(['2026-12-22', 2000])
    expect(d.worst_day).toEqual(['2026-12-23', 2600])
    expect(d.vs_prev?.kcal).toBe(-233)
    expect(d.highlights.length).toBeLessThanOrEqual(3)
  })
  it('all on target', () => {
    const cur = rep('2026-12-27', '2026-12-28', [day('2026-12-27', 2000, 150), day('2026-12-28', 2050, 160)])
    const d = buildDigest('week', cur, null, 0)
    expect(d.highlights.map(h => h.code)).toContain('all_on_target')
    expect(d.vs_prev).toBeUndefined()
  })
})
