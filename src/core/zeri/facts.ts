/**
 * Layer 1–2：预处理与历法事实层。
 * 只产出可核验的「事实」，不产出吉凶结论；五派规则包只能读这里的字段。
 */
import type { FiveElement, LuckyHourDetail, ZeRiCategory } from '../types'
import {
  ELEMENT_KE,
  ELEMENT_SHENG,
  GAN,
  GAN_ELEMENT,
  ZHI,
  ZHI_CLASH,
  ZHI_ELEMENT,
  nayinOfGanZhi,
} from '../constants/nayin60'
import { branchOfMountain, getMountain, oppositeMountain } from '../constants/shan24'
import type { MountainMeta } from '../constants/shan24'
import { analyzeDay, type DayShensha } from '../engines/shensha'
import { monthIndexFromZhi, solarOf, weekdayLabel } from '../utils/date'
import { solarLongitude } from '../astro/solar'

export interface Pillar {
  ganZhi: string
  stem: string
  branch: string
  stemElement: FiveElement
  branchElement: FiveElement
  nayin: string
  nayinElement: FiveElement
}

export interface DayFacts {
  date: string
  weekDay: string
  lunarText: string
  lunarMonth: number
  lunarDay: number
  isLunarLeapMonth: boolean
  pillars: {
    year: Pillar
    month: Pillar
    day: Pillar
    hour: Pillar | null
  }
  /** 节气月序：寅=1 … 丑=12 */
  monthIndex: number
  monthBranch: string
  season: number
  solarTerm: string | null
  zhiXing: string
  tianShen: string
  tianShenType: string
  tianShenLuck: string
  xiu: string
  xiuLuck: string
  pengZu: string[]
  jiShen: string[]
  xiongSha: string[]
  almanacYi: string[]
  almanacJi: string[]
  chongDesc: string
  chongShengXiao: string
  sha: string
  positions: {
    xi: string
    cai: string
    fu: string
    yangGui: string
    yinGui: string
    tai: string
  }
  /** 当日黄道吉时（时辰名） */
  luckyHours: string[]
  shensha: DayShensha
}

export interface SubjectInfo {
  label: string
  yearGanZhi: string
  branch: string
  stem: string
  nayinElement: FiveElement
}

export interface ZeriContext {
  category: ZeRiCategory
  /** 坐山（二十四山名） */
  mountShan: string
  mountMeta: MountainMeta
  facingMeta: MountainMeta
  /** 入首龙（阴宅用事；未采集时为 null，补龙规则将标记数据缺口） */
  incomingDragon: MountainMeta | null
  /** 主命/仙命列表 */
  subjects: SubjectInfo[]
  /** 日课时支；未指定时时柱相关规则跳过 */
  hourBranch: string | null
  /** 入宅是否伴随动土、修造、安门；为真时按兴工类恢复三煞占山等硬排除 */
  includesConstruction: boolean
  /** 坐山实际线度（用于玄空大卦抽爻与三煞占山判定） */
  sittingDeg: number
  /** 用事年份（玄空大卦按阳爻 9 年 / 阴爻 6 年的元运表取运，不用每运 20 年简化） */
  eventYear: number
  /** 玄空大卦爻位排列口径，流派分歧必须显式声明 */
  yaoOrder: 'ASC' | 'DESC'
  /** 真太阳时校正所需的经度（缺省不校正） */
  longitudeDeg: number | null
}

const HOUR_NAMES: Record<string, string> = {
  子: '子时(23-01)',
  丑: '丑时(01-03)',
  寅: '寅时(03-05)',
  卯: '卯时(05-07)',
  辰: '辰时(07-09)',
  巳: '巳时(09-11)',
  午: '午时(11-13)',
  未: '未时(13-15)',
  申: '申时(15-17)',
  酉: '酉时(17-19)',
  戌: '戌时(19-21)',
  亥: '亥时(21-23)',
}

