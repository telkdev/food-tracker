import type { WeightSummary } from '~/utils/types'

/** Weight summary shared by the weigh-in chip on Today, the sheet and the Week card. */
export function useWeight() {
  const data = useState<WeightSummary | null>('weight', () => null)
  const sheetOpen = useState('weightSheet', () => false)
  async function load() {
    data.value = await $fetch<WeightSummary>('/api/weights')
    return data.value
  }
  async function save(kg: number, date?: string) {
    await $fetch('/api/weights', { method: 'POST', body: { kg, ...(date ? { date } : {}) } })
    return load()
  }
  async function remove(date: string) {
    const r = await $fetch<{ date: string, kg: number }>(`/api/weights/${date}`, { method: 'DELETE' })
    await load()
    return r
  }
  return { data, sheetOpen, load, save, remove }
}

/** Morning weigh-in reminder on Today, per device. */
export function useWeighRemind() {
  return useCookie<'on' | 'off'>('weigh-remind', { default: () => 'on', maxAge: 60 * 60 * 24 * 400, sameSite: 'lax' })
}
