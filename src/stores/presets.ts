import { defineStore } from 'pinia'
import {
  BUILTIN_PRESETS,
  PRESET_LIMIT,
  PresetError,
  newPresetId,
  normalizeCustomPresets,
  normalizePresetName,
  type KouJingPreset,
  type PresetValues,
} from '@/core/zeri/presets'
import { STORAGE_KEYS, readStorage, writeStorage } from '@/services/storage'

/**
 * 流派预设（B3）的小程序端本机存储。
 *
 * - 只存自定义预设；内置预设在 core 里，不落盘。
 * - 预设不进档案、不进 `inputHash`：它只是「一次批量设置既有开关」的入口。
 * - 读出来有一条非法就整体转只读并明示，不静默丢条目、不覆盖原内容。
 */
export const usePresetStore = defineStore('presets', {
  state: () => {
    const raw = readStorage<unknown>(STORAGE_KEYS.presets, [])
    try {
      return {
        custom: normalizeCustomPresets(raw),
        readOnly: false,
        errorMessage: '',
      }
    } catch (error) {
      const detail = error instanceof PresetError ? error.message : String(error)
      return {
        custom: [] as KouJingPreset[],
        readOnly: true,
        errorMessage: `本机预设内容非法（${detail}），本次会话不写入预设；原内容保留。`,
      }
    }
  },
  getters: {
    all(state): KouJingPreset[] {
      return [...BUILTIN_PRESETS, ...state.custom]
    },
  },
  actions: {
    /** 把当前开关存成一条自定义预设；名称重复、条数超限、只读时拒绝并明示。 */
    add(name: string, values: PresetValues): { ok: boolean; message: string } {
      if (this.readOnly) return { ok: false, message: '预设当前只读，未保存' }
      let preset: KouJingPreset
      try {
        preset = {
          id: newPresetId(),
          name: normalizePresetName(name),
          note: '',
          builtIn: false,
          values: { ...values },
        }
      } catch (error) {
        return { ok: false, message: error instanceof PresetError ? error.message : String(error) }
      }
      if (this.custom.some((item) => item.name === preset.name)) {
        return { ok: false, message: `已存在同名预设「${preset.name}」` }
      }
      if (this.custom.length >= PRESET_LIMIT) {
        return { ok: false, message: `自定义预设已达上限 ${PRESET_LIMIT} 条，请先删除` }
      }
      const next = [...this.custom, preset]
      if (!writeStorage(STORAGE_KEYS.presets, next)) {
        return { ok: false, message: '保存预设失败：本机存储写入失败' }
      }
      this.custom = next
      return { ok: true, message: `已保存预设「${preset.name}」` }
    },
    remove(id: string): { ok: boolean; message: string } {
      if (this.readOnly) return { ok: false, message: '预设当前只读，未删除' }
      const target = this.custom.find((item) => item.id === id)
      if (!target) return { ok: false, message: '预设不存在' }
      const next = this.custom.filter((item) => item.id !== id)
      if (!writeStorage(STORAGE_KEYS.presets, next)) {
        return { ok: false, message: '删除预设失败：本机存储写入失败' }
      }
      this.custom = next
      return { ok: true, message: `已删除预设「${target.name}」` }
    },
  },
})
