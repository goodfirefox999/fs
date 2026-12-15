/**
 * 最近使用（B4）核心模型回归锁。
 *
 * 钉住：上限 10 条、重复使用置顶不新增、只存摘要与引用 id（不复制档案内容）、
 * 档案被删后条目失效而非消失、非法条目一律报错不降级。
 */
import { describe, expect, it } from 'vitest'
import {
  RECENT_LIMIT,
  RecentError,
  isRecentStale,
  newRecentId,
  normalizeRecentEntries,
  normalizeRecentEntry,
  pushRecent,
  querySummary,
  recentKey,
  removeRecent,
  type RecentEntry,
  type RecentQueryInput,
} from '@core/recent/model'

const QUERY: RecentQueryInput = {
  category: 'YANG_RUZHAI',
  mountShan: '子',
  sittingDeg: 0,
  startDate: '2026-12-15',
  daysCount: 90,
}

function archiveEntry(refId: string, at: number): RecentEntry {
  return {
    id: newRecentId(),
    kind: 'archive',
    refId,
    title: `档案 ${refId}`,
    summary: querySummary(QUERY),
    at,
  }
}

function queryEntry(at: number, patch: Partial<RecentQueryInput> = {}): RecentEntry {
  const query = { ...QUERY, ...patch }
  return {
    id: newRecentId(),
    kind: 'query',
    refId: '',
    title: '查询',
    summary: querySummary(query),
    at,
    query,
  }
}

describe('上限与置顶', () => {
  it('同一条重复使用只置顶并刷新时间，不新增', () => {
    const first = archiveEntry('a_1', 1000)
    const other = archiveEntry('a_2', 2000)
    let list = pushRecent([first, other], archiveEntry('a_1', 3000))
    expect(list).toHaveLength(2)
    expect(list[0].refId).toBe('a_1')
    expect(list[0].at).toBe(3000)
    expect(list[1].refId).toBe('a_2')
  })

  it('查询按五个输入去重：改窗口即为新条目', () => {
    const list = pushRecent([queryEntry(1000)], queryEntry(2000, { daysCount: 180 }))
    expect(list).toHaveLength(2)
    const again = pushRecent(list, queryEntry(3000, { daysCount: 180 }))
    expect(again).toHaveLength(2)
    expect(again[0].query?.daysCount).toBe(180)
    expect(again[0].at).toBe(3000)
  })

  it('引用档案的查询条目按引用 id 区分', () => {
    const a = { ...queryEntry(1000), refId: 'a_1' }
    const b = { ...queryEntry(2000), refId: 'a_2' }
    expect(recentKey(a)).not.toBe(recentKey(b))
    expect(pushRecent([a], b)).toHaveLength(2)
  })

  it('超过 10 条按时间截断，最新的留下', () => {
    let list: RecentEntry[] = []
    for (let index = 0; index < RECENT_LIMIT + 4; index++) {
      list = pushRecent(list, archiveEntry(`a_${index}`, 1000 + index))
    }
    expect(list).toHaveLength(RECENT_LIMIT)
    expect(list[0].refId).toBe(`a_${RECENT_LIMIT + 3}`)
    expect(list.some((item) => item.refId === 'a_0')).toBe(false)
  })

  it('读盘时超过上限按时间保留最新 10 条', () => {
    const many = Array.from({ length: 13 }, (_, index) => archiveEntry(`a_${index}`, index))
    const loaded = normalizeRecentEntries(many)
    expect(loaded).toHaveLength(RECENT_LIMIT)
    expect(loaded[0].refId).toBe('a_12')
  })

  it('删除与清空', () => {
    const one = archiveEntry('a_1', 1)
    const two = archiveEntry('a_2', 2)
    expect(removeRecent([one, two], one.id)).toEqual([two])
  })
})

describe('只存摘要与引用 id', () => {
  it('档案条目不得带查询参数（不复制档案内容）', () => {
    expect(() => normalizeRecentEntry({ ...archiveEntry('a_1', 1), query: QUERY })).toThrow(
      /不得带查询参数/,
    )
  })

  it('档案条目必须有档案 id，标题不能为空', () => {
    expect(() => normalizeRecentEntry({ ...archiveEntry('a_1', 1), refId: '' })).toThrow(
      /缺少档案 id/,
    )
    expect(() => normalizeRecentEntry({ ...archiveEntry('a_1', 1), title: '  ' })).toThrow(
      /标题不能为空/,
    )
  })

  it('摘要就是「用事 · 坐山 · 窗口」一行', () => {
    expect(querySummary(QUERY)).toBe('入宅安床 · 子山 0° · 2026-12-15 起 90 天')
  })
})

describe('失效判定', () => {
  it('引用的档案不在列表里即失效；未引用档案的查询恒有效', () => {
    expect(isRecentStale(archiveEntry('a_gone', 1), ['a_1', 'a_2'])).toBe(true)
    expect(isRecentStale(archiveEntry('a_1', 1), ['a_1', 'a_2'])).toBe(false)
    expect(isRecentStale(queryEntry(1), [])).toBe(false)
    expect(isRecentStale({ ...queryEntry(1), refId: 'a_gone' }, ['a_1'])).toBe(true)
  })
})

describe('非法条目一律报错', () => {
  it('未知类型、缺字段、非法日期与天数报错', () => {
    expect(() => normalizeRecentEntry({ ...archiveEntry('a_1', 1), kind: 'note' })).toThrow(
      /条目类型非法/,
    )
    expect(() => normalizeRecentEntry({ ...archiveEntry('a_1', 1), at: 'now' })).toThrow(
      RecentError,
    )
    expect(() => normalizeRecentEntry({ ...queryEntry(1), query: undefined })).toThrow(
      /查询参数必须是对象/,
    )
    expect(() =>
      normalizeRecentEntry({ ...queryEntry(1), query: { ...QUERY, startDate: '2026/12/15' } }),
    ).toThrow(/起始日期非法/)
    expect(() =>
      normalizeRecentEntry({ ...queryEntry(1), query: { ...QUERY, daysCount: 0 } }),
    ).toThrow(/扫描天数非法/)
  })

  it('列表：非数组、重复 id、重复条目一律整体报错', () => {
    const one = archiveEntry('a_1', 1)
    expect(() => normalizeRecentEntries('nope')).toThrow(/必须是数组/)
    expect(() => normalizeRecentEntries([one, { ...one }])).toThrow(/条目 id 重复/)
    expect(() =>
      normalizeRecentEntries([one, { ...archiveEntry('a_1', 2) }]),
    ).toThrow(/条目重复/)
  })

  it('pushRecent 入参也过校验：非法条目进不了清单', () => {
    expect(() => pushRecent([], { ...archiveEntry('a_1', 1), kind: 'x' } as never)).toThrow(
      RecentError,
    )
  })
})
