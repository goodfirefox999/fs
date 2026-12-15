/**
 * 规则包版本守卫。
 *
 * 目的：规则行为或默认口径一变，`RULE_PACK_VERSION` 必须同步升位，
 * 否则档案 diff 的 rules_only / unstable 归因会失真（2026-12-15 审阅 P0-2）。
 *
 * 指纹由三部分组成：
 * 1. 规则 id 全集（大煞 + 五派规则包）；
 * 2. 会改变判定的公开常量（倾向阈值、合议阈值、三煞默认分层、民俗/不可放宽清单、
 *    立场与 family 登记、内置预设取值）；
 * 3. 固定网格上的行为快照（24 个日期 × 6 类用事 × 2 坐山，记录每条规则的
 *    ruleId / verdict / scoreDelta 与大煞命中）——条件写法改了但 id 不变也能抓到。
 *
 * 升版流程：改规则 → 跑本测试看新指纹 → 同时改 version.ts 与
 * tests/fixtures/rule-pack-fingerprint.json。
 */
import { createHash } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { RULE_PACK_VERSION } from '@/core/zeri/version'
import { evaluateDay } from '@/core/zeri/evaluate'
import { addDays } from '@/core/utils/date'
import {
  ALWAYS_WARN_DASHA,
  DASHA_FAMILY,
  DASHA_RULE_IDS,
  DASHA_STANCE,
  FOLK_DASHA_RULE_IDS,
  NON_NEGOTIABLE_DASHA,
  defaultSanShaLax,
} from '@/core/zeri/dasha'
import { FAVORABLE_THRESHOLD, UNFAVORABLE_THRESHOLD } from '@/core/zeri/packs/common'
import { CONSENSUS_FAVORABLE_MIN } from '@/core/zeri/arbitrate'
import { BUILTIN_PRESETS } from '@/core/zeri/presets'

const CATEGORIES = [
  'YANG_RUZHAI',
  'YANG_DONGTU',
  'YANG_JIAQU',
  'YANG_KAISHI',
  'YIN_ANZANG',
  'YIN_XIUFEN',
] as const

function stable(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(stable)
  if (value && typeof value === 'object') {
    const record = value as Record<string, unknown>
    return Object.fromEntries(
      Object.keys(record)
        .sort()
        .map((key) => [key, stable(record[key])]),
    )
  }
  return value
}

function behaviorSnapshot(): unknown[] {
  const rows: unknown[] = []
  for (let i = 0; i < 24; i++) {
    const date = addDays('2026-01-05', i * 15)
    for (const category of CATEGORIES) {
      for (const mountShan of ['午', '子'] as const) {
        const ev = evaluateDay({
          date,
          category,
          mountShan,
          sittingDeg: mountShan === '午' ? 180 : 0,
          eventYear: Number(date.slice(0, 4)),
          incomingDragon: '丙',
          hourBranch: '午',
          subjects: [{ date: '1990-06-15', gender: 'M' }],
          deceased: [{ date: '1950-06-15' }],
        })
        rows.push({
          date,
          category,
          mountShan,
          rejected: ev.dasha.rejected,
          hits: ev.dasha.hits.map((hit) => hit.ruleId).sort(),
          warned: ev.dasha.warned.map((hit) => hit.ruleId).sort(),
          schools: ev.schools.map((school) => ({
            school: school.school,
            status: school.status,
            tendency: school.tendency,
            rules: school.subRules.map((rule) => ({
              ruleId: rule.ruleId,
              verdict: rule.verdict,
              scoreDelta: rule.scoreDelta,
            })),
          })),
          consensus: ev.arbitration.consensus,
          consensusFavorable: ev.arbitration.consensusFavorable,
        })
      }
    }
  }
  return rows
}

export function rulePackFingerprint(): string {
  const snapshot = behaviorSnapshot()
  const ruleIds = new Set<string>()
  for (const row of snapshot as Array<{ schools: Array<{ rules: Array<{ ruleId: string }> }> }>) {
    for (const school of row.schools) for (const rule of school.rules) ruleIds.add(rule.ruleId)
  }
  const payload = {
    dashaRuleIds: [...DASHA_RULE_IDS].sort(),
    schoolRuleIds: [...ruleIds].sort(),
    thresholds: { FAVORABLE_THRESHOLD, UNFAVORABLE_THRESHOLD, CONSENSUS_FAVORABLE_MIN },
    sanSha: {
      year: defaultSanShaLax('YANG_DONGTU', true, 'year'),
      yearMonth: defaultSanShaLax('YANG_DONGTU', true, 'year_month'),
      all: defaultSanShaLax('YANG_DONGTU', true, 'all'),
      pureRuzhai: defaultSanShaLax('YANG_RUZHAI', false, 'year_month'),
    },
    alwaysWarn: [...ALWAYS_WARN_DASHA].sort(),
    folk: [...FOLK_DASHA_RULE_IDS].sort(),
    nonNegotiable: [...NON_NEGOTIABLE_DASHA].sort(),
    family: DASHA_FAMILY,
    stance: DASHA_STANCE,
    presets: BUILTIN_PRESETS.map((preset) => ({ id: preset.id, values: preset.values })),
    behavior: snapshot,
  }
  return createHash('sha256').update(JSON.stringify(stable(payload))).digest('hex')
}

const FIXTURE = path.resolve(__dirname, 'fixtures/rule-pack-fingerprint.json')

describe('规则包版本守卫', () => {
  it('规则指纹与版本号同时匹配登记值；规则一变就必须升版并更新登记', () => {
    const fingerprint = rulePackFingerprint()
    const expected = JSON.parse(fs.readFileSync(FIXTURE, 'utf8')) as {
      version: string
      fingerprint: string
    }
    expect(
      expected.fingerprint,
      '规则行为或默认口径已变化：请升 src/core/zeri/version.ts 的 RULE_PACK_VERSION，' +
        '并把 tests/fixtures/rule-pack-fingerprint.json 更新为新指纹与版本',
    ).toBe(fingerprint)
    expect(expected.version).toBe(RULE_PACK_VERSION)
  })
})
