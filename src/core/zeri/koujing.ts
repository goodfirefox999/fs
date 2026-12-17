/**
 * 判定边界口径：晚子时归属、真太阳时是否参与日/时柱。
 *
 * 这里只换「日课取哪一天、时支取哪一个」这类**输入**，五派判定规则本身不动。
 * 两个开关都按档案存，全局只给默认值（`DEFAULT_*`）；缺省值即现行口径，
 * 不切开关时结论与快照逐字节不变。
 *
 * 时辰划分与真太阳时 offset 全部复用 `facts.ts`，本文件不另写一套算法。
 */
import type { LateZiMode, TrueSolarMode } from '../types'
import { addDays } from '../utils/date'
import { branchOfClockMinutes, isLateZiMinutes, trueSolarMinutes } from './facts'
import { ZERI_KOUJING_BAZI_NOTE } from '../koujing/copy'

export const DEFAULT_LATE_ZI_MODE: LateZiMode = 'SAME_DAY'
export const DEFAULT_TRUE_SOLAR_MODE: TrueSolarMode = 'OFF'

export const LATE_ZI_MODES: readonly LateZiMode[] = ['SAME_DAY', 'NEXT_DAY', 'NIGHT_ZI']
export const TRUE_SOLAR_MODES: readonly TrueSolarMode[] = ['OFF', 'DAY_AND_HOUR', 'HOUR_ONLY']

export const LATE_ZI_LABELS: Record<LateZiMode, string> = {
  SAME_DAY: '归当日',
  NEXT_DAY: '归次日',
  NIGHT_ZI: '夜子时单列（日柱当日、时柱按次日日干起）',
}

export const TRUE_SOLAR_LABELS: Record<TrueSolarMode, string> = {
  OFF: '不按真太阳时',
  DAY_AND_HOUR: '日柱与时柱都按真太阳时',
  HOUR_ONLY: '只时柱按真太阳时',
}

/** 分段控件用的短标签：窄屏放不下整句，含义以 `*_LABELS` 与口径行为准。 */
export const LATE_ZI_SHORT_LABELS: Record<LateZiMode, string> = {
  SAME_DAY: '归当日',
  NEXT_DAY: '归次日',
  NIGHT_ZI: '夜子时单列',
}

export const TRUE_SOLAR_SHORT_LABELS: Record<TrueSolarMode, string> = {
  OFF: '不按',
  DAY_AND_HOUR: '日时柱都按',
  HOUR_ONLY: '只时柱按',
}

const MINUTES_PER_DAY = 24 * 60

/**
 * 解析「HH:mm」钟表时刻 → 自当日 00:00 起的分钟数。
 *
 * 非法输入直接报错，不猜、不取整到最近的时辰：把 23:5 猜成 23:05 会让日课悄悄换日。
 */
export function parseHourClock(text: string): number {
  const match = /^(\d{1,2}):(\d{2})$/.exec(text.trim())
  if (!match) throw new Error(`日课钟表时刻格式应为 HH:mm：${text}`)
  const hour = Number(match[1])
  const minute = Number(match[2])
  if (hour > 23 || minute > 59) {
    throw new Error(`日课钟表时刻超出 00:00–23:59：${text}`)
  }
  return hour * 60 + minute
}

export interface CourseHourInput {
  /** 候选日（扫描日） */
  date: string
  /** 日课时支；未填钟表时刻时沿用现行输入 */
  hourBranch?: string | null
  /** 日课钟表时刻（HH:mm）；留空＝未提供 */
  hourClock?: string | null
  lateZiMode?: LateZiMode
  trueSolarMode?: TrueSolarMode
  longitudeDeg?: number | null
}

/** 一次日课的时辰解析结果：日级事实取哪天、时支取哪个、时干取哪天。 */
export interface CourseHour {
  /** 日级事实（日柱、月年柱、神煞、宜忌）所属日期；可能相对候选日 ±1 */
  factsDate: string
  /** 最终采用的时支；null＝未指定日课时辰 */
  hourBranch: string | null
  /** 时干来源日；夜子时单列时为次日 */
  hourStemDate: string
  /** 是否提供了日课钟表时刻 */
  clockProvided: boolean
  /** 本次是否落在晚子时（23:00–24:00） */
  lateZi: boolean
  /** 晚子时口径是否实际改变了日柱或时干 */
  lateZiApplied: boolean
  /** 真太阳时口径是否实际参与了日柱或时柱 */
  trueSolarApplied: boolean
  /** 口径未生效的原因；界面与导出必须原样展示，不得静默降级 */
  inactive: string[]
}

/**
 * 解析日课时辰口径。
 *
 * 步骤固定：钟表时刻 →（真太阳时开关）真太阳时日期与时支 →（晚子时开关）日柱日与时干日。
 * 缺钟表时刻时两个开关都无从判定，一律回到现行口径并把原因写进 `inactive`。
 */
