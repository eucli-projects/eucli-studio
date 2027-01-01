import { describe, expect, it } from 'vitest'
import { formatHomeDate } from './homeAmbience'

describe('主页日期铭牌文字（homeAmbience）', () => {
  it('只输出等宽对齐的日期数字与星期事实，不含任何标语或抒情文案', () => {
    expect(formatHomeDate(new Date(2027, 0, 1))).toEqual({
      dateStamp: '2027 · 01 · 01',
      weekday: '星期五',
    })
    expect(formatHomeDate(new Date(2027, 11, 26))).toEqual({
      dateStamp: '2027 · 12 · 26',
      weekday: '星期日',
    })
  })
})
