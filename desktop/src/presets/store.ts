/**
 * 流派预设的本机持久化（桌面）。
 *
 * - 落盘在 `userData/presets.json`，只存自定义预设；内置预设在 core 里，不落盘。
 * - 预设不进档案、不进 `inputHash`：它只是「一次批量设置既有开关」的入口。
 * - 写盘走一条串行队列：保存 / 删除并发时后写者必须看到先写者的结果。
 * - 读不出来或有一条非法就转只读并明示，不静默丢条目、不覆盖原文件。
 */

import { ref } from 'vue'
import {
  BUILTIN_PRESETS,
  PRESET_LIMIT,
  PresetError,
  newPresetId,
  normalizeCustomPresets,
  normalizePresetName,
  type KouJingPreset,
  type PresetValues,
} from '@core/zeri/presets'

const BROWSER_KEY = 'jl_presets_v1'

const custom = ref<KouJingPreset[]>([])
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
function plain(list: KouJingPreset[]): KouJingPreset[] {
  return JSON.parse(JSON.stringify(list)) as KouJingPreset[]
}

async function load(): Promise<void> {
  if (ready.value) return
  errorMessage.value = ''
  readOnly.value = false
  let raw: unknown = []
  let warning = ''
  try {
    const desktop = bridge()
    if (desktop?.loadPresets) {
      const result = await desktop.loadPresets()
      raw = result.presets ?? []
      warning = result.warning ?? ''
      readOnly.value = result.readOnly === true
    } else {
      raw = JSON.parse(localStorage.getItem(BROWSER_KEY) ?? '[]')
    }
  } catch (error) {
    readOnly.value = true
    errorMessage.value = `预设无法读取（${describe(error)}），本次会话不写入预设。`
    custom.value = []
    ready.value = true
    return
  }
  try {
    custom.value = normalizeCustomPresets(raw)
    if (warning) errorMessage.value = warning
  } catch (error) {
    // 有一条非法就整体只读：悄悄丢掉一条预设，用户会以为它还在
    readOnly.value = true
    custom.value = []
    const detail = error instanceof PresetError ? error.message : describe(error)
    errorMessage.value = `预设文件内容非法（${detail}），本次会话不写入预设；原文件保留。`
  }
  ready.value = true
}

async function persist(): Promise<void> {
  await serialize(async () => {
    const desktop = bridge()
    if (desktop?.savePresets) {
      await desktop.savePresets(plain(custom.value))
    } else {
      localStorage.setItem(BROWSER_KEY, JSON.stringify(plain(custom.value)))
    }
  })
}

/** 把当前开关存成一条自定义预设；名称重复、条数超限、只读时拒绝并明示。 */
async function add(name: string, values: PresetValues): Promise<boolean> {
  message.value = ''
  if (readOnly.value) {
    message.value = '预设当前只读，未保存'
    return false
  }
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
    message.value = error instanceof PresetError ? error.message : describe(error)
    return false
  }
  if (custom.value.some((item) => item.name === preset.name)) {
    message.value = `已存在同名预设「${preset.name}」`
    return false
  }
  if (custom.value.length >= PRESET_LIMIT) {
    message.value = `自定义预设已达上限 ${PRESET_LIMIT} 条，请先删除`
    return false
  }
  const next = [...custom.value, preset]
  try {
    custom.value = next
    await persist()
    message.value = `已保存预设「${preset.name}」`
    return true
  } catch (error) {
    custom.value = custom.value.filter((item) => item.id !== preset.id)
    message.value = `保存预设失败：${describe(error)}`
    return false
  }
}

async function remove(id: string): Promise<boolean> {
  message.value = ''
  if (readOnly.value) {
    message.value = '预设当前只读，未删除'
    return false
  }
  const previous = custom.value
  const target = previous.find((item) => item.id === id)
  if (!target) return false
  custom.value = previous.filter((item) => item.id !== id)
  try {
    await persist()
    message.value = `已删除预设「${target.name}」`
    return true
  } catch (error) {
    custom.value = previous
    message.value = `删除预设失败：${describe(error)}`
    return false
  }
}

export function usePresetStore() {
  return {
    builtIn: BUILTIN_PRESETS,
    custom,
    ready,
    readOnly,
    errorMessage,
    message,
    load,
    add,
    remove,
  }
}
