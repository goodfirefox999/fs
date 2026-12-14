// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi, type Mock } from 'vitest'
import type { LuanTouLayer } from '@core/luantou/types'

/**
 * 标注层 store：独立存储、撤销一步、保存重开不丢、孤儿清理。
 *
 * store 是模块级单例，每个用例前重置模块，避免互相串状态。
 */

interface FakeBridge {
  files: Map<string, unknown>
  loadLuanTou: Mock<[string], Promise<unknown>>
  saveLuanTou: Mock<[string, unknown], Promise<{ ok: boolean }>>
  removeLuanTou: Mock<[string], Promise<{ ok: boolean }>>
  listLuanTouIds: Mock<[], Promise<string[]>>
}

function makeBridge(): FakeBridge {
  const files = new Map<string, unknown>()
  return {
    files,
    loadLuanTou: vi.fn(async (id: string): Promise<unknown> => files.get(id) ?? null),
    saveLuanTou: vi.fn(async (id: string, layer: unknown) => {
      files.set(id, JSON.parse(JSON.stringify(layer)))
      return { ok: true }
    }),
    removeLuanTou: vi.fn(async (id: string) => {
      files.delete(id)
      return { ok: true }
    }),
    listLuanTouIds: vi.fn(async () => [...files.keys()]),
  }
}

async function freshStore(bridge?: FakeBridge) {
  vi.resetModules()
  if (bridge) {
    window.desktop = { platform: 'darwin', ...bridge } as unknown as Window['desktop']
  } else {
    delete window.desktop
  }
  const module = await import('@desktop/luantou/store')
  return module.useLuanTouStore()
}

function storedLayer(archiveId: string, overrides: Partial<LuanTouLayer> = {}): LuanTouLayer {
  return {
    schemaVersion: 1,
    archiveId,
    updatedAt: 1,
    image: null,
    calibration: {
      origin: { x: 150, y: 150 },
      axisDeg: null,
      axisPoints: 'sitting',
      northMode: 'manual',
      northDeg: 0,
      sittingDegAtCalibration: null,
      scale: null,
    },
    points: [{ id: 'p1', kind: 'door', x: 10, y: 20, facingDeg: 180 }],
    lines: [],
    outline: { points: [], closed: false },
    thresholds: { missingRatio: 1 / 3, chuanTangAngleDeg: 30, menZaoAngleDeg: 30 },
    ...overrides,
  }
}

beforeEach(() => {
  localStorage.clear()
})

describe('读取与保存', () => {
  it('没存过就建空图层；改动后保存，重新读取不丢', async () => {
    const bridge = makeBridge()
    const store = await freshStore(bridge)
    await store.load('w_1')
    expect(store.loadedFor.value).toBe('w_1')
    expect(store.layer.value?.points).toEqual([])
    expect(store.dirty.value).toBe(false)

    store.mutate((draft) => {
      draft.points.push({ id: 'p1', kind: 'door', x: 10, y: 20, facingDeg: 180 })
    })
    expect(store.dirty.value).toBe(true)
    expect(await store.save()).toBe(true)
    expect(store.dirty.value).toBe(false)
    expect(bridge.saveLuanTou).toHaveBeenCalledTimes(1)
    expect(bridge.saveLuanTou.mock.calls[0][0]).toBe('w_1')

    // 「重开」：新会话读回同一份
    const reopened = await freshStore(bridge)
    await reopened.load('w_1')
    expect(reopened.layer.value?.points).toEqual([{ id: 'p1', kind: 'door', x: 10, y: 20, facingDeg: 180 }])
  })

  it('保存的是当前图层的深拷贝内容，之后改图层不影响已落盘数据', async () => {
    const bridge = makeBridge()
    const store = await freshStore(bridge)
    await store.load('w_1')
    store.mutate((draft) => {
      draft.points.push({ id: 'p1', kind: 'bed', x: 1, y: 2, facingDeg: null })
    })
    await store.save()
    store.mutate((draft) => {
      draft.points[0].x = 999
    })
    expect((bridge.files.get('w_1') as LuanTouLayer).points[0].x).toBe(1)
  })

  it('未关联档案时不保存', async () => {
    const bridge = makeBridge()
    const store = await freshStore(bridge)
    await store.load('')
    expect(store.layer.value).toBeNull()
    expect(await store.save()).toBe(false)
    expect(bridge.saveLuanTou).not.toHaveBeenCalled()
  })
})

