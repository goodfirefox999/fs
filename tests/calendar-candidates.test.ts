import { describe, expect, it } from 'vitest'
import { buildZeRi, candidateDateSet } from '@/core/engines/zeri'
import type { ZeRiResult } from '@/core/types'

describe('日历候选日集合', () => {
  it('取全窗合格池 pool，不用被展示上限截断的 items', () => {
    const result = buildZeRi({
      startDate: '2026-03-01',
      daysCount: 90,
      category: 'YANG_RUZHAI',
      mountShan: '子',
      familyBirths: [],
      maxResults: 1,
    })
    expect(result.items).toHaveLength(1)
    expect(result.pool.length).toBeGreaterThan(1)
    const set = candidateDateSet(result)
    expect(set.size).toBe(result.pool.length)
    for (const item of result.pool) expect(set.has(item.solarDate)).toBe(true)
  })

  it('没有候选时返回空集合', () => {
    const empty = { pool: [], items: [] } as unknown as ZeRiResult
    expect(candidateDateSet(empty).size).toBe(0)
  })
})
