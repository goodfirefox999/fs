/**
 * B2 口径面板回归锁。
 *
 * 钉住：晚子时三选项、真太阳时三选项、玄空元运立春归属、
 * 经度与钟表时刻留空时的降级与明示、口径行三端同源、默认口径不变性。
 */
import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { buildZeRi } from '@core/engines/zeri'
import { evaluateDay } from '@core/zeri/evaluate'
import {
  branchOfClockMinutes,
  buildFacts,
  contextFor,
  hourPillarOf,
  isLateZiMinutes,
  trueSolarMinutes,
} from '@core/zeri/facts'
import {
  DEFAULT_LATE_ZI_MODE,
  DEFAULT_TRUE_SOLAR_MODE,
  kouJingLine,
  parseHourClock,
  resolveCourseHour,
} from '@core/zeri/koujing'
import { evaluateXuanKongDaGua } from '@core/zeri/packs/xuankongDagua'
import {
  periodForDate,
  periodForEvent,
  periodFromYear,
  periodSourceNote,
} from '@core/engines/xuankong'
import { addDays, liChunYearOfDate, solarOf } from '@core/utils/date'
import type { ZeRiQuery } from '@core/types'
import { canonicalize, sha256Hex } from '@core/archive'
import {
  WORKBENCH_SCHEMA_VERSION,
  migrateWorkbenchArchive,
  workbenchInputHash,
  workbenchInputPayload,
} from '@desktop/archive/model'
import { createState, toEvaluationInput, toQuery } from '@desktop/workbench'
import { renderReportHtml } from '@desktop/report/html'
import { renderWindowReportHtml } from '@desktop/report/window'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const DATE = '2026-03-01'
const CHENGDU = 104.1

const dayGanZhiOf = (date: string) => solarOf(date).getLunar().getDayInGanZhi()

function evaluate(options: {
  date?: string
  hourBranch?: string | null
  hourClock?: string | null
  lateZiMode?: 'SAME_DAY' | 'NEXT_DAY' | 'NIGHT_ZI'
  trueSolarMode?: 'OFF' | 'DAY_AND_HOUR' | 'HOUR_ONLY'
  longitudeDeg?: number | null
}) {
  return evaluateDay({
    date: options.date ?? DATE,
    category: 'YANG_RUZHAI',
    mountShan: '子',
    eventYear: 2026,
    hourBranch: options.hourBranch ?? null,
    hourClock: options.hourClock ?? null,
    lateZiMode: options.lateZiMode,
    trueSolarMode: options.trueSolarMode,
    longitudeDeg: options.longitudeDeg ?? null,
  })
}

const BASE: ZeRiQuery = {
  startDate: DATE,
  daysCount: 60,
  category: 'YANG_RUZHAI',
  mountShan: '午',
  familyBirths: [{ date: '1990-06-15', gender: 'M' }],
  eventYear: 2026,
  maxResults: 20,
}

describe('钟表时刻与时辰划分', () => {
  it('解析 HH:mm；格式或范围非法一律报错，不猜', () => {
    expect(parseHourClock('23:30')).toBe(23 * 60 + 30)
    expect(parseHourClock('00:00')).toBe(0)
    expect(parseHourClock(' 07:05 ')).toBe(7 * 60 + 5)
    for (const bad of ['24:00', '23:60', '23:5', 'abc', '', '12:00:00']) {
      expect(() => parseHourClock(bad), `${bad} 应被拒绝`).toThrow()
    }
  })

  it('子时跨午夜：23:00–01:00 都是子；晚子时只认 23:00–24:00', () => {
    expect(branchOfClockMinutes(23 * 60)).toBe('子')
    expect(branchOfClockMinutes(23 * 60 + 59)).toBe('子')
    expect(branchOfClockMinutes(0)).toBe('子')
    expect(branchOfClockMinutes(59)).toBe('子')
    expect(branchOfClockMinutes(60)).toBe('丑')
    expect(branchOfClockMinutes(22 * 60 + 59)).toBe('亥')
    expect(branchOfClockMinutes(11 * 60)).toBe('午')

    expect(isLateZiMinutes(23 * 60)).toBe(true)
    expect(isLateZiMinutes(23 * 60 + 59)).toBe(true)
    expect(isLateZiMinutes(0)).toBe(false)
    expect(isLateZiMinutes(59)).toBe(false)
    // 跨日：次日 23:30 仍是晚子时，前一日 23:30 同理
    expect(isLateZiMinutes(23 * 60 + 30 + 1440)).toBe(true)
    expect(isLateZiMinutes(23 * 60 + 30 - 1440)).toBe(true)
  })
})

