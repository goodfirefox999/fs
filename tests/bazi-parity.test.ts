/**
 * 八字模块对拍：移植自 ZHENYI-ORG/Zhenyi-bazi（MIT）的 tests/regression.js、
 * tests/judgment-regression.js、tests/judgment-source-benchmark.js。
 *
 * 目的：证明本项目移植后的排盘 / 真太阳时 / 起运交运 / 岁运 / 神煞 / 盲派判盘
 * 与上游回归向量逐字段一致；上游规则变更时先改夹具、再改实现。
 */
import fs from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  BlindJudgmentEngine,
  LocalChartAdapter,
  LocalPaipan,
  ShenShaMatcher,
  TrueSolarTimeCalculator,
  analyzeBazi,
  buildBaziFlowMonths,
  computeBazi,
} from '@core/bazi'

const FIXTURES = path.resolve(__dirname, 'fixtures')
const regressionVectors = JSON.parse(
  fs.readFileSync(path.join(FIXTURES, 'bazi-regression-vectors.json'), 'utf8')
) as Array<{ id: string; input: Record<string, unknown>; expected: Record<string, unknown> }>
const benchmarkVectors = JSON.parse(
  fs.readFileSync(path.join(FIXTURES, 'bazi-judgment-benchmark-vectors.json'), 'utf8')
) as Array<{
  id: string
  gender: string
  pillars: string[]
  source: string
  expected: Record<string, unknown>
}>

function pick(data: any) {
  const b = data.bazi
  return {
    solar_time: data.solar_time,
    pillars: ['year_pillar', 'month_pillar', 'day_pillar', 'hour_pillar'].map(
      (k) => b[k].heavenly_stem + b[k].earthly_branch
    ),
    qiyun: data.qiyun,
    jiaoyun: data.jiaoyun
      ? {
          year: data.jiaoyun.year,
          month: '',
          day: '',
          desc: data.jiaoyun.desc,
          rule: data.jiaoyun.rule,
        }
      : data.jiaoyun,
    day_master: data.day_master.stem,
    shen_sha: data.shen_sha,
    da_yun_first: [data.da_yun[0].pillar, data.da_yun[0].start_year, data.da_yun[0].start_age],
    jieqi_desc: data.jieqi_desc,
  }
}

function fakeChart(stems = ['乙', '辛', '甲', '己'], branches = ['子', '丑', '寅', '卯']) {
  const pk = ['year', 'month', 'day', 'hour']
  const bp: Record<string, { heavenly_stem: string; earthly_branch: string }> = {}
  pk.forEach((p, i) => {
    bp[`${p}_pillar`] = { heavenly_stem: stems[i], earthly_branch: branches[i] }
  })
  return {
    input_mode: 'pillars',
    bazi: bp,
    shi_shen: {
      year_stem: '劫财',
      month_stem: '正官',
      day_stem: '日元',
      hour_stem: '正财',
      year_branch: '正印',
      month_branch: '偏财',
      day_branch: '比肩',
      hour_branch: '劫财',
    },
    hidden_stems: {
      year: [{ stem: '癸', label: '本气', element: '水', shi_shen: '正印' }],
      month: [{ stem: '己', label: '本气', element: '土', shi_shen: '正财' }],
      day: [{ stem: '甲', label: '本气', element: '木', shi_shen: '比肩' }],
      hour: [{ stem: '乙', label: '本气', element: '木', shi_shen: '劫财' }],
    },
    da_yun: [],
  } as any
}

describe('八字：上游回归向量逐字段对拍', () => {
  for (const v of regressionVectors) {
    it(`回归向量 ${v.id}`, () => {
      const r = computeBazi(v.input)
      expect(r.ok, r.ok ? '' : r.message).toBe(true)
      if (!r.ok) return
      expect(pick(r.data)).toEqual(v.expected)
    })
  }

  it('错误输入文案与上游一致', () => {
    const cases: Array<[Record<string, unknown>, string]> = [
      [{}, '请填写完整的出生日期和时间'],
      [{ birthday: '1990-06-15', birth_time: '12:00', longitude: 0 }, '启用真太阳时时，请填写有效的出生地经度'],
      [{ birthday: 'bad', birth_time: '12:00', longitude: 120 }, '请填写完整的出生日期和时间'],
      [{ birthday: '2024-02-31', birth_time: '12:00', longitude: 120 }, '出生日期无效'],
      [{ birthday: '2024-01-01', birth_time: '25:99', longitude: 120 }, '出生时间无效'],
      [{ birthday: '2020-01-30', birth_time: '12:00', longitude: 120, is_lunar: true }, '农历出生日期无效'],
      [
        { birthday: '2020-01-01', birth_time: '12:00', longitude: 120, is_lunar: true, is_leap: true },
        '农历出生日期无效',
      ],
    ]
    for (const [input, msg] of cases) {
      const r = computeBazi(input)
      expect(r.ok).toBe(false)
      if (!r.ok) expect(r.message).toBe(msg)
    }
  })

  it('农历转公历：2020 正月初一 → 2020-01-25', () => {
    const r = computeBazi({ birthday: '2020-01-01', birth_time: '12:00', longitude: 120, is_lunar: true, gender: 'male' })
    expect(r.ok).toBe(true)
    if (!r.ok) return
    expect(r.data.solar_date).toBe('2020-01-25')
    expect([r.data.lunar.year, r.data.lunar.month, r.data.lunar.day, r.data.lunar.is_leap]).toEqual([2020, 1, 1, false])
    expect(r.data.lunar.text).toBe('2020年正月初一')
  })

  it('公历转农历跨年边界（迁移修复回归）', () => {
    const engine = new LocalPaipan()
    const cases: Array<[string, number[]]> = [
      ['1919-01-01', [1918, 11, 30, 0]],
      ['1938-01-01', [1937, 11, 30, 0]],
      ['1984-01-01', [1983, 11, 29, 0]],
      ['1984-01-02', [1983, 11, 30, 0]],
      ['2052-01-01', [2051, 11, 30, 0]],
    ]
    for (const [solar, expected] of cases) {
      const [y, m, d] = solar.split('-').map(Number)
      expect(engine.Solar2Lunar(y, m, d)).toEqual(expected)
    }
  })

  it('纳音名称（含泉中水口径）与十二长生四套表', () => {
    const engine = new LocalPaipan()
    const cases: Array<[number, number, string]> = [
      [0, 6, '沙中金'],
      [6, 6, '路旁土'],
      [0, 8, '泉中水'],
      [2, 10, '屋上土'],
      [6, 4, '白蜡金'],
      [8, 0, '桑柘木'],
    ]
    for (const [tg, dz, name] of cases) expect(engine.naYin(tg, dz)[0]).toBe(name)
    const info = engine.GetInfo(0, 1990, 6, 15, 12, 0, 0)
    for (const key of ['day_cs', 'year_cs', 'month_cs', 'hour_cs']) {
      expect(Array.isArray(info[key])).toBe(true)
      expect(info[key]).toHaveLength(4)
    }
  })

  it('真太阳时：无效日期 / 时间抛错', () => {
    expect(() => TrueSolarTimeCalculator.calculate('2024-02-31', '12:00', 120)).toThrow(/出生日期无效/)
    expect(() => TrueSolarTimeCalculator.calculate('2024-01-01', '25:99', 120)).toThrow(/出生时间无效/)
  })

  it('神煞：性别规则只命中对应性别（元辰不同时命中男女两套）', () => {
    const matcher = new ShenShaMatcher()
    const sample = {
      年柱: { gan: '己', zhi: '巳' },
      月柱: { gan: '丙', zhi: '子' },
      日柱: { gan: '丙', zhi: '寅' },
      时柱: { gan: '戊', zhi: '子' },
    }
    const maleRules = matcher.matchAll(sample, {}, { gender: '1' }).filter((x: any) => x.name === '元辰')
    const femaleRules = matcher.matchAll(sample, {}, { gender: '2' }).filter((x: any) => x.name === '元辰')
    expect(maleRules.length).toBeLessThanOrEqual(1)
    expect(femaleRules.length).toBeLessThanOrEqual(1)
  })

  it('布尔参数宽松解析 / 非法性别与布尔报错', () => {
    const strictBool1 = computeBazi({ birthday: '1990-01-01', birth_time: '12:00', longitude: 120, is_lunar: 'false', gender: 'male' })
    expect(strictBool1.ok).toBe(true)
    if (strictBool1.ok) expect(strictBool1.data.solar_date).toBe('1990-01-01')
    const badBool = computeBazi({ birthday: '1990-01-01', birth_time: '12:00', longitude: 120, is_lunar: 'not-bool', gender: 'male' })
    expect(badBool.ok).toBe(false)
    if (!badBool.ok) expect(badBool.message).toBe('布尔参数格式无效')
    const badGender = computeBazi({ birthday: '1990-01-01', birth_time: '12:00', longitude: 120, gender: 'xxx' })
    expect(badGender.ok).toBe(false)
    if (!badGender.ok) expect(badGender.message).toBe('性别参数无效')
  })

  it('排盘结果附带神煞数组与大运 / 流年神煞', () => {
    const r = computeBazi({ birthday: '1990-01-01', birth_time: '00:00', longitude: 116.4, gender: 'male' })
    expect(r.ok).toBe(true)
    if (!r.ok) return
    expect(Array.isArray(r.data.da_yun[0].shen_sha)).toBe(true)
    expect(Array.isArray(r.data.da_yun[0].liu_nian[0].shen_sha)).toBe(true)
    expect(Array.isArray(r.data.blind_judgment.evidence)).toBe(true)
    expect(r.data.blind_judgment.presentation.title).toBeTruthy()
  })
})