describe('撤销一步', () => {
  it('只保留一步：撤销一次后再撤销返回 false', async () => {
    const store = await freshStore(makeBridge())
    await store.load('w_1')
    expect(store.canUndo()).toBe(false)

    store.mutate((draft) => {
      draft.points.push({ id: 'p1', kind: 'door', x: 1, y: 1, facingDeg: null })
    })
    store.mutate((draft) => {
      draft.points.push({ id: 'p2', kind: 'bed', x: 2, y: 2, facingDeg: null })
    })
    expect(store.canUndo()).toBe(true)
    expect(store.undo()).toBe(true)
    expect(store.layer.value?.points.map((p) => p.id)).toEqual(['p1'])
    expect(store.canUndo()).toBe(false)
    expect(store.undo()).toBe(false)
  })

  it('撤销后仍算未保存', async () => {
    const store = await freshStore(makeBridge())
    await store.load('w_1')
    store.mutate((draft) => {
      draft.calibration.origin = { x: 5, y: 5 }
    })
    await store.save()
    store.mutate((draft) => {
      draft.calibration.origin = { x: 6, y: 6 }
    })
    store.undo()
    expect(store.layer.value?.calibration.origin).toEqual({ x: 5, y: 5 })
    expect(store.dirty.value).toBe(true)
  })

  it('一次拖动只占一步撤销', async () => {
    const store = await freshStore(makeBridge())
    await store.load('w_1')
    store.mutate((draft) => {
      draft.points.push({ id: 'p1', kind: 'door', x: 0, y: 0, facingDeg: null })
    })
    // 起点那一步已占满撤销位；拖动结束后撤销位换成「拖动前」
    expect(store.beginDrag()).toBe(true)
    for (const x of [10, 20, 30]) {
      store.dragChange((draft) => {
        draft.points[0].x = x
      })
    }
    store.endDrag(true)
    expect(store.layer.value?.points[0].x).toBe(30)
    expect(store.undo()).toBe(true)
    expect(store.layer.value?.points[0].x).toBe(0)
    expect(store.canUndo()).toBe(false)
  })

  it('没拖动的拖动不占撤销位；只读图层不能改也不能拖', async () => {
    const bridge = makeBridge()
    bridge.files.set('w_1', { schemaVersion: 99 })
    const store = await freshStore(bridge)
    await store.load('w_1')
    expect(store.readOnly.value).toBe(true)
    expect(store.mutate(() => undefined)).toBe(false)
    expect(store.beginDrag()).toBe(false)
    store.dragChange((draft) => {
      draft.points = []
    })
    expect(store.canUndo()).toBe(false)

    const writable = await freshStore(makeBridge())
    await writable.load('w_1')
    writable.beginDrag()
    writable.endDrag(false)
    expect(writable.canUndo()).toBe(false)
  })
})

describe('读不出来时只读保护', () => {
  it('版本高于本程序：转只读，不覆盖原文件', async () => {
    const bridge = makeBridge()
    bridge.files.set('w_1', { schemaVersion: 99, points: [] })
    const store = await freshStore(bridge)
    await store.load('w_1')
    expect(store.readOnly.value).toBe(true)
    expect(store.errorMessage.value).toContain('未覆盖原文件')
    expect(store.layer.value?.points).toEqual([])
    expect(await store.save()).toBe(false)
    expect(bridge.saveLuanTou).not.toHaveBeenCalled()
    expect(bridge.files.get('w_1')).toEqual({ schemaVersion: 99, points: [] })
  })

  it('主进程读取抛错（文件损坏）：同样转只读', async () => {
    const bridge = makeBridge()
    bridge.loadLuanTou.mockRejectedValueOnce(new Error('标注层无法解析：Unexpected token'))
    const store = await freshStore(bridge)
    await store.load('w_1')
    expect(store.readOnly.value).toBe(true)
    expect(store.errorMessage.value).toContain('标注层无法解析')
    expect(await store.save()).toBe(false)
  })

  it('字段畸形：转只读并说明原因', async () => {
    const bridge = makeBridge()
    bridge.files.set('w_1', { schemaVersion: 1, points: [{ id: 'p', kind: 'kitchen', x: 1, y: 1 }] })
    const store = await freshStore(bridge)
    await store.load('w_1')
    expect(store.readOnly.value).toBe(true)
    expect(store.errorMessage.value).toContain('点位类型非法')
  })
})

