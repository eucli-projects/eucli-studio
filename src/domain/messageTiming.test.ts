import { describe, expect, it } from 'vitest'
import * as messageTiming from './messageTiming'
import {
  normalizeDurationMs,
  resolveFirstTokenDurationMs,
  resolveModelDurationMs,
  resolveTextOutputDurationMs,
  resolveToolResultDurationMs,
} from './messageTiming'

describe('normalizeDurationMs', () => {
  it('keeps positive millisecond values as integers', () => {
    expect(normalizeDurationMs(1234.9)).toBe(1234)
    expect(normalizeDurationMs('250')).toBe(250)
    expect(normalizeDurationMs(1)).toBe(1)
  })

  it('treats missing, invalid and non-positive values as absent', () => {
    expect(normalizeDurationMs(0)).toBe(0)
    expect(normalizeDurationMs(-5)).toBe(0)
    expect(normalizeDurationMs(undefined)).toBe(0)
    expect(normalizeDurationMs(null)).toBe(0)
    expect(normalizeDurationMs('abc')).toBe(0)
    expect(normalizeDurationMs(Infinity)).toBe(0)
  })
})

describe('strict single-meaning duration selectors (no cross-field fallback)', () => {
  it('forbids the legacy mixed fallback selector', () => {
    expect('resolveReplyDurationMs' in messageTiming).toBe(false)
  })

  it('resolveTextOutputDurationMs reads ONLY text part duration and NEVER falls back to modelDurationMs', () => {
    const withTextDuration = {
      parts: [
        { type: 'reasoning', durationMs: 900 },
        { type: 'text', durationMs: 400 },
      ],
      modelDurationMs: 1500,
    }
    expect(resolveTextOutputDurationMs(withTextDuration)).toBe(400)

    const singleChunkOrNonStreaming = {
      parts: [
        { type: 'reasoning', durationMs: 900 },
        { type: 'text', durationMs: 0 },
      ],
      modelDurationMs: 1500,
    }
    expect(resolveTextOutputDurationMs(singleChunkOrNonStreaming)).toBe(0)

    const toolOnly = {
      parts: [{ type: 'tool', result: { durationMs: 800 } }],
      modelDurationMs: 14200,
    }
    expect(resolveTextOutputDurationMs(toolOnly)).toBe(0)
    expect(resolveTextOutputDurationMs(undefined)).toBe(0)
  })

  it('resolveModelDurationMs reads ONLY message.modelDurationMs and NEVER falls back to parts', () => {
    expect(resolveModelDurationMs({ modelDurationMs: 1500, parts: [{ type: 'text', durationMs: 400 }] })).toBe(1500)
    expect(resolveModelDurationMs({ modelDurationMs: 0, parts: [{ type: 'text', durationMs: 400 }] })).toBe(0)
    expect(resolveModelDurationMs({ parts: [{ type: 'tool', result: { durationMs: 800 } }] })).toBe(0)
    expect(resolveModelDurationMs(undefined)).toBe(0)
  })

  it('resolveFirstTokenDurationMs reads ONLY message.firstTokenMs', () => {
    expect(resolveFirstTokenDurationMs({ firstTokenMs: 890, modelDurationMs: 4000 })).toBe(890)
    expect(resolveFirstTokenDurationMs({ firstTokenMs: 0, modelDurationMs: 4000 })).toBe(0)
    expect(resolveFirstTokenDurationMs(undefined)).toBe(0)
  })

  it('resolveToolResultDurationMs reads ONLY message.toolDurationMs and NEVER falls back to modelDurationMs', () => {
    expect(resolveToolResultDurationMs({ type: 'async_tool_result', toolDurationMs: 42300, modelDurationMs: 999 })).toBe(42300)
    expect(resolveToolResultDurationMs({ type: 'async_tool_result', toolDurationMs: 0, modelDurationMs: 999 })).toBe(0)
    expect(resolveToolResultDurationMs(undefined)).toBe(0)
  })
})
