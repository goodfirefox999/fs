/**
 * 最近使用（B4）：最近打开的档案与最近查询的本机清单。
 *
 * 纪律：
 * - **只存摘要与引用 id**：档案条目存档案 id 与标题/摘要，不复制档案内容；
 *   查询条目只存用事、坐山与窗口这五个输入（不含人员、口径与结论），恢复时写回工作台。
 * - 清单只存本机（桌面 userData / 小程序本地存储），不进档案、不进 `inputHash`。
 * - 上限 10 条：同一条重复使用只刷新时间并置顶，超出按时间截断。
 * - 档案被删后条目**不自动消失**，界面按档案列表比对后标「已失效」，点恢复时明示。
 * - 非法条目一律报错（由调用方转只读明示），不静默丢弃。
 */
import type { ZeRiCategory } from '../types'
import { categoryLabel } from '../engines/zeri'

export const RECENT_LIMIT = 10

export type RecentKind = 'archive' | 'query'

/** 查询条目的恢复参数：只有用事、坐山与窗口。 */
export interface RecentQueryInput {
  category: ZeRiCategory
  mountShan: string
  sittingDeg: number
  startDate: string
  daysCount: number
}

export interface RecentEntry {
  /** 条目 id（本机不重复），不是档案 id */
  id: string
  kind: RecentKind
  /**
   * 引用 id：档案条目必填（档案 id）。
   * 查询条目可留空（坐山由输入直接给）；小程序端的坐山来自档案，所以那里的查询条目带档案 id。
   */
  refId: string
  title: string
  /** 一行摘要：档案是「用事 · 坐山 · 窗口」，查询同格式 */
  summary: string
  /** 最近使用时间（毫秒） */
  at: number
  /** 查询条目的恢复参数；档案条目没有 */
  query?: RecentQueryInput
}

export class RecentError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'RecentError'
  }
}

export const RECENT_KINDS: readonly RecentKind[] = ['archive', 'query']

/** 查询摘要：用事 + 坐山 + 窗口，两端同一拼装。 */
export function querySummary(input: RecentQueryInput): string {
  return (
    `${categoryLabel(input.category)} · ${input.mountShan}山 ${input.sittingDeg}° · ` +
    `${input.startDate} 起 ${input.daysCount} 天`
  )
}

/** 去重键：档案按档案 id，查询按引用 id 与五个输入的签名。 */
export function recentKey(entry: RecentEntry): string {
  if (entry.kind === 'archive') return `archive:${entry.refId}`
  const query = entry.query
  if (!query) throw new RecentError('查询条目缺少恢复参数')
  return `query:${entry.refId}|${query.category}|${query.mountShan}|${query.sittingDeg}|${query.startDate}|${query.daysCount}`
}

function expectString(value: unknown, label: string): string {
  if (typeof value !== 'string') throw new RecentError(`${label}必须是字符串`)
  return value
}

function expectNumber(value: unknown, label: string): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    throw new RecentError(`${label}必须是有限数值`)
  }
  return value
}

function normalizeQuery(value: unknown): RecentQueryInput {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new RecentError('查询参数必须是对象')
  }
  const raw = value as Record<string, unknown>
  const startDate = expectString(raw.startDate, '起始日期')
  if (!/^\d{4}-\d{2}-\d{2}$/.test(startDate)) throw new RecentError(`起始日期非法：${startDate}`)
  const daysCount = expectNumber(raw.daysCount, '扫描天数')
  if (!Number.isInteger(daysCount) || daysCount <= 0) throw new RecentError(`扫描天数非法：${daysCount}`)
  return {
    category: expectString(raw.category, '用事类别') as ZeRiCategory,
    mountShan: expectString(raw.mountShan, '坐山'),
    sittingDeg: expectNumber(raw.sittingDeg, '坐山线度'),
    startDate,
    daysCount,
  }
}

/** 校验一条最近使用条目；非法一律报错，不降级。 */
export function normalizeRecentEntry(value: unknown): RecentEntry {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new RecentError('最近使用条目必须是对象')
  }
  const raw = value as Record<string, unknown>
  const kind = expectString(raw.kind, '条目类型')
  if (!(RECENT_KINDS as readonly string[]).includes(kind)) {
    throw new RecentError(`条目类型非法：${JSON.stringify(raw.kind)}`)
  }
  const refId = expectString(raw.refId, '引用 id')
  const title = expectString(raw.title, '标题').trim()
  if (!title) throw new RecentError('标题不能为空')
  const entry: RecentEntry = {
    id: expectString(raw.id, '条目 id'),
    kind: kind as RecentKind,
    refId,
    title,
    summary: expectString(raw.summary, '摘要'),
    at: expectNumber(raw.at, '时间'),
  }
  if (entry.kind === 'archive') {
    if (!entry.refId) throw new RecentError('档案条目缺少档案 id')
    if (raw.query !== undefined && raw.query !== null) {
      throw new RecentError('档案条目不得带查询参数（不复制档案内容）')
    }
  } else {
    entry.query = normalizeQuery(raw.query)
  }
  return entry
}

/**
 * 校验本机存的一组条目：任何一条非法都整体报错。
 *
 * 条数超过上限时按时间保留最新 10 条（上限是清单自身的约定，不是取值被降级）。
 */
export function normalizeRecentEntries(value: unknown): RecentEntry[] {
  if (!Array.isArray(value)) throw new RecentError('最近使用清单必须是数组')
  const list = value.map((item) => normalizeRecentEntry(item))
  const ids = new Set<string>()
  const keys = new Set<string>()
  for (const entry of list) {
    if (ids.has(entry.id)) throw new RecentError(`条目 id 重复：${entry.id}`)
    const key = recentKey(entry)
    if (keys.has(key)) throw new RecentError(`条目重复：${key}`)
    ids.add(entry.id)
    keys.add(key)
  }
  return list
    .sort((a, b) => b.at - a.at)
    .slice(0, RECENT_LIMIT)
}

/** 记一次使用：同一条置顶并刷新时间，超出上限截断。返回新清单（不改入参）。 */
export function pushRecent(list: readonly RecentEntry[], entry: RecentEntry): RecentEntry[] {
  const normalized = normalizeRecentEntry(entry)
  const key = recentKey(normalized)
  const rest = list.filter((item) => recentKey(item) !== key)
  return [normalized, ...rest]
    .sort((a, b) => b.at - a.at)
    .slice(0, RECENT_LIMIT)
}

export function removeRecent(list: readonly RecentEntry[], id: string): RecentEntry[] {
  return list.filter((item) => item.id !== id)
}

/** 条目是否已失效：它引用的档案已不在现存档案列表里（查询条目未引用档案时恒有效）。 */
export function isRecentStale(entry: RecentEntry, archiveIds: readonly string[]): boolean {
  return entry.refId !== '' && !archiveIds.includes(entry.refId)
}

export function newRecentId(): string {
  return `r_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`
}