/** 五鼠遁日上起时：甲己还加甲，乙庚丙作初，丙辛从戊起，丁壬庚子居，戊癸壬子是真途。 */
export function hourPillarOf(dayStem: string, hourBranch: string): string {
  const dayIndex = GAN.indexOf(dayStem as (typeof GAN)[number])
  const branchIndex = ZHI.indexOf(hourBranch as (typeof ZHI)[number])
  if (dayIndex < 0 || branchIndex < 0) throw new Error(`无效日干/时支: ${dayStem} ${hourBranch}`)
  const startStem = (dayIndex % 5) * 2
  return `${GAN[(startStem + branchIndex) % 10]}${hourBranch}`
}

function buildPillar(ganZhi: string): Pillar {
  const stem = ganZhi[0]
  const branch = ganZhi[1]
  const nayin = nayinOfGanZhi(ganZhi)
  return {
    ganZhi,
    stem,
    branch,
    stemElement: GAN_ELEMENT[stem],
    branchElement: ZHI_ELEMENT[branch],
    nayin: nayin.name,
    nayinElement: nayin.element,
  }
}

/**
 * 由日期（可选时支）构造历法事实。
 *
 * `hourStemDate` 是时干来源日：夜子时单列口径下时柱按次日日干起，其余情况缺省＝`date`。
 * 缺省时行为与此前逐字节相同。
 */
export function buildFacts(
  date: string,
  hourBranch: string | null = null,
  hourStemDate?: string,
): DayFacts {
  const solar = solarOf(date)
  const lunar = solar.getLunar()
  const shensha = analyzeDay(date)
  const dayGanZhi = lunar.getDayInGanZhi()
  const hourStem =
    hourStemDate && hourStemDate !== date
      ? solarOf(hourStemDate).getLunar().getDayInGanZhi()[0]
      : dayGanZhi[0]
  const hourGanZhi = hourBranch ? hourPillarOf(hourStem, hourBranch) : null
  const term = lunar.getJieQi()
  // 月柱必须与 monthBranchForDate 的「交节当日即换月」同口径。
  // lunar 的 getMonthInGanZhiExact() 按交节**时刻**切换，与本项目口径在每个交节日都不同
  // （实测 2026–2030 共 60 天不一致），会让三合/正五行/斗首用旧月柱而建除/月破/三煞用新月支。
  const monthPillarGanZhi = lunar.getMonthInGanZhi()

  return {
    date,
    weekDay: weekdayLabel(date),
    lunarText: lunar.toString(),
    lunarMonth: lunar.getMonth(),
    lunarDay: lunar.getDay(),
    isLunarLeapMonth: lunar.getMonth() < 0,
    pillars: {
      year: buildPillar(shensha.yearGanZhi),
      month: buildPillar(monthPillarGanZhi),
      day: buildPillar(dayGanZhi),
      hour: hourGanZhi ? buildPillar(hourGanZhi) : null,
    },
    monthIndex: monthIndexFromZhi(shensha.monthBranch),
    monthBranch: shensha.monthBranch,
    season: shensha.season,
    solarTerm: term || null,
    zhiXing: shensha.zhiXing,
    tianShen: lunar.getDayTianShen(),
    tianShenType: lunar.getDayTianShenType(),
    tianShenLuck: lunar.getDayTianShenLuck(),
    xiu: lunar.getXiu(),
    xiuLuck: lunar.getXiuLuck(),
    pengZu: [lunar.getPengZuGan(), lunar.getPengZuZhi()],
    jiShen: lunar.getDayJiShen(),
    xiongSha: lunar.getDayXiongSha(),
    almanacYi: lunar.getDayYi(),
    almanacJi: lunar.getDayJi(),
    chongDesc: lunar.getDayChongDesc(),
    chongShengXiao: lunar.getDayChongShengXiao(),
    sha: lunar.getDaySha(),
    positions: {
      xi: lunar.getDayPositionXi(),
      cai: lunar.getDayPositionCai(),
      fu: lunar.getDayPositionFu(),
      yangGui: lunar.getDayPositionYangGui(),
      yinGui: lunar.getDayPositionYinGui(),
      tai: lunar.getDayPositionTai(),
    },
    luckyHours: lunar
      .getTimes()
      .filter((time) => time.getTianShenLuck() === '吉')
      .slice(0, 6)
      .map((time) => `${time.getZhi()}时`),
    shensha,
  }
}

