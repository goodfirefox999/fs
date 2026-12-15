import { defineStore } from 'pinia'
import {
  RecentError,
  newRecentId,
  normalizeRecentEntries,
  pushRecent,
  querySummary,
  removeRecent,
  type RecentEntry,
  type RecentQueryInput,
} from '@/core/recent/model'
import { STORAGE_KEYS, readStorage, writeStorage } from '@/services/storage'

/**
 * 最近使用（B4）的小程序端本机存储。
 *
 * - 只存摘要与引用 id（上限 10 条），不复制档案内容，不进档案与 `inputHash`。
 * - 档案被删后条目不自动消失：页面按现存档案列表标「已失效」，点恢复时明示。
 * - 读出来有一条非法就整体转只读并明示，不静默丢条目、不覆盖原内容。
 */
export const useRecentStore = defineStore('recent', {
  state: () => {
    const raw = readStorage<unknown>(STORAGE_KEYS.recent, [])
    try {
      return {
        entries: normalizeRecentEntries(raw),
        readOnly: false,
        errorMessage: '',
        message: '',
      }
    } catch (error) {
      const detail = error instanceof RecentError ? error.message : String(error)
      return {
        entries: [] as RecentEntry[],
        readOnly: true,
        errorMessage: `本机最近使用内容非法（${detail}），本次会话不写入；原内容保留。`,
        message: '',
      }
    }
  },
  actions: {
    /** 记一次打开档案：只存档案 id 与标题/摘要。 */
    recordArchive(refId: string, title: string, query: RecentQueryInput): void {
      if (this.readOnly || !refId) return
      const next = pushRecent(this.entries, {
        id: newRecentId(),
        kind: 'archive',
        refId,
        title,
        summary: querySummary(query),
        at: Date.now(),
      })
      if (!writeStorage(STORAGE_KEYS.recent, next)) {
        this.message = '记录最近使用失败：本机存储写入失败'
        return
      }
      this.entries = next
    },
    /**
     * 记一次查询：只存用事、坐山与窗口五个输入。
     * 小程序端的坐山取自档案，所以带上档案 id；档案被删后该条目失效。
     */
    recordQuery(query: RecentQueryInput, refId = ''): void {
      if (this.readOnly) return
      const next = pushRecent(this.entries, {
        id: newRecentId(),
        kind: 'query',
        refId,
        title: '查询',
        summary: querySummary(query),
        at: Date.now(),
        query: { ...query },
      })
      if (!writeStorage(STORAGE_KEYS.recent, next)) {
        this.message = '记录最近使用失败：本机存储写入失败'
        return
      }
      this.entries = next
    },
    remove(id: string): void {
      if (this.readOnly) return
      const next = removeRecent(this.entries, id)
      if (!writeStorage(STORAGE_KEYS.recent, next)) {
        this.message = '删除最近使用失败：本机存储写入失败'
        return
      }
      this.entries = next
    },
    clear(): void {
      if (this.readOnly) return
      if (!writeStorage(STORAGE_KEYS.recent, [])) {
        this.message = '清空最近使用失败：本机存储写入失败'
        return
      }
      this.entries = []
      this.message = '已清空最近使用'
    },
  },
})
