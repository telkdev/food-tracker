import { createError } from 'h3'

/**
 * Grams per item after "changes" (item matched by name: exact, then a unique case-insensitive substring).
 * Pure. An item name that matches nothing or several items is a 400 listing the meal's items, so Claude can retry.
 */
export function applyMealChanges(items: { name: string, grams: number }[], changes?: { item: string, grams: number }[]) {
  const out = items.map(i => i.grams)
  const norm = (x: string) => x.toLowerCase().replace(/\s+/g, ' ').trim()
  for (const ch of changes ?? []) {
    const q = norm(ch.item)
    let hits = items.map((i, k) => [norm(i.name), k] as const).filter(([n]) => n === q)
    if (!hits.length) hits = items.map((i, k) => [norm(i.name), k] as const).filter(([n]) => n.includes(q) || q.includes(n))
    if (hits.length !== 1) {
      throw createError({ statusCode: 400, statusMessage: `changes: "${ch.item}" ${hits.length ? 'matches several items' : 'is not in this meal'}`, data: { items: items.map(i => i.name) } })
    }
    out[hits[0]![1]] = Math.round(ch.grams * 10) / 10
  }
  return out
}