export function hourBranchName(branch: string): string {
  return HOUR_NAMES[branch] ?? `${branch}时`
}

/** 日课四柱中出现的地支集合（含时支）。 */
export function courseBranches(facts: DayFacts): string[] {
  const list = [
    facts.pillars.year.branch,
    facts.pillars.month.branch,
    facts.pillars.day.branch,
  ]
  if (facts.pillars.hour) list.push(facts.pillars.hour.branch)
  return list
}

export function courseStems(facts: DayFacts): string[] {
  const list = [
    facts.pillars.year.stem,
    facts.pillars.month.stem,
    facts.pillars.day.stem,
  ]
  if (facts.pillars.hour) list.push(facts.pillars.hour.stem)
  return list
}

/** 三合局：局名 → 所需三支（申子辰水、亥卯未木、寅午戌火、巳酉丑金）。 */
export const SAN_HE_FRAMES: Array<{ element: FiveElement; members: string[] }> = [
  { element: '水', members: ['申', '子', '辰'] },
  { element: '木', members: ['亥', '卯', '未'] },
  { element: '火', members: ['寅', '午', '戌'] },
  { element: '金', members: ['巳', '酉', '丑'] },
]

export interface SanHeFrameHit {
  element: FiveElement
  members: string[]
  /** 日课地支命中该局的支数（0–3） */
  hitCount: number
  missing: string[]
  /** 三支齐现才算成局；两支为半合 */
  complete: boolean
}

/**
 * 列出日课地支命中的全部三合局（含半合），按「完整局优先」排序。
 *
 * 旧实现只返回**第一个** `hitCount >= 2` 的局，带来两个问题：
 * 1. 半合被当成完整局：调用方按 `element` 给旺/相/克满额评分，
 *    而规格明确「缺一为待」；
 * 2. 结果依赖 `SAN_HE_FRAMES` 的表顺序：四柱若同时有两个半合，
 *    返回哪个局是任意的。
 *
 * 现在把「命中几支、是否成局」显式交给调用方，由调用方决定怎么用。
 */
export function sanHeFrames(branches: string[]): SanHeFrameHit[] {
  return SAN_HE_FRAMES.map((frame) => {
    const hit = frame.members.filter((item) => branches.includes(item))
    return {
      element: frame.element,
      members: frame.members,
      hitCount: hit.length,
      missing: frame.members.filter((item) => !branches.includes(item)),
      complete: hit.length === 3,
    }
  })
    .filter((frame) => frame.hitCount >= 2)
    .sort((a, b) => Number(b.complete) - Number(a.complete) || b.hitCount - a.hitCount)
}

export function sixHarmonyPartner(branch: string): string | null {
  const pairs: Record<string, string> = {
    子: '丑', 丑: '子', 寅: '亥', 亥: '寅', 卯: '戌', 戌: '卯',
    辰: '酉', 酉: '辰', 巳: '申', 申: '巳', 午: '未', 未: '午',
  }
  return pairs[branch] ?? null
}

export function elementRelation(from: FiveElement, to: FiveElement): string {
  if (from === to) return '比和'
  if (ELEMENT_SHENG[from] === to) return '生'
  if (ELEMENT_SHENG[to] === from) return '被生'
  if (ELEMENT_KE[from] === to) return '克'
  if (ELEMENT_KE[to] === from) return '被克'
  return '无关'
}

export function clashOf(branch: string): string {
  return ZHI_CLASH[branch]
}

