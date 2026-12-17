/**
 * 全面吸收第二轮（上游整个开源仓库）的测试：
 * - 神煞说明词典（59 类全覆盖 + 未收录兜底 + 合规措辞）；
 * - 省市区三级联动与经纬度（区县解析 / 路径 / 坐标质量 / 虚拟市级名）；
 * - 关系留意与四柱节点探索（宾主 / 根气 / 来源 / 意向 / 关系）；
 * - 命局点睛（确定性、取象 + 主线回接、直排可用）；
 * - 最近命盘（localStorage 去重 / 上限 / 删除）。
 */
import { describe, expect, it } from 'vitest'
import {
  DEFAULT_BAZI_FORM,
  SHENSHA_NAMES,
  buildBaziPreview,
  buildNodeInspector,
  computeBazi,
  coordQualityNote,
  coordText,
  friendlyCity,
  getAreas,
  getCities,
  getProvinces,
  pillarNodeRoles,
  regionPath,
  relationHints,
  resolveRegion,
  seasonLine,
  shenshaInfo,
  stemProfile,
} from '@core/bazi'
import { formToInput } from '@core/bazi/present'
import { renderBaziReportHtml } from '@desktop/report/bazi'
import {
  SAVED_BAZI_LIMIT,
  formatSavedAt,
  loadSavedProfiles,
  profileSignature,
  removeProfile,
  saveProfile,
} from '@desktop/bazi/saved'

function sampleChart() {
  const r = computeBazi(formToInput({ ...DEFAULT_BAZI_FORM, name: '示例' }))
  if (!r.ok) throw new Error(r.message)
  return r.data
}

describe('神煞说明词典（shensha-info）', () => {
  it('59 类神煞全部有说明，且与规则库名称一一对应', () => {
    expect(SHENSHA_NAMES.length).toBe(59)
    const chart = sampleChart()
    const ruleNames: string[] = Array.from(new Set<string>((chart.shen_sha_full || []).map((r: any) => String(r.name))))
    for (const name of ruleNames) {
      const info = shenshaInfo(name)
      expect(info.summary, name).toBeTruthy()
      expect(info.traditional, name).toBeTruthy()
      expect(info.method, name).toBeTruthy()
      expect(info.detail, name).toBeTruthy()
    }
    const tianyi = shenshaInfo('天乙贵人')
    expect(tianyi.method).toContain('年干、日干')
    expect(tianyi.detail).toContain('一定富贵')
    // 合规措辞：不出现被扫描拦截的「必然」
    expect(JSON.stringify(shenshaInfo('天乙贵人'))).not.toContain('必然')
  })

  it('未收录神煞返回中性兜底说明', () => {
    const info = shenshaInfo('自定义神煞')
    expect(info.summary).toContain('自定义神煞')
    expect(info.rule).toContain('规则库')
  })
})

describe('省市区三级联动（china-regions）', () => {
  it('数据规模与区县解析：安徽省宣城市宣州区', () => {
    const provinces = getProvinces()
    expect(provinces.length).toBe(34)
    const cities = getCities('34')
    expect(cities.some((c) => c.n === '宣城市')).toBe(true)
    const areas = getAreas('34', '3418')
    expect(areas.some((a) => a.n === '宣州区')).toBe(true)
    const resolved = resolveRegion('34', '3418', '341802')
    expect(resolved).not.toBeNull()
    expect(resolved!.label).toBe('安徽省 宣城市 宣州区')
    expect(resolved!.longitude).toBeCloseTo(118.762549, 5)
    expect(resolved!.latitude).toBeCloseTo(30.952158, 5)
    expect(resolved!.quality).toBe('exact')
    expect(resolveRegion('34', '3418', '999999')).toBeNull()
    expect(resolveRegion('', '', '')).toBeNull()
  })

  it('虚拟市级名（市辖区 / 县）不重复出现在路径里', () => {
    const province = { c: '99', n: '测试省', x: 0, y: 0, s: [] }
    const virtualCity = { c: '9901', n: '市辖区', x: 0, y: 0, s: [] }
    const area = { c: '990101', n: '测试区', x: 110, y: 30 }
    expect(friendlyCity(virtualCity, province)).toBe('测试省')
    expect(friendlyCity({ ...virtualCity, n: '杭州市' }, province)).toBe('杭州市')
    const path = regionPath(province, virtualCity, area)
    expect(path).toBe('测试省 测试区')
    expect(path).not.toContain('市辖区')
    // 市级名与省级同名（直辖市）不重复
    expect(regionPath({ c: '11', n: '北京市', x: 0, y: 0, s: [] }, { c: '1101', n: '北京市', x: 0, y: 0, s: [] }, area)).toBe('北京市 测试区')
  })

  it('坐标质量与经纬度文字', () => {
    expect(coordQualityNote('exact')).toBe('区县代表坐标')
    expect(coordQualityNote('code-fallback')).toBe('坐标为行政区中心估算')
    expect(coordQualityNote('manual')).toBe('手动输入经纬度')
    expect(coordText(118.762549, 30.952158, 'Asia/Shanghai', 'exact')).toBe(
      '北纬30.95 东经118.76 · Asia/Shanghai · 区县代表坐标'
    )
    expect(coordText(-74.006, 40.7128, 'America/New_York', 'manual')).toContain('西经74.01')
    expect(coordText(Number.NaN)).toBe('—')
  })

  it('默认表单选中安徽省宣城市宣州区并带出经度', () => {
    expect(DEFAULT_BAZI_FORM.provinceCode).toBe('34')
    expect(DEFAULT_BAZI_FORM.cityCode).toBe('3418')
    expect(DEFAULT_BAZI_FORM.areaCode).toBe('341802')
    const input = formToInput(DEFAULT_BAZI_FORM)
    expect(input.birth_region).toBe('安徽省 宣城市 宣州区')
  })
})