describe('八字：四柱直排与盲派口径', () => {
  it('四柱直排：五虎遁 / 五鼠遁校验与大运顺排', () => {
    const direct = computeBazi({
      name: '直排',
      gender: 'male',
      input_mode: 'pillars',
      direct_pillars: { year: '甲子', month: '丙寅', day: '甲子', hour: '甲子' },
    })
    expect(direct.ok).toBe(true)
    if (!direct.ok) return
    expect(
      ['year_pillar', 'month_pillar', 'day_pillar', 'hour_pillar'].map(
        (k) => (direct.data.bazi as any)[k].heavenly_stem + (direct.data.bazi as any)[k].earthly_branch
      )
    ).toEqual(['甲子', '丙寅', '甲子', '甲子'])
    expect(direct.data.input_mode).toBe('pillars')
    expect(direct.data.solar_time).toBe('')
    expect(direct.data.da_yun[0].pillar).toBe('丁卯')
    expect(direct.data.da_yun[0].start_year).toBeNull()
    expect(direct.data.da_yun[0].liu_nian).toEqual([])
  })

  it('四柱直排 + 手动起运：生成流年；非法干支 / 五虎遁 / 五鼠遁 / 出生年不一致均报错', () => {
    const timed = computeBazi({
      name: '直排',
      gender: 'male',
      input_mode: 'pillars',
      direct_pillars: { year: '甲子', month: '丙寅', day: '甲子', hour: '甲子' },
      direct_birth_year: 1984,
      direct_qiyun_year: 7,
      direct_qiyun_month: 4,
    })
    expect(timed.ok).toBe(true)
    if (!timed.ok) return
    expect(timed.data.qiyun).toEqual({ year: 7, month: 4, day: 0, hour: 0, virtual_age: true, method: 'manual_blind' })
    expect(timed.data.da_yun[0].start_age).toBe(7)
    expect(timed.data.da_yun[0].start_year).toBe(1990)
    expect(timed.data.da_yun[0].liu_nian).toHaveLength(10)

    const badGanzhi = computeBazi({
      gender: 'male',
      input_mode: 'pillars',
      direct_pillars: { year: '甲丑', month: '丙寅', day: '甲子', hour: '甲子' },
    })
    expect(badGanzhi.ok).toBe(false)
    if (!badGanzhi.ok) expect(badGanzhi.message).toMatch(/不是合法六十甲子/)
    const badTiger = computeBazi({
      gender: 'male',
      input_mode: 'pillars',
      direct_pillars: { year: '甲子', month: '戊寅', day: '甲子', hour: '甲子' },
    })
    expect(badTiger.ok).toBe(false)
    if (!badTiger.ok) expect(badTiger.message).toMatch(/五虎遁/)
    const badRat = computeBazi({
      gender: 'male',
      input_mode: 'pillars',
      direct_pillars: { year: '甲子', month: '丙寅', day: '甲子', hour: '戊子' },
    })
    expect(badRat.ok).toBe(false)
    if (!badRat.ok) expect(badRat.message).toMatch(/五鼠遁/)
    const badYear = computeBazi({
      gender: 'male',
      input_mode: 'pillars',
      direct_pillars: { year: '甲子', month: '丙寅', day: '甲子', hour: '甲子' },
      direct_birth_year: 1990,
    })
    expect(badYear.ok).toBe(false)
    if (!badYear.ok) expect(badYear.message).toMatch(/出生年份 1990 与年柱 甲子 不一致/)
  })

  it('四柱直排允许合法夜子时时柱', () => {
    const directNightZi = computeBazi({
      gender: 'male',
      input_mode: 'pillars',
      direct_pillars: { year: '庚寅', month: '戊子', day: '癸巳', hour: '甲子' },
      direct_birth_year: 2010,
      direct_qiyun_year: 9,
    })
    expect(directNightZi.ok).toBe(true)
    if (directNightZi.ok) expect(directNightZi.data.zi_hour_variant).toBe('night')
  })

  it('0 点换日与早晚子时：23:30 夜子时保持本日日柱、时干独立纳干', () => {
    const night = computeBazi({ birthday: '2010-12-09', birth_time: '23:30', gender: 'male', use_true_solar_time: false })
    expect(night.ok).toBe(true)
    if (!night.ok) return
    expect(night.data.use_true_solar_time).toBe(false)
    expect(night.data.time_basis).toBe('civil')
    expect(night.data.effective_time).toBe('2010-12-09 23:30')
    expect(
      ['day_pillar', 'hour_pillar'].map((k) => (night.data.bazi as any)[k].heavenly_stem + (night.data.bazi as any)[k].earthly_branch)
    ).toEqual(['癸巳', '甲子'])
    expect(night.data.zi_hour_variant).toBe('night')

    const early = computeBazi({ birthday: '2010-12-09', birth_time: '00:30', gender: 'male', use_true_solar_time: false })
    expect(early.ok).toBe(true)
    if (!early.ok) return
    expect(
      ['day_pillar', 'hour_pillar'].map((k) => (early.data.bazi as any)[k].heavenly_stem + (early.data.bazi as any)[k].earthly_branch)
    ).toEqual(['癸巳', '壬子'])
    expect(early.data.zi_hour_variant).toBe('early')

    const nextDay = computeBazi({ birthday: '2010-12-10', birth_time: '00:30', gender: 'male', use_true_solar_time: false })
    expect(nextDay.ok).toBe(true)
    if (nextDay.ok) {
      expect(
        ['day_pillar', 'hour_pillar'].map((k) => (nextDay.data.bazi as any)[k].heavenly_stem + (nextDay.data.bazi as any)[k].earthly_branch)
      ).toEqual(['甲午', '甲子'])
    }
  })

  it('盲派起运：三日一岁、余一舍余二进、1—10 虚岁；大运干支五年分运', () => {
    const r = computeBazi({ birthday: '2005-03-15', birth_time: '10:00', gender: 'male', use_true_solar_time: false })
    expect(r.ok).toBe(true)
    if (!r.ok) return
    expect(r.data.qiyun.year).toBe(3)
    expect(r.data.qiyun.virtual_age).toBe(true)
    expect(r.data.qiyun.source_days).toBe(10)
    expect(r.data.da_yun[0].start_age).toBe(3)
    expect(r.data.da_yun[0].start_year).toBe(2007)
    expect([
      r.data.da_yun[0].stem_phase.name,
      r.data.da_yun[0].stem_phase.start_age,
      r.data.da_yun[0].branch_phase.name,
      r.data.da_yun[0].branch_phase.start_age,
    ]).toEqual(['戊运', 3, '寅运', 8])
    expect(r.data.jiaoyun.desc).toMatch(/水命：冬至前3日亥时交运/)
    expect(r.data.da_yun[0].liu_nian[0].active_dayun_component).toBe('stem')
    expect(r.data.da_yun[0].liu_nian[5].active_dayun_component).toBe('branch')
  })

  it('纳音交运进入真实时间轴：包含式计数（前3日→-2，后9日→+8）、双时辰窗口、交运年双阶段', () => {
    const r = computeBazi({ birthday: '2005-03-15', birth_time: '10:00', gender: 'male', use_true_solar_time: false })
    expect(r.ok).toBe(true)
    if (!r.ok) return
    expect(r.data.jiaoyun.first_event.date).toBe('2007-12-20')
    expect(r.data.jiaoyun.first_event.hour_branch).toBe('亥')
    expect(r.data.jiaoyun.first_event.counting_mode).toBe('traditional_inclusive')
    expect(r.data.jiaoyun.first_event.calendar_offset_days).toBe(-2)
    expect(r.data.jiaoyun.first_event.traditional_count_days).toBe(-3)
    expect(r.data.jiaoyun.first_event.window_start).toBe('2007-12-20 21:00')
    expect(r.data.jiaoyun.first_event.window_end).toBe('2007-12-20 23:00')
    expect(r.data.da_yun[0].stem_to_branch_event.date).toBe('2012-12-19')
    expect(r.data.da_yun[0].liu_nian[0].is_transition_year).toBe(true)
    expect(r.data.da_yun[0].liu_nian[0].dayun_phase).toMatch(/未起运→戊运/)
    expect(r.data.da_yun[0].liu_nian[5].is_transition_year).toBe(true)
    expect(r.data.da_yun[0].liu_nian[5].dayun_phase).toMatch(/戊运→寅运/)
    expect(r.data.blind_daxian.available).toBe(true)

    const beforeHalf = analyzeBazi(r.data, { now: '2012-06-01T00:00:00Z' }).timing
    expect(beforeHalf.dayun.pillar).toBe('戊寅')
    expect(beforeHalf.dayun.active_component).toBe('stem')
    expect(beforeHalf.dayun.phase).toBe('戊运')
    const afterHalf = analyzeBazi(r.data, { now: '2012-12-20T14:00:00Z' }).timing
    expect(afterHalf.dayun.pillar).toBe('戊寅')
    expect(afterHalf.dayun.active_component).toBe('branch')
    expect(afterHalf.dayun.phase).toBe('寅运')
    const beforeNext = analyzeBazi(r.data, { now: '2017-06-01T00:00:00Z' }).timing
    expect(beforeNext.dayun.pillar).toBe('戊寅')
    expect(beforeNext.dayun.active_component).toBe('branch')
    const afterNext = analyzeBazi(r.data, { now: '2017-12-21T00:00:00Z' }).timing
    expect(afterNext.dayun.pillar).toBe('丁丑')
    expect(afterNext.dayun.active_component).toBe('stem')
  })
})

