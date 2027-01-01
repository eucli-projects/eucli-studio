import { describe, expect, it } from 'vitest'
import { formatHomeDate } from './homeAmbience'

describe('主页日期与周次事实文案（homeAmbience）', () => {
  it('输出平实清晰的日期、星期与年度周次标签，绝不含问候语或鸡汤金句', () => {
    const jan1 = formatHomeDate(new Date(2027, 0, 1))
    expect(jan1).toEqual({
      headline: '1月1日 · 星期五',
      yearWeekTag: '2027 年 · 第 01 周',
      dateStamp: '2027 · 01 · 01',
      weekday: '星期五',
    })

    const dec26 = formatHomeDate(new Date(2027, 11, 26))
    expect(dec26.headline).toBe('12月26日 · 星期日')
    expect(dec26.dateStamp).toBe('2027 · 12 · 26')
    expect(dec26.weekday).toBe('星期日')
    expect(dec26.yearWeekTag.startsWith('2027 年 · 第 ')).toBe(true)
  })
})