describe('关系留意与四柱节点探索（inspect）', () => {
  it('天干留意 / 地支留意：去重摘要，无关系时给出中性文案', () => {
    const chart = sampleChart()
    const hints = relationHints(chart.blind_judgment)
    // 样例盘（庚午 壬午 辛亥 癸巳）天干无合冲、地支有巳亥冲
    expect(hints.stem).toBe('无明显合冲关系')
    expect(hints.branch).toContain('冲')
    // 甲己合的例子：四柱直排 己巳 丙子 丙寅 甲午
    const withCombine = computeBazi({
      gender: 'male',
      input_mode: 'pillars',
      direct_pillars: { year: '己巳', month: '丙子', day: '丙寅', hour: '甲午' },
    })
    expect(withCombine.ok).toBe(true)
    if (withCombine.ok) {
      const h2 = relationHints(withCombine.data.blind_judgment)
      expect(h2.stem).toContain('合')
      expect(h2.branch).toContain('冲')
    }
    expect(relationHints(null)).toEqual({ stem: '无明显合冲关系', branch: '无明显合冲关系' })
  })

  it('第一主线主体 / 目标节点角色映射', () => {
    const chart = sampleChart()
    const j = chart.blind_judgment
    const primary = j.mainline.primary
    expect(primary).toBeTruthy()
    const roles = pillarNodeRoles(j)
    for (const id of primary.actorNodes || []) expect(['actor', 'both']).toContain(roles[id])
    for (const id of primary.targetNodes || []) expect(['target', 'both']).toContain(roles[id])
    expect(pillarNodeRoles(null)).toEqual({})
  })

  it('节点探索：位置 / 十神 / 宾主 / 根气 / 来源 / 意向 / 参与关系', () => {
    const chart = sampleChart()
    const j = chart.blind_judgment
    const nodeId = j.mainline.primary.actorNodes[0]
    const info = buildNodeInspector(j, nodeId)
    expect(info).not.toBeNull()
    expect(info!.nodeId).toBe(nodeId)
    expect(info!.title).toContain(info!.char)
    expect(['年柱', '月柱', '日柱', '时柱']).toContain(info!.positionLabel.slice(0, 2))
    expect(['主位', '宾位', '主宾之间', '—']).toContain(info!.sideLabel)
    expect(info!.rootText).toBeTruthy()
    expect(info!.originText).toBeTruthy()
    expect(info!.intentText).toBeTruthy()
    expect(info!.relationCount).toBeGreaterThanOrEqual(0)
    expect(Array.isArray(info!.relations)).toBe(true)
    // 地支节点没有 root 记录时给出「地支实体」而不是编造根气
    const branchInfo = buildNodeInspector(j, 'original.year.branch')
    expect(branchInfo).not.toBeNull()
    expect(branchInfo!.rootText).toBe('地支实体')
    expect(buildNodeInspector(j, 'not.exist')).toBeNull()
    expect(buildNodeInspector(null, nodeId)).toBeNull()
  })
})

