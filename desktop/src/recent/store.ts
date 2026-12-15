/**
 * 最近使用（B4）的本机持久化（桌面）。
 *
 * - 落盘在 `userData/recent.json`，只存摘要与引用 id，不复制档案内容、不进档案与 `inputHash`。
 * - 写盘走一条串行队列；读不出来或有一条非法就转只读并明示，不覆盖原文件。
 * - 档案被删后条目不自动消失：界面按现存档案列表标「已失效」，恢复时明示。
 */

import { ref } from 'vue'
import {
  RecentError,
  isRecentStale,
  newRecentId,
  normalizeRecentEntries,
  pushRecent,
  querySummary,
  removeRecent,
  type RecentEntry,
  type RecentQueryInput,
} from '@core/recent/model'

const BROWSER_KEY = 'jl_recent_v1'

const entries = ref<RecentEntry[]>([])
const ready = ref(false)
const readOnly = ref(false)
const errorMessage = ref('')
const message = ref('')

let writeQueue: Promise<unknown> = Promise.resolve()

function bridge() {
  return typeof window !== 'undefined' ? window.desktop : undefined
}

function describe(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

function serialize<T>(task: () => Promise<T>): Promise<T> {
  const run = writeQueue.then(task, task)
  writeQueue = run.then(
    () => undefined,
    () => undefined,
  )
  return run
}

/** 进 IPC 前剥掉 Vue 响应式代理（真机上结构化克隆会抛 DataCloneError）。 */
function plain(list: RecentEntry[]): RecentEntry[] {
  return JSON.parse(JSON.stringify(list)) as RecentEntry[]
}

async function load(): Promise<void> {
  if (ready.value) return
  errorMessage.value = ''
  readOnly.value = false
  let raw: unknown = []
  let warning = ''
  try {
    const desktop = bridge()
    if (desktop?.loadRecent) {
      const result = await desktop.loadRecent()
      raw = result.entries ?? []
      warning = result.warning ?? ''
      readOnly.value = result.readOnly === true
    } else {
      raw = JSON.parse(localStorage.getItem(BROWSER_KEY) ?? '[]')
    }
  } catch (error) {
    readOnly.value = true
    errorMessage.value = `最近使用无法读取（${describe(error)}），本次会话不写入。`
    entries.value = []
    ready.value = true
    return
  }
  try {
    entries.value = normalizeRecentEntries(raw)
    if (warning) errorMessage.value = warning
  } catch (error) {
    readOnly.value = true
    entries.value = []
    const detail = error instanceof RecentError ? error.message : describe(error)
    errorMessage.value = `最近使用清单内容非法（${detail}），本次会话不写入；原文件保留。`
  }
  ready.value = true
}

async function persist(): Promise<void> {
  await serialize(async () => {
    const desktop = bridge()
    if (desktop?.saveRecent) {
      await desktop.saveRecent(plain(entries.value))
    } else {
      localStorage.setItem(BROWSER_KEY, JSON.stringify(plain(entries.value)))
    }
  })
}

/** 记一次「打开档案」：只存档案 id 与标题/摘要。 */
async function recordArchive(
  refId: string,
  title: string,
  query: RecentQueryInput,
): Promise<void> {
  if (readOnly.value || !refId) return
  const next = pushRecent(entries.value, {
    id: newRecentId(),
    kind: 'archive',
    refId,
    title,
    summary: querySummary(query),
    at: Date.now(),
  })
  entries.value = next
  try {
    await persist()
  } catch (error) {
    errorMessage.value = `记录最近使用失败：${describe(error)}`
  }
}

/** 记一次「查询」：只存用事、坐山与窗口五个输入；桌面坐山由输入直接给，不引用档案。 */
async function recordQuery(query: RecentQueryInput, refId = ''): Promise<void> {
  if (readOnly.value) return
  const next = pushRecent(entries.value, {
    id: newRecentId(),
    kind: 'query',
    refId,
    title: '查询',
    summary: querySummary(query),
    at: Date.now(),
    query: { ...query },
  })
  entries.value = next
  try {
    await persist()
  } catch (error) {
    errorMessage.value = `记录最近使用失败：${describe(error)}`
  }
}

async function remove(id: string): Promise<boolean> {
  if (readOnly.value) return false
  const previous = entries.value
  entries.value = removeRecent(previous, id)
  try {
    await persist()
    return true
  } catch (error) {
    entries.value = previous
    errorMessage.value = `删除最近使用失败：${describe(error)}`
    return false
  }
}

async function clear(): Promise<boolean> {
  if (readOnly.value) return false
  const previous = entries.value
  entries.value = []
  try {
    await persist()
    message.value = '已清空最近使用'
    return true
  } catch (error) {
    entries.value = previous
    errorMessage.value = `清空最近使用失败：${describe(error)}`
    return false
  }
}

export function useRecentStore() {
  return {
    entries,
    ready,
    readOnly,
    errorMessage,
    message,
    load,
    recordArchive,
    recordQuery,
    remove,
    clear,
    isStale: (entry: RecentEntry, archiveIds: readonly string[]) =>
      isRecentStale(entry, archiveIds),
  }
}