/** 真太阳时：地方平时按经度修正，再叠加均时差；均时差来自太阳视黄经算法。 */
export function trueSolarMinutes(
  clockMinutes: number,
  longitudeDeg: number,
  date: string
): { offset: number; value: number } {
  const localMean = (longitudeDeg - 120) * 4
  const { equationOfTimeMinutes } = solarLongitude(date)
  const offset = localMean + equationOfTimeMinutes
  return { offset, value: clockMinutes + offset }
}

/** 经度合法范围（东经，度）：中国最西约 73°、最东约 135°，取 70–140 留余量。 */
export const LONGITUDE_MIN = 70
export const LONGITUDE_MAX = 140

export type LongitudeParse =
  | { ok: true; value: number | null }
  | { ok: false; error: string }

/**
 * 解析经度输入文本。
 *
 * 留空＝未提供（null），保持现状行为；非法一律报错，不截断、不静默改写——
 * 超范围被悄悄夹到边界会让用户以为填对了。统一保留一位小数。
 */
export function parseLongitude(text: string): LongitudeParse {
  const trimmed = text.trim()
  if (!trimmed) return { ok: true, value: null }
  if (!/^\d+(\.\d+)?$/.test(trimmed)) {
    return { ok: false, error: '经度须为东经度数（数字，可带一位小数），例如 104.1' }
  }
  const value = Number(trimmed)
  if (!Number.isFinite(value)) return { ok: false, error: '经度不是有效数字' }
  if (value < LONGITUDE_MIN || value > LONGITUDE_MAX) {
    return {
      ok: false,
      error: `经度需在东经 ${LONGITUDE_MIN}°–${LONGITUDE_MAX}° 之间（覆盖中国全境），请核对后重填`,
    }
  }
  return { ok: true, value: Math.round(value * 10) / 10 }
}

/** 时辰在真太阳时下的起点（分钟，自当日 00:00 起算）；子时跨午夜，起点在 23:00。 */
const BRANCH_TRUE_SOLAR_START: Record<string, number> = {
  子: 23 * 60,
  丑: 1 * 60,
  寅: 3 * 60,
  卯: 5 * 60,
  辰: 7 * 60,
  巳: 9 * 60,
  午: 11 * 60,
  未: 13 * 60,
  申: 15 * 60,
  酉: 17 * 60,
  戌: 19 * 60,
  亥: 21 * 60,
}

const MINUTES_PER_DAY = 24 * 60
const SHIFT_LABEL: Record<number, string> = { [-1]: '前一日 ', 0: '', 1: '次日 ' }

/** 分钟数（自当日 00:00 起，可为负或超过一日）→ 当日内的分钟数。 */
function minutesInDay(minutes: number): number {
  return ((minutes % MINUTES_PER_DAY) + MINUTES_PER_DAY) % MINUTES_PER_DAY
}

/**
 * 钟表或真太阳时的分钟数 → 时支。子时跨午夜：23:00–01:00 都算子时。
 *
 * 与 `BRANCH_TRUE_SOLAR_START` 同一张起点的逆运算，时辰划分只此一处。
 */
export function branchOfClockMinutes(minutes: number): string {
  const inDay = minutesInDay(minutes)
  if (inDay >= 23 * 60 || inDay < 60) return '子'
  return ZHI[Math.floor((inDay - 60) / 120) + 1]
}

/** 是否晚子时（23:00–24:00）：子时的后半段；早子时（00:00–01:00）不算。 */
export function isLateZiMinutes(minutes: number): boolean {
  return minutesInDay(minutes) >= 23 * 60
}

function clockOf(minutes: number): { clock: string; shift: -1 | 0 | 1 } {
  const rounded = Math.round(minutes)
  const shift = Math.floor(rounded / MINUTES_PER_DAY)
  const inDay = ((rounded % MINUTES_PER_DAY) + MINUTES_PER_DAY) % MINUTES_PER_DAY
  const hh = String(Math.floor(inDay / 60)).padStart(2, '0')
  const mm = String(inDay % 60).padStart(2, '0')
  const clamped = (shift < 0 ? -1 : shift > 0 ? 1 : 0) as -1 | 0 | 1
  return { clock: `${hh}:${mm}`, shift: clamped }
}