describe('八字：全球真太阳时 / 流年立春 / 流月十二节令', () => {
  it('IANA 时区与夏令时：纽约夏 -4 / 冬 -5 / 秋季重复时间标记歧义 / 春季跳时不存在时间抛错', () => {
    const nySummer = TrueSolarTimeCalculator.calculate('1990-07-01', '12:00', -74.006, 'America/New_York')
    expect(nySummer.timezone_id).toBe('America/New_York')
    expect(nySummer.utc_offset_minutes).toBe(-240)
    expect(nySummer.time).toBe('10:59')
    expect(nySummer.civil_time_ambiguous).toBe(false)

    const nyWinter = TrueSolarTimeCalculator.calculate('1990-01-01', '12:00', -74.006, 'America/New_York')
    expect(nyWinter.utc_offset_minutes).toBe(-300)
    expect(nyWinter.time).toBe('12:00')

    const nyAmbiguous = TrueSolarTimeCalculator.calculate('2024-11-03', '01:30', -74.006, 'America/New_York')
    expect(nyAmbiguous.civil_time_ambiguous).toBe(true)
    expect(nyAmbiguous.civil_time_candidates).toHaveLength(2)

    expect(() => TrueSolarTimeCalculator.calculate('2024-03-10', '02:30', -74.006, 'America/New_York')).toThrow(
      /不存在|夏令时跳时/
    )
  })

  it('海外出生排盘：时区偏移与描述进入命盘', () => {
    const globalApi = computeBazi({
      birthday: '1990-07-01',
      birth_time: '12:00',
      gender: 'male',
      use_true_solar_time: true,
      longitude: -74.006,
      latitude: 40.7128,
      timezone_id: 'America/New_York',
      birth_region: 'New York, USA',
    })
    expect(globalApi.ok).toBe(true)
    if (!globalApi.ok) return
    expect(globalApi.data.birth_timezone_id).toBe('America/New_York')
    expect(globalApi.data.birth_timezone_offset).toBe(-4)
    expect(globalApi.data.solar_time_description).toMatch(/UTC-4/)
  })

  it('流年以精确立春切换、流月以十二节令切换（含节令边界时刻）', () => {
    const flowChart = computeBazi({ birthday: '2005-03-15', birth_time: '10:00', gender: 'male', use_true_solar_time: false })
    expect(flowChart.ok).toBe(true)
    if (!flowChart.ok) return
    const janTiming = analyzeBazi(flowChart.data, { now: '2026-01-20T04:00:00Z' }).timing
    expect(janTiming.liunian.year).toBe(2025)
    expect(janTiming.liunian.ganzhi).toBe('乙巳')
    expect(janTiming.liuyue.pillar).toBe('己丑')
    const lichunTiming = analyzeBazi(flowChart.data, { now: '2026-02-05T04:00:00Z' }).timing
    expect(lichunTiming.liunian.year).toBe(2026)
    expect(lichunTiming.liunian.ganzhi).toBe('丙午')
    expect(lichunTiming.liuyue.pillar).toBe('庚寅')
    const jingzheTiming = analyzeBazi(flowChart.data, { now: '2026-03-06T04:00:00Z' }).timing
    expect(jingzheTiming.liuyue.pillar).toBe('辛卯')
    expect(jingzheTiming.luck_relations.some((x: any) => x.layer === 'liuyue')).toBe(true)

    const ln2026 = flowChart.data.da_yun.flatMap((d: any) => d.liu_nian || []).find((x: any) => Number(x.year) === 2026)
    expect(ln2026.liunian_start_event.term).toBe('立春')
    expect(ln2026.liunian_end_event.term).toBe('立春')
    expect(ln2026.liunian_start_event.window_start).toMatch(/^2026-02-04 /)
    expect(jingzheTiming.liuyue.start_event.window_start).toMatch(/^2026-03-05 /)
    expect(jingzheTiming.liuyue.start_event.term).toBe('惊蛰')
  })

  it('流月按年即时生成：12 个节令月首尾连续、五虎遁月干、不常驻主盘', () => {
    const uiFlow = computeBazi({
      birthday: '1995-11-05',
      birth_time: '00:00',
      gender: 'male',
      use_true_solar_time: true,
      longitude: 119.186466,
      timezone_id: 'Asia/Shanghai',
      birth_region: '安徽省宣城市郎溪县',
    })
    expect(uiFlow.ok).toBe(true)
    if (!uiFlow.ok) return
    const ui2026 = uiFlow.data.da_yun.flatMap((d: any) => d.liu_nian || []).find((x: any) => Number(x.year) === 2026)
    expect(ui2026).toBeTruthy()
    expect(ui2026.liu_yue).toBeUndefined()

    const months = new LocalChartAdapter().buildFlowMonths(2026, '庚')
    expect(months).toHaveLength(12)
    expect(months.slice(0, 3).map((x: any) => [x.start_term, x.pillar])).toEqual([
      ['立春', '庚寅'],
      ['惊蛰', '辛卯'],
      ['清明', '壬辰'],
    ])
    expect(months.slice(-2).map((x: any) => [x.start_term, x.pillar])).toEqual([
      ['大雪', '庚子'],
      ['小寒', '辛丑'],
    ])
    for (let i = 0; i < 11; i++) {
      expect(months[i].end_event.window_start).toBe(months[i + 1].start_event.window_start)
    }
    expect(months[0].localization_only).toBe(true)
    expect(buildBaziFlowMonths(2026, '庚')).toHaveLength(12)

    const beforeUiHalf = analyzeBazi(uiFlow.data, { now: '2028-04-02T02:59:00Z' }).timing
    const afterUiHalf = analyzeBazi(uiFlow.data, { now: '2028-04-02T03:01:00Z' }).timing
    expect(beforeUiHalf.dayun.pillar).toBe('癸未')
    expect(beforeUiHalf.dayun.active_component).toBe('stem')
    expect(beforeUiHalf.dayun.active_value).toBe('癸')
    expect(afterUiHalf.dayun.pillar).toBe('癸未')
    expect(afterUiHalf.dayun.active_component).toBe('branch')
    expect(afterUiHalf.dayun.active_value).toBe('未')

    const uiSelectedMonth = analyzeBazi(uiFlow.data, { now: '2026-03-05T13:50:00Z' }).timing
    expect(uiSelectedMonth.liunian.year).toBe(2026)
    expect(uiSelectedMonth.liuyue.pillar).toBe('庚寅')
    const uiAfterJingzhe = analyzeBazi(uiFlow.data, { now: '2026-03-05T14:05:00Z' }).timing
    expect(uiAfterJingzhe.liuyue.pillar).toBe('辛卯')
  })
})