export function resolveCourseHour(input: CourseHourInput): CourseHour {
  const lateZiMode = input.lateZiMode ?? DEFAULT_LATE_ZI_MODE
  const trueSolarMode = input.trueSolarMode ?? DEFAULT_TRUE_SOLAR_MODE
  const inactive: string[] = []
  const clockText = input.hourClock ?? null
  const clock = clockText ? parseHourClock(clockText) : null

  if (clock === null) {
    if (lateZiMode !== 'SAME_DAY') {
      inactive.push('未填日课钟表时刻，无法区分早子时与晚子时，晚子时口径未生效')
    }
    if (trueSolarMode !== 'OFF') {
      inactive.push('未填日课钟表时刻，真太阳时口径未生效')
    }
    return {
      factsDate: input.date,
      hourBranch: input.hourBranch ?? null,
      hourStemDate: input.date,
      clockProvided: false,
      lateZi: false,
      lateZiApplied: false,
      trueSolarApplied: false,
      inactive,
    }
  }

  let baseDate = input.date
  /** 真太阳时所在的公历日；未启用真太阳时或经度留空时与 input.date 相同。 */
  let trueSolarDate = input.date
  let branch = branchOfClockMinutes(clock)
  let minutes = clock
  let trueSolarApplied = false

  if (trueSolarMode !== 'OFF') {
    if (input.longitudeDeg === null || input.longitudeDeg === undefined) {
      inactive.push('未填经度，真太阳时口径未生效')
    } else {
      const { offset } = trueSolarMinutes(0, input.longitudeDeg, input.date)
      const trueMinutes = clock + offset
      branch = branchOfClockMinutes(trueMinutes)
      minutes = trueMinutes
      trueSolarDate = addDays(input.date, Math.floor(trueMinutes / MINUTES_PER_DAY))
      // 只有「日柱与时柱都按」才让日级事实跟着真太阳时换日；「只时柱按」日柱仍按钟表日期。
      if (trueSolarMode === 'DAY_AND_HOUR') {
        baseDate = trueSolarDate
      }
      trueSolarApplied = true
    }
  }

  const lateZi = branch === '子' && isLateZiMinutes(minutes)
  let factsDate = baseDate
  let hourStemDate = baseDate
  if (lateZi && lateZiMode !== 'SAME_DAY') {
    // 晚子时的「当日」必须是该子时所在的真太阳日，而不是钟表日：
    // 「只时柱按」下钟表 00:30 可能落在前一日晚子时，若从钟表日起算会多滚一天。
    if (lateZiMode === 'NEXT_DAY') {
      factsDate = addDays(trueSolarDate, 1)
      hourStemDate = factsDate
    } else {
      hourStemDate = addDays(trueSolarDate, 1)
    }
  }
  // 口径是否「实际」改变了日柱日或时干日：结果与默认口径相同时不算生效。
  const lateZiApplied = factsDate !== baseDate || hourStemDate !== baseDate

  return {
    factsDate,
    hourBranch: branch,
    hourStemDate,
    clockProvided: true,
    lateZi,
    lateZiApplied,
    trueSolarApplied,
    inactive,
  }
}

/** 口径未生效时，供界面与导出展示的一行说明；全部生效时为空串。 */
export function courseHourNote(course: CourseHour): string {
  return course.inactive.join('；')
}

export interface KouJingOptions {
  lateZiMode?: LateZiMode
  trueSolarMode?: TrueSolarMode
  hourClock?: string | null
  longitudeDeg?: number | null
}

/**
 * 当前口径一行文案：择日页、报告页、桌面排盘与窗口/单日导出共用，三端同源。
 *
 * 换年、换月与时区缺口是本工具的固定口径（立春当日换年、交节当日换月、
 * 按东八区钟表时间且不做时区与夏令时校正），与开关无关，一并写清。
 */
export function kouJingLine(options: KouJingOptions = {}): string {
  const lateZiMode = options.lateZiMode ?? DEFAULT_LATE_ZI_MODE
  const trueSolarMode = options.trueSolarMode ?? DEFAULT_TRUE_SOLAR_MODE
  const hasClock = Boolean(options.hourClock)
  const hasLongitude = options.longitudeDeg !== null && options.longitudeDeg !== undefined

  const lateZi =
    lateZiMode === 'SAME_DAY'
      ? `晚子时＝${LATE_ZI_LABELS.SAME_DAY}`
      : hasClock
        ? `晚子时＝${LATE_ZI_LABELS[lateZiMode]}`
        : `晚子时＝${LATE_ZI_LABELS[lateZiMode]}（未填日课钟表时刻，无法区分早子时与晚子时，晚子时口径未生效）`

  let trueSolar = `真太阳时＝${TRUE_SOLAR_LABELS.OFF}（日柱与时柱按钟表时间）`
  if (trueSolarMode !== 'OFF') {
    const label = TRUE_SOLAR_LABELS[trueSolarMode]
    trueSolar = !hasLongitude
      ? `真太阳时＝${label}（未填经度，真太阳时口径未生效）`
      : !hasClock
        ? `真太阳时＝${label}（未填日课钟表时刻，真太阳时口径未生效）`
        : `真太阳时＝${label}`
  }

  return (
    `当前口径：${lateZi}；${trueSolar}；` +
    '换年＝立春当日（元运与年柱同源）；换月＝交节当日；' +
    '时区＝按东八区钟表时间，未做时区与夏令时校正。' +
    ZERI_KOUJING_BAZI_NOTE
  )
}