/**
 * 吉时换算明细：时支 + 真太阳时时段 + 北京时间钟表区间。
 *
 * offset 一律取自 `trueSolarMinutes`，不另写一套均时差；钟表时间 = 真太阳时 − offset。
 * 未提供经度时不换算（`converted` 为假），界面只显示时支并注明，避免冒充当地时间。
 * 跨午夜时两端各自带日期偏移，不会出现「结束早于开始」的裸区间。
 */
export function luckyHourDetailsOf(
  facts: DayFacts,
  longitudeDeg: number | null,
): LuckyHourDetail[] {
  const offset =
    longitudeDeg === null ? null : trueSolarMinutes(0, longitudeDeg, facts.date).offset
  const details: LuckyHourDetail[] = []
  for (const entry of facts.luckyHours) {
    const branch = entry.replace('时', '')
    const start = BRANCH_TRUE_SOLAR_START[branch]
    // 不认识的时支直接跳过，不编区间
    if (start === undefined) continue
    const end = start + 120
    const trueStart = clockOf(start)
    const trueEnd = clockOf(end)
    const trueSolarRange =
      `${trueStart.clock}–` +
      `${trueEnd.shift === trueStart.shift ? '' : SHIFT_LABEL[trueEnd.shift]}${trueEnd.clock}`
    if (offset === null) {
      details.push({
        branch,
        label: `${branch}时`,
        trueSolarRange,
        clockStart: null,
        clockEnd: null,
        startDayShift: 0,
        endDayShift: 0,
        converted: false,
      })
      continue
    }
    const clockStart = clockOf(start - offset)
    const clockEnd = clockOf(end - offset)
    details.push({
      branch,
      label: `${branch}时`,
      trueSolarRange,
      clockStart: clockStart.clock,
      clockEnd: clockEnd.clock,
      startDayShift: clockStart.shift,
      endDayShift: clockEnd.shift,
      converted: true,
    })
  }
  return details
}

/** 吉时行文案：拼装只此一处，择日页、报告页与桌面端共用。 */
export function luckyHourText(details: LuckyHourDetail[]): string {
  if (!details.length) return '未注'
  return details
    .map((detail) => {
      if (!detail.converted) return `${detail.label}（未填经度，未换算钟表时间）`
      const start = `${SHIFT_LABEL[detail.startDayShift]}${detail.clockStart}`
      const end =
        detail.endDayShift === detail.startDayShift
          ? `${detail.clockEnd}`
          : `${SHIFT_LABEL[detail.endDayShift]}${detail.clockEnd}`
      return `${detail.label}（北京时间约 ${start}–${end}）`
    })
    .join('；')
}

export function facingOf(mountName: string): MountainMeta {
  return oppositeMountain(mountName)
}

export function mountBranchOf(mountName: string): string | null {
  return branchOfMountain(mountName)
}

export function contextFor(options: {
  category: ZeRiCategory
  mountShan: string
  incomingDragon?: string | null
  subjects?: SubjectInfo[]
  hourBranch?: string | null
  includesConstruction?: boolean
  sittingDeg?: number
  eventYear: number
  yaoOrder?: 'ASC' | 'DESC'
  longitudeDeg?: number | null
}): ZeriContext {
  const mountMeta = getMountain(options.mountShan)
  return {
    category: options.category,
    mountShan: options.mountShan,
    mountMeta,
    facingMeta: oppositeMountain(options.mountShan),
    incomingDragon: options.incomingDragon ? getMountain(options.incomingDragon) : null,
    subjects: options.subjects ?? [],
    hourBranch: options.hourBranch ?? null,
    includesConstruction: options.includesConstruction ?? false,
    sittingDeg: options.sittingDeg ?? mountMeta.centerDeg,
    eventYear: options.eventYear,
    yaoOrder: options.yaoOrder ?? 'ASC',
    longitudeDeg: options.longitudeDeg ?? null,
  }
}
