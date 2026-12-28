/**
 * Coach report as a PDF, drawn with pdfkit (pure JS, no headless browser: Render's free plan has
 * 512 MB and a cold start, Chromium alone would eat most of both). Fonts: Onest TTF (Cyrillic),
 * bundled as server assets. A4 portrait, vector charts, light theme only (it gets printed).
 */
import { FOOD_CATEGORIES } from '../../shared/foodCategory'
import PDFDocument from 'pdfkit'
import type { Report, ReportEntry, ReportMeal } from './reportSummary'
import { REPORT_MEALS } from './reportSummary'

export type ReportLocale = 'ru' | 'uk' | 'en'

const TAG: Record<ReportLocale, string> = { ru: 'ru-RU', uk: 'uk-UA', en: 'en-GB' }

const STR = {
  ru: {
    title: 'Отчёт о питании', days: (n: number) => `${n} ${plural(n, 'день', 'дня', 'дней')}`,
    goal_recomp: 'Цель: рекомпозиция', goal_cut: 'Цель: снижение веса', goal_bulk: 'Цель: набор массы',
    goals: 'Цели на день', kcal: 'ккал', g: 'г', l: 'л', kg: 'кг', water: 'вода',
    p: 'Б', f: 'Ж', c: 'У', protein: 'Белок', fat: 'Жиры', carbs: 'Углеводы',
    avgKcal: 'Калории в среднем', vsGoal: (d: string) => `${d} к цели`,
    avgP: 'Белок в среднем', avgF: 'Жиры в среднем', avgC: 'Углеводы в среднем', chartF: 'Жиры по дням, г', chartC: 'Углеводы по дням, г', topF: 'Основные источники жиров', topC: 'Основные источники углеводов', fShare: '% жиров', cShare: '% углев.', weightNow: 'Вес сейчас', noWeight: 'нет взвешиваний', split: 'Б / Ж / У по энергии', ofGoal: (n: number) => `${n}% от цели`,
    kcalOn: 'Калории в коридоре ±10%', ofDays: (a: number, b: number) => `${a} из ${b} дней`, overUnder: (o: number, u: number) => `перебор ${o} · недобор ${u}`,
    pHit: 'Белок ≥ 90% цели', logged: 'Заполнено дней', partial: (n: number, none: number) => `без записей ${none} · неполных ${n}`,
    waterAvg: 'Вода в среднем', waterHint: (d: number, g: string) => `цель ${g} · дней с водой: ${d}`,
    fiber: 'Клетчатка', sugar: 'Сахара', salt: 'Соль', perDay: 'в день', known: (n: number) => `точно для ${n}% ккал, остальное — оценка`,
    estimate: 'Записано «на глаз»', estimateHint: 'доля ккал без этикетки',
    chartKcal: 'Калории по дням', chartP: 'Белок по дням, г', goalLine: 'цель', partialDay: 'неполный день', overDay: 'больше цели',
    energy: 'Энергия из БЖУ (в среднем)', mealShare: 'Калории по приёмам пищи',
    cats: 'Качество еды (доля калорий)', healthy: 'Полезное', regular: 'Обычное', fastfood: 'Фастфуд', junk: 'Джанк-фуд', sweet: 'Сладкое', processed: 'Колбасы', lessHealthy: 'Больше всего калорий из фастфуда, джанка, сладкого и колбас', ffDays: (a: number, b: number) => `фастфуд или джанк в ${a} из ${b} дн.`,
    breakfast: 'Завтрак', lunch: 'Обед', dinner: 'Ужин', snack: 'Перекус',
    daily: 'По дням', date: 'Дата', est: 'На глаз',
    topKcal: 'Основные источники калорий', topP: 'Основные источники белка', food: 'Продукт', times: 'Раз', share: '% ккал', pShare: '% белка',
    weight: 'Вес', wStart: 'Начало', wEnd: 'Конец', wChange: 'Изменение', wTrend: 'Тренд', perWeek: 'кг/нед', weighIns: (n: number) => `${n} взвеш.`,
    diary: 'Подробно по дням', dayTotal: 'Итого за день', onTarget: 'в цели', overT: 'перебор', underT: 'недобор', dayOf: (a: number, b: number) => `день ${a} из ${b}`, items: (n: number) => `${n} ${plural(n, 'продукт', 'продукта', 'продуктов')}`, estLegend: '≈ — вес или состав записаны на глаз',
    noData: 'За этот период нет записей.',
    notes: 'Как считалось',
    note1: 'Средние и попадание в цели считаются только по полным дням: день, где записано меньше 40% цели по калориям, отмечен как неполный и в средние не входит.',
    note2: 'Цели — те, что стоят в приложении сейчас. Где у продукта нет клетчатки, сахаров или соли, они оценены по типу продукта (≈).',
    noteP: 'Цель по белку рассчитана по профилю (вручную не задана).',
    page: (a: number, b: number) => `стр. ${a} из ${b}`, made: 'Food Tracker',
    notLogged: 'нет записей',
  },
  uk: {
    title: 'Звіт про харчування', days: (n: number) => `${n} ${plural(n, 'день', 'дні', 'днів')}`,
    goal_recomp: 'Мета: рекомпозиція', goal_cut: 'Мета: зниження ваги', goal_bulk: 'Мета: набір маси',
    goals: 'Цілі на день', kcal: 'ккал', g: 'г', l: 'л', kg: 'кг', water: 'вода',
    p: 'Б', f: 'Ж', c: 'В', protein: 'Білок', fat: 'Жири', carbs: 'Вуглеводи',
    avgKcal: 'Калорії в середньому', vsGoal: (d: string) => `${d} до цілі`,
    avgP: 'Білок у середньому', avgF: 'Жири в середньому', avgC: 'Вуглеводи в середньому', chartF: 'Жири по днях, г', chartC: 'Вуглеводи по днях, г', topF: 'Основні джерела жирів', topC: 'Основні джерела вуглеводів', fShare: '% жирів', cShare: '% вуглев.', weightNow: 'Вага зараз', noWeight: 'немає зважувань', split: 'Б / Ж / В за енергією', ofGoal: (n: number) => `${n}% від цілі`,
    kcalOn: 'Калорії в коридорі ±10%', ofDays: (a: number, b: number) => `${a} з ${b} днів`, overUnder: (o: number, u: number) => `перебір ${o} · недобір ${u}`,
    pHit: 'Білок ≥ 90% цілі', logged: 'Заповнено днів', partial: (n: number, none: number) => `без записів ${none} · неповних ${n}`,
    waterAvg: 'Вода в середньому', waterHint: (d: number, g: string) => `ціль ${g} · днів із водою: ${d}`,
    fiber: 'Клітковина', sugar: 'Цукри', salt: 'Сіль', perDay: 'на день', known: (n: number) => `точно для ${n}% ккал, решта — оцінка`,
    estimate: 'Записано «на око»', estimateHint: 'частка ккал без етикетки',
    chartKcal: 'Калорії по днях', chartP: 'Білок по днях, г', goalLine: 'ціль', partialDay: 'неповний день', overDay: 'більше цілі',
    energy: 'Енергія з БЖВ (в середньому)', mealShare: 'Калорії за прийомами їжі',
    cats: 'Якість їжі (частка калорій)', healthy: 'Корисне', regular: 'Звичайне', fastfood: 'Фастфуд', junk: 'Джанк-фуд', sweet: 'Солодке', processed: 'Ковбаси', lessHealthy: 'Найбільше калорій з фастфуду, джанку, солодкого і ковбас', ffDays: (a: number, b: number) => `фастфуд чи джанк у ${a} з ${b} дн.`,
    breakfast: 'Сніданок', lunch: 'Обід', dinner: 'Вечеря', snack: 'Перекус',
    daily: 'По днях', date: 'Дата', est: 'На око',
    topKcal: 'Основні джерела калорій', topP: 'Основні джерела білка', food: 'Продукт', times: 'Разів', share: '% ккал', pShare: '% білка',
    weight: 'Вага', wStart: 'Початок', wEnd: 'Кінець', wChange: 'Зміна', wTrend: 'Тренд', perWeek: 'кг/тижд', weighIns: (n: number) => `${n} зважув.`,
    diary: 'Детально по днях', dayTotal: 'Разом за день', onTarget: 'у цілі', overT: 'перебір', underT: 'недобір', dayOf: (a: number, b: number) => `день ${a} з ${b}`, items: (n: number) => `${n} ${plural(n, 'продукт', 'продукти', 'продуктів')}`, estLegend: '≈ — вагу чи склад записано на око',
    noData: 'За цей період немає записів.',
    notes: 'Як рахувалося',
    note1: 'Середні та влучання в цілі рахуються лише за повними днями: день, де записано менше 40% цілі з калорій, позначено як неповний і в середні не входить.',
    note2: 'Цілі — ті, що зараз стоять у застосунку. Де в продукту немає клітковини, цукрів чи солі, їх оцінено за типом продукту (≈).',
    noteP: 'Ціль з білка розрахована за профілем (вручну не задана).',
    page: (a: number, b: number) => `стор. ${a} з ${b}`, made: 'Food Tracker',
    notLogged: 'немає записів',
  },
  en: {
    title: 'Nutrition report', days: (n: number) => `${n} ${n === 1 ? 'day' : 'days'}`,
    goal_recomp: 'Goal: recomposition', goal_cut: 'Goal: fat loss', goal_bulk: 'Goal: muscle gain',
    goals: 'Daily goals', kcal: 'kcal', g: 'g', l: 'L', kg: 'kg', water: 'water',
    p: 'P', f: 'F', c: 'C', protein: 'Protein', fat: 'Fat', carbs: 'Carbs',
    avgKcal: 'Average calories', vsGoal: (d: string) => `${d} vs goal`,
    avgP: 'Average protein', avgF: 'Average fat', avgC: 'Average carbs', chartF: 'Fat by day, g', chartC: 'Carbs by day, g', topF: 'Top fat sources', topC: 'Top carb sources', fShare: '% fat', cShare: '% carbs', weightNow: 'Current weight', noWeight: 'no weigh-ins', split: 'P / F / C by energy', ofGoal: (n: number) => `${n}% of goal`,
    kcalOn: 'Calories within ±10%', ofDays: (a: number, b: number) => `${a} of ${b} days`, overUnder: (o: number, u: number) => `over ${o} · under ${u}`,
    pHit: 'Protein ≥ 90% of goal', logged: 'Days logged', partial: (n: number, none: number) => `${none} not logged · ${n} partial`,
    waterAvg: 'Average water', waterHint: (d: number, g: string) => `goal ${g} · ${d} days logged`,
    fiber: 'Fiber', sugar: 'Sugars', salt: 'Salt', perDay: 'a day', known: (n: number) => `exact for ${n}% of kcal, the rest estimated`,
    estimate: 'Logged by estimate', estimateHint: 'share of kcal, no label',
    chartKcal: 'Calories by day', chartP: 'Protein by day, g', goalLine: 'goal', partialDay: 'partial day', overDay: 'over goal',
    energy: 'Energy from macros (average)', mealShare: 'Calories by meal',
    cats: 'Food quality (share of kcal)', healthy: 'Healthy', regular: 'Regular', fastfood: 'Fast food', junk: 'Junk food', sweet: 'Sweets', processed: 'Sausages', lessHealthy: 'Most kcal from fast food, junk, sweets and sausages', ffDays: (a: number, b: number) => `fast food or junk on ${a} of ${b} days`,
    breakfast: 'Breakfast', lunch: 'Lunch', dinner: 'Dinner', snack: 'Snack',
    daily: 'By day', date: 'Date', est: 'Est.',
    topKcal: 'Top calorie sources', topP: 'Top protein sources', food: 'Food', times: 'Times', share: '% kcal', pShare: '% protein',
    weight: 'Weight', wStart: 'Start', wEnd: 'End', wChange: 'Change', wTrend: 'Trend', perWeek: 'kg/wk', weighIns: (n: number) => `${n} weigh-ins`,
    diary: 'Day by day', dayTotal: 'Day total', onTarget: 'on target', overT: 'over', underT: 'under', dayOf: (a: number, b: number) => `day ${a} of ${b}`, items: (n: number) => `${n} ${n === 1 ? 'item' : 'items'}`, estLegend: '≈ — weight or contents estimated',
    noData: 'Nothing logged in this period.',
    notes: 'How this is counted',
    note1: 'Averages and goal hits use complete days only: a day with less than 40% of the calorie goal logged is marked partial and left out.',
    note2: 'Goals are the ones set in the app today. Where a food has no fiber, sugars or salt, they are estimated from the food type (≈).',
    noteP: 'The protein goal is recommended from the profile (none set by hand).',
    page: (a: number, b: number) => `page ${a} of ${b}`, made: 'Food Tracker',
    notLogged: 'not logged',
  },
}

