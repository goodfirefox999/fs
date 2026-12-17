/**
 * 流派预设（B3）核心模型回归锁。
 *
 * 钉住：内置预设的取值与出处说明、非法取值一律报错不降级、
 * 预设只批量设置既有开关（哈希 payload 不出现任何预设字段）、
 * 套用后口径行按实际取值拼装（预设名不进口径）。
 */
import { describe, expect, it } from 'vitest'
import {
  BUILTIN_PRESETS,
  PRESET_KEYS,
  PRESET_LIMIT,
  PRESET_NAME_MAX,
  PresetError,
  newPresetId,
  normalizeCustomPreset,
  normalizeCustomPresets,
  normalizePresetName,
  normalizePresetValues,
  presetSummary,
  samePresetValues,
  type PresetValues,
} from '@core/zeri/presets'
import { DEFAULT_LATE_ZI_MODE, DEFAULT_TRUE_SOLAR_MODE, kouJingLine } from '@core/zeri/koujing'
import { createState } from '@desktop/workbench'
import { workbenchInputPayload } from '@desktop/archive/model'

/** 桌面默认工作台里预设覆盖的八个开关 */
function desktopDefaults(): PresetValues {
  const state = createState()
  return {
    lateZiMode: state.lateZiMode,
    trueSolarMode: state.trueSolarMode,
    sanShaMode: state.sanShaMode,
    jinShenMode: state.jinShenMode,
    folkMode: state.folkMode,
    chongSangMode: state.chongSangMode,
    onlyHuangDao: state.onlyHuangDao,
    avoidXiuXiong: state.avoidXiuXiong,
  }
}

describe('内置预设', () => {
  it('共三套，各带出处说明，取值覆盖全部八个开关', () => {
    expect(BUILTIN_PRESETS).toHaveLength(3)
    expect(BUILTIN_PRESETS.map((item) => item.name)).toEqual([
      '通书口径',
      '真太阳时口径',
      '四家占山全排',
    ])
    for (const preset of BUILTIN_PRESETS) {
      expect(preset.builtIn).toBe(true)
      expect(preset.note.length, `${preset.name} 缺出处说明`).toBeGreaterThan(20)
      expect(Object.keys(preset.values).sort()).toEqual([...PRESET_KEYS].sort())
      // 自身取值必须过校验（内置预设也走同一条合法口径）
      expect(normalizePresetValues(preset.values)).toEqual(preset.values)
    }
    expect(new Set(BUILTIN_PRESETS.map((item) => item.id)).size).toBe(3)
  })

  it('通书口径的晚子时与真太阳时就是现行默认', () => {
    const tongshu = BUILTIN_PRESETS[0]
    expect(tongshu.values.lateZiMode).toBe(DEFAULT_LATE_ZI_MODE)
    expect(tongshu.values.trueSolarMode).toBe(DEFAULT_TRUE_SOLAR_MODE)
  })

  it('三套预设两两取值不同，且都与口径开关相关', () => {
    const [tongshu, trueSolar, allLayers] = BUILTIN_PRESETS
    expect(samePresetValues(tongshu.values, trueSolar.values)).toBe(false)
    expect(samePresetValues(tongshu.values, allLayers.values)).toBe(false)
    expect(trueSolar.values.trueSolarMode).toBe('DAY_AND_HOUR')
    expect(allLayers.values.sanShaMode).toBe('all')
    expect(allLayers.values.chongSangMode).toBe('reject')
  })
})

describe('取值校验：非法一律报错，不降级', () => {
  const legal = BUILTIN_PRESETS[0].values

  it('缺项报错', () => {
    const { lateZiMode, ...rest } = legal
    void lateZiMode
    expect(() => normalizePresetValues(rest)).toThrow(PresetError)
  })

  it('非法枚举与非法布尔报错', () => {
    expect(() => normalizePresetValues({ ...legal, lateZiMode: 'WHATEVER' })).toThrow(/晚子时口径非法/)
    expect(() => normalizePresetValues({ ...legal, sanShaMode: 'all_layers' })).toThrow(/三煞层级非法/)
    expect(() => normalizePresetValues({ ...legal, onlyHuangDao: 'yes' })).toThrow(/只看黄道日非法/)
    expect(() => normalizePresetValues({ ...legal, trueSolarMode: null })).toThrow(PresetError)
  })

  it('非对象报错', () => {
    expect(() => normalizePresetValues(null)).toThrow(/预设取值必须是对象/)
    expect(() => normalizePresetValues([])).toThrow(/预设取值必须是对象/)
  })

  it('预设名：空、超长、控制字符一律报错', () => {
    expect(normalizePresetName('  我的口径  ')).toBe('我的口径')
    expect(() => normalizePresetName('   ')).toThrow(/不能为空/)
    expect(() => normalizePresetName('字'.repeat(PRESET_NAME_MAX + 1))).toThrow(/不能超过/)
    expect(() => normalizePresetName('a\nb')).toThrow(/控制字符/)
    expect(() => normalizePresetName(42)).toThrow(/必须是字符串/)
  })

  it('自定义预设：id 形状、builtIn 必须为 false', () => {
    const base = { id: newPresetId(), name: '我的口径', note: '', builtIn: false, values: legal }
    expect(normalizeCustomPreset(base)).toEqual(base)
    expect(() => normalizeCustomPreset({ ...base, id: 'preset-1' })).toThrow(/预设 id 非法/)
    expect(() => normalizeCustomPreset({ ...base, builtIn: true })).toThrow(/builtIn/)
    expect(() => normalizeCustomPreset({ ...base, name: '' })).toThrow(/不能为空/)
  })

  it('列表：重复 id、重复名称、超上限、非数组一律整体报错', () => {
    const one = { id: newPresetId(), name: '甲', note: '', builtIn: false, values: legal }
    const two = { ...one, id: newPresetId(), name: '乙' }
    expect(normalizeCustomPresets([one, two])).toHaveLength(2)
    expect(() => normalizeCustomPresets([one, { ...two, id: one.id }])).toThrow(/id 重复/)
    expect(() => normalizeCustomPresets([one, { ...two, name: '甲' }])).toThrow(/名称重复/)
    expect(() => normalizeCustomPresets('nope')).toThrow(/必须是数组/)
    const many = Array.from({ length: PRESET_LIMIT + 1 }, (_, index) => ({
      ...one,
      id: newPresetId(),
      name: `预设${index}`,
    }))
    expect(() => normalizeCustomPresets(many)).toThrow(/不能超过/)
  })

  it('新 id 一定过校验', () => {
    for (let index = 0; index < 50; index++) {
      expect(() => normalizeCustomPreset({
        id: newPresetId(),
        name: `预设${index}`,
        note: '',
        builtIn: false,
        values: legal,
      })).not.toThrow()
    }
  })
})