describe('换档案与删除', () => {
  it('切换档案前先落盘未保存改动，再读新档案的图层', async () => {
    const bridge = makeBridge()
    bridge.files.set('w_2', storedLayer('w_2'))
    const store = await freshStore(bridge)
    await store.load('w_1')
    store.mutate((draft) => {
      draft.points.push({ id: 'a', kind: 'desk', x: 3, y: 4, facingDeg: null })
    })
    await store.switchTo('w_2')
    expect(bridge.saveLuanTou.mock.calls[0][0]).toBe('w_1')
    expect(store.loadedFor.value).toBe('w_2')
    expect(store.layer.value?.points.map((p) => p.id)).toEqual(['p1'])
    expect(store.dirty.value).toBe(false)
  })

  it('切到同一档案只落盘不重读；切到未关联时不留图层', async () => {
    const bridge = makeBridge()
    const store = await freshStore(bridge)
    await store.load('w_1')
    store.mutate((draft) => {
      draft.points.push({ id: 'a', kind: 'desk', x: 3, y: 4, facingDeg: null })
    })
    await store.switchTo('w_1')
    expect(store.layer.value?.points).toHaveLength(1)
    expect(store.dirty.value).toBe(false)
    expect(bridge.saveLuanTou).toHaveBeenCalledTimes(1)
    expect(bridge.loadLuanTou).toHaveBeenCalledTimes(1)

    await store.switchTo('')
    expect(store.layer.value).toBeNull()
    expect(store.loadedFor.value).toBe('')
  })

  it('删除档案时连带删图层，当前图层随之清空', async () => {
    const bridge = makeBridge()
    bridge.files.set('w_1', storedLayer('w_1'))
    const store = await freshStore(bridge)
    await store.load('w_1')
    await store.remove('w_1')
    expect(bridge.removeLuanTou).toHaveBeenCalledWith('w_1')
    expect(bridge.files.has('w_1')).toBe(false)
    expect(store.layer.value).toBeNull()
    expect(store.loadedFor.value).toBe('')
  })
})

describe('孤儿清理', () => {
  it('删除归属档案已不存在的图层，返回删除条数', async () => {
    const bridge = makeBridge()
    bridge.files.set('w_1', storedLayer('w_1'))
    bridge.files.set('w_gone', storedLayer('w_gone'))
    const store = await freshStore(bridge)
    expect(await store.prune(['w_1'])).toBe(1)
    expect(bridge.files.has('w_1')).toBe(true)
    expect(bridge.files.has('w_gone')).toBe(false)
  })

  it('档案列表不可信时不清（否则会把仍有归属的标注删掉）', async () => {
    const bridge = makeBridge()
    bridge.files.set('w_1', storedLayer('w_1'))
    const store = await freshStore(bridge)
    expect(await store.prune([], false)).toBe(0)
    expect(bridge.files.has('w_1')).toBe(true)
    expect(bridge.removeLuanTou).not.toHaveBeenCalled()
  })

  it('列出失败时不动任何文件', async () => {
    const bridge = makeBridge()
    bridge.files.set('w_1', storedLayer('w_1'))
    bridge.listLuanTouIds.mockRejectedValueOnce(new Error('目录不可读'))
    const store = await freshStore(bridge)
    expect(await store.prune([])).toBe(0)
    expect(bridge.files.has('w_1')).toBe(true)
    expect(store.errorMessage.value).toContain('列出标注层失败')
  })
})

describe('浏览器预览退回 localStorage', () => {
  it('没有桌面桥时读写 localStorage，键带档案 id', async () => {
    const store = await freshStore()
    await store.load('w_1')
    store.mutate((draft) => {
      draft.calibration.origin = { x: 7, y: 8 }
    })
    expect(await store.save()).toBe(true)
    const raw = localStorage.getItem('jl_luantou_v1:w_1')
    expect(raw).toBeTruthy()
    expect(JSON.parse(raw as string).calibration.origin).toEqual({ x: 7, y: 8 })

    const reopened = await freshStore()
    await reopened.load('w_1')
    expect(reopened.layer.value?.calibration.origin).toEqual({ x: 7, y: 8 })

    await reopened.remove('w_1')
    expect(localStorage.getItem('jl_luantou_v1:w_1')).toBeNull()
  })

  it('localStorage 里的坏数据转只读，不覆盖', async () => {
    localStorage.setItem('jl_luantou_v1:w_1', '{not json')
    const store = await freshStore()
    await store.load('w_1')
    expect(store.readOnly.value).toBe(true)
    expect(await store.save()).toBe(false)
    expect(localStorage.getItem('jl_luantou_v1:w_1')).toBe('{not json')
  })

  it('孤儿清理按 localStorage 键列出', async () => {
    localStorage.setItem('jl_luantou_v1:w_1', JSON.stringify(storedLayer('w_1')))
    localStorage.setItem('jl_luantou_v1:w_gone', JSON.stringify(storedLayer('w_gone')))
    localStorage.setItem('jl_workbench_archives_v1', '[]')
    const store = await freshStore()
    expect(await store.prune(['w_1'])).toBe(1)
    expect(localStorage.getItem('jl_luantou_v1:w_1')).toBeTruthy()
    expect(localStorage.getItem('jl_luantou_v1:w_gone')).toBeNull()
    expect(localStorage.getItem('jl_workbench_archives_v1')).toBe('[]')
  })
})
