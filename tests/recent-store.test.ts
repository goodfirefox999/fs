/**
 * 小程序「最近使用」（B4）本机存储回归锁。
 *
 * 存储走内存版 `uni` 桩；「重开」用新的 pinia 实例模拟（state 初值每次都从存储读）。
 */
import { beforeEach, describe, expect, it } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import type { RecentQueryInput } from '@/core/recent/model'
import { STORAGE_KEYS } from '@/services/storage'

const memory = new Map<string, unknown>()
;(globalThis as Record<string, unknown>).uni = {
  getStorageSync: (key: string) => memory.get(key) ?? '',
  setStorageSync: (key: string, value: unknown) => {
    memory.set(key, value)
  },
  removeStorageSync: (key: string) => {
    memory.delete(key)
  },
  showToast: () => {},
}

async function freshStore() {
  setActivePinia(createPinia())
  const { useRecentStore } = await import('@/stores/recent')
  return useRecentStore()
}

const QUERY: RecentQueryInput = {
  category: 'YANG_RUZHAI',
  mountShan: '子',
  sittingDeg: 0,
  startDate: '2026-12-15',
  daysCount: 90,
}

function stored(): Array<Record<string, unknown>> {
  const raw = memory.get(STORAGE_KEYS.recent)
  return Array.isArray(raw) ? (raw as Array<Record<string, unknown>>) : []
}

beforeEach(() => {
  memory.clear()
})

describe('小程序最近使用：记录 / 恢复 / 清空 / 重开', () => {
  it('记档案与查询都落本机，重开后仍在', async () => {
    const store = await freshStore()
    store.recordArchive('a_1', '甲档案', QUERY)
    store.recordQuery({ ...QUERY, daysCount: 180 }, 'a_1')
    expect(store.entries).toHaveLength(2)
    expect(stored()).toHaveLength(2)

    const reopened = await freshStore()
    expect(reopened.entries).toHaveLength(2)
    expect(reopened.entries[0].kind).toBe('query')
    expect(reopened.entries[0].refId).toBe('a_1')
    expect(reopened.entries[1].title).toBe('甲档案')
  })

  it('只存摘要与引用 id：落盘内容不含档案内容', async () => {
    const store = await freshStore()
    store.recordArchive('a_1', '甲档案', QUERY)
    const text = JSON.stringify(stored())
    for (const key of ['subjects', 'deceased', 'reading', 'inputHash', 'members']) {
      expect(text).not.toContain(key)
    }
    expect(stored()[0]).toMatchObject({ kind: 'archive', refId: 'a_1', title: '甲档案' })
  })

  it('同一档案重复打开只置顶，不新增', async () => {
    const store = await freshStore()
    store.recordArchive('a_1', '甲档案', QUERY)
    store.recordArchive('a_2', '乙档案', QUERY)
    store.recordArchive('a_1', '甲档案', QUERY)
    expect(store.entries).toHaveLength(2)
    expect(store.entries[0].refId).toBe('a_1')
  })

  it('删除一条与清空都落盘', async () => {
    const store = await freshStore()
    store.recordQuery(QUERY, 'a_1')
    store.recordQuery({ ...QUERY, daysCount: 180 }, 'a_1')
    const id = store.entries[0].id
    store.remove(id)
    expect(stored()).toHaveLength(1)
    store.clear()
    expect(stored()).toHaveLength(0)
    expect(store.message).toContain('已清空')
  })

  it('上限 10 条', async () => {
    const store = await freshStore()
    for (let index = 0; index < 12; index++) {
      store.recordQuery({ ...QUERY, daysCount: 30 + index }, 'a_1')
    }
    expect(store.entries).toHaveLength(10)
    expect(stored()).toHaveLength(10)
  })

  it('本机内容非法时转只读并明示，不覆盖原内容', async () => {
    const bad = [{ id: 'r_1', kind: 'archive', refId: '', title: '坏', summary: '', at: 1 }]
    memory.set(STORAGE_KEYS.recent, bad)

    const store = await freshStore()
    expect(store.readOnly).toBe(true)
    expect(store.errorMessage).toContain('本次会话不写入')
    expect(store.entries).toHaveLength(0)
    store.recordQuery(QUERY, 'a_1')
    store.clear()
    expect(memory.get(STORAGE_KEYS.recent)).toBe(bad)
  })
})
