/**
 * 流派预设（B3）：一组**既有口径开关**的命名组合。
 *
 * 纪律：
 * - 预设只批量设置既有开关（晚子时、真太阳时、严格度六项），**不新增判定规则**；
 * - 预设名不是口径：套用后界面与档案里留下的只有各开关的实际取值，
 *   口径行照旧按实际取值拼装（`kouJingLine`），预设名不进档案、不进 `inputHash`；
 * - 预设只存本机（桌面 userData / 小程序本地存储），不随档案导入导出；
 * - 非法取值一律报错，不静默降级成默认值——降级会让「套用了某预设」变成谎话。
 *
 * 大卦爻位顺逆（`yaoOrder`）与「入宅伴随动土」不纳入预设：前者是飞布方向开关且小程序端没有，
 * 后者是用事性质而不是口径。
 */
import type { LateZiMode, SanShaLevel, TrueSolarMode } from '../types'
import {
  LATE_ZI_MODES,
  LATE_ZI_SHORT_LABELS,
  TRUE_SOLAR_MODES,
  TRUE_SOLAR_SHORT_LABELS,
} from './koujing'

export type StrictMode = 'reject' | 'warn'

export const SAN_SHA_LEVELS: readonly SanShaLevel[] = ['year', 'year_month', 'all']
export const STRICT_MODES: readonly StrictMode[] = ['reject', 'warn']

export const SAN_SHA_SHORT_LABELS: Record<SanShaLevel, string> = {
  year: '仅年家',
  year_month: '年家＋月家',
  all: '四家占山＋日课相犯',
}

/** 预设覆盖的开关；顺序固定，摘要与测试都按这个顺序。 */
export const PRESET_KEYS = [
  'lateZiMode',
  'trueSolarMode',
  'sanShaMode',
  'jinShenMode',
  'folkMode',
  'chongSangMode',
  'onlyHuangDao',
  'avoidXiuXiong',
] as const

export type PresetKey = (typeof PRESET_KEYS)[number]

export interface PresetValues {
  lateZiMode: LateZiMode
  trueSolarMode: TrueSolarMode
  sanShaMode: SanShaLevel
  jinShenMode: StrictMode
  folkMode: StrictMode
  chongSangMode: StrictMode
  onlyHuangDao: boolean
  avoidXiuXiong: boolean
}

export interface KouJingPreset {
  id: string
  name: string
  /** 出处说明：这套取值从哪里来。内置预设必填，自定义预设为空串。 */
  note: string
  builtIn: boolean
  values: PresetValues
}

export const PRESET_NAME_MAX = 20
export const PRESET_NAME_MIN = 1
/** 自定义预设 id：与档案、标注层同一套本机 id 形状。 */
export const PRESET_ID_PATTERN = /^p_[a-z0-9_]{6,32}$/
export const PRESET_LIMIT = 20

export class PresetError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'PresetError'
  }
}

/** 严格度六项的默认取值：与桌面工作台默认口径一致（三煞年家＋月家；重丧两系并存按提示）。 */
const STRICT_COMMON: Pick<
  PresetValues,
  'sanShaMode' | 'jinShenMode' | 'folkMode' | 'chongSangMode' | 'onlyHuangDao' | 'avoidXiuXiong'
> = {
  sanShaMode: 'year_month',
  jinShenMode: 'reject',
  folkMode: 'reject',
  chongSangMode: 'warn',
  onlyHuangDao: false,
  avoidXiuXiong: false,
}

/**
 * 内置预设：三套取值各有出处说明，套用后一律以实际取值为准。
 *
 * 出处说明只写本仓库能对上的依据（规则包、严格度说明、真太阳时实现），
 * 不替任何流派背书，也不写吉凶判断。
 */
export const BUILTIN_PRESETS: readonly KouJingPreset[] = [
  {
    id: 'builtin_tongshu',
    name: '通书口径',
    note:
      '日课按钟表时间排，晚子时（23:00–24:00）归当日；三煞按年家＋月家占山硬排，' +
      '这是兴工与葬事的通书常规口径（见桌面「严格度与筛选」说明与 src/core/zeri 规则包）；' +
      '金神七煞、民俗神煞按通书沿用口径硬排；重丧日两系口诀并存，此处只作提示、不硬排。',
    builtIn: true,
    values: {
      lateZiMode: 'SAME_DAY',
      trueSolarMode: 'OFF',
      ...STRICT_COMMON,
    },
  },
  {
    id: 'builtin_true_solar',
    name: '真太阳时口径',
    note:
      '日柱与时柱都按真太阳时排：真太阳时＝钟表时间＋地方平时修正＋均时差' +
      '（src/core/zeri/facts.ts trueSolarMinutes）。须同时填经度与日课钟表时刻才生效，' +
      '缺任一项时口径不生效并在口径行明示，不按东经 120° 冒充；严格度沿用通书口径。',
    builtIn: true,
    values: {
      lateZiMode: 'SAME_DAY',
      trueSolarMode: 'DAY_AND_HOUR',
      ...STRICT_COMMON,
    },
  },
  {
    id: 'builtin_all_layers',
    name: '四家占山全排',
    note:
      '三煞连日家、时家占山与日课相犯一并硬排，金神七煞、民俗神煞与重丧日全部硬排，' +
      '并只取黄道日、避开二十八宿判凶之日（桌面「严格度与筛选」说明：适合阴宅大事或要求最严的场景）；' +
      '晚子时与真太阳时沿用通书口径。',
    builtIn: true,
    values: {
      lateZiMode: 'SAME_DAY',
      trueSolarMode: 'OFF',
      sanShaMode: 'all',
      jinShenMode: 'reject',
      folkMode: 'reject',
      chongSangMode: 'reject',
      onlyHuangDao: true,
      avoidXiuXiong: true,
    },
  },
]

