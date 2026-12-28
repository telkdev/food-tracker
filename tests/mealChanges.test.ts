import { describe, expect, it } from 'vitest'
import { applyMealChanges } from '../server/utils/mealChanges'

const meal = [{ name: 'Skyr naturalny', grams: 300 }, { name: 'Płatki owsiane', grams: 60 }, { name: 'Banan', grams: 120 }]

describe('applyMealChanges', () => {
  it('keeps usual grams without changes', () => expect(applyMealChanges(meal)).toEqual([300, 60, 120]))
  it('sets one item and leaves one out', () => {
    expect(applyMealChanges(meal, [{ item: 'banan', grams: 0 }, { item: 'płatki', grams: 80 }])).toEqual([300, 80, 0])
  })
  it('unknown or ambiguous item is an error listing the items', () => {
    expect(() => applyMealChanges(meal, [{ item: 'хлеб', grams: 0 }])).toThrow(/not in this meal/)
    expect(() => applyMealChanges([{ name: 'ryż biały', grams: 100 }, { name: 'ryż brązowy', grams: 100 }], [{ item: 'ryż', grams: 50 }])).toThrow(/several/)
  })
})
