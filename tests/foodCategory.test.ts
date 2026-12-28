import { describe, expect, it } from 'vitest'
import { categoryKcal, foodCategory } from '../shared/foodCategory'

const cat = (name: string, kcal: number, c: number, sugar?: number) => foodCategory({ name, kcal, c, sugar })

describe('food category', () => {
  it.each([
    // healthy
    ['Twaróg wiejski chudy 0% (Piątnica)', 90, 3.5, undefined, 'healthy'],
    ['Skyr jogurt pitny wiśnia (питьевой скир вишня)', 80, 11, 10, 'healthy'],
    ['Куриная грудка, варёная', 165, 0, undefined, 'healthy'],
    ['Гречка варёная', 110, 21, undefined, 'healthy'],
    ['Шпинат свежий, сырой', 23, 3.6, undefined, 'healthy'],
    ['Orzechy nerkowca Makar (niesolone)', 572, 30, undefined, 'healthy'],
    ['Курага', 241, 63, 53, 'healthy'],
    ['оливковое масло (для яичницы)', 884, 0, undefined, 'healthy'],
    // regular
    ['Сыр Rajski Włoszczowa (бутерброды)', 338, 0.1, undefined, 'regular'],
    ['Лаваш Pano', 308, 60, undefined, 'regular'],
    ['Протеин Gold Standard 100% Whey, шоколад, 1 скоп (на воде)', 387, 10, 5, 'regular'],
    ['Гуляш из говядины, готовый (с подливкой)', 140, 6, undefined, 'regular'],
    ['Борщ', 50, 6, undefined, 'regular'],
    ['что-то непонятное', 200, 20, undefined, 'regular'],
    // fast food
    ['пицца с ветчиной, сыром и грибами', 260, 30, undefined, 'fastfood'],
    ['Бургер smash двойной', 280, 20, undefined, 'fastfood'],
    ['Шаурма с курицей', 220, 22, undefined, 'fastfood'],

    ['McDonald\'s McWrap', 250, 25, undefined, 'fastfood'],
    ['Пад-тай с курицей, готовое блюдо', 180, 25, undefined, 'regular'],
    ['Шинка в круассане', 330, 30, undefined, 'regular'],
    ['Сыр в круассане', 360, 30, undefined, 'regular'],
    ['Овощи в круассане', 300, 30, undefined, 'regular'],
    ['Croissant z szynką i serem', 320, 28, undefined, 'regular'],
    ['Круассан с шоколадом', 420, 45, undefined, 'sweet'],
    // junk
    ['Картофель фри', 312, 41, undefined, 'junk'],
    ['McDonald\'s фри, средняя', 320, 42, undefined, 'junk'],
    ['Наггетсы куриные', 296, 18, undefined, 'junk'],
    ['Доширак', 450, 60, undefined, 'junk'],
    // sweet
    ['Knoppers Baton Orzeszki ziemne', 513, 50, undefined, 'sweet'],
    ['Bułka cynamonowa Żabka', 330, 50, 15, 'sweet'],
    ['Ptysie z bitą śmietaną (Stokrotka)', 297, 25, undefined, 'sweet'],
    ['Góralki mleczne, 1 шт', 550, 60, undefined, 'sweet'],
    ['Сгущёнка Gostyńskie 8%', 322, 55, undefined, 'sweet'],
    ['Сырок глазированный Магия (Žemaitijos pienas), 2 шт', 351, 30, 28, 'sweet'],
    ['Кола', 42, 10.6, 10.6, 'sweet'],
    // processed
    ['Шинка Sokołów Basiuni, 2 кусочка', 101, 1, undefined, 'processed'],
    ['Kiełbaski MINI JBB', 272, 2, undefined, 'processed'],
    ['Чипсы Lay\'s', 536, 53, undefined, 'junk'],
  ])('%s → %s', (name, kcal, c, sugar, expected) => {
    expect(cat(name, kcal, c, sugar)).toBe(expected)
  })
})

describe('categoryKcal', () => {
  it('sums kcal per category, all categories present', () => {
    expect(categoryKcal([
      { kcal: 100.4, category: 'healthy' },
      { kcal: 50.3, category: 'healthy' },
      { kcal: null, category: 'sweet' },
      { kcal: 300, category: 'fastfood' },
    ])).toEqual({ healthy: 151, regular: 0, fastfood: 300, junk: 0, sweet: 0, processed: 0 })
  })
})

describe('fast food in Ukrainian and with other words in the name', () => {
  it.each(['Піца Маргарита, готова', 'Піца з шинкою', 'Чізбургер', 'Гамбургер з сиром', 'Кесаділья з куркою', 'Zapiekanka z pieczarkami', 'Hamburger'])('%s → fastfood', (name) => {
    expect(cat(name, 250, 30)).toBe('fastfood')
  })
  it.each(['Соус для піци', 'Ciasto do pizzy', 'Тісто для піци', 'Pizza sauce', 'Bułka do hamburgerów'])('%s is an ingredient, not the dish', (name) => {
    expect(cat(name, 250, 30)).not.toBe('fastfood')
  })
})

describe('pastry, pies and curd bars', () => {
  it.each(['Хамон (в круассане)', 'Круассан с салями'])('%s → regular, not sweet', (name) => {
    expect(cat(name, 380, 30)).toBe('regular')
  })
  it.each(['Пирожок с капустой', 'Вареники с картошкой', 'Pierogi ruskie'])('%s → regular, not a vegetable', (name) => {
    expect(cat(name, 230, 35)).toBe('regular')
  })
  it('glazed curd bar is sweet even without sugar; processed cheese is not', () => {
    expect(cat('Сырок глазированный', 410, 30)).toBe('sweet')
    expect(cat('Сырок плавленый Дружба', 260, 3)).not.toBe('sweet')
  })
})