function pickEnum<T extends string>(
  value: unknown,
  allowed: readonly T[],
  label: string,
): T {
  if (typeof value !== 'string' || !(allowed as readonly string[]).includes(value)) {
    throw new PresetError(`${label}非法：${JSON.stringify(value)}`)
  }
  return value as T
}

function pickBoolean(value: unknown, label: string): boolean {
  if (typeof value !== 'boolean') throw new PresetError(`${label}非法：${JSON.stringify(value)}`)
  return value
}

/** 校验一组开关取值：必须是完整的八个开关，缺项或非法一律报错。 */
export function normalizePresetValues(value: unknown): PresetValues {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new PresetError('预设取值必须是对象')
  }
  const raw = value as Record<string, unknown>
  return {
    lateZiMode: pickEnum(raw.lateZiMode, LATE_ZI_MODES, '晚子时口径'),
    trueSolarMode: pickEnum(raw.trueSolarMode, TRUE_SOLAR_MODES, '真太阳时口径'),
    sanShaMode: pickEnum(raw.sanShaMode, SAN_SHA_LEVELS, '三煞层级'),
    jinShenMode: pickEnum(raw.jinShenMode, STRICT_MODES, '金神七煞口径'),
    folkMode: pickEnum(raw.folkMode, STRICT_MODES, '民俗神煞口径'),
    chongSangMode: pickEnum(raw.chongSangMode, STRICT_MODES, '重丧日口径'),
    onlyHuangDao: pickBoolean(raw.onlyHuangDao, '只看黄道日'),
    avoidXiuXiong: pickBoolean(raw.avoidXiuXiong, '避开二十八宿判凶之日'),
  }
}

/** 预设名：去首尾空白后 1–20 字，不含换行与控制字符。 */
export function normalizePresetName(value: unknown): string {
  if (typeof value !== 'string') throw new PresetError('预设名称必须是字符串')
  const name = value.trim()
  if (name.length < PRESET_NAME_MIN) throw new PresetError('预设名称不能为空')
  if (name.length > PRESET_NAME_MAX) {
    throw new PresetError(`预设名称不能超过 ${PRESET_NAME_MAX} 字`)
  }
  if (/[\u0000-\u001f\u007f]/.test(name)) throw new PresetError('预设名称不能含控制字符')
  return name
}

export function normalizePresetId(value: unknown): string {
  if (typeof value !== 'string' || !PRESET_ID_PATTERN.test(value)) {
    throw new PresetError(`预设 id 非法：${JSON.stringify(value)}`)
  }
  return value
}

/** 校验一条自定义预设；`builtIn` 必须为 false，内置预设不落本机存储。 */
export function normalizeCustomPreset(value: unknown): KouJingPreset {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new PresetError('预设必须是对象')
  }
  const raw = value as Record<string, unknown>
  if (raw.builtIn !== false) throw new PresetError('自定义预设的 builtIn 必须是 false')
  return {
    id: normalizePresetId(raw.id),
    name: normalizePresetName(raw.name),
    note: typeof raw.note === 'string' ? raw.note : '',
    builtIn: false,
    values: normalizePresetValues(raw.values),
  }
}

/**
 * 校验本机存的一组自定义预设。
 *
 * 任何一条非法都整体报错（由调用方转成「只读 + 明示」），不静默丢条目：
 * 悄悄丢掉一条预设，用户会以为它还在。
 */
export function normalizeCustomPresets(value: unknown): KouJingPreset[] {
  if (!Array.isArray(value)) throw new PresetError('预设列表必须是数组')
  const list = value.map((item) => normalizeCustomPreset(item))
  if (list.length > PRESET_LIMIT) throw new PresetError(`自定义预设不能超过 ${PRESET_LIMIT} 条`)
  const ids = new Set<string>()
  const names = new Set<string>()
  for (const preset of list) {
    if (ids.has(preset.id)) throw new PresetError(`预设 id 重复：${preset.id}`)
    if (names.has(preset.name)) throw new PresetError(`预设名称重复：${preset.name}`)
    ids.add(preset.id)
    names.add(preset.name)
  }
  return list
}

/** 两条预设取值是否完全相同（界面据此判断「当前开关是否就是这套取值」）。 */
export function samePresetValues(a: PresetValues, b: PresetValues): boolean {
  return PRESET_KEYS.every((key) => a[key] === b[key])
}

/** 取值摘要：逐项写实际取值，供列表展示；不出现预设名冒充口径的写法。 */
export function presetSummary(values: PresetValues): string {
  return (
    `晚子时${LATE_ZI_SHORT_LABELS[values.lateZiMode]} · ` +
    `真太阳时${TRUE_SOLAR_SHORT_LABELS[values.trueSolarMode]} · ` +
    `三煞${SAN_SHA_SHORT_LABELS[values.sanShaMode]} · ` +
    `金神七煞${values.jinShenMode === 'reject' ? '硬排' : '仅提示'} · ` +
    `民俗神煞${values.folkMode === 'reject' ? '硬排' : '仅提示'} · ` +
    `重丧日${values.chongSangMode === 'reject' ? '硬排' : '仅提示'} · ` +
    `只看黄道日${values.onlyHuangDao ? '是' : '否'} · ` +
    `避开二十八宿判凶日${values.avoidXiuXiong ? '是' : '否'}`
  )
}

/** 新建自定义预设的 id。 */
export function newPresetId(): string {
  return `p_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`
}
