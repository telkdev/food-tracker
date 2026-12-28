import { describe, expect, it } from 'vitest'
import { csvField, entriesCsv } from '../server/utils/export'

describe('export csv', () => {
  it('quotes commas, quotes and line breaks', () => {
    expect(csvField('a,b')).toBe('"a,b"')
    expect(csvField('say "hi"')).toBe('"say ""hi"""')
    expect(csvField('x\ny')).toBe('"x\ny"')
    expect(csvField(null)).toBe('')
    expect(csvField(12.5)).toBe('12.5')
  })
  it('defuses spreadsheet formulas but keeps negative numbers', () => {
    expect(csvField('=HYPERLINK("x")')).toBe('"\'=HYPERLINK(""x"")"')
    expect(csvField('-3')).toBe('-3')
  })
  it('one row per entry with a BOM and header', () => {
    const csv = entriesCsv([{ date: '2026-12-28', meal: 'breakfast', name: 'Skyr, naturalny', grams: 300, kcal: 189, p: 33, f: 0, c: 12, fiber: null, sugar: 12, salt: 0.3, kcal100: 63, p100: 11, f100: 0, c100: 4, source: 'label', note: null, loggedAt: '2026-12-28T07:00:00Z' }])
    const lines = csv.split('\r\n')
    expect(csv.startsWith('\uFEFFdate,meal,name,grams')).toBe(true)
    expect(lines[1]).toBe('2026-12-28,breakfast,"Skyr, naturalny",300,189,33,0,12,,12,0.3,63,11,0,4,label,,2026-12-28T07:00:00Z')
  })
})