function plural(n: number, one: string, few: string, many: string) {
  const m10 = n % 10, m100 = n % 100
  if (m10 === 1 && m100 !== 11) return one
  if (m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14)) return few
  return many
}

// light "Hairline Oat" tokens
const C = {
  ink: '#1d1b17', ink2: '#5c574d', ink3: '#6c665b', line: '#e4dfd3', track: '#ece8de', paper: '#faf8f3',
  accent: '#2e6a4e', accentSoft: '#cfe0d4', over: '#a84f37', overSoft: '#e9c4b6',
  protein: '#a35d84', fat: '#a07c2e', carbs: '#4f80ad', water: '#3a86b0', partial: '#cfc9bc',
  // food categories, as on Today (tokens.css --cat-*)
  healthy: '#4f7f3f', regular: '#c4beb2', fastfood: '#c8702a', junk: '#8a5a2b', sweet: '#b25d6e', processed: '#7d6aa0',
}

export interface ReportFonts { regular: Buffer, medium: Buffer, bold: Buffer }

export interface RenderOptions {
  locale: ReportLocale
  name: string | null
  goalType: 'recomp' | 'cut' | 'bulk'
  details: boolean
  entries: ReportEntry[]
  fonts: ReportFonts
}

const A4 = { w: 595.28, h: 841.89 }
const M = 40
const W = A4.w - 2 * M
const BOTTOM = A4.h - 46

