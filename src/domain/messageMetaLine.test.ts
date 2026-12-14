import { describe, expect, it } from 'vitest'
import { buildAssistantMetaLine, buildUserMetaLine, formatContextTokens } from './messageMetaLine'

describe('messageMetaLine', () => {
  it('shows the context the model had read when the user message was sent', () => {
    expect(buildUserMetaLine({ contextTokens: 32000, timeText: '15:30' })).toBe('32k · 15:30')
    expect(buildUserMetaLine({ contextTokens: 0, timeText: '15:30' })).toBe('? · 15:30')
  })

  it('displays output duration and total duration as distinct labeled slots', () => {
    expect(
      buildAssistantMetaLine({
        modelText: '主供应商 / gpt-4.1',
        cacheRate: 0.857,
        contextTokens: 32000,
        firstTokenText: '首字 0.8 秒',
        timeText: '15:30',
        outputDurationText: '输出 2.4 秒',
        totalDurationText: '总耗时 3.2 秒',
      }),
    ).toBe('主供应商 / gpt-4.1 · 85.7% · 32k · 首字 0.8 秒 · 15:30 · 输出 2.4 秒 · 总耗时 3.2 秒')
  })

  it('omits output duration when absent while keeping total duration (no fallback)', () => {
    expect(
      buildAssistantMetaLine({
        modelText: '主供应商 / gpt-4.1',
        cacheRate: 0.996,
        contextTokens: 451000,
        firstTokenText: '首字 1.2 秒',
        timeText: '03:05',
        outputDurationText: '',
        totalDurationText: '总耗时 14.2 秒',
      }),
    ).toBe('主供应商 / gpt-4.1 · 99.6% · 451k · 首字 1.2 秒 · 03:05 · 总耗时 14.2 秒')
  })

  it('skips the model slot when the request model is unknown', () => {
    expect(
      buildAssistantMetaLine({
        modelText: '',
        cacheRate: 0.8,
        contextTokens: 1500,
        firstTokenText: '',
        timeText: '15:30',
        outputDurationText: '',
        totalDurationText: '总耗时 1.0 秒',
      }),
    ).toBe('80% · 1.5k · 15:30 · 总耗时 1.0 秒')
  })

  it('shows a question mark when upstream gives no cache rate', () => {
    expect(
      buildAssistantMetaLine({
        modelText: '',
        cacheRate: null,
        contextTokens: 1500,
        firstTokenText: '',
        timeText: '15:30',
        outputDurationText: '',
        totalDurationText: '总耗时 1.0 秒',
      }),
    ).toBe('? · 1.5k · 15:30 · 总耗时 1.0 秒')
  })

  it('shows a question mark when upstream gives no context tokens', () => {
    expect(
      buildAssistantMetaLine({
        modelText: '',
        cacheRate: 0.8,
        contextTokens: 0,
        firstTokenText: '',
        timeText: '15:30',
        outputDurationText: '',
        totalDurationText: '总耗时 1.0 秒',
      }),
    ).toBe('80% · ? · 15:30 · 总耗时 1.0 秒')
  })

  it('drops first token, time, output duration and total duration when they have no fact', () => {
    expect(
      buildAssistantMetaLine({
        modelText: '',
        cacheRate: 1,
        contextTokens: 1000,
        firstTokenText: '',
        timeText: '',
        outputDurationText: '',
        totalDurationText: '',
      }),
    ).toBe('100% · 1k')
  })

  it('formats context tokens directly', () => {
    expect(formatContextTokens(999)).toBe('1k')
    expect(formatContextTokens(1000)).toBe('1k')
    expect(formatContextTokens(12345)).toBe('12k')
    expect(formatContextTokens(0)).toBe('?')
    expect(formatContextTokens(undefined)).toBe('?')
    expect(formatContextTokens('x')).toBe('?')
  })
})
