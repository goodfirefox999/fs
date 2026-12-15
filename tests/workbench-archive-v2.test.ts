/**
 * 桌面档案 v2（新增经度字段）的迁移与哈希兼容回归。
 *
 * 钉住：v1 档案加载后哈希不变且 lastEvaluation 保留、更高版本被拒绝、
 * v1 回写为 v2 后重开结果一致、留空与旧档案哈希口径逐字节相同、
 * applyState 不残留上一会话的经度。
 */
import { describe, expect, it } from 'vitest'
import { canonicalize, sha256Hex } from '@core/archive'
import {
  WORKBENCH_SCHEMA_VERSION,
  migrateWorkbenchArchive,
  workbenchInputHash,
  workbenchInputPayload,
} from '@desktop/archive/model'
import {
  applyStateTo,
  createState,
  toEvaluationInput,
  toQuery,
  type WorkbenchState,
} from '@desktop/workbench'

/** v1 形态：18 个字段，没有 longitudeDeg。 */
function v1State(): Record<string, unknown> {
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
  }
}

function v1Archive() {
  const state = v1State()
  // v1 的 payload 就是这 18 个字段本身
  const inputHash = sha256Hex(canonicalize(state))
  return {
    id: 'w_legacy_1',
    schemaVersion: 1,
    title: '旧档案',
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

describe('档案 v2 迁移', () => {
  it('当前版本号已升到 3', () => {
    expect(WORKBENCH_SCHEMA_VERSION).toBe(3)
  })

  it('v1 档案加载后哈希不变且 lastEvaluation 保留', () => {
    const raw = v1Archive()
    const migrated = migrateWorkbenchArchive(raw)
    expect(migrated.schemaVersion).toBe(3)
    expect(migrated.state.longitudeDeg).toBeNull()
    // 留空不进 payload → 哈希与 v1 逐字节相同
    expect(migrated.inputHash).toBe(raw.inputHash)
    expect(migrated.lastEvaluation).toBeDefined()
    expect(migrated.lastEvaluation?.verdict).toBe('有候选')
  })

  it('v1 回写为 v2 后重开，结果与哈希一致', () => {
    const first = migrateWorkbenchArchive(v1Archive())
    const reopened = migrateWorkbenchArchive(JSON.parse(JSON.stringify(first)))
    expect(reopened.state).toEqual(first.state)
    expect(reopened.inputHash).toBe(first.inputHash)
    expect(reopened.lastEvaluation?.verdict).toBe(first.lastEvaluation?.verdict)
  })

  it('更高版本被拒绝（版本闸门报错路径）', () => {
    const raw = { ...v1Archive(), schemaVersion: 4 }
    expect(() => migrateWorkbenchArchive(raw)).toThrow(/更高版本/)
  })

  it('v2 档案（含经度）正常加载并补口径默认值', () => {
    const raw = { ...v1Archive(), schemaVersion: 2, state: { ...v1State(), longitudeDeg: 104.1 } }
    const migrated = migrateWorkbenchArchive(raw)
    expect(migrated.state.longitudeDeg).toBe(104.1)
    expect(migrated.state.hourClock).toBe('')
    expect(migrated.state.lateZiMode).toBe('SAME_DAY')
    expect(migrated.state.trueSolarMode).toBe('OFF')
  })

  it('越界经度在归一化时报错，不截断', () => {
    for (const bad of [69.9, 140.1, Number.NaN]) {
      const raw = { ...v1Archive(), schemaVersion: 2, state: { ...v1State(), longitudeDeg: bad } }
      expect(() => migrateWorkbenchArchive(raw), `${bad} 应被拒绝`).toThrow()
    }
  })
})

describe('inputHash 与经度', () => {
  it('留空不进 payload；填了才进', () => {
    const state = createState()
    expect(workbenchInputPayload(state).longitudeDeg).toBeUndefined()
    state.longitudeDeg = 104.1
    expect(workbenchInputPayload(state).longitudeDeg).toBe(104.1)
  })

  it('填经度哈希必变，恢复留空后回到原哈希', () => {
    const state = createState()
    const base = workbenchInputHash(state)
    state.longitudeDeg = 104.1
    expect(workbenchInputHash(state)).not.toBe(base)
    state.longitudeDeg = null
    expect(workbenchInputHash(state)).toBe(base)
  })

  it('留空状态与 v1 形态的哈希逐字节相同', () => {
    const state = createState()
    state.startDate = '2026-03-01'
    state.mountShan = '子'
    state.sittingDeg = 0
    state.daysCount = 90
    state.subjects = []
    state.deceased = []
    expect(workbenchInputHash(state)).toBe(sha256Hex(canonicalize(v1State())))
  })

  it('经度进入查询与单日评估输入', () => {
    const state = createState()
    state.longitudeDeg = 104.1
    expect(toQuery(state).longitudeDeg).toBe(104.1)
    expect(toEvaluationInput(state, '2026-03-01').longitudeDeg).toBe(104.1)
    state.longitudeDeg = null
    expect(toQuery(state).longitudeDeg).toBeNull()
  })
})

describe('applyState 不残留上一会话的经度', () => {
  it('先设经度 → 加载无经度档案 → 经度为空且哈希与该档案一致', () => {
    const state = createState()
    state.longitudeDeg = 104.1
    const archived = createState()
    archived.longitudeDeg = null
    applyStateTo(state, archived)
    expect(state.longitudeDeg).toBeNull()
    expect(workbenchInputHash(state)).toBe(workbenchInputHash(archived))
  })

  it('加载完全缺字段的旧形态状态时同样归零（默认值铺底）', () => {
    const state = createState()
    state.longitudeDeg = 104.1
    const legacy = { ...createState() } as WorkbenchState
    delete (legacy as Partial<WorkbenchState>).longitudeDeg
    applyStateTo(state, legacy)
    expect(state.longitudeDeg).toBeNull()
  })
})