describe('晚子时三选项（23:30 日课）', () => {
  const day = dayGanZhiOf(DATE)
  const next = dayGanZhiOf(addDays(DATE, 1))

  it('归当日（默认）：日柱当日，时柱按当日日干起', () => {
    const result = evaluate({ hourClock: '23:30' })
    expect(result.course.factsDate).toBe(DATE)
    expect(result.course.hourStemDate).toBe(DATE)
    expect(result.course.lateZi).toBe(true)
    expect(result.course.lateZiApplied).toBe(false)
    expect(result.facts.pillars.day.ganZhi).toBe(day)
    expect(result.facts.pillars.hour?.ganZhi).toBe(hourPillarOf(day[0], '子'))
  })

  it('归次日：日课整体按次日论', () => {
    const result = evaluate({ hourClock: '23:30', lateZiMode: 'NEXT_DAY' })
    expect(result.course.factsDate).toBe(addDays(DATE, 1))
    expect(result.course.lateZiApplied).toBe(true)
    expect(result.facts.pillars.day.ganZhi).toBe(next)
    expect(result.facts.pillars.hour?.ganZhi).toBe(hourPillarOf(next[0], '子'))
    expect(result.facts.date).toBe(addDays(DATE, 1))
  })

  it('夜子时单列：日柱当日，时柱按次日日干起', () => {
    const result = evaluate({ hourClock: '23:30', lateZiMode: 'NIGHT_ZI' })
    expect(result.course.factsDate).toBe(DATE)
    expect(result.course.hourStemDate).toBe(addDays(DATE, 1))
    expect(result.facts.pillars.day.ganZhi).toBe(day)
    expect(result.facts.pillars.hour?.ganZhi).toBe(hourPillarOf(next[0], '子'))
    expect(result.facts.pillars.hour?.branch).toBe('子')
  })

  it('早子时（00:30）不落晚子时：三个选项结果相同', () => {
    const same = evaluate({ hourClock: '00:30' })
    const nextDay = evaluate({ hourClock: '00:30', lateZiMode: 'NEXT_DAY' })
    const nightZi = evaluate({ hourClock: '00:30', lateZiMode: 'NIGHT_ZI' })
    expect(same.course.lateZi).toBe(false)
    expect(nextDay.course.factsDate).toBe(DATE)
    expect(nightZi.course.hourStemDate).toBe(DATE)
    expect(JSON.stringify(nextDay.facts)).toBe(JSON.stringify(same.facts))
    expect(JSON.stringify(nightZi.facts)).toBe(JSON.stringify(same.facts))
  })

  it('填了钟表时刻后时支按时辰推算，hourBranch 不再参与', () => {
    const result = evaluate({ hourBranch: '午', hourClock: '23:30' })
    expect(result.course.hourBranch).toBe('子')
    expect(result.facts.pillars.hour?.branch).toBe('子')
  })

  it('未填钟表时刻：沿用时支输入，开关不生效并写明原因', () => {
    const result = evaluate({
      hourBranch: '子',
      lateZiMode: 'NEXT_DAY',
      trueSolarMode: 'DAY_AND_HOUR',
      longitudeDeg: CHENGDU,
    })
    expect(result.course.clockProvided).toBe(false)
    expect(result.course.factsDate).toBe(DATE)
    expect(result.course.inactive).toContain(
      '未填日课钟表时刻，无法区分早子时与晚子时，晚子时口径未生效',
    )
    expect(result.course.inactive).toContain('未填日课钟表时刻，真太阳时口径未生效')
    expect(result.facts.pillars.day.ganZhi).toBe(day)
    expect(result.facts.pillars.hour?.ganZhi).toBe(hourPillarOf(day[0], '子'))
  })

  it('未指定时支且未填钟表时刻：仍无时柱（现行行为）', () => {
    const result = evaluate({})
    expect(result.facts.pillars.hour).toBeNull()
    expect(result.course.hourBranch).toBeNull()
  })

  it('口径会改变依赖时支的判定（时支冲日支＝日破）', () => {
    // 找一个「次日日支为午、当日日支不是午」的日期：晚子时归次日时子时冲午日支
    let target = ''
    for (let offset = 0; offset < 60 && !target; offset++) {
      const date = addDays(DATE, offset)
      if (dayGanZhiOf(addDays(date, 1))[1] === '午' && dayGanZhiOf(date)[1] !== '午') {
        target = date
      }
    }
    expect(target, '60 天内应能找到次日日支为午的日期').toBeTruthy()
    const same = evaluate({ date: target, hourClock: '23:30' })
    const nextDay = evaluate({ date: target, hourClock: '23:30', lateZiMode: 'NEXT_DAY' })
    expect(same.dasha.hits.some((hit) => hit.ruleId === 'D3_RI_PO')).toBe(false)
    expect(nextDay.dasha.hits.some((hit) => hit.ruleId === 'D3_RI_PO')).toBe(true)
  })
})

