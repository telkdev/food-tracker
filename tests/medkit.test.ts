import { describe, expect, it } from 'vitest'
import { expiryState, hasMedkit, norm, orderSpots, parseExpiry, placeOf, searchItems, whereRu } from '../shared/medkit'

const spots = [
  { id: 'a', col: 1, pos: 1, name: 'Живот' },
  { id: 'b', col: 1, pos: 2, name: 'Витамины' },
  { id: 'c', col: 1, pos: 3, name: 'Горло' },
  { id: 'd', col: 2, pos: 1, name: 'Мышечный спазм' },
  { id: 'e', col: 2, pos: 2, name: 'Аллергия' },
]
const items = [
  { id: '1', spot_id: 'e', name: 'Clatra Allergy 20 мг', purpose: 'от аллергии (биластин)', expires_on: null },
  { id: '2', spot_id: 'b', name: 'Gold Omega (Olimp)', purpose: 'омега-3', expires_on: null },
  { id: '3', spot_id: 'd', name: 'Но-шпа', purpose: 'при спазмах', expires_on: null },
  { id: '4', spot_id: 'c', name: 'Rutinoscorbin', purpose: null, expires_on: null },
]

describe('medkit', () => {
  it('is only for Vasyl and Nadia', () => {
    expect(hasMedkit('owner')).toBe(true)
    expect(hasMedkit('nadia')).toBe(true)
    expect(hasMedkit('dima')).toBe(false)
    expect(hasMedkit(null)).toBe(false)
  })
  it('normalizes names', () => {
    expect(norm('Но-шпа')).toBe('но шпа')
    expect(norm('Алергія')).toBe('алергия')
  })
  it('finds by name, purpose and compartment', () => {
    expect(searchItems('ношпа', items, spots).map(h => h.item.id)).toEqual(['3'])
    expect(searchItems('омега', items, spots).map(h => h.item.id)).toEqual(['2'])
    expect(searchItems('аллергии', items, spots).map(h => h.item.id)).toEqual(['1'])
    expect(searchItems('горло', items, spots).map(h => h.item.id)).toEqual(['4'])
    expect(searchItems('спазм', items, spots).map(h => h.item.id)).toEqual(['3'])
    expect(searchItems('rutino', items, spots)[0]!.spot.name).toBe('Горло')
    expect(searchItems('ибупрофен', items, spots)).toEqual([])
    expect(searchItems('a', items, spots)).toEqual([])
  })
  it('says where a compartment is', () => {
    expect(placeOf(spots[1]!, spots)).toEqual({ col: 1, from_top: 2, of: 3 })
    expect(whereRu(spots[1]!, spots)).toBe('левая колонка, 2-й отсек сверху (из 3)')
    expect(whereRu(spots[2]!, spots)).toBe('левая колонка, нижний отсек (3-й сверху из 3)')
    expect(whereRu(spots[4]!, spots)).toBe('средняя колонка, нижний отсек (2-й сверху из 2)')
    expect(orderSpots([spots[3]!, spots[0]!]).map(s => s.id)).toEqual(['a', 'd'])
  })
  it('parses expiry dates', () => {
    expect(parseExpiry('2027-06-15')).toBe('2027-06-15')
    expect(parseExpiry('06.2027')).toBe('2027-06-30')
    expect(parseExpiry('2/28')).toBe('2028-02-29')
    expect(parseExpiry('2027-06')).toBe('2027-06-30')
    expect(parseExpiry('31.12.27')).toBe('2027-12-31')
    expect(parseExpiry('31.02.2027')).toBe(null)
    expect(parseExpiry('soon')).toBe(null)
    expect(parseExpiry('')).toBe(null)
  })
  it('flags expiry', () => {
    expect(expiryState('2026-12-17', '2026-12-18')).toBe('expired')
    expect(expiryState('2027-01-10', '2026-12-18')).toBe('soon')
    expect(expiryState('2027-06-30', '2026-12-18')).toBe(null)
    expect(expiryState(null, '2026-12-18')).toBe(null)
  })
})
