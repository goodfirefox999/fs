// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest'

/**
 * Electron IPC 的结构化克隆守卫（真机验收批次补的回归）。
 *
 * `ipcRenderer.invoke` 对入参做结构化克隆，Vue 的 reactive 代理过不了（DataCloneError）。
 * 浏览器预览走 localStorage（JSON.stringify）看不出来，桥接桩若只是把入参存下来也看不出来，
 * 只有真机才暴露：档案保存第二份、导出、重命名、删除、导入，以及峦头图层保存都会失败。
 *
 * 这里的桥接桩对每个 IPC 入参调用 `structuredClone`，行为与真实 IPC 一致。
 * 用真实的 Vue `ref`（不 mock），保证列表与图层确实是 reactive 代理。
 */

interface IpcBridge {
  /** userData/archives.json 的替身 */
  files: Map<string, unknown>
  /** userData/luantou/<id>.json 的替身 */
  layers: Map<string, unknown>
  bridge: Record<string, unknown>
}

function makeBridge(importData?: unknown): IpcBridge {
  const files = new Map<string, unknown>()
  const layers = new Map<string, unknown>()
  const clone = (value: unknown) => JSON.parse(JSON.stringify(value)) as unknown
  return {
    files,
    layers,
    bridge: {
      platform: 'darwin',
      loadArchives: vi.fn(async () => ({ archives: [...files.values()].map(clone) })),
      saveArchives: vi.fn(async (list: unknown[]) => {
        structuredClone(list) // 与 ipcRenderer.invoke 相同：代理在这里就炸
        files.clear()
        for (const item of list) files.set((item as { id: string }).id, clone(item))
        return { ok: true, file: 'userData/archives.json' }
      }),
      exportArchives: vi.fn(async (payload: { data: unknown }) => {
        structuredClone(payload.data)
        return { ok: true, file: '/tmp/out.json' }
      }),
      importArchives: vi.fn(async () => (importData === undefined ? { ok: false } : { ok: true, data: clone(importData), file: '/tmp/in.json' })),
      exportReport: vi.fn(async (payload: { html: string }) => {
        structuredClone(payload)
        return { ok: true, file: '/tmp/out.html' }
      }),
      loadLuanTou: vi.fn(async (id: string) => layers.get(id) ?? null),
      saveLuanTou: vi.fn(async (id: string, layer: unknown) => {
        structuredClone(layer)
        layers.set(id, clone(layer))
        return { ok: true }
      }),
      removeLuanTou: vi.fn(async (id: string) => {
        layers.delete(id)
        return { ok: true }
      }),
      listLuanTouIds: vi.fn(async () => [...layers.keys()]),
    },
  }
}

async function fresh(bridge: IpcBridge) {
  vi.resetModules()
  window.desktop = bridge.bridge as unknown as Window['desktop']
  const archive = (await import('@desktop/archive/store')).useArchiveStore()
  const luantou = (await import('@desktop/luantou/store')).useLuanTouStore()
  const { createState } = await import('@desktop/workbench')
  return { archive, luantou, createState }
}

beforeEach(() => {
  localStorage.clear()
})

describe('档案 store：传给 IPC 的必须是普通对象', () => {
  it('连续保存两份档案都成功（第二份的列表里带着第一份）', async () => {
    const ipc = makeBridge()
    const { archive, createState } = await fresh(ipc)
    await archive.load()

    const first = await archive.save(createState(), '档案一')
    expect(first, archive.errorMessage.value).not.toBeNull()
    archive.startNew()
    const secondState = createState()
    secondState.sittingDeg = 10
    const second = await archive.save(secondState, '档案二')
    expect(second, archive.errorMessage.value).not.toBeNull()
    expect(archive.errorMessage.value).toBe('')
    expect(archive.archives.value.map((item) => item.title)).toEqual(['档案二', '档案一'])
    expect([...ipc.files.keys()].sort()).toEqual([first!.id, second!.id].sort())
  })

  it('重命名一份、另一份仍在列表里时成功', async () => {
    const ipc = makeBridge()
    const { archive, createState } = await fresh(ipc)
    await archive.load()
    await archive.save(createState(), '档案一')
    archive.startNew()
    await archive.save(createState(), '档案二')

    await archive.rename(archive.archives.value[1].id, '改名后的档案一')
    expect(archive.errorMessage.value).toBe('')
    expect(archive.archives.value.map((item) => item.title)).toContain('改名后的档案一')
    expect((ipc.files.get(archive.archives.value[1].id) as { title: string }).title).toBe('改名后的档案一')
  })

  it('删除一份、另一份仍在列表里时成功，落盘只剩另一份', async () => {
    const ipc = makeBridge()
    const { archive, createState } = await fresh(ipc)
    await archive.load()
    const first = await archive.save(createState(), '档案一')
    archive.startNew()
    const second = await archive.save(createState(), '档案二')

    await archive.remove(first!.id)
    expect(archive.errorMessage.value).toBe('')
    expect(archive.archives.value.map((item) => item.id)).toEqual([second!.id])
    expect([...ipc.files.keys()]).toEqual([second!.id])
  })

  it('导出不抛 DataCloneError', async () => {
    const ipc = makeBridge()
    const { archive, createState } = await fresh(ipc)
    await archive.load()
    const first = await archive.save(createState(), '档案一')

    const file = await archive.exportOne(first!.id)
    expect(archive.errorMessage.value).toBe('')
    expect(file).toBe('/tmp/out.json')
  })

  it('已有档案时导入成功，导入的排在前面且换新 id', async () => {
    const ipc = makeBridge()
    const { archive, createState } = await fresh(ipc)
    await archive.load()
    const first = await archive.save(createState(), '档案一')

    const existing = ipc.files.get(first!.id)
    const imported = makeBridge(existing)
    imported.files.set(first!.id, existing) // 新会话里已有这份档案
    const { archive: second } = await fresh(imported)
    await second.load()
    const result = await second.importOne()
    expect(result, second.errorMessage.value).not.toBeNull()
    expect(second.errorMessage.value).toBe('')
    expect(second.archives.value).toHaveLength(2)
    expect(result!.id).not.toBe(first!.id)
  })
})

describe('峦头图层 store：传给 IPC 的必须是普通对象', () => {
  it('保存标注层不抛 DataCloneError', async () => {
    const ipc = makeBridge()
    const { archive, luantou, createState } = await fresh(ipc)
    await archive.load()
    const saved = await archive.save(createState(), '档案一')
    await luantou.switchTo(saved!.id)
    luantou.mutate((draft) => {
      draft.points.push({ id: 'p1', kind: 'door', x: 10, y: 20, facingDeg: 180 })
      draft.outline = { points: [{ x: 0, y: 0 }, { x: 30, y: 0 }, { x: 30, y: 30 }], closed: true }
    })

    expect(await luantou.save(), luantou.errorMessage.value).toBe(true)
    expect(luantou.errorMessage.value).toBe('')
    expect(luantou.dirty.value).toBe(false)
    const stored = ipc.layers.get(saved!.id) as { points: unknown[]; outline: { closed: boolean } }
    expect(stored.points).toHaveLength(1)
    expect(stored.outline.closed).toBe(true)
  })
})
