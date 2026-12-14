import { describe, expect, it } from 'vitest'
import type { ZeRiResult } from '@core/types'
import { buildZeRi } from '@core/engines/zeri'
import { buildPaipanReport } from '@core/paipan'
import { buildOverlay } from '@core/luantou/overlay'
import { judgeLuanTou } from '@core/luantou/judge'
import { createEmptyLayer } from '@core/luantou/model'
import type { LuanTouLayer } from '@core/luantou/types'
import { renderWindowReportHtml, type WindowReportMeta } from '@desktop/report/window'
import { NOT_EMBEDDED_TEXT, NO_IMAGE_TEXT, renderLuanTouSection } from '@desktop/report/luantou'

const P = (x: number, y: number) => ({ x, y })
const TINY_PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=='

const META: WindowReportMeta = {
  generatedAt: '2026-12-15 12:00',
  taskLabel: '入宅安床',
  mountShan: '子',
  sittingDeg: 0,
  startDate: '2026-03-01',
  daysCount: 60,
}

/** 300×300 户型：西北角缺 100×100；门在南墙、窗在北墙正对；灶在中宫；厕在东南角。 */
function sampleLayer(withImage = true): LuanTouLayer {
  const layer = createEmptyLayer('w_test')
  layer.image = withImage
    ? { name: '户型图.png', width: 300, height: 300, dataUrl: TINY_PNG }
    : null
  layer.calibration.origin = P(150, 150)
  layer.calibration.northMode = 'manual'
  layer.calibration.northDeg = 0
  layer.calibration.scale = { ax: 0, ay: 300, bx: 300, by: 300, meters: 3 }
  layer.outline = {
    points: [P(100, 0), P(300, 0), P(300, 300), P(0, 300), P(0, 100), P(100, 100)],
    closed: true,
  }
  layer.points = [
    { id: 'door', kind: 'door', x: 150, y: 290, facingDeg: 180 },
    { id: 'win', kind: 'window', x: 150, y: 10, facingDeg: 0 },
    { id: 'stove', kind: 'stove', x: 150, y: 150, facingDeg: 180 },
    { id: 'wc', kind: 'toilet', x: 280, y: 280, facingDeg: null },
    { id: 'bow', kind: 'road_bow', x: 320, y: 150, facingDeg: 270 },
  ]
  layer.lines = [
    { id: 'w1', kind: 'wall', ax: 100, ay: 100, bx: 100, by: 0 },
    { id: 'p1', kind: 'path', ax: 150, ay: 290, bx: 150, by: 150 },
  ]
  return layer
}

function scan(): ZeRiResult {
  return buildZeRi({
    startDate: META.startDate,
    daysCount: META.daysCount,
    category: 'YANG_RUZHAI',
    mountShan: META.mountShan,
    eventYear: 2026,
    familyBirths: [],
    maxResults: 20,
  })
}

