/**
 * 择日 vs 八字：换日口径差异明示与晚子时对照工具。
 *
 * 裁决（2026-12-17）：两套口径各守其域，不统一、不改默认值——
 * 择日保持历日口径（晚子时默认归当日），八字保持盲派口径（0 点换日、早晚子时分排）。
 * 本文件钉住：
 * 1. 三端同源文案（八字桌面/小程序/导出 + 择日口径行反向一句）；
 * 2. 晚子时对照工具签核样例：2027-01-06 23:30
 *    子初换日 丙戌/戊子、早晚子分柱 乙酉/戊子、子正换日 乙酉/丙子；
 * 3. 对照工具与实际引擎（八字排盘、择日默认 SAME_DAY）结果一致，且默认值未变。
 */
import fs from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  BAZI_KOUJING_CONTRAST_NOTE,
  LATE_ZI_OUTSIDE_NOTE,
  ZERI_KOUJING_BAZI_NOTE,
} from '@/core/koujing/copy'
import { compareLateZiPillars, nextDayOf } from '@/core/koujing/lateZiCompare'
import {
  DEFAULT_LATE_ZI_MODE,
  DEFAULT_TRUE_SOLAR_MODE,
  kouJingLine,
  resolveCourseHour,
} from '@/core/zeri/koujing'
import { buildFacts } from '@/core/zeri/facts'
import { computeBazi } from '@core/bazi'
import { DEFAULT_BAZI_FORM, formToInput } from '@core/bazi/present'
import { renderBaziReportHtml } from '@desktop/report/bazi'

const ROOT = path.resolve(__dirname, '..')

describe('晚子时对照：签核样例 2027-01-06 23:30', () => {
  const result = compareLateZiPillars('2027-01-06', '23:30')
  const byId = Object.fromEntries(result.rows.map((row) => [row.id, row]))

  it('三种口径的日柱 / 时柱与签核值一致', () => {
    expect(result.applicable).toBe(true)
    expect(result.date).toBe('2027-01-06')
    expect(result.time).toBe('23:30')
    expect(result.rows.map((row) => row.label)).toEqual(['子初换日', '早晚子分柱', '子正换日'])
    // 子初换日：23 点即换次日 → 丙戌日 戊子时
    expect([byId.ZI_CHU.dayPillar, byId.ZI_CHU.hourPillar]).toEqual(['丙戌', '戊子'])
    // 早晚子分柱：日柱当日、时干按次日日干起 → 乙酉日 戊子时
    expect([byId.ZAO_WAN.dayPillar, byId.ZAO_WAN.hourPillar]).toEqual(['乙酉', '戊子'])
    // 子正换日：0 点换日、时干按当日日干起 → 乙酉日 丙子时
    expect([byId.ZI_ZHENG.dayPillar, byId.ZI_ZHENG.hourPillar]).toEqual(['乙酉', '丙子'])
  })

  it('标注本程序择日默认与八字模块各用哪一种', () => {
    expect(byId.ZI_ZHENG.usedBy.join('；')).toContain('择日默认（晚子时＝归当日）')
    expect(byId.ZAO_WAN.usedBy.join('；')).toContain('八字模块（盲派：0 点换日、早晚子时分排）')
    expect(byId.ZAO_WAN.usedBy.join('；')).toContain('择日「晚子时＝夜子时单列」')
    expect(byId.ZI_CHU.usedBy.join('；')).toContain('择日「晚子时＝归次日」')
    expect(byId.ZI_ZHENG.inUse).toBe(true)
    expect(byId.ZAO_WAN.inUse).toBe(true)
    expect(byId.ZI_CHU.inUse).toBe(false)
    expect(byId.ZAO_WAN.zeriMode).toBe('NIGHT_ZI')
    expect(byId.ZI_ZHENG.zeriMode).toBe('SAME_DAY')
    expect(byId.ZI_CHU.zeriMode).toBe('NEXT_DAY')
    expect(result.note).toContain('23:00–24:00')
    expect(result.note).toContain('择日默认按「晚子时＝归当日」（子正换日）')
    expect(result.note).toContain('八字模块按盲派口径（早晚子分柱）')
  })

  it('与实际引擎结果一致：八字模块 = 早晚子分柱；择日默认 = 子正换日', () => {
    const bazi = computeBazi({
      birthday: '2027-01-06',
      birth_time: '23:30',
      gender: 'male',
      use_true_solar_time: false,
    })
    expect(bazi.ok).toBe(true)
    if (bazi.ok) {
      const day = bazi.data.bazi.day_pillar.heavenly_stem + bazi.data.bazi.day_pillar.earthly_branch
      const hour = bazi.data.bazi.hour_pillar.heavenly_stem + bazi.data.bazi.hour_pillar.earthly_branch
      expect([day, hour]).toEqual([byId.ZAO_WAN.dayPillar, byId.ZAO_WAN.hourPillar])
    }
    // 择日默认：晚子时归当日（SAME_DAY），走 resolveCourseHour + buildFacts 同一条链路
    const course = resolveCourseHour({ date: '2027-01-06', hourBranch: null, hourClock: '23:30' })
    expect(course.lateZi).toBe(true)
    expect(course.lateZiApplied).toBe(false)
    const facts = buildFacts(course.factsDate, course.hourBranch, course.hourStemDate)
    expect([facts.pillars.day.ganZhi, facts.pillars.hour!.ganZhi]).toEqual([
      byId.ZI_ZHENG.dayPillar,
      byId.ZI_ZHENG.hourPillar,
    ])
  })

  it('23:00–24:00 区间外提示无分歧，三口径结果一致', () => {
    for (const time of ['00:30', '12:00', '22:59']) {
      const res = compareLateZiPillars('2027-01-06', time)
      expect(res.applicable, time).toBe(false)
      expect(res.note, time).toBe(LATE_ZI_OUTSIDE_NOTE)
      expect(new Set(res.rows.map((row) => `${row.dayPillar}|${row.hourPillar}`)).size, time).toBe(1)
    }
  })

  it('晚子时边界：23:00 与 23:59 适用，22:59 不适用', () => {
    expect(compareLateZiPillars('2027-01-06', '23:00').applicable).toBe(true)
    expect(compareLateZiPillars('2027-01-06', '23:59').applicable).toBe(true)
    expect(compareLateZiPillars('2027-01-06', '22:59').applicable).toBe(false)
    // 23:00 与 23:59 同属晚子时，结果一致
    expect(compareLateZiPillars('2027-01-06', '23:00').rows).toEqual(
      compareLateZiPillars('2027-01-06', '23:59').rows,
    )
  })

  it('非法日期 / 时刻直接报错，不猜不降级', () => {
    expect(() => compareLateZiPillars('2027-02-30', '23:30')).toThrow(/日期无效/)
    expect(() => compareLateZiPillars('2027/01/06', '23:30')).toThrow(/YYYY-MM-DD/)
    expect(() => compareLateZiPillars('2027-01-06', '2330')).toThrow(/HH:mm/)
    expect(() => compareLateZiPillars('2027-01-06', '24:00')).toThrow(/超出/)
    expect(() => compareLateZiPillars('2027-01-06', '23:60')).toThrow(/超出/)
    expect(nextDayOf('2027-01-06')).toBe('2027-01-07')
    expect(nextDayOf('2027-12-31')).toBe('2028-01-01')
  })
})