describe('真太阳时三选项（成都 104.1 跨日）', () => {
  const offset = trueSolarMinutes(0, CHENGDU, DATE).offset

  it('offset 为负：钟表 00:30 的真太阳时落在前一日晚子时', () => {
    expect(offset).toBeLessThan(-60)
    expect(branchOfClockMinutes(30 + offset)).toBe('子')
    expect(isLateZiMinutes(30 + offset)).toBe(true)
  })

  it('不按（默认）：日柱与时柱都按钟表时间', () => {
    const result = evaluate({ hourClock: '00:30', longitudeDeg: CHENGDU })
    expect(result.course.trueSolarApplied).toBe(false)
    expect(result.course.factsDate).toBe(DATE)
    expect(result.facts.pillars.day.ganZhi).toBe(dayGanZhiOf(DATE))
    expect(result.facts.pillars.hour?.branch).toBe('子')
  })

  it('日柱与时柱都按：跨日时日柱随真太阳时换到前一日', () => {
    const result = evaluate({
      hourClock: '00:30',
      longitudeDeg: CHENGDU,
      trueSolarMode: 'DAY_AND_HOUR',
    })
    expect(result.course.trueSolarApplied).toBe(true)
    expect(result.course.factsDate).toBe(addDays(DATE, -1))
    expect(result.facts.pillars.day.ganZhi).toBe(dayGanZhiOf(addDays(DATE, -1)))
    expect(result.facts.pillars.hour?.branch).toBe('子')
  })

  it('只时柱按：日柱仍按钟表日期，时支按真太阳时', () => {
    const result = evaluate({
      hourClock: '10:00',
      longitudeDeg: CHENGDU,
      trueSolarMode: 'HOUR_ONLY',
    })
    expect(result.course.factsDate).toBe(DATE)
    expect(result.facts.pillars.day.ganZhi).toBe(dayGanZhiOf(DATE))
    expect(result.facts.pillars.hour?.branch).toBe(branchOfClockMinutes(10 * 60 + offset))
    expect(result.facts.pillars.hour?.branch).not.toBe('巳')
  })

  it('只时柱按 + 真太阳时跨日 + 晚子时：日课日从真太阳日起算，不再多滚一天', () => {
    // 成都 00:30 的真太阳时落在前一日晚子时（钟表日与真太阳日相差一天）
    expect(branchOfClockMinutes(30 + offset)).toBe('子')
    expect(isLateZiMinutes(30 + offset)).toBe(true)

    const next = evaluate({
      hourClock: '00:30',
      longitudeDeg: CHENGDU,
      trueSolarMode: 'HOUR_ONLY',
      lateZiMode: 'NEXT_DAY',
    })
    // 旧实现从钟表日再 +1，得到 DATE+1；正确结果应回到钟表当日（真太阳日的次日）
    expect(next.course.factsDate).toBe(DATE)
    expect(next.course.hourStemDate).toBe(DATE)
    expect(next.course.lateZiApplied).toBe(false)
    expect(next.facts.pillars.day.ganZhi).toBe(dayGanZhiOf(DATE))
    expect(next.facts.pillars.hour?.branch).toBe('子')
    expect(next.facts.pillars.hour?.ganZhi).toBe(hourPillarOf(dayGanZhiOf(DATE)[0], '子'))

    const night = evaluate({
      hourClock: '00:30',
      longitudeDeg: CHENGDU,
      trueSolarMode: 'HOUR_ONLY',
      lateZiMode: 'NIGHT_ZI',
    })
    // 日柱按钟表日；时干仍按钟表当日日干起（旧实现按钟表次日，多跳一天）
    expect(night.course.factsDate).toBe(DATE)
    expect(night.course.hourStemDate).toBe(DATE)
    expect(night.facts.pillars.hour?.ganZhi).toBe(hourPillarOf(dayGanZhiOf(DATE)[0], '子'))
  })

  it('经度留空：真太阳时口径不生效，明示原因且结果与不按完全一致', () => {
    const off = evaluate({ hourClock: '10:00' })
    const degraded = evaluate({ hourClock: '10:00', trueSolarMode: 'HOUR_ONLY' })
    expect(degraded.course.trueSolarApplied).toBe(false)
    expect(degraded.course.inactive).toContain('未填经度，真太阳时口径未生效')
    expect(JSON.stringify(degraded.facts)).toBe(JSON.stringify(off.facts))
  })

  it('resolveCourseHour：钟表时刻留空时两个开关都不生效', () => {
    const course = resolveCourseHour({
      date: DATE,
      hourBranch: '子',
      lateZiMode: 'NIGHT_ZI',
      trueSolarMode: 'HOUR_ONLY',
      longitudeDeg: CHENGDU,
    })
    expect(course.clockProvided).toBe(false)
    expect(course.lateZiApplied).toBe(false)
    expect(course.trueSolarApplied).toBe(false)
    expect(course.inactive.length).toBe(2)
  })
})