describe('命局点睛（preview）', () => {
  it('取象数据：十天干与五行四季气象可用', () => {
    expect(stemProfile('辛')?.label).toBe('辛金')
    expect(stemProfile('辛')?.image).toBe('珠玉精金')
    expect(stemProfile('甲')?.image).toBe('参天之木')
    expect(stemProfile('X')).toBeNull()
    expect(seasonLine('金', '夏')).toContain('夏火炼金')
    expect(seasonLine('木', '春')).toContain('春木得时')
  })

  it('确定性输出：同一命盘两次结果一致，含取象 + 主线回接', () => {
    const chart = sampleChart()
    const a = buildBaziPreview(chart)
    const b = buildBaziPreview(chart)
    expect(a).toEqual(b)
    expect(a.title).toBe('命局点睛')
    expect(a.opening).toContain('日主辛金')
    expect(a.opening).toContain('珠玉精金')
    expect(a.opening).toContain('午月')
    expect(a.opening).toContain('夏')
    expect(a.visible).toContain('命局第一主功')
    expect(a.visible).toContain('成果归属')
    expect(a.tags).toContain('辛金')
    expect(a.tags).toContain('夏令')
    expect(a.meta).toContain('MP2-0189')
  })

  it('四柱直排（无判盘岁运）同样可生成，且不虚构主线', () => {
    const r = computeBazi({
      name: '直排',
      gender: 'male',
      input_mode: 'pillars',
      direct_pillars: { year: '己巳', month: '丙子', day: '丙寅', hour: '甲午' },
    })
    expect(r.ok).toBe(true)
    if (!r.ok) return
    const preview = buildBaziPreview(r.data)
    expect(preview.opening).toContain('日主丙火')
    expect(preview.opening).toContain('子月')
    expect(preview.visible.length).toBeGreaterThan(0)
    // 导出报告同步包含命局点睛
    const html = renderBaziReportHtml(r.data, { generatedAt: 'x' })
    expect(html).toContain('命局点睛')
    expect(html).toContain('太阳之火')
  })
})

describe('最近命盘（localStorage 本机保存）', () => {
  function mockStorage() {
    const data = new Map<string, string>()
    const store = {
      getItem: (k: string) => (data.has(k) ? data.get(k)! : null),
      setItem: (k: string, v: string) => void data.set(k, v),
      removeItem: (k: string) => void data.delete(k),
      clear: () => void data.clear(),
      key: (i: number) => Array.from(data.keys())[i] ?? null,
      get length() {
        return data.size
      },
    }
    ;(globalThis as any).localStorage = store
    return store
  }

  it('保存 / 同输入去重 / 上限 / 删除 / 非法内容容错', () => {
    const store = mockStorage()
    store.clear()
    expect(loadSavedProfiles()).toEqual([])

    const form = { ...DEFAULT_BAZI_FORM, name: '甲' }
    expect(profileSignature(form)).toContain('datetime|甲|male|solar')
    const list1 = saveProfile(form, '1990-06-15 · 庚午 壬午 辛亥 癸巳', 1000)
    expect(list1).toHaveLength(1)
    expect(list1[0].name).toBe('甲')
    expect(loadSavedProfiles()).toHaveLength(1)

    // 同输入再次保存：只更新不新增
    const list2 = saveProfile(form, '更新后的摘要', 2000)
    expect(list2).toHaveLength(1)
    expect(list2[0].summary).toBe('更新后的摘要')
    expect(list2[0].savedAt).toBe(2000)

    // 不同输入新增，且上限 20 条
    for (let i = 0; i < SAVED_BAZI_LIMIT + 5; i++) {
      saveProfile({ ...form, name: `命主${i}`, date: `1990-06-${String((i % 28) + 1).padStart(2, '0')}` }, 's', 3000 + i)
    }
    expect(loadSavedProfiles()).toHaveLength(SAVED_BAZI_LIMIT)

    const firstId = loadSavedProfiles()[0].id
    expect(removeProfile(firstId)).toHaveLength(SAVED_BAZI_LIMIT - 1)
    expect(loadSavedProfiles().some((x) => x.id === firstId)).toBe(false)

    // 存储内容损坏时返回空列表，不抛错
    store.setItem('zhuju.bazi.saved.v1', '{bad json')
    expect(loadSavedProfiles()).toEqual([])
    store.setItem('zhuju.bazi.saved.v1', JSON.stringify([{ id: 1 }, null, { id: 'ok', name: 'n', savedAt: 1, form: {} }]))
    expect(loadSavedProfiles()).toHaveLength(1)

    expect(formatSavedAt(new Date(2026, 11, 17, 9, 5).getTime())).toBe('2026-12-17 09:05')
  })
})
