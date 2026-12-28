import { describe, expect, it } from 'vitest'
import { measurementSummary, siteSummary, waistVerdict, type Measurement } from '../shared/measurements'

const iso = (k: number) => new Date(Date.parse('2026-11-01T12:00:00Z') + k * 86400_000).toISOString().slice(0, 10)
const waist = (pairs: [number, number][]): Measurement[] => pairs.map(([day, cm]) => ({ date: iso(day), site: 'waist', cm }))
const flatWeight = (days: number, kg = 90) => Array.from({ length: days }, (_, i) => ({ date: iso(i), kg }))

describe('siteSummary', () => {
  it('returns null with no rows for the site', () => {
    expect(siteSummary('hips', waist([[0, 90]]))).toBeNull()
  })
  it('one measurement: no change yet', () => {
    const s = siteSummary('waist', waist([[3, 90]]))!
    expect(s.last).toEqual({ date: iso(3), cm: 90 })
    expect(s.change_cm).toBeNull()
  })
  it('compares with the latest one at least 28 days earlier', () => {
    const s = siteSummary('waist', waist([[0, 92], [7, 91.5], [14, 91], [35, 89.6], [42, 89]]))!
    expect(s.base).toEqual({ date: iso(14), cm: 91 })
    expect(s.change_cm).toBe(-2)
    expect(s.days).toBe(28)
  })
  it('falls back to the first one when nothing is 28 days back', () => {
    const s = siteSummary('waist', waist([[0, 92], [7, 91.5], [14, 91.2]]))!
    expect(s.base?.date).toBe(iso(0))
    expect(s.change_cm).toBe(-0.8)
  })
})

describe('waistVerdict', () => {
  it('recomp: waist down, weight flat', () => {
    const v = waistVerdict(siteSummary('waist', waist([[0, 92], [28, 90]])), flatWeight(30))!
    expect(v.verdict).toBe('recomp')
    expect(v.weight_kg).toBe(0)
  })
  it('fat_loss: waist and weight down', () => {
    const w = Array.from({ length: 60 }, (_, i) => ({ date: iso(i), kg: 95 - i * 0.1 }))
    expect(waistVerdict(siteSummary('waist', waist([[20, 92], [50, 89]])), w)!.verdict).toBe('fat_loss')
  })
  it('waist_down without weigh-ins', () => {
    expect(waistVerdict(siteSummary('waist', waist([[0, 92], [21, 90]])), [])!.verdict).toBe('waist_down')
  })
  it('steady within tape noise, waist_up beyond it', () => {
    expect(waistVerdict(siteSummary('waist', waist([[0, 90], [21, 90.6]])), flatWeight(25))!.verdict).toBe('steady')
    expect(waistVerdict(siteSummary('waist', waist([[0, 90], [21, 91.5]])), flatWeight(25))!.verdict).toBe('waist_up')
  })
  it('needs at least 14 days between the two', () => {
    expect(waistVerdict(siteSummary('waist', waist([[0, 92], [10, 89]])), flatWeight(12))).toBeNull()
  })
})

describe('measurementSummary', () => {
  it('waist is due after 7 days and with no waist at all', () => {
    expect(measurementSummary(waist([[0, 90]]), [], iso(6)).waist_due).toBe(false)
    expect(measurementSummary(waist([[0, 90]]), [], iso(7)).waist_due).toBe(true)
    expect(measurementSummary([{ date: iso(0), site: 'neck', cm: 40 }], [], iso(1)).waist_due).toBe(true)
  })
  it('keeps site order waist first', () => {
    const rows: Measurement[] = [{ date: iso(0), site: 'thigh', cm: 60 }, { date: iso(0), site: 'waist', cm: 90 }]
    expect(measurementSummary(rows, [], iso(1)).sites.map(s => s.site)).toEqual(['waist', 'thigh'])
  })
})