describe('玄空元运跟立春口径', () => {
  it('2024 立春前八运、立春后九运', () => {
    expect(liChunYearOfDate('2024-02-03')).toBe(2023)
    expect(liChunYearOfDate('2024-02-04')).toBe(2024)
    expect(periodForDate('2024-02-03')).toBe(8)
    expect(periodForDate('2024-02-04')).toBe(9)
    // 年号口径本身不变（只有年号时仍按年号取）
    expect(periodFromYear(2024)).toBe(9)
  })

  it('用事年 + 用事日期：日期在用事年内才按立春归属，否则按年号', () => {
    expect(periodForEvent(2024, '2024-02-03')).toBe(8)
    expect(periodForEvent(2024, '2024-02-04')).toBe(9)
    expect(periodForEvent(2024, null)).toBe(9)
    expect(periodForEvent(2024, '2023-12-01')).toBe(9)
    expect(periodSourceNote(2024, '2024-02-03')).toContain('2024-02-03')
    expect(periodSourceNote(2024, '2024-02-03')).toContain('8 运')
    expect(periodSourceNote(2024, null)).toContain('未做立春归属')
  })

  it('择日玄空大卦：日课日期在立春前取上一年的运', () => {
    const yunOf = (date: string) =>
      evaluateXuanKongDaGua(
        buildFacts(date, null),
        contextFor({ category: 'YANG_RUZHAI', mountShan: '子', eventYear: 2024 }),
      ).extras?.event_yun
    expect(yunOf('2017-01-15')).toBe(8)
    expect(yunOf('2017-02-05')).toBe(9)
  })
})

describe('默认口径不变性', () => {
  it('缺省与显式默认值的扫描结果逐字节相同', () => {
    const implicit = buildZeRi(BASE)
    const explicit = buildZeRi({
      ...BASE,
      hourClock: null,
      lateZiMode: DEFAULT_LATE_ZI_MODE,
      trueSolarMode: DEFAULT_TRUE_SOLAR_MODE,
    })
    expect(JSON.stringify(explicit)).toBe(JSON.stringify(implicit))
  })

  it('默认开关不产生逐日口径提示', () => {
    const result = buildZeRi(BASE)
    expect(result.pool.length).toBeGreaterThan(0)
    for (const item of result.pool) {
      expect(item.warnings.some((text) => text.includes('按当前口径'))).toBe(false)
    }
  })

  it('晚子时归次日：候选日逐日写明取日，且日柱确实是次日', () => {
    const result = buildZeRi({
      ...BASE,
      hourClock: '23:30',
      lateZiMode: 'NEXT_DAY',
    })
    expect(result.pool.length).toBeGreaterThan(0)
    for (const item of result.pool) {
      const shifted = addDays(item.solarDate, 1)
      expect(item.warnings.some((text) => text.includes(`本日日课取 ${shifted}`))).toBe(true)
      expect(item.ganZhi).toBe(dayGanZhiOf(shifted))
    }
  })
})

