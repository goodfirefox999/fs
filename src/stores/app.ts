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
    entitlements: readStorage<Record<string, boolean>>(STORAGE_KEYS.entitlements, {}),
    settings: loadSettings(),
  }),
  getters: {
    unlockedIds(state): string[] {
      return Object.keys(state.entitlements).filter(
        (key) => state.entitlements[key] && key !== '__dev_all__'
      )
    },
  },
  actions: {
    /**
     * 本地模式：所有档案都是完整分析。
     *
     * 旧实现读本地缓存的权益表，且只有「本地未解锁」时才去云端校验——这条链路
     * 既可被改写本地存储绕过，也让桌面端永远停在「预览模式」（checkEntitlement 在
     * 非微信端恒 false）。现在内容随包分发（services/cloud.ts），不再需要权益概念。
     */
    isUnlocked(archiveId: string): boolean {
      void archiveId
      return true
    },
    grantEntitlement(archiveId: string): void {
      this.entitlements = { ...this.entitlements, [archiveId]: true }
      writeStorage(STORAGE_KEYS.entitlements, this.entitlements)
    },
    resetEntitlements(): void {
      this.entitlements = {}
      removeStorage(STORAGE_KEYS.entitlements)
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
      this.entitlements = {}
      this.content = null
      this.contentError = ''
      this.settings = { ...defaultSettings }
      removeStorage(STORAGE_KEYS.entitlements)
      removeStorage(STORAGE_KEYS.settings)
    },
  },
})