describe('窗口报告的峦头节', () => {
  const result = scan()
  const paipan = buildPaipanReport({ mountShan: '子', sittingDeg: 0, year: 2026, members: [] })

  it('无标注层时不出该节，既有章节编号不变', () => {
    const html = renderWindowReportHtml(result, META)
    expect(html).not.toContain('峦头标注与判定')
    expect(html).toContain('八、说明与边界')
    const withPaipan = renderWindowReportHtml(result, { ...META, paipan })
    expect(withPaipan).toContain('八、排盘（同一坐向）')
    expect(withPaipan).toContain('九、说明与边界')
  })

  it('有标注层时出节：排盘之后、说明之前，编号顺延', () => {
    const withBoth = renderWindowReportHtml(result, { ...META, paipan, luantou: sampleLayer() })
    expect(withBoth).toContain('八、排盘（同一坐向）')
    expect(withBoth).toContain('九、峦头标注与判定')
    expect(withBoth).toContain('十、说明与边界')

    const onlyLuanTou = renderWindowReportHtml(result, { ...META, luantou: sampleLayer() })
    expect(onlyLuanTou).not.toContain('排盘（同一坐向）')
    expect(onlyLuanTou).toContain('八、峦头标注与判定')
    expect(onlyLuanTou).toContain('九、说明与边界')
  })

  it('口径行写明北向与坐山线度同源、中宫同口径、未标定写法', () => {
    const html = renderWindowReportHtml(result, { ...META, luantou: sampleLayer() })
    expect(html).toContain('北向为真北，与本报告的坐山线度 0°（真北）同源')
    expect(html).toContain('中宫范围与九宫叠加显示同口径')
    expect(html).toContain('不作吉凶判断')
    expect(html).toContain('不提供调整建议')
    expect(html).toContain('北向：图上真北方向 0.0°（手动指定')
    expect(html).toContain('1 像素 ≈ 0.0100 m')
  })

  it('标注清单逐点列出落宫、方位、朝向、距离；外部形煞标明不判定', () => {
    const html = renderLuanTouSection(sampleLayer(), 0)
    expect(html).toContain('标注清单')
    expect(html).toContain('离宫 · 正南')
    expect(html).toContain('180.0°（午山）')
    expect(html).toContain('1.40 m')
    expect(html).toContain('道路反弓')
    expect(html).toContain('仅标注，不判定')
    expect(html).toContain('线段 2 条（墙线 1、动线 1）')
    expect(html).toContain('户型轮廓 6 个顶点，已闭合')
    expect(html).toContain('外接矩形面积 9.00 m²')
  })

  it('四类判定逐条落地：类型、方位、距离、夹角、依据、阈值出处与核对状态', () => {
    const html = renderLuanTouSection(sampleLayer(), 0)
    expect(html).toContain('判定<span class="count">3 条</span>')
    for (const name of ['缺角', '穿堂（入户门正对窗/阳台门）', '门灶相对（灶口朝门）']) {
      expect(html, `判定表缺少「${name}」`).toContain(name)
    }
    expect(html).toContain('乾宫 · 西北')
    expect(html).toContain('「外接矩形 − 户型轮廓」在本宫内缺 100.0%')
    expect(html).toContain('夹角 0.0°')
    expect(html).toContain('缺角比例：33.3%')
    expect(html).toContain('现代户型图缺角比例口径（本工具经验默认值，无古籍原文出处）')
    expect(html).toContain('流派口径')
    expect(html).toContain('原文未核对')
    // 厕在东南角、不在中宫：不出厕占中宫，改为数据缺口提示
    expect(html).not.toContain('厕占中宫')
    expect(html).toContain('已标注厕位 1 处，均不在中宫。')
    expect(html).toContain('已标注 1 处外部形煞：仅标注，不判定。')
  })

  it('阈值出处表三条齐全，并写明不是古法', () => {
    const html = renderLuanTouSection(sampleLayer(), 0)
    expect(html).toContain('阈值出处')
    for (const label of ['缺角比例', '穿堂夹角', '门灶相对夹角']) {
      expect(html).toContain(label)
    }
    expect(html).toContain('不是古法')
    expect(html).toContain('未实现：')
  })

  it('未标定比例尺时距离与面积写「未标定」，不编数', () => {
    const layer = sampleLayer()
    layer.calibration.scale = null
    const html = renderLuanTouSection(layer, 0)
    expect(html).toContain('未标定')
    expect(html).toContain('比例尺未标定：距离与面积一律写「未标定」')
    expect(html).not.toMatch(/\d+\.\d+ m²/)
  })

  it('底图以 data URL 内嵌；无底图与超大底图都明确写明', () => {
    const embedded = renderLuanTouSection(sampleLayer(), 0)
    expect(embedded).toContain('<image href="data:image/png;base64,')
    expect(embedded).toContain('底图已内嵌（户型图.png）')
    expect(embedded).not.toContain('底图未内嵌')

    const noImage = renderLuanTouSection(sampleLayer(false), 0)
    expect(noImage).toContain(NO_IMAGE_TEXT)
    expect(noImage).not.toContain('<image href=')

    const huge = sampleLayer()
    huge.image = { name: 'huge.png', width: 300, height: 300, dataUrl: `data:image/png;base64,${'A'.repeat(4 * 1024 * 1024)}` }
    const tooBig = renderLuanTouSection(huge, 0)
    expect(tooBig).toContain(NOT_EMBEDDED_TEXT)
    expect(tooBig).not.toContain('<image href=')
  })

  it('仍然自包含：无外部脚本与样式，叠加图是内联 SVG', () => {
    const html = renderWindowReportHtml(result, { ...META, luantou: sampleLayer() })
    expect(html).not.toMatch(/<script\s+src=/i)
    expect(html).not.toMatch(/<link[^>]+stylesheet/i)
    expect(html).toContain('<svg class="lt-svg"')
    expect(html).toContain('lt-figure')
  })

  it('转义用户可控文本（底图文件名）', () => {
    const layer = sampleLayer()
    layer.image = { name: '<img src=x onerror=alert(1)>', width: 300, height: 300, dataUrl: TINY_PNG }
    const html = renderLuanTouSection(layer, 0)
    expect(html).not.toContain('onerror=alert(1)>')
    expect(html).toContain('&lt;img')
  })

  it('无命中时明示未命中并列出已实现清单，不留空表', () => {
    const empty = createEmptyLayer('w_test')
    const html = renderLuanTouSection(empty, 0)
    expect(html).toContain('本次标注未命中已实现判定')
    expect(html).toContain('已实现：缺角')
    expect(html).toContain('未标注任何点位')
    expect(html).toContain('北向未标定')
  })

  it('说明与边界补一条峦头口径：不判吉凶、阈值为经验值、几何量有单测', () => {
    const html = renderWindowReportHtml(result, { ...META, luantou: sampleLayer() })
    expect(html).toContain('峦头节只输出类型、方位、距离/夹角与依据')
    expect(html).toContain('不是古法')
    expect(html).toContain('几何量（方位、距离、夹角、面积、落宫）由本工具计算并有单测覆盖')
  })
})