describe('桌面档案 v3：口径字段、迁移与哈希', () => {
  /** v2 形态的 state（比 v1 多 `longitudeDeg`）。 */
  function v2State(): Record<string, unknown> {
    return {
      category: 'YANG_RUZHAI',
      mountShan: '子',
      sittingDeg: 0,
      startDate: '2026-03-01',
      daysCount: 90,
      hourBranch: '',
      incomingDragon: '',
      subjects: [],
      deceased: [],
      sanShaMode: 'year_month',
      chongSangMode: 'warn',
      jinShenMode: 'reject',
      folkMode: 'reject',
      includesConstruction: false,
      onlyHuangDao: false,
      avoidXiuXiong: false,
      yaoOrder: 'ASC',
      longitudeDeg: null,
    }
  }

  /** v2 档案的 payload 形态：经度留空不进 payload，所以与 v1 的 18 个字段逐字节相同。 */
  function v2Payload(): Record<string, unknown> {
    const payload = v2State()
    delete payload.longitudeDeg
    return payload
  }

  function v2Archive() {
    const state = v2State()
    const inputHash = sha256Hex(canonicalize(v2Payload()))
    return {
      id: 'w_v2_1',
      schemaVersion: 2,
      title: 'v2 档案',
      createdAt: 1,
      updatedAt: 1,
      inputHash,
      rulePackVersion: '1.0.0',
      state,
      lastEvaluation: {
        inputHash,
        rulePackVersion: '1.0.0',
        verdict: '有候选',
        excludedDays: 12,
        totalDays: 90,
        evaluatedAt: 1,
      },
    }
  }

  it('当前版本号已升到 3', () => {
    expect(WORKBENCH_SCHEMA_VERSION).toBe(3)
  })

  it('默认口径不进 payload：v2 档案迁移后哈希不变、旧快照保留', () => {
    const raw = v2Archive()
    const migrated = migrateWorkbenchArchive(raw)
    expect(migrated.schemaVersion).toBe(3)
    expect(migrated.state.hourClock).toBe('')
    expect(migrated.state.lateZiMode).toBe('SAME_DAY')
    expect(migrated.state.trueSolarMode).toBe('OFF')
    expect(migrated.inputHash).toBe(raw.inputHash)
    expect(migrated.lastEvaluation?.verdict).toBe('有候选')
  })

  it('默认状态的 payload 不含三个口径字段，哈希与 v2 形态逐字节相同', () => {
    const state = createState()
    state.startDate = '2026-03-01'
    state.mountShan = '子'
    state.sittingDeg = 0
    state.daysCount = 90
    state.subjects = []
    state.deceased = []
    const payload = workbenchInputPayload(state)
    expect(payload.hourClock).toBeUndefined()
    expect(payload.lateZiMode).toBeUndefined()
    expect(payload.trueSolarMode).toBeUndefined()
    expect(workbenchInputHash(state)).toBe(sha256Hex(canonicalize(v2Payload())))
  })

  it('偏离默认口径才进 payload：哈希变，恢复默认后回到原哈希', () => {
    const state = createState()
    const base = workbenchInputHash(state)
    state.lateZiMode = 'NEXT_DAY'
    expect(workbenchInputPayload(state).lateZiMode).toBe('NEXT_DAY')
    expect(workbenchInputHash(state)).not.toBe(base)
    state.lateZiMode = 'SAME_DAY'
    state.trueSolarMode = 'HOUR_ONLY'
    expect(workbenchInputHash(state)).not.toBe(base)
    state.trueSolarMode = 'OFF'
    state.hourClock = '23:30'
    expect(workbenchInputPayload(state).hourClock).toBe('23:30')
    expect(workbenchInputHash(state)).not.toBe(base)
    state.hourClock = ''
    expect(workbenchInputHash(state)).toBe(base)
  })

  it('口径字段进入查询与单日评估输入', () => {
    const state = createState()
    state.hourClock = '23:30'
    state.lateZiMode = 'NIGHT_ZI'
    state.trueSolarMode = 'HOUR_ONLY'
    expect(toQuery(state).hourClock).toBe('23:30')
    expect(toQuery(state).lateZiMode).toBe('NIGHT_ZI')
    expect(toQuery(state).trueSolarMode).toBe('HOUR_ONLY')
    const input = toEvaluationInput(state, '2026-03-01')
    expect(input.hourClock).toBe('23:30')
    expect(input.lateZiMode).toBe('NIGHT_ZI')
    expect(input.trueSolarMode).toBe('HOUR_ONLY')
  })

  it('非法口径值在归一化时报错，不静默降级', () => {
    const badClock = { ...v2Archive(), schemaVersion: 3, state: { ...v2State(), hourClock: '25:00' } }
    expect(() => migrateWorkbenchArchive(badClock)).toThrow()
    const badMode = {
      ...v2Archive(),
      schemaVersion: 3,
      state: { ...v2State(), lateZiMode: 'WHATEVER' },
    }
    expect(() => migrateWorkbenchArchive(badMode)).toThrow()
  })

  it('更高版本被拒绝', () => {
    expect(() => migrateWorkbenchArchive({ ...v2Archive(), schemaVersion: 4 })).toThrow(/更高版本/)
  })
})

