/**
 * 小程序流派预设（B3）本机存储回归锁。
 *
 * 存储走内存版 `uni` 桩；「重开」用新的 pinia 实例模拟（state 初值每次都从存储读）。
 */
import { beforeEach, describe, expect, it } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import { BUILTIN_PRESETS, type PresetValues } from '@/core/zeri/presets'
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
  const { usePresetStore } = await import('@/stores/presets')
  return usePresetStore()
}

const VALUES: PresetValues = {
  lateZiMode: 'NEXT_DAY',
  trueSolarMode: 'HOUR_ONLY',
  sanShaMode: 'all',
  jinShenMode: 'warn',
  folkMode: 'reject',
  chongSangMode: 'reject',
  onlyHuangDao: true,
  avoidXiuXiong: false,
}

beforeEach(() => {
  memory.clear()
})

describe('小程序预设：保存 / 删除 / 重开恢复', () => {
  it('初始只有三套内置预设，不落盘', async () => {
    const store = await freshStore()
    expect(store.all).toHaveLength(3)
    expect(store.all.every((item) => item.builtIn)).toBe(true)
    expect(store.readOnly).toBe(false)
    expect(memory.has(STORAGE_KEYS.presets)).toBe(false)
  })

  it('保存后落本机；重开后恢复；套用取值逐项一致', async () => {
    const store = await freshStore()
    const result = store.add('  我的口径  ', VALUES)
    expect(result.ok).toBe(true)
    expect(result.message).toContain('我的口径')
    expect(memory.get(STORAGE_KEYS.presets)).toHaveLength(1)

    const reopened = await freshStore()
    expect(reopened.all).toHaveLength(4)
    const saved = reopened.all[3]
    expect(saved.name).toBe('我的口径')
    expect(saved.builtIn).toBe(false)
    expect(saved.values).toEqual(VALUES)
  })

  it('删除后落盘同步；重开不再出现', async () => {
    const store = await freshStore()
    const created = store.add('待删', VALUES)
    expect(created.ok).toBe(true)
    const id = store.custom[0].id
    const removed = store.remove(id)
    expect(removed.ok).toBe(true)
    expect(memory.get(STORAGE_KEYS.presets)).toHaveLength(0)

    const reopened = await freshStore()
    expect(reopened.all).toHaveLength(3)
  })

  it('重名、空名、删不存在的 id 一律拒绝并明示', async () => {
    const store = await freshStore()
    expect(store.add('   ', VALUES).message).toContain('不能为空')
    expect(store.add('甲', VALUES).ok).toBe(true)
    expect(store.add('甲', VALUES).message).toContain('已存在同名预设')
    expect(store.remove('p_not_exist').ok).toBe(false)
    expect(memory.get(STORAGE_KEYS.presets)).toHaveLength(1)
  })

  it('条数超限拒绝', async () => {
    const store = await freshStore()
    for (let index = 0; index < 20; index++) {
      expect(store.add(`预设${index}`, VALUES).ok).toBe(true)
    }
    const overflow = store.add('第二十一条', VALUES)
    expect(overflow.ok).toBe(false)
    expect(overflow.message).toContain('上限')
    expect(memory.get(STORAGE_KEYS.presets)).toHaveLength(20)
  })
})

describe('小程序预设：只读保护', () => {
  it('本机内容非法时转只读并明示，不覆盖原内容', async () => {
    const bad = [{ id: 'p_bad', name: '坏', builtIn: false, values: { lateZiMode: 'WHATEVER' } }]
    memory.set(STORAGE_KEYS.presets, bad)

    const store = await freshStore()
    expect(store.readOnly).toBe(true)
    expect(store.errorMessage).toContain('本次会话不写入预设')
    expect(store.all).toHaveLength(3)
    expect(store.add('甲', VALUES).ok).toBe(false)
    expect(store.add('甲', VALUES).message).toContain('只读')
    // 原内容一字未改
    expect(memory.get(STORAGE_KEYS.presets)).toBe(bad)
  })

  it('内置预设 id 不与本机自定义 id 混用', async () => {
    const store = await freshStore()
    const builtInIds = BUILTIN_PRESETS.map((item) => item.id)
    const created = store.add('甲', VALUES)
    expect(created.ok).toBe(true)
    expect(builtInIds).not.toContain(store.custom[0].id)
  })
})
