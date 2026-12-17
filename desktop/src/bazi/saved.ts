/**
 * 最近命盘（桌面端本机 localStorage）。
 *
 * 吸收自上游输入页的「保存命盘 / 已保存命盘」交互：只存本机、可载入再排、可删除；
 * 上限 20 条，按「输入签名」去重（同输入再次保存只更新时间与名称）。
 * 不进档案、不进 inputHash，也不涉及任何 IPC 落盘路径。
 */
import type { BaziForm } from '@core/bazi'

export interface SavedBaziProfile {
  id: string
  name: string
  summary: string
  form: BaziForm
  savedAt: number
}

const STORAGE_KEY = 'zhuju.bazi.saved.v1'
export const SAVED_BAZI_LIMIT = 20

function storage(): Storage | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage
  } catch {
    return null
  }
}

/** 输入签名：同输入重复保存只更新，不新增一条。 */
export function profileSignature(form: BaziForm): string {
  if (form.mode === 'pillars') {
    return ['pillars', form.name.trim(), form.gender, form.pYear, form.pMonth, form.pDay, form.pHour, form.birthYear, form.qiyunYear, form.qiyunMonth].join('|')
  }
  return [
    'datetime',
    form.name.trim(),
    form.gender,
    form.calendar,
    form.isLeap ? 'leap' : '',
    form.date,
    form.time,
    form.longitude.trim(),
    form.timezoneId.trim(),
    form.useTrueSolarTime ? 'solar' : 'civil',
  ].join('|')
}

function isSavedProfile(value: unknown): value is SavedBaziProfile {
  if (!value || typeof value !== 'object') return false
  const item = value as Partial<SavedBaziProfile>
  return typeof item.id === 'string' && typeof item.name === 'string' && typeof item.savedAt === 'number' && !!item.form && typeof item.form === 'object'
}

export function loadSavedProfiles(): SavedBaziProfile[] {
  const store = storage()
  if (!store) return []
  try {
    const raw = JSON.parse(store.getItem(STORAGE_KEY) || '[]')
    return Array.isArray(raw) ? raw.filter(isSavedProfile).slice(0, SAVED_BAZI_LIMIT) : []
  } catch {
    return []
  }
}

function persist(list: SavedBaziProfile[]): SavedBaziProfile[] {
  const store = storage()
  if (store) {
    try {
      store.setItem(STORAGE_KEY, JSON.stringify(list.slice(0, SAVED_BAZI_LIMIT)))
    } catch {
      // 存储已满 / 被禁用：本次会话内存里仍返回新列表，不抛错阻断排盘
    }
  }
  return list.slice(0, SAVED_BAZI_LIMIT)
}

export function saveProfile(form: BaziForm, summary: string, now = Date.now()): SavedBaziProfile[] {
  const list = loadSavedProfiles()
  const signature = profileSignature(form)
  const filtered = list.filter((item) => profileSignature(item.form) !== signature)
  const entry: SavedBaziProfile = {
    id: `${now}-${Math.random().toString(36).slice(2, 8)}`,
    name: form.name.trim() || '未命名',
    summary,
    form: JSON.parse(JSON.stringify(form)) as BaziForm,
    savedAt: now,
  }
  return persist([entry, ...filtered])
}

export function removeProfile(id: string): SavedBaziProfile[] {
  return persist(loadSavedProfiles().filter((item) => item.id !== id))
}

export function formatSavedAt(ts: number): string {
  const d = new Date(ts)
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`
}