describe('口径差异明示：三端同源文案', () => {
  it('八字侧文案写清两种口径与口径差异性质', () => {
    expect(BAZI_KOUJING_CONTRAST_NOTE).toContain('本模块按盲派口径（0 点换日、早晚子时分排）')
    expect(BAZI_KOUJING_CONTRAST_NOTE).toContain('择日模块口径（晚子时默认归当日，可在口径面板切换）')
    expect(BAZI_KOUJING_CONTRAST_NOTE).toContain('23:00–24:00 出生/用事时两边日柱可能不同')
    expect(BAZI_KOUJING_CONTRAST_NOTE).toContain('属口径差异非计算错误')
  })

  it('择日口径行追加反向一句，且默认取值不变', () => {
    expect(ZERI_KOUJING_BAZI_NOTE).toBe('择日按历日口径，八字模块为盲派口径，两者晚子时日柱可能不同。')
    const line = kouJingLine({})
    expect(line).toContain(ZERI_KOUJING_BAZI_NOTE)
    expect(line).toContain('晚子时＝归当日')
    expect(line).toContain('真太阳时＝不按真太阳时')
    expect(line.endsWith(ZERI_KOUJING_BAZI_NOTE)).toBe(true)
    expect(DEFAULT_LATE_ZI_MODE).toBe('SAME_DAY')
    expect(DEFAULT_TRUE_SOLAR_MODE).toBe('OFF')
  })

  it('八字桌面 / 小程序 / 导出三处共用同一常量', () => {
    for (const file of [
      'desktop/src/views/BaziView.vue',
      'src/pages/bazi/index.vue',
      'desktop/src/report/bazi.ts',
    ]) {
      const source = fs.readFileSync(path.resolve(ROOT, file), 'utf8')
      expect(source, `${file} 应引用 BAZI_KOUJING_CONTRAST_NOTE`).toContain(
        'BAZI_KOUJING_CONTRAST_NOTE',
      )
    }
    const r = computeBazi(formToInput({ ...DEFAULT_BAZI_FORM, name: '口径' }))
    expect(r.ok).toBe(true)
    if (r.ok) {
      const html = renderBaziReportHtml(r.data, { generatedAt: '2026-12-17 14:30' })
      expect(html).toContain(BAZI_KOUJING_CONTRAST_NOTE)
      expect(html).toContain('排盘口径')
    }
  })
})
