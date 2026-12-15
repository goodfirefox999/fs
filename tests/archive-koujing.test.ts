/**
 * 小程序档案口径（v4）：开关写回、重开恢复、非法拒绝、两端同源。
 *
 * 存储走内存版 `uni` 桩：只实现 store 用到的三个同步接口，
 * 「重开」用新的 pinia 实例模拟（state 初值每次都从存储读）。
 */
import { beforeEach, describe, expect, it } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import {
  ARCHIVE_SCHEMA_VERSION,
  inputHashOf,
  inputPayload,
  migrateArchive,
} from '@/core/archive'
import { kouJingLine, resolveCourseHour } from '@/core/zeri/koujing'
import { normalizeWorkbenchState, workbenchInputPayload } from '@desktop/archive/model'
import { createState as createDesktopState } from '@desktop/workbench'
import type { Archive } from '@/core/types'

const memory = new Map<string, unknown>()
;(globalThis as Record<string, unknown>).uni = {
  getStorageSync: (key: string) => memory.get(key) ?? '',
  setStorageSync: (key: string, value: unknown) => {
    memory.set(key, value)
  },
  removeStorageSync: (key: string) => {
    memory.delete(key)
  },
  showToast: () => {},
}

function archiveInput() {
  return {
    mode: 'YANG' as const,
    title: '测试档案',
    eventYear: 2026,
    reading: {
      facingDeg: 180,
      mountDeg: 0,
      northType: 'TRUE' as const,
      declination: 0,
      stability: 0,
      inputMethod: 'MANUAL_DEG' as const,
      uncertainty: 1,
    },
    yang: { propertyType: 'RESIDENTIAL' as const, members: [] },
  }
}

async function freshStore() {
  setActivePinia(createPinia())
  const { useArchiveStore } = await import('@/stores/archive')
  return useArchiveStore()
}

beforeEach(() => {
  memory.clear()
})

describe('小程序档案口径：写回与重开恢复', () => {
  it('建档即带现行默认口径，且哈希与输入一致', async () => {
    const store = await freshStore()
    const created = store.create(archiveInput())
    expect(created.schemaVersion).toBe(ARCHIVE_SCHEMA_VERSION)
    expect(created.hourClock).toBe('')
    expect(created.lateZiMode).toBe('SAME_DAY')
    expect(created.trueSolarMode).toBe('OFF')
    expect(created.inputHash).toBe(inputHashOf(created))
  })

  it('开关写回档案并落盘；重开后恢复，哈希随口径变', async () => {
    const store = await freshStore()
    const created = store.create(archiveInput())
    const saved = store.update(created.id, {
      hourClock: '23:30',
      lateZiMode: 'NEXT_DAY',
      trueSolarMode: 'HOUR_ONLY',
    })
    expect(saved?.hourClock).toBe('23:30')
    expect(saved?.inputHash).not.toBe(created.inputHash)

    const reopened = await freshStore()
    const item = reopened.getById(created.id)
    expect(item?.hourClock).toBe('23:30')
    expect(item?.lateZiMode).toBe('NEXT_DAY')
    expect(item?.trueSolarMode).toBe('HOUR_ONLY')
    expect(item?.inputHash).toBe(inputHashOf(item as Archive))
    // 锚点不动：改口径不该把择日起点挪到另一天
    expect(item?.asOfDate).toBe(created.asOfDate)
  })

  it('恢复默认口径后哈希回到建档时的值', async () => {
    const store = await freshStore()
    const created = store.create(archiveInput())
    store.update(created.id, { lateZiMode: 'NIGHT_ZI' })
    const restored = store.update(created.id, { lateZiMode: 'SAME_DAY' })
    expect(restored?.inputHash).toBe(created.inputHash)
  })

  it('非法口径写回被拒绝，档案与哈希保持原样', async () => {
    const store = await freshStore()
    const created = store.create(archiveInput())
    const before = store.getById(created.id) as Archive
    expect(() => store.update(created.id, { lateZiMode: 'WHATEVER' as never })).toThrow()
    expect(() => store.update(created.id, { hourClock: '25:00' })).toThrow()
    const after = store.getById(created.id) as Archive
    expect(after.lateZiMode).toBe(before.lateZiMode)
    expect(after.hourClock).toBe(before.hourClock)
    expect(after.inputHash).toBe(before.inputHash)
  })

  it('落盘档案含非法口径时读档报错，不静默降级', async () => {
    const store = await freshStore()
    const created = store.create(archiveInput())
    const raw = memory.get('jl_archives_v1') as Array<Record<string, unknown>>
    const total = raw.length
    raw[0].trueSolarMode = 'YES'
    const reopened = await freshStore()
    // 坏档案进失败清单、不进列表；其余档案照常读出
    expect(reopened.archives).toHaveLength(total - 1)
    expect(reopened.archives.some((item) => item.id === created.id)).toBe(false)
    expect(reopened.migrationFailures).toHaveLength(1)
    expect(reopened.migrationFailures[0].index).toBe(0)
    expect(reopened.migrationFailures[0].error).toContain('真太阳时口径非法')
  })
})