describe('八字：盲派判盘引擎（上游 judgment-regression 全量移植）', () => {
  const engine = new BlindJudgmentEngine()

  it('普通日期排盘附带判盘结果；女命稳定生成', () => {
    const a = computeBazi({ name: '回归A', gender: 'male', birthday: '1990-01-01', birth_time: '12:00', longitude: 120, birth_region: '杭州', is_lunar: false })
    expect(a.ok).toBe(true)
    if (a.ok) {
      expect(a.data.blind_judgment).toBeTruthy()
      expect(a.data.blind_judgment.presentation.title).toBeTruthy()
      expect(Array.isArray(a.data.blind_judgment.evidence)).toBe(true)
    }
    const b = computeBazi({ name: '回归B', gender: 'female', birthday: '2000-05-12', birth_time: '08:30', longitude: 121.47, birth_region: '上海', is_lunar: false })
    expect(b.ok).toBe(true)
    if (b.ok) expect(b.data.blind_judgment.mainline.primary).toBeTruthy()
  })

  it('四柱直排缺年份时不虚构当前岁运', () => {
    const r = computeBazi({ name: '直排', gender: 'male', input_mode: 'pillars', direct_pillars: { year: '己巳', month: '丙子', day: '丙寅', hour: '甲午' } })
    expect(r.ok).toBe(true)
    if (!r.ok) return
    expect(r.data.blind_judgment.timing.available).toBe(false)
    expect(r.data.blind_judgment.timing.note).toMatch(/不虚构|不参与/)
  })

  it('乙辛不被误识为天干五合，甲己会识别', () => {
    const j = engine.analyze(fakeChart())
    const rs = j.relations.filter((x: any) => x.type === 'stem_combine')
    const chars = rs.map((r: any) => r.nodes.map((id: string) => j.facts.nodes.find((n: any) => n.id === id)?.char).join(''))
    expect(chars.includes('甲己') || chars.includes('己甲')).toBe(true)
    expect(chars.includes('乙辛') || chars.includes('辛乙')).toBe(false)
  })

  it('原局冲墓不直接写成开库', () => {
    const c = fakeChart(['甲', '丙', '戊', '庚'], ['辰', '戌', '子', '午'])
    const j = engine.analyze(c)
    const clashIds = j.relations
      .filter(
        (r: any) =>
          r.type === 'clash' &&
          r.nodes.some((id: string) => j.facts.nodes.find((n: any) => n.id === id)?.char === '辰') &&
          r.nodes.some((id: string) => j.facts.nodes.find((n: any) => n.id === id)?.char === '戌')
      )
      .map((r: any) => r.id)
    const sem = j.relation_semantics.filter((s: any) => clashIds.includes(s.relationId))
    expect(sem.length).toBeGreaterThan(0)
    expect(sem.every((s: any) => s.semantic !== 'store_open')).toBe(true)
  })

  it('路径状态 / 归属四态 / 层级 L0-L5 / 主线证据可追溯且重复运行稳定', () => {
    const c = fakeChart()
    const j = engine.analyze(c)
    expect(j.gong_paths.every((p: any) => new Set(['effective', 'conditional', 'intent_only', 'broken', 'invalid']).has(p.status))).toBe(true)
    expect(j.gong_paths.every((p: any) => new Set(['mostly_native', 'shared', 'mostly_external', 'unclear']).has(p.ownership.result))).toBe(true)
    expect(j.gong_paths.every((p: any) => new Set(['L0', 'L1', 'L2', 'L3', 'L4', 'L5']).has(p.gong_level))).toBe(true)
    expect(JSON.stringify(j)).not.toMatch(/百万级|千万级|亿级|厅级|省部级/)
    const again = engine.analyze(c)
    expect(again.mainline.primary?.title).toBe(j.mainline.primary?.title)
    expect(again.mainline.primary?.type).toBe(j.mainline.primary?.type)
    expect(again.mainline.primary?.ownership?.result).toBe(j.mainline.primary?.ownership?.result)
    expect(j.relations.length).toBeGreaterThan(0)
    const generated = j.relations.find((r: any) => r.type === 'generate')
    if (generated) {
      expect(j.relation_semantics.some((s: any) => s.relationId === generated.id && s.semantic === 'generate_flow')).toBe(true)
    }
    const dayOrigin = j.origins.find((x: any) => x.nodeId === 'original.day.stem')
    expect(dayOrigin).toBeTruthy()
    expect(Object.prototype.hasOwnProperty.call(dayOrigin, 'sourceSide')).toBe(true)
    const main = j.evidence.find((e: any) => e.type === 'mainline')
    if (j.mainline.primary) {
      expect(main).toBeTruthy()
      expect(main.rule_ids).toContain('MAINLINE-ARBITER-001')
      expect(main.rule_ids.some((x: string) => String(x).startsWith('GONG-'))).toBe(true)
    }
  })

  it('大运后五年流年天干冲非当运运干会重新引动', () => {
    const r = computeBazi({ gender: 'male', birthday: '1950-06-15', birth_time: '12:00', use_true_solar_time: false })
    expect(r.ok).toBe(true)
    if (!r.ok) return
    const j: any = engine.analyze(r.data, { now: '1992-12-30T04:00:00Z' })
    expect(j.timing.dayun.pillar).toBe('丙戌')
    expect(j.timing.dayun.active_component).toBe('branch')
    expect(j.timing.triggers.some((x: any) => x.type === 'cross_phase_activate' && x.relation === 'clash' && /重新引动丙运/.test(x.detail))).toBe(true)
  })

  it('岁运关系以结构化 luck_relations 输出', () => {
    const r = computeBazi({ gender: 'male', birthday: '2005-03-15', birth_time: '10:00', use_true_solar_time: false })
    expect(r.ok).toBe(true)
    if (!r.ok) return
    const j: any = engine.analyze(r.data, { now: '2013-07-01T00:00:00Z' })
    expect(Array.isArray(j.timing.luck_relations)).toBe(true)
    expect(j.timing.luck_relations.some((x: any) => ['generate', 'control', 'combine', 'clash', 'harm', 'break', 'punish', 'same_char'].includes(x.type))).toBe(true)
  })

  it('固定原身双向身份成立，但辰戌丑未不主观配置原身', () => {
    const c = fakeChart(['乙', '辛', '甲', '己'], ['子', '丑', '寅', '辰'])
    const facts = engine.buildFacts(c)
    const all = new Set(facts.nodes.map((n: any) => n.id))
    const jia = (engine as any).resolveLuckIdentities({ layer: 'liunian', stem: '甲', branch: null }, facts, all)
    expect(jia.claims.some((x: any) => x.type === 'yuanshen_appearance' && x.targetChar === '寅' && x.evidence_grade === 'A')).toBe(true)
    const wu = (engine as any).resolveLuckIdentities({ layer: 'liunian', stem: '戊', branch: null }, facts, all)
    expect(wu.claims.some((x: any) => x.type === 'yuanshen_appearance' && x.targetChar === '辰')).toBe(false)
  })

  it('岁运地支可让原局天干以藏干形式出现，半禄只作 B 级候选', () => {
    const facts = engine.buildFacts(fakeChart(['乙', '辛', '丁', '己'], ['子', '丑', '寅', '辰']))
    const all = new Set<string>()
    for (const n of facts.nodes) all.add(n.id)
    const chen = (engine as any).resolveLuckIdentities({ layer: 'liunian', stem: null, branch: '辰' }, facts, all)
    expect(chen.claims.some((x: any) => x.type === 'hidden_form_appearance' && x.targetChar === '乙' && x.evidence_grade === 'A')).toBe(true)
    const wei = (engine as any).resolveLuckIdentities({ layer: 'liunian', stem: null, branch: '未' }, facts, all)
    expect(wei.claims.some((x: any) => x.type === 'half_lu_candidate' && x.targetChar === '丁' && x.evidence_grade === 'B' && x.major_eligible === false)).toBe(true)
  })

  it('身份解析先于主线：乙到保留 A 级直接身份，B 级课堂顺序只作提示', () => {
    const facts = engine.buildFacts(fakeChart(['乙', '辛', '甲', '己'], ['子', '未', '辰', '卯']))
    const all = new Set<string>()
    for (const n of facts.nodes) all.add(n.id)
    const onlyChen = new Set(facts.nodes.filter((x: any) => x.char === '辰').map((x: any) => x.id))
    const r = (engine as any).resolveLuckIdentities({ layer: 'liunian', stem: '乙', branch: null }, facts, onlyChen)
    expect(r.claims.some((x: any) => x.targetChar === '乙')).toBe(true)
    expect(r.claims.some((x: any) => x.targetChar === '未' && x.evidence_grade === 'B')).toBe(true)
    expect(r.claims.some((x: any) => x.targetChar === '辰' && x.evidence_grade === 'B')).toBe(true)
    expect(r.selected.some((x: any) => x.targetChar === '乙' && x.evidence_grade === 'A')).toBe(true)
    expect(r.selected.some((x: any) => x.targetChar === '卯' && x.evidence_grade === 'A')).toBe(true)
    expect(r.selected.some((x: any) => ['未', '辰'].includes(x.targetChar))).toBe(false)
    expect(r.resolution_order).toBe('identity_first_then_mainline')
    expect(r.school_priority_hint.ordered_target_chars.slice(0, 4)).toEqual(['卯', '未', '辰', '乙'])
  })

  it('墓库状态只认稳定对应：寅入未，卯见未不自动入墓', () => {
    const a = engine.buildFacts(fakeChart(['甲', '乙', '丙', '丁'], ['子', '丑', '寅', '未']))
    const aa = new Set<string>()
    for (const n of a.nodes) aa.add(n.id)
    const sa = (engine as any).resolveTombStates(a, [], aa)
    expect(sa.some((x: any) => x.layer === 'original' && x.inmateChar === '寅' && x.storeChar === '未' && x.contained === true)).toBe(true)
    const b = engine.buildFacts(fakeChart(['甲', '乙', '丙', '丁'], ['子', '丑', '卯', '未']))
    const bb = new Set<string>()
    for (const n of b.nodes) bb.add(n.id)
    const sb = (engine as any).resolveTombStates(b, [], bb)
    expect(sb.some((x: any) => x.inmateChar === '卯' && x.storeChar === '未' && x.contained === true)).toBe(false)
  })

  it('丑未辰同见时不机械判丑未入辰，冲墓只进入待仲裁状态', () => {
    const facts = engine.buildFacts(fakeChart(['甲', '乙', '丙', '丁'], ['子', '丑', '未', '辰']))
    const all = new Set<string>()
    for (const n of facts.nodes) all.add(n.id)
    const base = (engine as any).resolveTombStates(facts, [], all)
    expect(base.some((x: any) => x.inmateChar === '丑' && x.storeChar === '辰' && x.status === 'blocked_by_chou_wei_clash')).toBe(true)
    expect(base.some((x: any) => x.inmateChar === '未' && x.storeChar === '辰' && x.status === 'blocked_by_chou_wei_clash')).toBe(true)
    const clash = (engine as any).resolveTombStates(facts, [{ layer: 'liunian', branch: '戌' }], all)
    expect(clash.some((x: any) => x.action === 'clash_tomb_candidate' && x.status === 'needs_arbitration')).toBe(true)
    expect(JSON.stringify(clash)).not.toContain('store_open')
  })

  it('盲派刑破专属白名单：子卯为破不为刑，常见六破和自刑不混入主规则', () => {
    const f1 = engine.buildFacts(fakeChart(['甲', '乙', '丙', '丁'], ['子', '卯', '辰', '午']))
    const r1 = engine.buildRelations(f1)
    const pair = (type: string, a: string, b: string) =>
      r1.some((x: any) => x.type === type && x.nodes.map((id: string) => f1.byId[id]?.char).sort().join('') === [a, b].sort().join(''))
    expect(pair('break', '子', '卯')).toBe(true)
    expect(pair('punish', '子', '卯')).toBe(false)
    expect(r1.some((x: any) => x.type === 'punish' && x.nodes.every((id: string) => f1.byId[id]?.char === '午'))).toBe(false)
    const f2 = engine.buildFacts(fakeChart(['甲', '乙', '丙', '丁'], ['子', '酉', '丑', '辰']))
    const r2 = engine.buildRelations(f2)
    expect(r2.some((x: any) => x.type === 'break' && x.nodes.map((id: string) => f2.byId[id]?.char).sort().join('') === '子酉'.split('').sort().join(''))).toBe(false)
    const f3 = engine.buildFacts(fakeChart(['甲', '乙', '丙', '丁'], ['寅', '巳', '申', '子']))
    const r3 = engine.buildRelations(f3)
    expect(r3.some((x: any) => x.type === 'sanxing')).toBe(true)
    expect(r3.some((x: any) => x.type === 'harm' && x.nodes.map((id: string) => f3.byId[id]?.char).sort().join('') === '寅巳'.split('').sort().join(''))).toBe(true)
  })

  it('墓库当前状态按岁运重算：流年未到后撤销原先丑入辰的 active contained', () => {
    const facts = engine.buildFacts(fakeChart(['甲', '乙', '丙', '丁'], ['子', '丑', '酉', '辰']))
    const all = new Set<string>()
    for (const n of facts.nodes) all.add(n.id)
    const base = (engine as any).resolveTombStateSnapshot(facts, [], all)
    expect(base.states.some((x: any) => x.inmate_char === '丑' && x.store_char === '辰' && x.contained === true)).toBe(true)
    const after = (engine as any).resolveTombStateSnapshot(facts, [{ layer: 'liunian', branch: '未' }], all)
    expect(after.states.some((x: any) => x.inmate_char === '丑' && x.store_char === '辰' && x.contained === false && x.status === 'blocked_by_chou_wei_clash')).toBe(true)
    expect(after.states.some((x: any) => x.inmate_char === '丑' && x.store_char === '辰' && x.contained === true)).toBe(false)
    expect(after.mode).toBe('current_state_recompute')
  })

  it('大运阶段门未承接主线时，流年身份只能保留为线索', () => {
    const gate = (engine as any).buildDayunStageGate([{ layer: 'dayun', selected: [] }], [], new Set(['original.day.branch']))
    expect(gate.engaged).toBe(false)
    expect(gate.status).toBe('quiet')
  })

  it('流年以固定禄取得大运运干身份，可跨五年重新引动并形成反客为主候选', () => {
    const c = fakeChart(['庚', '庚', '庚', '乙'], ['子', '辰', '午', '酉'])
    c.birth_year = 1980
    c.blind_daxian = { available: true, ranges: [], note: '' }
    c.da_yun = [
      {
        pillar: '甲申',
        heavenly_stem: '甲',
        earthly_branch: '申',
        start_year: 2000,
        start_age: 21,
        start_event: { window_start: '2000-01-01 00:00' },
        stem_to_branch_event: { window_start: '2005-01-01 00:00' },
        end_event: { window_start: '2010-01-01 00:00' },
        stem_phase: { name: '甲运' },
        branch_phase: { name: '申运' },
        liu_nian: [
          {
            year: 2008,
            ganzhi: '戊寅',
            heavenly_stem: '戊',
            earthly_branch: '寅',
            liunian_start_event: { window_start: '2008-02-04 00:00' },
            liunian_end_event: { window_start: '2009-02-04 00:00' },
          },
        ],
      },
    ]
    const facts = engine.buildFacts(c)
    const primary = {
      actorNodes: ['original.day.stem'],
      targetNodes: ['original.hour.stem'],
      bridgeNodes: [],
      resultNodes: [],
    }
    const t: any = (engine as any).resolveTiming(c, facts, [], primary, { now: '2008-06-01T00:00:00Z' })
    expect(t.dayun.active_component).toBe('branch')
    expect(t.triggers.some((x: any) => x.type === 'cross_phase_identity_activate' && x.relation === 'tonglu' && /重新引动甲运/.test(x.detail))).toBe(true)
    expect(t.fan_ke_wei_zhu.status).toBe('qualified_by_dayun_identity')
    expect(t.fan_ke_wei_zhu.claims.some((x: any) => x.type === 'liunian_tonglu_dayun_stem' && x.dayun_char === '甲' && x.liunian_char === '寅')).toBe(true)
    expect(t.timing_relation_semantics.some((x: any) => x.semantic === 'clash_active_dayun_candidate')).toBe(true)
    expect(t.future.every((x: any) => !('intensity' in x) && !('level' in x))).toBe(true)
    expect(t.future.every((x: any) => ['timing_candidate', 'no_direct_trigger'].includes(x.status))).toBe(true)
  })

  it('根气分层：坐下通根与其它柱外援不再混成一个 root_score', () => {
    const c = fakeChart(['乙', '辛', '甲', '己'], ['寅', '丑', '子', '卯'])
    c.hidden_stems = {
      year: [
        { stem: '甲', label: '本气', element: '木', shi_shen: '比肩' },
        { stem: '丙', label: '中气', element: '火', shi_shen: '食神' },
        { stem: '戊', label: '余气', element: '土', shi_shen: '偏财' },
      ],
      month: [
        { stem: '己', label: '本气', element: '土', shi_shen: '正财' },
        { stem: '辛', label: '中气', element: '金', shi_shen: '正官' },
        { stem: '癸', label: '余气', element: '水', shi_shen: '正印' },
      ],
      day: [{ stem: '癸', label: '本气', element: '水', shi_shen: '正印' }],
      hour: [{ stem: '乙', label: '本气', element: '木', shi_shen: '劫财' }],
    }
    const facts = engine.buildFacts(c)
    const roots = engine.resolveRoots(facts)
    const day = roots.find((x: any) => x.stemNodeId === 'original.day.stem')
    expect(day.capacity_status).toBe('external_support_only')
    expect(day.actor_capable).toBe(false)
    expect(day.external_support_strata.some((x: any) => x.branchNodeId === 'original.year.branch')).toBe(true)
    expect(day.direct_root_strata.some((x: any) => x.branchNodeId === 'original.year.branch')).toBe(false)
    expect(day.score).toBeNull()
    expect(day.score_deprecated).toBe(true)
  })

  it('根气分层：坐禄 / 坐墓 / 余气分别保留不同承载等级', () => {
    const mk = (dayBranch: string, hiddenDay: any[]) => {
      const c = fakeChart(['乙', '辛', '甲', '己'], ['子', '丑', dayBranch, '卯'])
      c.hidden_stems = { ...c.hidden_stems, day: hiddenDay }
      return engine.resolveRoots(engine.buildFacts(c)).find((x: any) => x.stemNodeId === 'original.day.stem')
    }
    const lu = mk('寅', [
      { stem: '甲', label: '本气', element: '木', shi_shen: '比肩' },
      { stem: '丙', label: '中气', element: '火', shi_shen: '食神' },
      { stem: '戊', label: '余气', element: '土', shi_shen: '偏财' },
    ])
    expect(lu.capacity_status).toBe('strong_direct_root')
    expect(lu.direct_root_strata.some((x: any) => x.kind === 'seat_lu_root')).toBe(true)
    const tomb = mk('未', [
      { stem: '己', label: '本气', element: '土', shi_shen: '正财' },
      { stem: '乙', label: '中气', element: '木', shi_shen: '劫财' },
      { stem: '丁', label: '余气', element: '火', shi_shen: '伤官' },
    ])
    expect(tomb.capacity_status).toBe('medium_qi')
    expect(tomb.direct_root_strata.some((x: any) => x.kind === 'seat_tomb_qi')).toBe(true)
    const residual = mk('辰', [
      { stem: '戊', label: '本气', element: '土', shi_shen: '偏财' },
      { stem: '癸', label: '中气', element: '水', shi_shen: '正印' },
      { stem: '乙', label: '余气', element: '木', shi_shen: '劫财' },
    ])
    expect(residual.capacity_status).toBe('weak_qi')
    expect(residual.direct_root_strata.some((x: any) => x.kind === 'seat_residual_qi')).toBe(true)
  })

  it('大运阶段门收紧：只有普通生克背景时不打开重大应期门', () => {
    const gate = (engine as any).buildDayunStageGate(
      [{ layer: 'dayun', selected: [] }],
      [{ layer: 'dayun', type: 'generate', targetNodeId: 'original.day.branch', detail: '大运生原局节点' }],
      new Set(['original.day.branch']),
      { engaged: false, evidence: [] }
    )
    expect(gate.engaged).toBe(false)
    expect(gate.status).toBe('context_only')
    expect(gate.strength).toBe('shengke_context_only')
  })

  it('State Replay：原局合逢大运冲只记“原合被解候选”，不直接判反局或完成', () => {
    const c = fakeChart(['甲', '乙', '丙', '丁'], ['亥', '丑', '寅', '卯'])
    c.hidden_stems = {
      year: [
        { stem: '壬', label: '本气', element: '水', shi_shen: '七杀' },
        { stem: '甲', label: '中气', element: '木', shi_shen: '偏印' },
      ],
      month: [{ stem: '己', label: '本气', element: '土', shi_shen: '伤官' }],
      day: [
        { stem: '甲', label: '本气', element: '木', shi_shen: '偏印' },
        { stem: '丙', label: '中气', element: '火', shi_shen: '比肩' },
        { stem: '戊', label: '余气', element: '土', shi_shen: '食神' },
      ],
      hour: [{ stem: '乙', label: '本气', element: '木', shi_shen: '正印' }],
    }
    const facts = engine.buildFacts(c)
    const rels = engine.buildRelations(facts)
    const comb = rels.find((r: any) => r.type === 'branch_combine' && r.nodes.includes('original.year.branch') && r.nodes.includes('original.day.branch'))
    expect(comb).toBeTruthy()
    const primary = {
      id: 'PTEST',
      title: '测试主线',
      type: 'he_yong',
      status: 'effective',
      actorNodes: ['original.day.branch'],
      targetNodes: ['original.year.branch'],
      bridgeNodes: [],
      resultNodes: ['original.day.branch'],
      relationIds: [comb.id],
    }
    const sem = [
      {
        layer: 'dayun',
        semantic: 'clash_move_candidate',
        targetNodeId: 'original.day.branch',
        status: 'candidate',
        detail: '大运申冲原局寅',
        source_rule: 'BLIND-CLASH-SEMANTICS-001',
      },
    ]
    const replay = (engine as any).replayMainlineState(primary, facts, rels, [], sem, [], { store_actions: [] }, { states: [] }, { snapshots: [] })
    expect(replay.mode).toBe('original_mainline_state_replay')
    expect(replay.dayun.engaged).toBe(true)
    expect(replay.dayun.state).toBe('altered_candidate')
    expect(replay.dayun.changes.some((x: any) => x.type === 'original_combine_released_candidate')).toBe(true)
    expect(JSON.stringify(replay.dayun)).not.toContain('reversed')
  })

  it('岁运根气快照：流年见禄可增强当前承载，但不回写原局根气', () => {
    const c = fakeChart(['乙', '辛', '甲', '己'], ['子', '丑', '子', '卯'])
    c.hidden_stems = { ...c.hidden_stems, day: [{ stem: '癸', label: '本气', element: '水', shi_shen: '正印' }] }
    const facts = engine.buildFacts(c)
    const roots = engine.resolveRoots(facts)
    const snap = (engine as any).resolveLuckRootState(facts, roots, [{ layer: 'liunian', branch: '寅' }])
    const day = snap.states.find((x: any) => x.stemNodeId === 'original.day.stem')
    expect(day.original_capacity).toBe('external_support_only')
    expect(day.current_capacity).toBe('luck_strengthened')
    expect(day.luck_additions.some((x: any) => x.kind === 'luck_lu_root' && x.layer === 'liunian')).toBe(true)
    expect(roots.find((x: any) => x.stemNodeId === 'original.day.stem').capacity_status).toBe('external_support_only')
  })

  it('岁运根气分阶段：流年见禄不会反写大运阶段容量', () => {
    const c = fakeChart(['乙', '辛', '甲', '己'], ['子', '丑', '子', '卯'])
    c.hidden_stems = { ...c.hidden_stems, day: [{ stem: '癸', label: '本气', element: '水', shi_shen: '正印' }] }
    const facts = engine.buildFacts(c)
    const roots = engine.resolveRoots(facts)
    const snap = (engine as any).resolveLuckRootState(facts, roots, [{ layer: 'dayun', branch: '丑' }, { layer: 'liunian', branch: '寅' }])
    const day = snap.states.find((x: any) => x.stemNodeId === 'original.day.stem')
    expect(day.original_capacity).toBe('external_support_only')
    expect(day.stage_capacities.dayun.capacity).toBe('external_support_only')
    expect(day.stage_capacities.dayun.changed).toBe(false)
    expect(day.stage_capacities.liunian.capacity).toBe('luck_strengthened')
    expect(day.stage_capacities.liunian.changed).toBe(true)
    expect(day.stage_capacities.liunian.additions.some((x: any) => x.kind === 'luck_lu_root' && x.layer === 'liunian')).toBe(true)
  })

  it('组合状态按首次形成计：大运已成三合，流年不重复标记 newly_formed', () => {
    const c = fakeChart(['乙', '辛', '甲', '己'], ['巳', '酉', '子', '卯'])
    const facts = engine.buildFacts(c)
    const comp = (engine as any).resolveCompositeLuckState(
      facts,
      [{ layer: 'dayun', branch: '丑' }, { layer: 'liunian', branch: '午' }, { layer: 'liuyue', branch: '申' }],
      new Set(facts.branches)
    )
    const dy = comp.snapshots.find((x: any) => x.stage === 'dayun').formations.find((x: any) => x.kind === 'sanhe' && x.branches.join('') === '巳酉丑')
    const ly = comp.snapshots.find((x: any) => x.stage === 'liunian').formations.find((x: any) => x.kind === 'sanhe' && x.branches.join('') === '巳酉丑')
    const lm = comp.snapshots.find((x: any) => x.stage === 'liuyue').formations.find((x: any) => x.kind === 'sanhe' && x.branches.join('') === '巳酉丑')
    expect(dy && ly && lm).toBeTruthy()
    expect(dy.first_formed_stage).toBe('dayun')
    expect(dy.newly_formed).toBe(true)
    expect(ly.first_formed_stage).toBe('dayun')
    expect(ly.newly_formed).toBe(false)
    expect(lm.newly_formed).toBe(false)
    expect(dy.transformation).toBe('not_auto_assumed')
  })

  it('原书结构基准：8 个匿名核心命例第一主线 / 方向 / 象法降级与上游一致', () => {
    for (const v of benchmarkVectors) {
      const [year, month, day, hour] = v.pillars
      const r = computeBazi({ name: v.id, gender: v.gender, input_mode: 'pillars', direct_pillars: { year, month, day, hour } })
      expect(r.ok, `${v.id}: ${r.ok ? '' : r.message}`).toBe(true)
      if (!r.ok) continue
      const j = r.data.blind_judgment
      const p = j.mainline.primary
      const e = v.expected
      if (e.primary_title !== undefined) expect(p?.title, v.id).toBe(e.primary_title)
      if (e.primary_title_contains !== undefined) expect(String(p?.title || ''), v.id).toContain(e.primary_title_contains)
      if (e.primary_type !== undefined) expect(p?.type, v.id).toBe(e.primary_type)
      if (e.primary_status !== undefined) expect(p?.status, v.id).toBe(e.primary_status)
      if (e.gong_direction !== undefined) expect(p?.gongDirection, v.id).toBe(e.gong_direction)
      if (e.no_effective_standard_gong) {
        expect(j.gong_paths.filter((x: any) => x.status === 'effective'), v.id).toHaveLength(0)
      }
      if (e.qishi_contains) {
        const els = j.qishi?.dominant?.elements || []
        expect((e.qishi_contains as string[]).every((x) => els.includes(x)), v.id).toBe(true)
      }
    }
  })

  it('压力：120 组日期 / 时辰命盘全部稳定出盘并带判盘标题', () => {
    let ok = 0
    for (let i = 0; i < 120; i++) {
      const year = 1940 + (i % 80)
      const month = 1 + ((i * 7) % 12)
      const day = 1 + ((i * 11) % 27)
      const hour = (i * 3) % 24
      const r = computeBazi({
        name: `压力${i}`,
        gender: i % 2 ? 'female' : 'male',
        birthday: `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`,
        birth_time: `${String(hour).padStart(2, '0')}:30`,
        longitude: 120,
        birth_region: '测试',
        is_lunar: false,
      })
      expect(r.ok, `case ${i}`).toBe(true)
      if (!r.ok) continue
      expect(r.data.blind_judgment.presentation.title, `case ${i}`).toBeTruthy()
      expect(Array.isArray(r.data.blind_judgment.gong_paths)).toBe(true)
      ok++
    }
    expect(ok).toBe(120)
  })
})
