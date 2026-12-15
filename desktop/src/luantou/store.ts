/**
 * 峦头标注层的持久化。
 *
 * **为什么独立于工作台档案**（存储与版本方案）：
 * - 工作台档案是「一次择日查询」的快照，进 `inputHash` 判定链，且有 8 MB 上限；
 *   标注层是图纸标注，改动频繁、还带底图 data URL，塞进档案会让每次标注都改写
 *   档案哈希并顶到体积上限。
 * - 所以图层按档案 id 单独存一份：Electron 下是 `userData/luantou/<id>.json`，
 *   浏览器预览退回 localStorage（键 `jl_luantou_v1:<id>`）。**只存本机、不上传**。
 * - 图层自带 `schemaVersion` 与版本闸门（读到更高版本直接拒绝），不随档案版本升位。
 * - 导出档案 JSON 不含图层；导入到别的机器后需重新标注。
 * - 孤儿清理：启动时删除 `archiveId` 不在档案列表里的图层；删档案时连带删图层。
 *
 * 写盘只有一个串行队列（与档案 store 同一条纪律）：保存 / 删除 / 清理并发时，
 * 后写者必须看到先写者的结果。
 */

import { ref } from 'vue'
import { LuanTouError, cloneLayer, createEmptyLayer, normalizeLayer } from '@core/luantou/model'
import type { LuanTouLayer } from '@core/luantou/types'

const BROWSER_KEY_PREFIX = 'jl_luantou_v1:'

const layer = ref<LuanTouLayer | null>(null)
/** 当前图层归属的档案 id；空串表示未关联档案 */
const loadedFor = ref('')
const dirty = ref(false)
const saving = ref(false)
const lastSavedAt = ref(0)
const errorMessage = ref('')
/** 标注层读不出来（损坏或版本更高）：本次会话不写入该图层，避免覆盖原文件 */
const readOnly = ref(false)
/** 撤销一步：上一次改动前的快照；没有可撤销的改动时为 null */
const undoSnapshot = ref<LuanTouLayer | null>(null)

let writeQueue: Promise<unknown> = Promise.resolve()

function bridge() {
  return typeof window !== 'undefined' ? window.desktop : undefined
}

function browserKey(archiveId: string): string {
  return `${BROWSER_KEY_PREFIX}${archiveId}`
}

function serialize<T>(task: () => Promise<T>): Promise<T> {
  const run = writeQueue.then(task, task)
  writeQueue = run.then(
    () => undefined,
    () => undefined,
  )
  return run
}