describe('桌面与小程序：同口径同结果，格式不同构', () => {
  it('默认值与枚举取值两端一致', () => {
    const desktopDefault = normalizeWorkbenchState({})
    const mpDefault = migrateArchive({ ...archiveInput(), schemaVersion: 3 })
    expect(desktopDefault.hourClock).toBe(mpDefault.hourClock)
    expect(desktopDefault.lateZiMode).toBe(mpDefault.lateZiMode)
    expect(desktopDefault.trueSolarMode).toBe(mpDefault.trueSolarMode)

    const desktopCustom = normalizeWorkbenchState({
      hourClock: '23:30',
      lateZiMode: 'NIGHT_ZI',
      trueSolarMode: 'DAY_AND_HOUR',
    })
    const mpCustom = migrateArchive({
      ...archiveInput(),
      schemaVersion: 3,
      hourClock: '23:30',
      lateZiMode: 'NIGHT_ZI',
      trueSolarMode: 'DAY_AND_HOUR',
    })
    expect(desktopCustom.lateZiMode).toBe(mpCustom.lateZiMode)
    expect(desktopCustom.trueSolarMode).toBe(mpCustom.trueSolarMode)
  })

  it('同一口径在两端得到同一口径行与同一时辰解析', () => {
    const desktop = createDesktopState()
    desktop.hourClock = '23:30'
    desktop.lateZiMode = 'NEXT_DAY'
    desktop.trueSolarMode = 'HOUR_ONLY'
    const mp = migrateArchive({
      ...archiveInput(),
      schemaVersion: 3,
      hourClock: '23:30',
      lateZiMode: 'NEXT_DAY',
      trueSolarMode: 'HOUR_ONLY',
    })

    expect(
      kouJingLine({
        lateZiMode: desktop.lateZiMode,
        trueSolarMode: desktop.trueSolarMode,
        hourClock: desktop.hourClock,
        longitudeDeg: desktop.longitudeDeg,
      }),
    ).toBe(
      kouJingLine({
        lateZiMode: mp.lateZiMode,
        trueSolarMode: mp.trueSolarMode,
        hourClock: mp.hourClock ?? null,
        longitudeDeg: null,
      }),
    )

    const fromDesktop = resolveCourseHour({
      date: '2026-03-01',
      hourBranch: null,
      hourClock: desktop.hourClock,
      lateZiMode: desktop.lateZiMode,
      trueSolarMode: desktop.trueSolarMode,
      longitudeDeg: desktop.longitudeDeg,
    })
    const fromMp = resolveCourseHour({
      date: '2026-03-01',
      hourBranch: null,
      hourClock: mp.hourClock ?? null,
      lateZiMode: mp.lateZiMode,
      trueSolarMode: mp.trueSolarMode,
      longitudeDeg: null,
    })
    expect(fromMp).toEqual(fromDesktop)
  })

  it('两端档案不同构：只有口径三字段同名同义，哈希互不可校验', () => {
    const desktopKeys = Object.keys(workbenchInputPayload(createDesktopState()))
    const mpKeys = Object.keys(
      inputPayload(migrateArchive({ ...archiveInput(), schemaVersion: 3 }) as never) as Record<
        string,
        unknown
      >,
    )
    // 桌面是一次择日查询（用事、坐山、扫描窗口、严格度开关）
    expect(desktopKeys).toContain('mountShan')
    expect(desktopKeys).toContain('startDate')
    // 小程序是一处房产/纪念地（模式、用事年、读数、成员）
    expect(mpKeys).toContain('reading')
    expect(mpKeys).toContain('eventYear')
    expect(mpKeys).not.toContain('mountShan')
    // 默认口径下两端 payload 都不含口径字段
    expect(desktopKeys).not.toContain('lateZiMode')
    expect(mpKeys).not.toContain('lateZiMode')
  })
})