describe('只批量设置既有开关：不新增判定、不进哈希', () => {
  it('套用通书口径到默认工作台：输入 payload 逐字节不变', () => {
    const state = createState()
    const before = JSON.stringify(workbenchInputPayload(state))
    Object.assign(state, BUILTIN_PRESETS[0].values)
    expect(JSON.stringify(workbenchInputPayload(state))).toBe(before)
  })

  it('套用后 payload 只多出真太阳时这一既有字段，没有任何预设字段', () => {
    const state = createState()
    const keysBefore = Object.keys(workbenchInputPayload(state)).sort()
    Object.assign(state, BUILTIN_PRESETS[1].values)
    const payload = workbenchInputPayload(state)
    expect(Object.keys(payload).sort()).toEqual([...keysBefore, 'trueSolarMode'].sort())
    for (const key of Object.keys(payload)) {
      expect(key.toLowerCase()).not.toContain('preset')
    }
  })

  it('套用只写八个开关：其余工作台输入原样保留', () => {
    const state = createState()
    state.mountShan = '乾'
    state.sittingDeg = 315
    state.hourClock = '23:30'
    state.longitudeDeg = 104.1
    state.subjects = [{ label: '主命1', date: '1975-06-01', gender: 'M' }]
    Object.assign(state, BUILTIN_PRESETS[2].values)
    expect(state.mountShan).toBe('乾')
    expect(state.sittingDeg).toBe(315)
    expect(state.hourClock).toBe('23:30')
    expect(state.longitudeDeg).toBe(104.1)
    expect(state.subjects).toHaveLength(1)
    expect(state.yaoOrder).toBe('ASC')
    expect(state.includesConstruction).toBe(false)
  })

  it('口径行按实际取值拼装：预设名不进口径', () => {
    const state = createState()
    Object.assign(state, BUILTIN_PRESETS[1].values)
    const line = kouJingLine({
      lateZiMode: state.lateZiMode,
      trueSolarMode: state.trueSolarMode,
      hourClock: state.hourClock || null,
      longitudeDeg: state.longitudeDeg,
    })
    // 整句就是按实际取值拼出来的现行文案，没有「预设」字样，也没有预设名冒充口径
    expect(line).toBe(
      '当前口径：晚子时＝归当日；真太阳时＝日柱与时柱都按真太阳时（未填经度，真太阳时口径未生效）；' +
        '换年＝立春当日（元运与年柱同源）；换月＝交节当日；时区＝按东八区钟表时间，未做时区与夏令时校正。' +
        '择日按历日口径，八字模块为盲派口径，两者晚子时日柱可能不同。',
    )
    expect(line).not.toContain('预设')
    expect(line).not.toContain('通书口径')
    expect(line).not.toContain('四家占山全排')
  })
})

describe('取值摘要与比对', () => {
  it('摘要逐项写实际取值', () => {
    const summary = presetSummary(BUILTIN_PRESETS[2].values)
    expect(summary).toContain('晚子时归当日')
    expect(summary).toContain('真太阳时不按')
    expect(summary).toContain('三煞四家占山＋日课相犯')
    expect(summary).toContain('重丧日硬排')
    expect(summary).toContain('只看黄道日是')
    expect(summary).toContain('避开二十八宿判凶日是')
  })

  it('比对：同取值为真，改一项即为假', () => {
    const base = BUILTIN_PRESETS[0].values
    expect(samePresetValues(base, { ...base })).toBe(true)
    expect(samePresetValues(base, { ...base, folkMode: 'warn' })).toBe(false)
  })

  it('桌面默认开关与通书口径逐项相同（套用后无变化）', () => {
    expect(samePresetValues(desktopDefaults(), BUILTIN_PRESETS[0].values)).toBe(true)
  })
})
