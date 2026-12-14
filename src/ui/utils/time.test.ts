import { describe, expect, it } from 'vitest'
import {
  formatDurationMs,
  formatFirstTokenMs,
  formatFirstTokenWaitMs,
  formatModelDurationMs,
  formatOutputDurationMs,
} from './time'

describe('formatDurationMs', () => {
  it('formats positive durations under 0.1s directly as 0 秒', () => {
    expect(formatDurationMs(1)).toBe('0 秒')
    expect(formatDurationMs(35)).toBe('0 秒')
    expect(formatDurationMs(99)).toBe('0 秒')
  })

  it('formats sub-minute durations from 0.1s onward as one-decimal seconds', () => {
    expect(formatDurationMs(100)).toBe('0.1 秒')
    expect(formatDurationMs(241)).toBe('0.2 秒')
    expect(formatDurationMs(1000)).toBe('1.0 秒')
    expect(formatDurationMs(12345)).toBe('12.3 秒')
  })

  it('never rounds up across the minute boundary', () => {
    expect(formatDurationMs(59_999)).toBe('59.9 秒')
    expect(formatDurationMs(60_000)).toBe('1 分 0 秒')
  })

  it('formats longer durations as minutes and seconds', () => {
    expect(formatDurationMs(83_400)).toBe('1 分 23 秒')
    expect(formatDurationMs(125_000)).toBe('2 分 5 秒')
    expect(formatDurationMs(119_600)).toBe('2 分 0 秒')
  })

  it('formats hour-long durations as hours and minutes', () => {
    expect(formatDurationMs(3_600_000)).toBe('1 小时 0 分')
    expect(formatDurationMs(3_720_000)).toBe('1 小时 2 分')
  })

  it('returns an empty label for missing or non-positive values', () => {
    expect(formatDurationMs(0)).toBe('')
    expect(formatDurationMs(-5)).toBe('')
    expect(formatDurationMs(undefined)).toBe('')
    expect(formatDurationMs('abc')).toBe('')
  })
})

describe('labeled duration formatters', () => {
  it('formats settled first token wait and skips missing truth', () => {
    expect(formatFirstTokenMs(35)).toBe('首字 0 秒')
    expect(formatFirstTokenMs(890)).toBe('首字 0.8 秒')
    expect(formatFirstTokenMs(12_345)).toBe('首字 12.3 秒')
    expect(formatFirstTokenMs(0)).toBe('')
    expect(formatFirstTokenMs(undefined)).toBe('')
  })

  it('formats output duration with explicit label and skips missing truth', () => {
    expect(formatOutputDurationMs(35)).toBe('输出 0 秒')
    expect(formatOutputDurationMs(2500)).toBe('输出 2.5 秒')
    expect(formatOutputDurationMs(83_400)).toBe('输出 1 分 23 秒')
    expect(formatOutputDurationMs(0)).toBe('')
    expect(formatOutputDurationMs(undefined)).toBe('')
  })

  it('formats total model duration with explicit label and skips missing truth', () => {
    expect(formatModelDurationMs(35)).toBe('总耗时 0 秒')
    expect(formatModelDurationMs(14_200)).toBe('总耗时 14.2 秒')
    expect(formatModelDurationMs(83_400)).toBe('总耗时 1 分 23 秒')
    expect(formatModelDurationMs(0)).toBe('')
    expect(formatModelDurationMs(undefined)).toBe('')
  })

  it('keeps a live first-token stopwatch reading from the very start', () => {
    expect(formatFirstTokenWaitMs(0)).toBe('首字 0 秒')
    expect(formatFirstTokenWaitMs(40)).toBe('首字 0 秒')
    expect(formatFirstTokenWaitMs(240)).toBe('首字 0.2 秒')
    expect(formatFirstTokenWaitMs(-1)).toBe('')
  })
})