describe('叠加显示几何（界面与报告同源）', () => {
  it('九宫格、轮廓、外接矩形、点位与朝向线都换算成图上坐标', () => {
    const layer = sampleLayer()
    const overlay = buildOverlay(layer, judgeLuanTou(layer, 0))
    expect(overlay.cells).toHaveLength(9)
    const nw = overlay.cells.find((cell) => cell.palace === 6)!
    expect(nw.label).toBe('乾宫 · 西北')
    // 北向坐标 (e, n) 的四角顺序：西南、东南、东北、西北
    expect(nw.points).toBe('0.0,100.0 100.0,100.0 100.0,0.0 0.0,0.0')
    expect(nw.cx).toBeCloseTo(50, 6)
    expect(nw.cy).toBeCloseTo(50, 6)
    expect(overlay.outline?.closed).toBe(true)
    expect(overlay.outline?.points).toContain('100.0,100.0')
    expect(overlay.boundingRect).toBe('0.0,0.0 300.0,0.0 300.0,300.0 0.0,300.0')
    expect(overlay.points).toHaveLength(5)
    const door = overlay.points.find((point) => point.id === 'door')!
    expect(door.facingX).toBeCloseTo(150, 6)
    expect(door.facingY).toBeCloseTo(324, 6) // 门向朝图下
    expect(door.palaceLabel).toBe('离宫 · 正南')
    expect(door.judged).toBe(true)
    expect(overlay.points.find((point) => point.id === 'bow')!.judged).toBe(false)
    expect(overlay.lines.map((line) => line.label)).toEqual(['墙线', '动线'])
    expect(overlay.origin).toEqual(P(150, 150))
    // 图上真北为 0°：北箭头指向图上
    expect(overlay.northArrow!.x2).toBeCloseTo(150, 6)
    expect(overlay.northArrow!.y2).toBeLessThan(150)
    expect(overlay.axis).toBeNull()
    expect(overlay.scale?.label).toBe('3 m')
    expect(overlay.viewBox).toEqual({ x: 0, y: 0, width: 300, height: 300 })
  })

  it('北向未标定时不出九宫；无底图时按图元范围取画幅', () => {
    const layer = sampleLayer(false)
    layer.calibration.northMode = 'sitting'
    layer.calibration.northDeg = null
    const overlay = buildOverlay(layer, judgeLuanTou(layer, 0))
    expect(overlay.cells).toEqual([])
    expect(overlay.northArrow).toBeNull()
    expect(overlay.image).toBeNull()
    expect(overlay.viewBox.width).toBeGreaterThan(300)
    expect(overlay.viewBox.x).toBeLessThan(0)
  })

  it('坐向线按标定方向画，并标出指向坐山还是向首', () => {
    const layer = sampleLayer(false)
    layer.calibration.axisDeg = 180
    layer.calibration.axisPoints = 'facing'
    const overlay = buildOverlay(layer, judgeLuanTou(layer, 0))
    expect(overlay.axis).not.toBeNull()
    expect(overlay.axis!.y2).toBeGreaterThan(150)
  })

  it('空图层给出默认画幅', () => {
    const overlay = buildOverlay(createEmptyLayer('w_test'), judgeLuanTou(createEmptyLayer('w_test'), 0))
    expect(overlay.viewBox).toEqual({ x: 0, y: 0, width: 800, height: 600 })
    expect(overlay.points).toEqual([])
    expect(overlay.outline).toBeNull()
  })
})