function describe(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

/** 读入某份档案的标注层；没有存过就建一个空图层。 */
async function load(archiveId: string): Promise<void> {
  errorMessage.value = ''
  readOnly.value = false
  undoSnapshot.value = null
  dirty.value = false
  if (!archiveId) {
    layer.value = null
    loadedFor.value = ''
    return
  }
  let raw: unknown = null
  try {
    const desktop = bridge()
    if (desktop?.loadLuanTou) {
      raw = await desktop.loadLuanTou(archiveId)
    } else {
      raw = JSON.parse(localStorage.getItem(browserKey(archiveId)) ?? 'null')
    }
  } catch (error) {
    // 读不出来就不写：原文件留着，界面明示，转只读
    layer.value = createEmptyLayer(archiveId)
    loadedFor.value = archiveId
    readOnly.value = true
    errorMessage.value = `标注层无法读取（${describe(error)}），未覆盖原文件；本次会话不写入该图层。`
    return
  }
  if (raw === null || raw === undefined) {
    layer.value = createEmptyLayer(archiveId)
    loadedFor.value = archiveId
    return
  }
  try {
    layer.value = normalizeLayer(raw, archiveId)
  } catch (error) {
    layer.value = createEmptyLayer(archiveId)
    loadedFor.value = archiveId
    readOnly.value = true
    const detail = error instanceof LuanTouError ? error.message : describe(error)
    errorMessage.value = `标注层无法读取（${detail}），未覆盖原文件；本次会话不写入该图层。`
    return
  }
  loadedFor.value = archiveId
}

/**
 * 切换档案：先落盘当前图层的未保存改动，再读新档案的图层。
 *
 * 静默丢改动比多存一次更糟；只读图层本来就不写，直接跳过。
 */
async function switchTo(archiveId: string): Promise<void> {
  if (dirty.value && layer.value && !readOnly.value) {
    await save()
  }
  if (archiveId === loadedFor.value) return
  await load(archiveId)
}

/** 改动图层：先存一份撤销快照，再改。只保留一步撤销。 */
function mutate(change: (draft: LuanTouLayer) => void): boolean {
  if (!layer.value || readOnly.value) return false
  undoSnapshot.value = cloneLayer(layer.value)
  change(layer.value)
  layer.value.updatedAt = Date.now()
  dirty.value = true
  return true
}

function canUndo(): boolean {
  return undoSnapshot.value !== null
}

function undo(): boolean {
  if (!undoSnapshot.value || !layer.value) return false
  const restored = undoSnapshot.value
  restored.archiveId = layer.value.archiveId
  layer.value = restored
  undoSnapshot.value = null
  dirty.value = true
  return true
}

/**
 * 拖动：一次拖动只占一步撤销。
 *
 * 拖动中每帧都改图层，若每帧存快照，撤销栈会被几十个中间态塞满；
 * 所以拖动开始时存一份，结束时才把它放进撤销位。
 */
let dragSnapshot: LuanTouLayer | null = null

function beginDrag(): boolean {
  if (!layer.value || readOnly.value) return false
  dragSnapshot = cloneLayer(layer.value)
  return true
}

function dragChange(change: (draft: LuanTouLayer) => void): void {
  if (!layer.value || !dragSnapshot) return
  change(layer.value)
  layer.value.updatedAt = Date.now()
  dirty.value = true
}

function endDrag(changed: boolean): void {
  if (dragSnapshot && changed) undoSnapshot.value = dragSnapshot
  dragSnapshot = null
}

async function save(): Promise<boolean> {
  const current = layer.value
  if (!current || readOnly.value) return false
  saving.value = true
  errorMessage.value = ''
  try {
    await serialize(async () => {
      const desktop = bridge()
      if (desktop?.saveLuanTou) {
        // 图层是 Vue reactive 代理，过不了 IPC 的结构化克隆（真机会抛 DataCloneError）
        await desktop.saveLuanTou(current.archiveId, cloneLayer(current))
      } else {
        localStorage.setItem(browserKey(current.archiveId), JSON.stringify(current))
      }
    })
    dirty.value = false
    lastSavedAt.value = Date.now()
    return true
  } catch (error) {
    errorMessage.value = `保存标注层失败：${describe(error)}`
    return false
  } finally {
    saving.value = false
  }
}

async function remove(archiveId: string): Promise<void> {
  try {
    await serialize(async () => {
      const desktop = bridge()
      if (desktop?.removeLuanTou) {
        await desktop.removeLuanTou(archiveId)
      } else {
        localStorage.removeItem(browserKey(archiveId))
      }
    })
  } catch (error) {
    errorMessage.value = `删除标注层失败：${describe(error)}`
  }
  if (loadedFor.value === archiveId) {
    layer.value = null
    loadedFor.value = ''
    dirty.value = false
    undoSnapshot.value = null
    readOnly.value = false
  }
}

/**
 * 孤儿清理：删除归属档案已不存在的图层，返回删除条数。
 *
 * 档案文件读不出来（只读保护）时不清——那时档案列表是空的，清了就把标注层全删了。
 */
async function prune(archiveIds: string[], safe = true): Promise<number> {
  if (!safe) return 0
  let ids: string[] = []
  try {
    const desktop = bridge()
    if (desktop?.listLuanTouIds) {
      ids = await desktop.listLuanTouIds()
    } else {
      for (let index = 0; index < localStorage.length; index++) {
        const key = localStorage.key(index)
        if (key?.startsWith(BROWSER_KEY_PREFIX)) ids.push(key.slice(BROWSER_KEY_PREFIX.length))
      }
    }
  } catch (error) {
    errorMessage.value = `列出标注层失败：${describe(error)}`
    return 0
  }
  let removed = 0
  for (const id of ids) {
    if (archiveIds.includes(id)) continue
    await remove(id)
    removed += 1
  }
  return removed
}

export function useLuanTouStore() {
  return {
    layer,
    loadedFor,
    dirty,
    saving,
    lastSavedAt,
    errorMessage,
    readOnly,
    load,
    switchTo,
    mutate,
    canUndo,
    undo,
    beginDrag,
    dragChange,
    endDrag,
    save,
    remove,
    prune,
  }
}