export function renderReportPdf(r: Report, o: RenderOptions): Promise<Buffer> {
  const s = STR[o.locale]
  const tag = TAG[o.locale]
  const nf = (n: number | null | undefined, d = 0) => n == null ? '—' : new Intl.NumberFormat(tag, { maximumFractionDigits: d }).format(n)
  const signed = (n: number) => `${n > 0 ? '+' : n < 0 ? '−' : '±'}${nf(Math.abs(n))}`
  const dFmt = (iso: string, opts: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat(tag, { ...opts, timeZone: 'UTC' }).format(new Date(`${iso}T12:00:00Z`))
  const cap = (t: string) => t.charAt(0).toUpperCase() + t.slice(1)
  const dayShort = (iso: string) => cap(dFmt(iso, { weekday: 'short', day: 'numeric', month: 'short' }).replace(/\./g, ''))
  const litres = (ml: number | null) => ml == null ? '—' : `${nf(ml / 1000, 1)} ${s.l}`

  const doc = new PDFDocument({
    size: 'A4', margin: M, bufferPages: true, font: o.fonts.regular as any,
    info: { Title: `${s.title} ${r.from} – ${r.to}`, ...(o.name ? { Author: o.name } : {}), Creator: 'Food Tracker', CreationDate: new Date() },
  })
  doc.registerFont('R', o.fonts.regular)
  doc.registerFont('M', o.fonts.medium)
  doc.registerFont('B', o.fonts.bold)
  const chunks: Buffer[] = []
  doc.on('data', (b: Buffer) => chunks.push(b))
  const done = new Promise<Buffer>((resolve, reject) => {
    doc.on('end', () => resolve(Buffer.concat(chunks)))
    doc.on('error', reject)
  })

  let y = M
  const ensure = (h: number) => { if (y + h > BOTTOM) { doc.addPage(); y = M } }
  const text = (t: string, x: number, yy: number, opts: { font?: 'R' | 'M' | 'B', size?: number, color?: string, width?: number, align?: 'left' | 'right' | 'center', lineBreak?: boolean } = {}) => {
    doc.font(opts.font ?? 'R').fontSize(opts.size ?? 9).fillColor(opts.color ?? C.ink)
      .text(t, x, yy, { width: opts.width, align: opts.align ?? 'left', lineBreak: opts.lineBreak ?? !!opts.width })
  }
  const h2 = (t: string) => {
    // keep a heading with at least a few rows of what follows
    ensure(90)
    y += 8
    text(t, M, y, { font: 'B', size: 12 })
    y += 20
  }

  // ---------- header ----------
  const periodLabel = r.from === r.to
    ? dFmt(r.from, { day: 'numeric', month: 'long', year: 'numeric' })
    : `${dFmt(r.from, { day: 'numeric', month: 'long', ...(r.from.slice(0, 4) !== r.to.slice(0, 4) ? { year: 'numeric' } : {}) })} – ${dFmt(r.to, { day: 'numeric', month: 'long', year: 'numeric' })}`
  text(s.title, M, y, { font: 'B', size: 22 })
  text(s[`goal_${o.goalType}`], M, y + 6, { size: 9, color: C.ink2, width: W, align: 'right' })
  y += 30
  text([o.name, r.current_weight ? `${nf(r.current_weight.kg, 1)} ${s.kg}` : null, periodLabel, s.days(r.period_days)].filter(Boolean).join('  ·  '), M, y, { size: 11, color: C.ink2 })
  y += 20
  const g = r.goal
  const goalBits = [
    `${nf(g.kcal)} ${s.kcal}`,
    g.p ? `${s.p} ${nf(g.p)} ${s.g}${g.p_suggested ? '*' : ''}` : null,
    g.f ? `${s.f} ${nf(g.f)} ${s.g}` : null,
    g.c ? `${s.c} ${nf(g.c)} ${s.g}` : null,
    g.water_ml ? `${s.water} ${litres(g.water_ml)}` : null,
  ].filter(Boolean)
  text(`${s.goals}:  ${goalBits.join('  ·  ')}`, M, y, { size: 9, color: C.ink3 })
  y += 16
  doc.moveTo(M, y).lineTo(M + W, y).lineWidth(0.6).strokeColor(C.line).stroke()
  y += 14

  if (!r.logged_days) {
    text(s.noData, M, y, { size: 12, color: C.ink2 })
    y += 30
  }
  else {
    // ---------- KPI tiles ----------
    const cw = r.current_weight
    const wChange = r.weight?.change
    const tiles: { label: string, value: string, hint: string, tone?: string }[] = [
      { label: s.avgKcal, value: r.avg.kcal != null ? `${nf(r.avg.kcal)} ${s.kcal}` : '—', hint: r.adherence.avg_kcal_vs_goal != null ? s.vsGoal(signed(r.adherence.avg_kcal_vs_goal)) : '' },
      { label: s.avgP, value: r.avg.p != null ? `${nf(r.avg.p)} ${s.g}` : '—', hint: r.adherence.avg_p_pct != null ? s.ofGoal(r.adherence.avg_p_pct) : '', tone: C.protein },
      { label: s.avgF, value: r.avg.f != null ? `${nf(r.avg.f)} ${s.g}` : '—', hint: r.adherence.avg_f_pct != null ? s.ofGoal(r.adherence.avg_f_pct) : '', tone: C.fat },
      { label: s.avgC, value: r.avg.c != null ? `${nf(r.avg.c)} ${s.g}` : '—', hint: r.adherence.avg_c_pct != null ? s.ofGoal(r.adherence.avg_c_pct) : '', tone: C.carbs },
      { label: s.kcalOn, value: `${r.adherence.kcal_on_target} / ${r.full_days}`, hint: s.overUnder(r.adherence.kcal_over, r.adherence.kcal_under) },
      { label: s.pHit, value: r.adherence.protein_hit != null ? `${r.adherence.protein_hit} / ${r.full_days}` : '—', hint: g.p ? `${s.goalLine} ${nf(g.p)} ${s.g}` : '', tone: C.protein },
      { label: s.weightNow, value: cw ? `${nf(cw.kg, 1)} ${s.kg}` : '—', hint: cw ? [dayShort(cw.date), wChange != null ? `${wChange > 0 ? '+' : wChange < 0 ? '−' : '±'}${nf(Math.abs(wChange), 1)} ${s.kg}` : null].filter(Boolean).join(' · ') : s.noWeight },
      { label: s.split, value: r.energy_pct ? `${r.energy_pct.p} / ${r.energy_pct.f} / ${r.energy_pct.c}%` : '—', hint: s.energy },
      { label: s.logged, value: `${r.full_days} / ${r.period_days}`, hint: s.partial(r.partial_days, r.period_days - r.logged_days) },
      { label: s.waterAvg, value: litres(r.water.avg_ml), hint: s.waterHint(r.water.days, litres(r.water.goal_ml)), tone: C.water },
      { label: `${s.fiber} / ${s.sugar} / ${s.salt}`, value: `${nf(r.extras.fiber.g)} / ${nf(r.extras.sugar.g)} / ${nf(r.extras.salt.g, 1)} ${s.g}`, hint: s.known(Math.round(Math.min(r.extras.fiber.coverage, r.extras.sugar.coverage, r.extras.salt.coverage) * 100)) },
      { label: s.estimate, value: `${r.estimate_pct}%`, hint: s.estimateHint, tone: r.estimate_pct > 40 ? C.over : undefined },
    ]
    const cols = 4
    const gap = 8
    const tw = (W - gap * (cols - 1)) / cols
    const th = 58
    tiles.forEach((t, i) => {
      const x = M + (i % cols) * (tw + gap)
      const ty = y + Math.floor(i / cols) * (th + gap)
      doc.roundedRect(x, ty, tw, th, 6).fillColor(C.paper).fill()
      doc.roundedRect(x, ty, tw, th, 6).lineWidth(0.5).strokeColor(C.line).stroke()
      text(t.label, x + 9, ty + 8, { size: 7.5, color: C.ink2, width: tw - 18 })
      text(t.value, x + 9, ty + 22, { font: 'B', size: 13, color: t.tone ?? C.ink, width: tw - 18 })
      text(t.hint, x + 9, ty + 41, { size: 7, color: C.ink3, width: tw - 18 })
    })
    y += Math.ceil(tiles.length / cols) * (th + gap) + 10

    // ---------- bar charts ----------
    // mode: 'cap' = over the goal is bad (kcal), 'floor' = reaching it is good (protein), 'band' = within ±10 % is good (fat, carbs)
    const barChart = (title: string, vals: { date: string, v: number, logged: boolean, partial: boolean }[], goalV: number | null, color: string, colorSoft: string, mode: 'cap' | 'floor' | 'band', ch = 120) => {
      ensure(ch + 50)
      text(title, M, y, { font: 'M', size: 10 })
      y += 18
      const top = y
      const max = Math.max(goalV ? goalV * 1.25 : 0, ...vals.map(v => v.v), 1)
      const n = vals.length
      const step = W / n
      const bw = Math.max(1.5, Math.min(22, step * 0.7))
      // gridline + goal
      doc.moveTo(M, top + ch).lineTo(M + W, top + ch).lineWidth(0.5).strokeColor(C.line).stroke()
      vals.forEach((d, i) => {
        const x = M + i * step + (step - bw) / 2
        if (!d.logged) {
          doc.rect(x, top + ch - 2, bw, 2).fillColor(C.track).fill()
          return
        }
        const h = Math.max(1.5, d.v / max * ch)
        const over = goalV != null && mode !== 'floor' && d.v > goalV * 1.1
        const good = goalV != null && (mode === 'floor' ? d.v >= goalV * 0.9 : mode === 'band' && d.v >= goalV * 0.9)
        const fill = d.partial ? C.partial : over ? C.over : good ? color : colorSoft
        doc.roundedRect(x, top + ch - h, bw, h, Math.min(2, bw / 3)).fillColor(fill).fill()
        if (n <= 16) text(nf(d.v), x - 10, top + ch - h - 10, { size: 6.5, color: C.ink3, width: bw + 20, align: 'center' })
      })
      if (goalV) {
        const gy = top + ch - goalV / max * ch
        doc.moveTo(M, gy).lineTo(M + W, gy).dash(3, { space: 2 }).lineWidth(0.7).strokeColor(C.ink2).stroke().undash()
        const lbl = `${s.goalLine} ${nf(goalV)}`
        doc.font('R').fontSize(6.5)
        const lw = doc.widthOfString(lbl) + 6
        doc.rect(M + W - lw, gy - 9, lw, 8).fillColor('#ffffff').fill()
        text(lbl, M + W - lw + 3, gy - 8.5, { size: 6.5, color: C.ink2 })
      }
      // x labels
      const every = n <= 16 ? 1 : n <= 35 ? 3 : 7
      vals.forEach((d, i) => {
        if (i % every && i !== n - 1) return
        const lbl = n <= 10 ? dayShort(d.date) : dFmt(d.date, { day: 'numeric', month: n > 35 ? 'short' : undefined }).replace(/\./g, '')
        text(lbl, M + i * step - 15, top + ch + 4, { size: 6.5, color: C.ink3, width: step + 30, align: 'center' })
      })
      y = top + ch + 16
    }
    const series = (k: 'kcal' | 'p' | 'f' | 'c') => r.days.map(d => ({ date: d.date, v: d[k], logged: d.logged, partial: d.partial }))
    barChart(`${s.chartKcal}, ${s.kcal}`, series('kcal'), g.kcal, C.accent, C.accentSoft, 'cap')
    // legend
    const legend = [[C.accentSoft, s.chartKcal], [C.over, s.overDay], [C.partial, s.partialDay]] as const
    let lx = M
    for (const [col, lbl] of legend.slice(1)) {
      doc.rect(lx, y + 1, 7, 7).fillColor(col).fill()
      text(lbl, lx + 10, y, { size: 7, color: C.ink3 })
      lx += 20 + doc.font('R').fontSize(7).widthOfString(lbl)
    }
    y += 18
    barChart(s.chartP, series('p'), g.p, C.protein, '#dcc0d0', 'floor', 90)
    barChart(s.chartF, series('f'), g.f, C.fat, '#e6d8b5', 'band', 90)
    barChart(s.chartC, series('c'), g.c, C.carbs, '#c9d9e8', 'band', 90)
    y += 8

    // ---------- energy split + meal split ----------
    ensure(70)
    const half = (W - 20) / 2
    const stackBar = (x: number, title: string, parts: { label: string, pct: number, color: string }[]) => {
      text(title, x, y, { font: 'M', size: 10 })
      const by = y + 18
      let bx = x
      const total = parts.reduce((a, p) => a + p.pct, 0) || 1
      for (const p of parts) {
        const w = p.pct / total * half
        if (w > 0) doc.rect(bx, by, w, 12).fillColor(p.color).fill()
        bx += w
      }
      let tx = x
      for (const p of parts) {
        const lbl = `${p.label} ${p.pct}%`
        doc.rect(tx, by + 20, 7, 7).fillColor(p.color).fill()
        text(lbl, tx + 10, by + 19, { size: 7.5, color: C.ink2 })
        tx += 16 + doc.font('R').fontSize(7.5).widthOfString(lbl)
      }
    }
    if (r.energy_pct) {
      stackBar(M, s.energy, [
        { label: s.protein, pct: r.energy_pct.p, color: C.protein },
        { label: s.fat, pct: r.energy_pct.f, color: C.fat },
        { label: s.carbs, pct: r.energy_pct.c, color: C.carbs },
      ])
    }
    const mealColors: Record<ReportMeal, string> = { breakfast: '#2e6a4e', lunch: '#6f9a7f', dinner: '#a8c4b0', snack: '#c9a46a' }
    stackBar(M + half + 20, s.mealShare, REPORT_MEALS.map(m => ({ label: s[m], pct: r.meal_share[m], color: mealColors[m] })))
    y += 64

    // ---------- food categories: full-width bar, legend, then the fast food / sweets / snacks that weigh most ----------
    const cats = r.categories
    const shown = FOOD_CATEGORIES.filter(c => cats.pct[c] > 0)
    if (shown.length) {
      ensure(70 + cats.top_less_healthy.length * 13)
      text(s.cats, M, y, { font: 'M', size: 10 })
      text(s.ffDays(cats.fastfood_days, r.logged_days), M, y + 1, { size: 7.5, color: C.ink3, width: W, align: 'right' })
      y += 18
      const total = shown.reduce((a, c) => a + cats.pct[c], 0) || 1
      let bx = M
      for (const c of shown) {
        const w = cats.pct[c] / total * W
        doc.rect(bx, y, w, 12).fillColor(C[c]).fill()
        bx += w
      }
      y += 20
      let tx = M
      for (const c of shown) {
        const lbl = `${s[c]} ${cats.pct[c]}%`
        doc.rect(tx, y + 1, 7, 7).fillColor(C[c]).fill()
        text(lbl, tx + 10, y, { size: 7.5, color: C.ink2 })
        tx += 18 + doc.font('R').fontSize(7.5).widthOfString(lbl)
      }
      y += 18
      if (cats.top_less_healthy.length) {
        text(s.lessHealthy, M, y, { font: 'M', size: 8.5, color: C.ink2 })
        y += 14
        const fit = (t: string, w: number) => {
          doc.font('R').fontSize(8)
          if (doc.widthOfString(t) <= w) return t
          while (t.length > 1 && doc.widthOfString(`${t}…`) > w) t = t.slice(0, -1)
          return `${t.trimEnd()}…`
        }
        for (const f of cats.top_less_healthy) {
          doc.rect(M, y + 2, 6, 6).fillColor(C[f.category]).fill()
          text(fit(f.name, W - 150), M + 12, y, { size: 8 })
          text(`${nf(f.times)}×`, M + W - 130, y, { size: 8, color: C.ink2, width: 40, align: 'right' })
          text(`${nf(f.kcal_share, 1)}% ${s.kcal}`, M + W - 80, y, { size: 8, color: C.ink2, width: 80, align: 'right' })
          y += 13
        }
      }
      y += 8
    }

    // ---------- daily table ----------
    type Col = { h: string, w: number, align?: 'left' | 'right', get: (d: Report['days'][number]) => string }
    const table = <T>(cols: { h: string, w: number, align?: 'left' | 'right', get: (row: T) => string, color?: (row: T) => string | undefined }[], rows: T[], opts: { muted?: (row: T) => boolean, total?: string[] } = {}) => {
      const rowH = 15
      const totalW = cols.reduce((a, c) => a + c.w, 0)
      const scale = W / totalW
      const xs: number[] = []
      let acc = M
      for (const c of cols) { xs.push(acc); acc += c.w * scale }
      const head = () => {
        cols.forEach((c, i) => text(c.h, xs[i]! + 3, y, { font: 'M', size: 7.5, color: C.ink2, width: c.w * scale - 6, align: c.align ?? 'right' }))
        y += 13
        doc.moveTo(M, y - 2).lineTo(M + W, y - 2).lineWidth(0.6).strokeColor(C.ink3).stroke()
      }
      ensure(rowH * 3)
      head()
      rows.forEach((row, ri) => {
        if (y + rowH > BOTTOM) { doc.addPage(); y = M; head() }
        if (ri % 2) doc.rect(M, y - 2, W, rowH).fillColor(C.paper).fill()
        const muted = opts.muted?.(row)
        cols.forEach((c, i) => text(c.get(row), xs[i]! + 3, y + 1.5, { size: 8, color: muted ? C.ink3 : (c.color?.(row) ?? C.ink), width: c.w * scale - 6, align: c.align ?? 'right', lineBreak: false }))
        y += rowH
      })
      if (opts.total) {
        doc.moveTo(M, y - 1).lineTo(M + W, y - 1).lineWidth(0.6).strokeColor(C.ink3).stroke()
        cols.forEach((c, i) => text(opts.total![i] ?? '', xs[i]! + 3, y + 2, { font: 'B', size: 8, width: c.w * scale - 6, align: c.align ?? 'right', lineBreak: false }))
        y += rowH + 2
      }
      y += 6
    }

    h2(s.daily)
    const dayCols: (Col & { color?: (d: Report['days'][number]) => string | undefined })[] = [
      { h: s.date, w: 70, align: 'left', get: d => dayShort(d.date) },
      { h: s.kcal, w: 44, get: d => d.logged ? nf(d.kcal) : s.notLogged, color: d => d.logged && !d.partial && d.kcal > g.kcal * 1.1 ? C.over : undefined },
      { h: `${s.p}, ${s.g}`, w: 36, get: d => d.logged ? nf(d.p) : '', color: d => g.p && d.logged && !d.partial && d.p >= g.p * 0.9 ? C.accent : undefined },
      { h: `${s.f}, ${s.g}`, w: 34, get: d => d.logged ? nf(d.f) : '' },
      { h: `${s.c}, ${s.g}`, w: 34, get: d => d.logged ? nf(d.c) : '' },
      { h: s.fiber, w: 42, get: d => d.fiber != null ? nf(d.fiber) : '' },
      { h: s.sugar, w: 36, get: d => d.sugar != null ? nf(d.sugar) : '' },
      { h: s.salt, w: 30, get: d => d.salt != null ? nf(d.salt, 1) : '' },
      { h: `${cap(s.water)}, ${s.l}`, w: 36, get: d => d.water_ml ? nf(d.water_ml / 1000, 1) : '' },
      { h: s.est, w: 36, get: d => d.logged && d.kcal ? `${Math.round(d.estimate_kcal / d.kcal * 100)}%` : '' },
    ]
    table(dayCols, r.days, {
      muted: d => !d.logged || d.partial,
      total: ['Ø', nf(r.avg.kcal), nf(r.avg.p), nf(r.avg.f), nf(r.avg.c), nf(r.extras.fiber.g), nf(r.extras.sugar.g), nf(r.extras.salt.g, 1), r.water.avg_ml != null ? nf(r.water.avg_ml / 1000, 1) : '', `${r.estimate_pct}%`],
    })

    // ---------- top foods ----------
    type Food = Report['top_kcal'][number]
    h2(s.topKcal)
    table<Food>([
      { h: s.food, w: 210, align: 'left', get: f => f.name },
      { h: s.times, w: 40, get: f => nf(f.times) },
      { h: s.g, w: 50, get: f => nf(f.grams) },
      { h: s.kcal, w: 50, get: f => nf(f.kcal) },
      { h: s.share, w: 46, get: f => `${nf(f.kcal_share, 1)}%` },
      { h: `${s.p}, ${s.g}`, w: 44, get: f => nf(f.p) },
    ], r.top_kcal)
    h2(s.topP)
    table<Food>([
      { h: s.food, w: 210, align: 'left', get: f => f.name },
      { h: s.times, w: 40, get: f => nf(f.times) },
      { h: s.g, w: 50, get: f => nf(f.grams) },
      { h: `${s.p}, ${s.g}`, w: 50, get: f => nf(f.p) },
      { h: s.pShare, w: 46, get: f => `${nf(f.p_share, 1)}%` },
      { h: s.kcal, w: 44, get: f => nf(f.kcal) },
    ], r.top_protein)
    h2(s.topF)
    table<Food>([
      { h: s.food, w: 210, align: 'left', get: f => f.name },
      { h: s.times, w: 40, get: f => nf(f.times) },
      { h: s.g, w: 50, get: f => nf(f.grams) },
      { h: `${s.f}, ${s.g}`, w: 50, get: f => nf(f.f) },
      { h: s.fShare, w: 46, get: f => `${nf(f.f_share, 1)}%` },
      { h: s.kcal, w: 44, get: f => nf(f.kcal) },
    ], r.top_fat)
    h2(s.topC)
    table<Food>([
      { h: s.food, w: 210, align: 'left', get: f => f.name },
      { h: s.times, w: 40, get: f => nf(f.times) },
      { h: s.g, w: 50, get: f => nf(f.grams) },
      { h: `${s.c}, ${s.g}`, w: 50, get: f => nf(f.c) },
      { h: s.cShare, w: 46, get: f => `${nf(f.c_share, 1)}%` },
      { h: s.kcal, w: 44, get: f => nf(f.kcal) },
    ], r.top_carbs)

    // ---------- weight ----------
    if (r.weight) {
      h2(s.weight)
      const w = r.weight
      const bits = [
        w.start ? `${s.wStart}: ${nf(w.start.kg, 1)} ${s.kg} (${dayShort(w.start.date)})` : null,
        `${s.wEnd}: ${nf(w.end.kg, 1)} ${s.kg} (${dayShort(w.end.date)})`,
        w.change != null ? `${s.wChange}: ${w.change > 0 ? '+' : w.change < 0 ? '−' : '±'}${nf(Math.abs(w.change), 1)} ${s.kg}` : null,
        w.per_week != null ? `${s.wTrend}: ${w.per_week > 0 ? '+' : w.per_week < 0 ? '−' : '±'}${nf(Math.abs(w.per_week), 2)} ${s.perWeek}` : null,
        s.weighIns(w.weigh_ins),
      ].filter(Boolean) as string[]
      ensure(20)
      text(bits.join('   ·   '), M, y, { size: 9, color: C.ink, width: W })
      y += 22
    }

    // ---------- notes ----------
    ensure(60)
    y += 4
    text(s.notes, M, y, { font: 'M', size: 8, color: C.ink2 })
    y += 12
    for (const t of [s.note1, s.note2, ...(g.p_suggested ? [`* ${s.noteP}`] : [])]) {
      doc.font('R').fontSize(7.5)
      const h = doc.heightOfString(t, { width: W })
      ensure(h + 4)
      text(t, M, y, { size: 7.5, color: C.ink3, width: W })
      y += h + 4
    }

    // ---------- day by day: every day with its totals and every food, by meal ----------
    if (o.details) {
      doc.addPage(); y = M
      h2(s.diary)
      if (o.entries.some(e => e.source === 'estimate' && e.date >= r.from && e.date <= r.to)) {
        text(s.estLegend, M, y - 6, { size: 7.5, color: C.ink3 })
        y += 10
      }
      const byDate = new Map<string, ReportEntry[]>()
      for (const e of o.entries) {
        if (e.date < r.from || e.date > r.to) continue
        if (!byDate.has(e.date)) byDate.set(e.date, [])
        byDate.get(e.date)!.push(e)
      }
      // numeric columns, right-aligned, from the right edge: grams, kcal, P, F, C
      const numCols = [
        { h: s.g, w: 44 }, { h: s.kcal, w: 46 }, { h: s.p, w: 38 }, { h: s.f, w: 38 }, { h: s.c, w: 38 },
      ]
      const numX: number[] = []
      let rx = M + W
      for (let i = numCols.length - 1; i >= 0; i--) { rx -= numCols[i]!.w; numX[i] = rx }
      const nameX = M + 14
      const nameW = numX[0]! - nameX - 8
      const fit = (t: string, w: number, size: number, font: 'R' | 'M' | 'B' = 'R') => {
        doc.font(font).fontSize(size)
        if (doc.widthOfString(t) <= w) return t
        let lo = 0, hi = t.length
        while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (doc.widthOfString(`${t.slice(0, mid)}…`) <= w) lo = mid; else hi = mid - 1 }
        return `${t.slice(0, lo).trimEnd()}…`
      }
      const nums = (vals: string[], yy: number, opts: { font?: 'R' | 'M' | 'B', size?: number, color?: string, colors?: (string | undefined)[] }) => {
        vals.forEach((v, i) => text(v, numX[i]!, yy, { font: opts.font, size: opts.size ?? 8, color: opts.colors?.[i] ?? opts.color, width: numCols[i]!.w - 4, align: 'right', lineBreak: false }))
      }
      const colHead = () => {
        nums(numCols.map(c => c.h), y, { font: 'M', size: 7, color: C.ink3 })
        y += 11
      }
      const macroColor = [undefined, undefined, C.protein, C.fat, C.carbs]
      const logged = r.days.filter(d => d.logged)
      const cardH = 82
      const rowH = 14
      const mealH = 18

      r.days.forEach((d) => {
        if (!d.logged) {
          ensure(20)
          text(cap(dFmt(d.date, { weekday: 'long', day: 'numeric', month: 'long' })), M + 12, y, { font: 'M', size: 9, color: C.ink3 })
          text(s.notLogged, M, y, { size: 8.5, color: C.ink3, width: W - 12, align: 'right' })
          y += 14
          doc.moveTo(M, y).lineTo(M + W, y).lineWidth(0.4).strokeColor(C.line).stroke()
          y += 10
          return
        }
        const rows = (byDate.get(d.date) ?? []).slice().sort((a, b) => REPORT_MEALS.indexOf(a.meal) - REPORT_MEALS.indexOf(b.meal))
        const meals = REPORT_MEALS.filter(m => rows.some(e => e.meal === m))
        const firstMeal = rows.filter(e => e.meal === meals[0]).length
        // the card and the start of its first meal stay on one page
        ensure(cardH + 12 + mealH + rowH * Math.min(3, firstMeal))
        const dayLabel = cap(dFmt(d.date, { weekday: 'long', day: 'numeric', month: 'long' }))

        // --- card: date, status, meters for kcal / P / F / C, extras ---
        const y0 = y
        doc.roundedRect(M, y0, W, cardH, 8).fillColor(C.paper).fill()
        doc.roundedRect(M, y0, W, cardH, 8).lineWidth(0.5).strokeColor(C.line).stroke()
        text(dayLabel, M + 12, y0 + 10, { font: 'B', size: 12 })
        text(`${s.dayOf(logged.indexOf(d) + 1, logged.length)}  ·  ${s.items(rows.length)}`, M + 12, y0 + 27, { size: 7.5, color: C.ink3 })
        const status = d.partial
          ? { t: s.partialDay, fg: C.ink2, bg: C.track }
          : d.kcal > g.kcal * (1 + 0.1) ? { t: s.overT, fg: C.over, bg: C.overSoft }
            : d.kcal < g.kcal * (1 - 0.1) ? { t: s.underT, fg: C.ink2, bg: C.track }
              : { t: s.onTarget, fg: C.accent, bg: C.accentSoft }
        doc.font('M').fontSize(8)
        const sw = doc.widthOfString(status.t) + 16
        doc.roundedRect(M + W - 12 - sw, y0 + 11, sw, 15, 7.5).fillColor(status.bg).fill()
        text(status.t, M + W - 12 - sw, y0 + 14.5, { font: 'M', size: 8, color: status.fg, width: sw, align: 'center' })

        const meters: { label: string, v: number, goal: number | null, unit: string, color: string, overBad: boolean }[] = [
          { label: s.kcal, v: d.kcal, goal: g.kcal, unit: '', color: C.accent, overBad: true },
          { label: s.protein, v: d.p, goal: g.p, unit: ` ${s.g}`, color: C.protein, overBad: false },
          { label: s.fat, v: d.f, goal: g.f, unit: ` ${s.g}`, color: C.fat, overBad: false },
          { label: s.carbs, v: d.c, goal: g.c, unit: ` ${s.g}`, color: C.carbs, overBad: false },
        ]
        const mg = 14
        const mw = (W - 24 - mg * 3) / 4
        meters.forEach((m, i) => {
          const mx = M + 12 + i * (mw + mg)
          const my = y0 + 42
          text(m.label === s.kcal ? cap(s.kcal) : m.label, mx, my, { size: 7.5, color: C.ink2 })
          const val = `${nf(m.v)}${m.goal ? ` / ${nf(m.goal)}` : ''}${m.unit}`
          text(val, mx, my - 0.5, { font: 'M', size: 8, color: C.ink, width: mw, align: 'right', lineBreak: false })
          const by = my + 12
          doc.roundedRect(mx, by, mw, 4, 2).fillColor(C.track).fill()
          if (m.goal) {
            const share = m.v / m.goal
            const over = m.overBad && share > 1.1
            const w = Math.max(2, Math.min(1, share) * mw)
            doc.roundedRect(mx, by, w, 4, 2).fillColor(d.partial ? C.partial : over ? C.over : m.color).fill()
          }
        })
        const estOf = (k: 'fiber' | 'sugar' | 'salt') => rows.some(e => e.est?.includes(k)) ? '≈' : ''
        const extras = [
          d.fiber != null ? `${s.fiber} ${estOf('fiber')}${nf(d.fiber)} ${s.g}` : null,
          d.sugar != null ? `${s.sugar} ${estOf('sugar')}${nf(d.sugar)} ${s.g}` : null,
          d.salt != null ? `${s.salt} ${estOf('salt')}${nf(d.salt, 1)} ${s.g}` : null,
          `${cap(s.water)} ${d.water_ml ? litres(d.water_ml) : '—'}${g.water_ml ? ` / ${litres(g.water_ml)}` : ''}`,
          d.kcal && d.estimate_kcal ? `${s.est} ${Math.round(d.estimate_kcal / d.kcal * 100)}%` : null,
        ].filter(Boolean) as string[]
        text(extras.join('   ·   '), M + 12, y0 + 64, { size: 7.5, color: C.ink2, width: W - 24, lineBreak: false })
        y = y0 + cardH + 10

        // --- foods by meal ---
        colHead()
        for (const m of meals) {
          const items = rows.filter(e => e.meal === m)
          const tot = (k: 'grams' | 'kcal' | 'p' | 'f' | 'c') => items.reduce((a, e) => a + e[k], 0)
          ensure(mealH + rowH * Math.min(2, items.length))
          doc.circle(M + 4, y + 5.5, 2.6).fillColor(mealColors[m]).fill()
          text(s[m], nameX, y + 1, { font: 'M', size: 9 })
          nums([nf(tot('grams')), nf(tot('kcal')), nf(tot('p')), nf(tot('f')), nf(tot('c'))], y + 1.5, { font: 'M', size: 8, colors: macroColor })
          y += mealH - 4
          doc.moveTo(nameX, y).lineTo(M + W, y).lineWidth(0.5).strokeColor(C.line).stroke()
          y += 4
          items.forEach((e, i) => {
            if (y + rowH > BOTTOM) {
              doc.addPage(); y = M
              text(`${dayLabel} · ${s[m]}`, M, y, { font: 'M', size: 8.5, color: C.ink2 })
              y += 4
              colHead()
            }
            if (i % 2) doc.rect(nameX - 4, y - 2.5, M + W - nameX + 4, rowH).fillColor(C.paper).fill()
            const name = e.source === 'estimate' ? `${e.name.trim()} ≈` : e.name.trim()
            text(fit(name, nameW, 8.5), nameX, y, { size: 8.5, color: C.ink, lineBreak: false })
            nums([nf(e.grams), nf(e.kcal), nf(e.p, 1), nf(e.f, 1), nf(e.c, 1)], y + 0.5, { size: 8, color: C.ink2 })
            y += rowH
          })
          y += 6
        }
        // day total under the meals
        doc.moveTo(nameX, y - 2).lineTo(M + W, y - 2).lineWidth(0.7).strokeColor(C.ink3).stroke()
        text(s.dayTotal, nameX, y + 2, { font: 'B', size: 9 })
        nums([nf(rows.reduce((a, e) => a + e.grams, 0)), nf(d.kcal), nf(d.p), nf(d.f), nf(d.c)], y + 2.5, { font: 'B', size: 8.5, colors: macroColor })
        y += 30
      })
    }
  }

  // ---------- footers ----------
  const range = doc.bufferedPageRange()
  for (let i = 0; i < range.count; i++) {
    doc.switchToPage(range.start + i)
    const fy = A4.h - 30
    // writing below the bottom margin would make pdfkit add a page
    const bm = doc.page.margins.bottom
    doc.page.margins.bottom = 0
    text(`${s.made}  ·  ${periodLabel}`, M, fy, { size: 7, color: C.ink3 })
    text(s.page(i + 1, range.count), M, fy, { size: 7, color: C.ink3, width: W, align: 'right' })
    doc.page.margins.bottom = bm
  }
  doc.end()
  return done
}
