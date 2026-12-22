import { describe, expect, it } from 'vitest'
import { checkPer100, coversAllWords, normName, pickConfident } from '../server/utils/foodMatch'

const p = (name: string, kcal: number, prot = 10, brand: string | null = null) => ({ name, brand, per100: { kcal, p: prot, f: 1, c: 1 } })

describe('normName / coversAllWords', () => {
  it('folds case, Polish diacritics and punctuation', () => {
    expect(normName('Twaróg chudy (Piątnica), 0%')).toBe('twarog chudy piatnica 0%')
    expect(normName('Łosoś')).toBe('losos')
    expect(normName('Сгущёнка')).toBe('сгущенка')
  })
  it('needs every asked word, as part of a word, in any order', () => {
    expect(coversAllWords('twarog piatnica', 'Twaróg wiejski chudy 0% (Piątnica)')).toBe(true)
    expect(coversAllWords('twarog bieluch', 'Twaróg wiejski chudy 0% (Piątnica)')).toBe(false)
  })
})

describe('pickConfident', () => {
  it('takes an exact name', () => {
    const c = [p('Twaróg chudy Auchan', 86), p('Twaróg chudy Bieluch', 86)]
    expect(pickConfident('twarog chudy bieluch', c)?.name).toBe('Twaróg chudy Bieluch')
  })
  it('takes the only product covering all words', () => {
    const c = [p('Skyr jogurt pitny naturalny', 64), p('Skyr jogurt pitny wiśnia', 80)]
    expect(pickConfident('skyr wisnia', c)?.name).toBe('Skyr jogurt pitny wiśnia')
  })
  it('refuses when covering products differ in values', () => {
    const c = [p('Skyr jogurt pitny naturalny', 64), p('Skyr jogurt pitny wiśnia', 80)]
    expect(pickConfident('skyr pitny', c)).toBeNull()
  })
  it('takes the first when covering products have the same values', () => {
    const c = [p('Twaróg chudy Auchan', 86), p('Twaróg chudy Bieluch', 86, 10.2)]
    expect(pickConfident('twarog chudy', c)?.name).toBe('Twaróg chudy Auchan')
  })
  it('does not pick from a one-word ask with several matches', () => {
    const c = [p('Twaróg chudy Auchan', 86), p('Twaróg chudy Bieluch', 86)]
    expect(pickConfident('twarog', c)).toBeNull()
    expect(pickConfident('twarog', [c[0]!])?.name).toBe('Twaróg chudy Auchan')
  })
  it('returns null when nothing covers the words (other language)', () => {
    expect(pickConfident('творог', [p('Twaróg chudy Auchan', 86)])).toBeNull()
  })
  it('counts the brand as part of the name', () => {
    expect(pickConfident('kefir lapy', [p('Kefir 1,5%', 45, 3, 'SM Łapy')])?.name).toBe('Kefir 1,5%')
  })
})

describe('checkPer100', () => {
  it('passes real labels', () => {
    expect(checkPer100("Lay's Oven Baked", { kcal: 442, p: 5.5, f: 15, c: 70 })).toEqual([])
    expect(checkPer100('Twaróg chudy', { kcal: 86, p: 18, f: 0.5, c: 3.5 })).toEqual([])
    expect(checkPer100('Гречка, варёная', { kcal: 92, p: 3.4, f: 0.6, c: 19.9 })).toEqual([])
  })
  it('flags kcal that do not fit the macros', () => {
    expect(checkPer100('Chips', { kcal: 467, p: 7, f: 15, c: 30 })).toHaveLength(1)
  })
  it('flags dry values for a cooked grain and the reverse', () => {
    expect(checkPer100('Гречка варёная', { kcal: 343, p: 13, f: 3.4, c: 68 })[0]).toMatch(/cooked/)
    expect(checkPer100('Рис сухой', { kcal: 130, p: 2.7, f: 0.3, c: 28 })[0]).toMatch(/dry/)
    expect(checkPer100('Ryż biały ugotowany', { kcal: 130, p: 2.7, f: 0.3, c: 28 })).toEqual([])
  })
  it('does not treat cheese as raw', () => {
    expect(checkPer100('Сыр Rajski', { kcal: 338, p: 26, f: 26, c: 0 })).toEqual([])
  })
})

describe('median / quantile / pieceWeight', async () => {
  const { median, quantile, pieceWeight } = await import('../server/utils/foodMatch')
  it('median and quantile', () => {
    expect(median([3, 1, 2])).toBe(2)
    expect(median([4, 1, 2, 3])).toBe(2.5)
    expect(median([null, undefined])).toBeNull()
    expect(quantile([325, 341, 363, 365, 373, 373, 375], 0.1)).toBe(341)
  })
  it('piece weight from Open Food Facts fields', () => {
    expect(pieceWeight({ serving_quantity: 90 })).toBe(90)
    expect(pieceWeight({ quantity: '320 g (4 stk.)', product_quantity: 320 })).toBe(80)
    expect(pieceWeight({ quantity: '2 x 45 g' })).toBe(45)
    expect(pieceWeight({ quantity: '4 szt. 240 g' })).toBe(60)
    expect(pieceWeight({ quantity: '300 g' })).toBeNull()
    expect(pieceWeight({ serving_quantity: 1000, quantity: '1 kg' })).toBeNull()
  })
})
