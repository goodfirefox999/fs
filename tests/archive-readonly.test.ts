// @vitest-environment jsdom
/**
 * 档案迁移失败/畸形数据的只读保护（数据安全 P0）。
 *
 * 纪律：读得出来但迁不动（更高版本、非法口径、字段畸形）或根本解析不了时，
 * 任何后续保存/自动保存/删除/重命名/导入都不得覆盖原文件：
 * 转只读 + 明示 + 原文件一字不改。两端各钉一组回归。
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'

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

const ARCHIVE_KEY = 'jl_archives_v1'

function miniArchiveInput() {
  return {
    mode: 'YANG' as const,
    title: '测试档案',
    eventYear: 2026,
    reading: {
      facingDeg: 180,
      mountDeg: 0,
      northType: 'TRUE' as const,
      declination: 0,
      stability: 0,
      inputMethod: 'MANUAL_DEG' as const,
      uncertainty: 1,
    },
    yang: { propertyType: 'RESIDENTIAL' as const, members: [] },
  }
}

function desktopRaw(overrides: Record<string, unknown> = {}) {
  const state = {
    category: 'YANG_RUZHAI',
    mountShan: '午',
    sittingDeg: 180,
    startDate: '2026-12-01',
    daysCount: 30,
    hourBranch: '',
    incomingDragon: '',
    subjects: [],
    deceased: [],
    sanShaMode: 'year',
    chongSangMode: 'reject',
    jinShenMode: 'reject',
    folkMode: 'reject',
    includesConstruction: false,
    onlyHuangDao: false,
    avoidXiuXiong: false,
    yaoOrder: 'ASC',
    longitudeDeg: null,
    hourClock: '',
    lateZiMode: 'SAME_DAY',
    trueSolarMode: 'OFF',
  }
  return {
    id: 'w_good',
    schemaVersion: 3,
    title: '好档案',
    createdAt: 1,
    updatedAt: 2,
    inputHash: 'x',
    rulePackVersion: '2.0.0',
    state,
    ...overrides,
  }
}

async function freshMiniStore() {
  setActivePinia(createPinia())
  vi.resetModules()
  const { useArchiveStore } = await import('@/stores/archive')
  return useArchiveStore()
}

async function freshDesktopStore(bridge: Record<string, unknown> | null) {
  vi.resetModules()
  if (bridge) {
    window.desktop = bridge as unknown as Window['desktop']
  } else {
    delete (window as unknown as { desktop?: unknown }).desktop
  }
  const { useArchiveStore } = await import('@desktop/archive/store')
  const { createState } = await import('@desktop/workbench')
  return { store: useArchiveStore(), createState }
}

beforeEach(() => {
  memory.clear()
  localStorage.clear()
})

describe('小程序档案：迁移失败/截断数据转只读', () => {
  it('合法 + 未来版本：可读的照常列出，但整体只读且原存储一字不改', async () => {
    const seed = await freshMiniStore()
    const good = seed.create(miniArchiveInput())
    seed.update(good.id, { title: '好档案' })
    const stored = memory.get(ARCHIVE_KEY) as Array<Record<string, unknown>>
    stored.push({ ...stored[0], id: 'a_future', schemaVersion: 99 })
    memory.set(ARCHIVE_KEY, JSON.parse(JSON.stringify(stored)))
    const original = JSON.stringify(memory.get(ARCHIVE_KEY))

    const store = await freshMiniStore()
    expect(store.archives).toHaveLength(1)
    expect(store.migrationFailures).toHaveLength(1)
    expect(store.migrationFailures[0].error).toContain('更高版本')
    expect(store.readOnly).toBe(true)

    expect(() => store.create(miniArchiveInput())).toThrow(/只读/)
    expect(() => store.update(good.id, { title: '改名' })).toThrow(/只读/)
    expect(() => store.remove(good.id)).toThrow(/只读/)
    expect(() => store.clear()).toThrow(/只读/)
    store.hydrate()
    expect(store.persist()).toBe(false)
    expect(JSON.stringify(memory.get(ARCHIVE_KEY)), '原存储必须一字不改').toBe(original)
    expect(store.archives).toHaveLength(1)
    expect(store.archives[0].title).toBe('好档案')
  })

  it('非法口径值（v4 当前版本）同样转只读并拒绝写入', async () => {
    const seed = await freshMiniStore()
    const good = seed.create(miniArchiveInput())
    const stored = memory.get(ARCHIVE_KEY) as Array<Record<string, unknown>>
    stored[0].trueSolarMode = 'YES'
    memory.set(ARCHIVE_KEY, JSON.parse(JSON.stringify(stored)))
    const original = JSON.stringify(memory.get(ARCHIVE_KEY))

    const store = await freshMiniStore()
    expect(store.archives).toHaveLength(0)
    expect(store.migrationFailures).toHaveLength(1)
    expect(store.migrationFailures[0].error).toContain('真太阳时口径非法')
    expect(store.readOnly).toBe(true)
    expect(() => store.create(miniArchiveInput())).toThrow(/只读/)
    expect(() => store.update(good.id, { title: '改名' })).toThrow(/只读/)
    expect(() => store.clear()).toThrow(/只读/)
    expect(memory.get(ARCHIVE_KEY)).toEqual(JSON.parse(original))
  })

  it('截断 JSON（存储值是坏字符串）：不静默当空列表，转只读且不覆盖', async () => {
    memory.set(ARCHIVE_KEY, '{"broken')
    const store = await freshMiniStore()
    expect(store.archives).toHaveLength(0)
    expect(store.migrationFailures).toHaveLength(1)
    expect(store.migrationFailures[0].index).toBe(-1)
    expect(store.migrationFailures[0].error).toContain('不是数组')
    expect(store.readOnly).toBe(true)
    expect(() => store.create(miniArchiveInput())).toThrow(/只读/)
    expect(() => store.clear()).toThrow(/只读/)
    expect(store.persist()).toBe(false)
    expect(memory.get(ARCHIVE_KEY)).toBe('{"broken')
  })

  it('正常存储仍可读写（不误伤）', async () => {
    const store = await freshMiniStore()
    expect(store.readOnly).toBe(false)
    const created = store.create(miniArchiveInput())
    expect(store.getById(created.id)?.id).toBe(created.id)
    expect(memory.get(ARCHIVE_KEY)).toHaveLength(1)
  })
})

describe('桌面档案：迁移失败/解析失败转只读', () => {
  it('合法 + 未来版本：迁移失败转只读，保存/自动保存/删除/重命名/导入全部被拒', async () => {
    const raw = [desktopRaw(), desktopRaw({ id: 'w_future', schemaVersion: 99 })]
    const saveArchives = vi.fn(async () => ({ ok: true, file: '/tmp/archives.json' }))
    const bridge = {
      platform: 'darwin',
      loadArchives: vi.fn(async () => ({ archives: raw })),
      saveArchives,
      importArchives: vi.fn(async () => ({ ok: true, data: desktopRaw({ id: 'w_imp' }) })),
    }
    const { store, createState } = await freshDesktopStore(bridge)
    await store.load()

    expect(store.archives.value).toHaveLength(1)
    expect(store.failures.value).toHaveLength(1)
    expect(store.failures.value[0].error).toContain('更高版本')
    expect(store.readOnly.value).toBe(true)
    expect(store.warning.value).toContain('原文件已保留')
    expect(store.warning.value).toContain('禁止写入')

    const state = createState()
    expect(await store.save(state, '新档案')).toBeNull()
    expect(store.errorMessage.value).toContain('只读')
    expect(await store.autosave(state)).toBe(false)
    await store.remove(store.archives.value[0].id)
    expect(store.errorMessage.value).toContain('只读')
    await store.rename(store.archives.value[0].id, '改名')
    expect(store.errorMessage.value).toContain('只读')
    expect(await store.importOne()).toBeNull()
    expect(saveArchives).not.toHaveBeenCalled()
    expect(raw).toHaveLength(2)
    expect(store.archives.value).toHaveLength(1)
  })

  it('非法口径值（迁移校验失败）同样转只读，原文件不被改写', async () => {
    const bad = desktopRaw({ id: 'w_bad' })
    ;(bad.state as Record<string, unknown>).lateZiMode = 'WHATEVER'
    const raw = [desktopRaw(), bad]
    const saveArchives = vi.fn(async () => ({ ok: true }))
    const { store, createState } = await freshDesktopStore({
      platform: 'darwin',
      loadArchives: vi.fn(async () => ({ archives: raw })),
      saveArchives,
    })
    await store.load()
    expect(store.failures.value).toHaveLength(1)
    expect(store.failures.value[0].error).toContain('晚子时口径非法')
    expect(store.readOnly.value).toBe(true)
    expect(await store.save(createState(), '新档案')).toBeNull()
    expect(saveArchives).not.toHaveBeenCalled()
  })

  it('截断 JSON（主进程已备份留档）：转只读明示且不写入', async () => {
    const saveArchives = vi.fn(async () => ({ ok: true }))
    const { store, createState } = await freshDesktopStore({
      platform: 'darwin',
      loadArchives: vi.fn(async () => ({
        archives: [],
        readOnly: true,
        warning: '档案文件无法解析，原文件已保留且本次会话禁止写入档案。',
      })),
      saveArchives,
    })
    await store.load()
    expect(store.readOnly.value).toBe(true)
    expect(store.warning.value).toContain('禁止写入')
    expect(await store.save(createState(), '新档案')).toBeNull()
    expect(saveArchives).not.toHaveBeenCalled()
  })

  it('浏览器预览解析失败：不静默当空列表，转只读且不动 localStorage', async () => {
    localStorage.setItem('jl_workbench_archives_v1', '{broken')
    const { store, createState } = await freshDesktopStore(null)
    await store.load()
    expect(store.readOnly.value).toBe(true)
    expect(store.warning.value).toContain('原数据已保留')
    expect(await store.save(createState(), '新档案')).toBeNull()
    expect(localStorage.getItem('jl_workbench_archives_v1')).toBe('{broken')
  })

  it('正常文件不受影响：可保存并落盘', async () => {
    const saveArchives = vi.fn(async () => ({ ok: true }))
    const { store, createState } = await freshDesktopStore({
      platform: 'darwin',
      loadArchives: vi.fn(async () => ({ archives: [desktopRaw()] })),
      saveArchives,
    })
    await store.load()
    expect(store.readOnly.value).toBe(false)
    const before = saveArchives.mock.calls.length
    const state = createState()
    expect(await store.save(state, '新档案'), store.errorMessage.value).not.toBeNull()
    expect(saveArchives).toHaveBeenCalledTimes(before + 1)
  })
})