describe('口径明示：三端同源同文案', () => {
  const line = kouJingLine({})

  it('默认口径行写清五项', () => {
    expect(line).toContain('晚子时＝归当日')
    expect(line).toContain('真太阳时＝不按真太阳时')
    expect(line).toContain('换年＝立春当日')
    expect(line).toContain('换月＝交节当日')
    expect(line).toContain('未做时区与夏令时校正')
    // 反向明示：择日历日口径 vs 八字盲派口径（晚子时日柱可能不同）
    expect(line).toContain('择日按历日口径，八字模块为盲派口径，两者晚子时日柱可能不同。')
  })

  it('口径未生效时明示原因，不得静默', () => {
    expect(kouJingLine({ trueSolarMode: 'HOUR_ONLY' })).toContain('未填经度，真太阳时口径未生效')
    expect(kouJingLine({ trueSolarMode: 'HOUR_ONLY', longitudeDeg: CHENGDU })).toContain(
      '未填日课钟表时刻，真太阳时口径未生效',
    )
    expect(kouJingLine({ lateZiMode: 'NEXT_DAY' })).toContain('晚子时口径未生效')
    expect(kouJingLine({ lateZiMode: 'NEXT_DAY', hourClock: '23:30' })).not.toContain('未生效')
  })

  it('择日页、报告页、桌面排盘与导出都调用同一个 kouJingLine', () => {
    for (const file of [
      'src/pages/zeri/index.vue',
      'src/pages/report/index.vue',
      'desktop/src/components/ControlPanel.vue',
      'desktop/src/views/PaipanView.vue',
      'desktop/src/App.vue',
    ]) {
      expect(readFileSync(resolve(ROOT, file), 'utf8'), `${file} 应引用 kouJingLine`).toContain(
        'kouJingLine',
      )
    }
  })

  it('窗口报告与单日报告都渲染口径行', () => {
    const windowHtml = renderWindowReportHtml(buildZeRi(BASE), {
      generatedAt: '2026-03-01 00:00',
      taskLabel: '入宅安床',
      mountShan: '午',
      sittingDeg: 180,
      startDate: DATE,
      daysCount: 60,
      policyNotes: [line],
    })
    expect(windowHtml).toContain(line)

    const dayHtml = renderReportHtml(evaluate({ hourClock: '23:30', lateZiMode: 'NEXT_DAY' }), {
      generatedAt: '2026-03-01 00:00',
      taskLabel: '入宅安床',
      mountShan: '子',
      sittingDeg: 0,
      kouJing: kouJingLine({ lateZiMode: 'NEXT_DAY', hourClock: '23:30' }),
    })
    expect(dayHtml).toContain('当前口径')
    // 口径改变了取日时，单日报告必须写明日课实际取哪一天
    expect(dayHtml).toContain('日课取日')
    expect(dayHtml).toContain(addDays(DATE, 1))
  })
})
