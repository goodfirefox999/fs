import { defineStore } from 'pinia'
import type { ContentBundle, NorthType } from '@/core/types'
import { fetchContent } from '@/services/cloud'
import {
  STORAGE_KEYS,
  readStorage,
  removeStorage,
  writeStorage,
} from '@/services/storage'

export interface AppSettings {
  city: string
  declination: number
  northType: NorthType
  /** 经度（东经，度）；null＝未提供，天星按 120°、吉时不换算钟表时间 */
  longitudeDeg: number | null
}

const defaultSettings: AppSettings = {
  city: '',
  declination: 0,
  northType: 'MAGNETIC',
  longitudeDeg: null,
}

/** 旧设置没有经度字段：读回时补 null，不把 undefined 带进查询。 */
function loadSettings(): AppSettings {
  const stored = readStorage<Partial<AppSettings>>(STORAGE_KEYS.settings, {})
  const longitudeDeg =
    typeof stored.longitudeDeg === 'number' && Number.isFinite(stored.longitudeDeg)
      ? stored.longitudeDeg
      : null
  return { ...defaultSettings, ...stored, longitudeDeg }
}

export const useAppStore = defineStore('app', {
  state: () => ({
    content: null as ContentBundle | null,
    contentLoading: false,
    contentError: '',
    settings: loadSettings(),
  }),
  actions: {
    /** 本地模式：所有档案都是完整分析，内容随包分发。 */
    isUnlocked(archiveId: string): boolean {
      void archiveId
      return true
    },
    setSettings(patch: Partial<AppSettings>): void {
      this.settings = { ...this.settings, ...patch }
      writeStorage(STORAGE_KEYS.settings, this.settings)
    },
    async loadContent(archiveId: string, force = false): Promise<ContentBundle | null> {
      if (this.content && !force) return this.content
      this.contentLoading = true
      this.contentError = ''
      try {
        this.content = await fetchContent(archiveId)
        return this.content
      } catch (error) {
        this.contentError =
          error instanceof Error ? error.message : '完整内容加载失败，请稍后重试'
        return null
      } finally {
        this.contentLoading = false
      }
    },
    clearLocal(): void {
      this.content = null
      this.contentError = ''
      this.settings = { ...defaultSettings }
      // 清理旧版本遗留的本机记录键，避免残留数据占空间。
      removeStorage('jl_entitlements_v1')
      removeStorage(STORAGE_KEYS.settings)
    },
  },
})
