/**
 * 峦头判定层：纯函数，输入标注层 + 工作台坐山线度，输出「类型 + 方位 + 距离/夹角 + 依据」。
 *
 * 铁律：
 * - 不作吉凶判断，不给调整建议；名称里只写「在阈值内 / 未在阈值内」这类量值关系。
 * - 每条判定带阈值出处与核对状态；阈值默认值是经验口径（`evidence: 'school'`），
 *   没有古籍原文出处的一律 `verification: 'unverified'`，不得在任何文案里写成古法。
 * - 未标定比例尺时距离与面积写「未标定」，不编数；未闭合 / 自交的轮廓不判缺角并提示。
 *
 * 北向与九宫口径见 `calibration.ts` 与 `grid.ts`，本文件不另立定义。
 */

import type { PalaceId } from '../types'
import { PALACES } from '../constants/luoshu'
import { resolveMountain } from '../constants/shan24'
import type { EvidenceLevel, SourceRef, VerificationStatus } from '../zeri/types'
import { metersPerPixel, resolveNorth, type NorthResolution } from './calibration'
import {
  angleBetweenDeg,
  clipPolygonToRect,
  distancePx,
  hasSelfIntersection,
  imageBearing,
  minAreaBoundingRect,
  normalizeDeg,
  polygonArea,
  polygonBounds,
  polygonCentroid,
  toNorthFrame,
} from './geometry'
import { buildGrid, locateInGrid, palaceLabel, sectorPalaceOf, type GridFrame } from './grid'
import { POINT_KIND_LABELS, isExternalKind } from './model'
import type {
  ImagePoint,
  LuanTouFinding,
  LuanTouLayer,
  LuanTouPointReport,
  LuanTouThresholdInfo,
  LuanTouThresholds,
} from './types'

const VERIFICATION: VerificationStatus = 'unverified'
/** 判定口径本身：通行说法，未核对古籍原文。 */
const RULE_EVIDENCE: EvidenceLevel = 'school'
/** 阈值：经验默认值，无古籍原文出处。 */
const THRESHOLD_EVIDENCE: EvidenceLevel = 'school'

const GEOMETRY_LOCUS = '方位、距离、夹角与面积由本工具按几何计算（单测覆盖）；判定门槛见阈值出处'

function ruleSource(code: string, title: string, lineageNote: string): SourceRef {
  return {
    id: `LT_RULE_${code}`,
    title,
    locus: GEOMETRY_LOCUS,
    lineageNote,
    evidence: RULE_EVIDENCE,
  }
}

const MISSING_SOURCE = ruleSource(
  'MISSING_CORNER',
  '户型缺角（轮廓与外接矩形求差）',
  '做法为现代户型图通行做法，本项目未核对古籍原文；本工具只陈述缺失面积与落宫，不作吉凶判断。',
)

const CHUAN_TANG_SOURCE = ruleSource(
  'CHUAN_TANG',
  '穿堂（入户门与窗/阳台门正对）',
  '「门与窗/阳台门正对」为现代阳宅通行说法，本项目未核对古籍原文；' +
    '门朝向线取门向的反向（由外向内，气流进入方向），只陈述夹角与距离，不作吉凶判断。',
)

const MEN_ZAO_SOURCE = ruleSource(
  'MEN_ZAO',
  '门灶相对（灶口朝门）',
  '「灶口不宜朝门」为现代阳宅通行说法，本项目未核对古籍原文；' +
    '只陈述灶口朝向线与灶→门连线的夹角及距离，不作吉凶判断。',
)

const TOILET_CENTER_SOURCE = ruleSource(
  'TOILET_CENTER',
  '厕占中宫（厕位落入九宫中宫）',
  '「厕不宜占中宫」为现代阳宅通行说法，本项目未核对古籍原文；' +
    '中宫范围与九宫叠加显示同口径，只陈述落宫结果，不作吉凶判断。',
)

interface ThresholdMeta {
  label: string
  unit: string
  description: string
  source: SourceRef
}

const THRESHOLD_META: Record<keyof LuanTouThresholds, ThresholdMeta> = {
  missingRatio: {
    label: '缺角比例',
    unit: '比例',
    description: '某宫内「外接矩形 − 户型轮廓」面积 ÷ 该宫内外接矩形面积 ≥ 阈值时列为缺角',
    source: {
      id: 'LT_THRESHOLD_MISSING_RATIO',
      title: '现代户型图缺角比例口径（本工具经验默认值，无古籍原文出处）',
      locus: '默认值 1/3：现代户型图缺角讨论中常见的比例说法，本项目未核对任何古籍原文',
      lineageNote: '缺角的比例门槛各派不一，未见可核验的古籍原文；阈值可调，默认值只是经验口径，不得当作古法。',
      evidence: THRESHOLD_EVIDENCE,
    },
  },
  chuanTangAngleDeg: {
    label: '穿堂夹角',
    unit: '度',
    description: '门朝向线（由外向内）与 门→窗/阳台门 连线的夹角 ≤ 阈值时列为穿堂',
    source: {
      id: 'LT_THRESHOLD_CHUAN_TANG_ANGLE',
      title: '现代阳宅「门与窗/阳台门正对」容差口径（本工具经验默认值，无古籍原文出处）',
      locus: '默认值 30°：现代户型图「正对」判定中常见的容差量级，本项目未核对任何古籍原文',
      lineageNote: '「正对」的角度容差没有古籍原文可核；阈值可调，默认值只是经验口径，不得当作古法。',
      evidence: THRESHOLD_EVIDENCE,
    },
  },
  menZaoAngleDeg: {
    label: '门灶相对夹角',
    unit: '度',
    description: '灶口朝向线与 灶→门 连线的夹角 ≤ 阈值时列为门灶相对',
    source: {
      id: 'LT_THRESHOLD_MEN_ZAO_ANGLE',
      title: '现代阳宅「灶口朝门」容差口径（本工具经验默认值，无古籍原文出处）',
      locus: '默认值 30°：现代户型图「正对」判定中常见的容差量级，本项目未核对任何古籍原文',
      lineageNote: '「相对」的角度容差没有古籍原文可核；阈值可调，默认值只是经验口径，不得当作古法。',
      evidence: THRESHOLD_EVIDENCE,
    },
  },
}

export function thresholdTable(thresholds: LuanTouThresholds): LuanTouThresholdInfo[] {
  return (Object.keys(THRESHOLD_META) as Array<keyof LuanTouThresholds>).map((key) => {
    const meta = THRESHOLD_META[key]
    return {
      key,
      label: meta.label,
      value: thresholds[key],
      unit: meta.unit,
      description: meta.description,
      source: meta.source,
      evidence: meta.source.evidence ?? THRESHOLD_EVIDENCE,
      verification: VERIFICATION,
    }
  })
}

/** 已实现判定清单：无命中时界面必须展示，不得留空。 */
export const LUANTOU_IMPLEMENTED: string[] = [
  '缺角（户型轮廓与外接矩形求差，按宫位列出）',
  '穿堂（入户门朝向线与窗/阳台门连线）',
  '门灶相对（灶口朝向线与灶→门连线）',
  '厕占中宫（厕位落入九宫中宫）',
]

/** 未实现清单：一并列出，以免被读成「已穷尽」。 */
export const LUANTOU_UNIMPLEMENTED: string[] = [
  '外部形煞（道路反弓、尖角冲射、天斩、开口）：需外环境数据，本批只留标注类型，不判定',
  '墙线遮挡：门→窗连线是否被已标注墙线阻断，本批不参与判定',
  '未闭合或自交的户型轮廓：缺角不判定，仅提示',
  '自动识别（CV）、卫星图与街景接入',
]

/** 口径限制句：随峦头节一同展示，界面与导出同源。 */
export const LUANTOU_CAVEAT =
  '本节只输出类型、方位、距离/夹角与依据，不作吉凶判断，也不提供调整建议；阈值均为可调的经验默认值，出处与核对状态随每条判定列出。'

/** 图元范围不足时九宫格的最小半宽（像素），只为让单点标注也能出格。 */
export const MIN_GRID_HALF = 60

const AREA_EPS = 1e-6

export interface LuanTouBoundingRect {
  angleDeg: number
  corners: ImagePoint[]
  areaPx2: number
}

export interface LuanTouResult {
  north: NorthResolution
  /** 九宫格；立极点或北向未标定时为 null */
  grid: GridFrame | null
  gridNote: string
  metersPerPixel: number | null
  scaleNote: string
  /** 缺角用的最小面积外接矩形（图上坐标）；轮廓不可用时为 null */
  boundingRect: LuanTouBoundingRect | null
  points: LuanTouPointReport[]
  findings: LuanTouFinding[]
  /** 数据缺口与降级说明：界面必须展示 */
  notes: string[]
  thresholds: LuanTouThresholdInfo[]
}

function pct(value: number): string {
  return `${(value * 100).toFixed(1)}%`
}

function degText(value: number): string {
  return `${value.toFixed(1)}°`
}

function bearingLabel(deg: number | null): string {
  if (deg === null) return '北向未标定'
  return `${deg.toFixed(1)}°（${resolveMountain(deg).name}山）`
}

function frameOf(layer: LuanTouLayer, northDeg: number | null): GridFrame | null {
  const origin = layer.calibration.origin
  if (!origin || northDeg === null) return null
  const extent: ImagePoint[] =
    layer.outline.points.length >= 2
      ? layer.outline.points
      : [
          ...layer.outline.points,
          ...layer.points.map((p) => ({ x: p.x, y: p.y })),
          ...layer.lines.flatMap((line) => [
            { x: line.ax, y: line.ay },
            { x: line.bx, y: line.by },
          ]),
        ]
  if (!extent.length) {
    return { origin, northDeg, halfE: MIN_GRID_HALF, halfN: MIN_GRID_HALF }
  }
  const bounds = polygonBounds(extent.map((p) => toNorthFrame(p, origin, northDeg)))
  if (!bounds) return { origin, northDeg, halfE: MIN_GRID_HALF, halfN: MIN_GRID_HALF }
  return {
    origin,
    northDeg,
    halfE: Math.max(Math.abs(bounds.minX), Math.abs(bounds.maxX), MIN_GRID_HALF),
    halfN: Math.max(Math.abs(bounds.minY), Math.abs(bounds.maxY), MIN_GRID_HALF),
  }
}

function gridNoteOf(frame: GridFrame | null, layer: LuanTouLayer): string {
  if (!frame) return '九宫格未标定：缺立极点或北向。'
  const extent: ImagePoint[] =
    layer.outline.points.length >= 2
      ? layer.outline.points
      : [
          ...layer.points.map((p) => ({ x: p.x, y: p.y })),
          ...layer.lines.flatMap((line) => [
            { x: line.ax, y: line.ay },
            { x: line.bx, y: line.by },
          ]),
        ]
  const bounds = polygonBounds(extent.map((p) => toNorthFrame(p, frame.origin, frame.northDeg)))
  if (!bounds) {
    return `九宫格以立极点为中心、按真北旋转，范围 ${(frame.halfE * 2).toFixed(0)}×${(frame.halfN * 2).toFixed(0)} 像素（图元范围不足，取最小范围）。`
  }
  const centerE = (bounds.minX + bounds.maxX) / 2
  const centerN = (bounds.minY + bounds.maxY) / 2
  if (Math.abs(centerE) < 0.5 && Math.abs(centerN) < 0.5) {
    return `九宫格以立极点为中心、按真北旋转，范围 ${(frame.halfE * 2).toFixed(0)}×${(frame.halfN * 2).toFixed(0)} 像素；立极点位于图元外接矩形中心，各宫等分外接矩形。`
  }
  return (
    `九宫格以立极点为中心、按真北旋转，范围 ${(frame.halfE * 2).toFixed(0)}×${(frame.halfN * 2).toFixed(0)} 像素；` +
    `立极点偏离图元外接矩形中心（东向 ${centerE.toFixed(1)} 像素、北向 ${centerN.toFixed(1)} 像素），各宫不等宽。`
  )
}

function scaleNoteOf(layer: LuanTouLayer, mpp: number | null): string {
  if (mpp === null) return '比例尺未标定：距离与面积一律写「未标定」，方位与夹角不受影响。'
  const scale = layer.calibration.scale
  const px = scale ? distancePx({ x: scale.ax, y: scale.ay }, { x: scale.bx, y: scale.by }) : 0
  return `比例尺：${scale?.meters} m ↔ ${px.toFixed(1)} 像素，1 像素 ≈ ${mpp.toFixed(4)} m。`
}

function reportPoints(
  layer: LuanTouLayer,
  frame: GridFrame | null,
  mpp: number | null,
): LuanTouPointReport[] {
  const origin = layer.calibration.origin
  return layer.points.map((point) => {
    const loc = frame ? locateInGrid(frame, point) : null
    const bearingDeg = loc ? normalizeDeg(Math.atan2(loc.e, loc.n) * (180 / Math.PI)) : null
    const distancePxValue = origin ? distancePx(origin, point) : null
    const facingDeg =
      point.facingDeg !== null && frame ? normalizeDeg(point.facingDeg - frame.northDeg) : null
    return {
      id: point.id,
      kind: point.kind,
      label: POINT_KIND_LABELS[point.kind],
      judged: !isExternalKind(point.kind),
      palace: loc ? loc.palace : null,
      palaceLabel: palaceLabel(loc ? loc.palace : null, frame !== null),
      bearingDeg,
      bearingLabel: bearingLabel(bearingDeg),
      distancePx: distancePxValue,
      distanceMeters: distancePxValue !== null && mpp !== null ? distancePxValue * mpp : null,
      facingDeg,
      facingLabel:
        point.facingDeg === null
          ? '未标朝向'
          : facingDeg === null
            ? `图上 ${degText(point.facingDeg)}（北向未标定）`
            : bearingLabel(facingDeg),
    }
  })
}

function judgeMissingCorners(
  layer: LuanTouLayer,
  frame: GridFrame | null,
  mpp: number | null,
  thresholds: LuanTouThresholds,
  notes: string[],
): { findings: LuanTouFinding[]; boundingRect: LuanTouBoundingRect | null } {
  const outline = layer.outline
  const none = { findings: [] as LuanTouFinding[], boundingRect: null }
  if (!outline.points.length) {
    notes.push('未标注户型轮廓：缺角不判定。')
    return none
  }
  if (!outline.closed) {
    notes.push('户型轮廓未闭合：缺角不判定（闭合轮廓后才判）。')
    return none
  }
  if (outline.points.length < 3) {
    notes.push('户型轮廓少于 3 个顶点：缺角不判定。')
    return none
  }
  if (hasSelfIntersection(outline.points)) {
    notes.push('户型轮廓自交：面积没有确定含义，缺角不判定。')
    return none
  }
  if (polygonArea(outline.points) <= AREA_EPS) {
    notes.push('户型轮廓面积为 0：缺角不判定。')
    return none
  }
  const box = minAreaBoundingRect(outline.points)
  if (!box) {
    notes.push('户型轮廓无法求出外接矩形：缺角不判定。')
    return none
  }
  const boundingRect: LuanTouBoundingRect = {
    angleDeg: box.angleDeg,
    corners: box.corners,
    areaPx2: box.area,
  }
  if (!frame) {
    notes.push('未标定立极点或北向：缺角不判定。')
    return { findings: [], boundingRect }
  }

  const outlineNorth = outline.points.map((p) => toNorthFrame(p, frame.origin, frame.northDeg))
  const boxNorth = box.corners.map((p) => toNorthFrame(p, frame.origin, frame.northDeg))
  const boxArea = polygonArea(boxNorth)
  const threshold = thresholdTable(thresholds).find((item) => item.key === 'missingRatio')!
  const findings: LuanTouFinding[] = []
  let belowCount = 0
  let belowMax = 0

  for (const cell of buildGrid(frame)) {
    const covered = clipPolygonToRect(boxNorth, cell.rect)
    const coveredArea = polygonArea(covered)
    if (coveredArea <= AREA_EPS) continue
    const inside = clipPolygonToRect(outlineNorth, cell.rect)
    const insideArea = Math.min(polygonArea(inside), coveredArea)
    const missing = coveredArea - insideArea
    if (missing <= AREA_EPS) continue
    const ratio = missing / coveredArea
    if (ratio < thresholds.missingRatio) {
      belowCount += 1
      if (ratio > belowMax) belowMax = ratio
      continue
    }

    // 差区形心 =（外接矩形∩宫 面积×形心 − 轮廓∩宫 面积×形心）÷ 差区面积
    const coveredCentroid = polygonCentroid(covered)
    const insideCentroid = polygonCentroid(inside)
    const centroid: ImagePoint =
      coveredCentroid && insideCentroid
        ? {
            x: (coveredArea * coveredCentroid.x - insideArea * insideCentroid.x) / missing,
            y: (coveredArea * coveredCentroid.y - insideArea * insideCentroid.y) / missing,
          }
        : (coveredCentroid ?? { x: (cell.rect.minX + cell.rect.maxX) / 2, y: (cell.rect.minY + cell.rect.maxY) / 2 })
    const bearingDeg = normalizeDeg(Math.atan2(centroid.x, centroid.y) * (180 / Math.PI))
    const distPx = Math.hypot(centroid.x, centroid.y)
    const ratioOfOutline = boxArea > AREA_EPS ? missing / boxArea : 0
    const missingM2 = mpp !== null ? missing * mpp * mpp : null
    findings.push({
      id: `missing_corner:${cell.palace}`,
      type: 'missing_corner',
      name: '缺角',
      palace: cell.palace,
      directionLabel: palaceLabel(cell.palace, true),
      bearingDeg,
      distanceMeters: mpp !== null ? distPx * mpp : null,
      angleDeg: null,
      basis:
        `「外接矩形 − 户型轮廓」在本宫内缺 ${pct(ratio)}（占外接矩形 ${pct(ratioOfOutline)}，` +
        `面积 ${missingM2 === null ? '未标定' : `${missingM2.toFixed(2)} m²`}）；` +
        `差区形心方位 ${degText(bearingDeg)}，距立极点 ${mpp !== null ? `${(distPx * mpp).toFixed(2)} m` : '未标定'}；` +
        `阈值 ≥ ${pct(thresholds.missingRatio)}。`,
      inThreshold: true,
      threshold,
      source: MISSING_SOURCE,
      evidence: RULE_EVIDENCE,
      verification: VERIFICATION,
      area: {
        missingPx2: missing,
        missingM2,
        ratioOfPalace: ratio,
        ratioOfOutline,
      },
    })
  }

  if (belowCount) {
    notes.push(`另有 ${belowCount} 宫存在缺失但未达阈值（最大 ${pct(belowMax)}，阈值 ${pct(thresholds.missingRatio)}）。`)
  }
  return { findings, boundingRect }
}

function judgeChuanTang(
  layer: LuanTouLayer,
  frame: GridFrame | null,
  mpp: number | null,
  thresholds: LuanTouThresholds,
  notes: string[],
): LuanTouFinding[] {
  const doors = layer.points.filter((p) => p.kind === 'door')
  const openings = layer.points.filter((p) => p.kind === 'window' || p.kind === 'balcony')
  if (!doors.length) {
    notes.push('未标注入户门：穿堂不判定。')
    return []
  }
  if (!openings.length) {
    notes.push('未标注窗或阳台门：穿堂不判定。')
    return []
  }
  const threshold = thresholdTable(thresholds).find((item) => item.key === 'chuanTangAngleDeg')!
  const findings: LuanTouFinding[] = []
  for (const door of doors) {
    if (door.facingDeg === null) {
      notes.push('入户门未标朝向：穿堂不判定（门朝向线缺失）。')
      continue
    }
    const inward = normalizeDeg(door.facingDeg + 180)
    for (const opening of openings) {
      const lineBearing = imageBearing(door, opening)
      const angle = angleBetweenDeg(lineBearing, inward)
      const distPx = distancePx(door, opening)
      const loc = frame ? locateInGrid(frame, opening) : null
      const bearingDeg = loc ? normalizeDeg(Math.atan2(loc.e, loc.n) * (180 / Math.PI)) : null
      const inThreshold = angle <= thresholds.chuanTangAngleDeg
      const lineTrue = frame ? normalizeDeg(lineBearing - frame.northDeg) : null
      findings.push({
        id: `chuan_tang:${door.id}:${opening.id}`,
        type: 'chuan_tang',
        name: inThreshold ? '穿堂（入户门正对窗/阳台门）' : '门—窗/阳台门连线（未在阈值内）',
        palace: loc ? loc.palace : null,
        directionLabel: palaceLabel(loc ? loc.palace : null, frame !== null),
        bearingDeg,
        distanceMeters: mpp !== null ? distPx * mpp : null,
        angleDeg: angle,
        basis:
          `门朝向线取门向反向（由外向内）${degText(inward)}，` +
          `门→${POINT_KIND_LABELS[opening.kind]}连线图上方位 ${degText(lineBearing)}` +
          `${lineTrue === null ? '' : `（真北 ${degText(lineTrue)}）`}，` +
          `夹角 ${degText(angle)}，两点相距 ${mpp !== null ? `${(distPx * mpp).toFixed(2)} m` : '未标定'}；` +
          `阈值 ≤ ${degText(thresholds.chuanTangAngleDeg)}。`,
        inThreshold,
        threshold,
        source: CHUAN_TANG_SOURCE,
        evidence: RULE_EVIDENCE,
        verification: VERIFICATION,
      })
    }
  }
  return findings.sort((a, b) => (a.angleDeg ?? 0) - (b.angleDeg ?? 0))
}

function judgeMenZao(
  layer: LuanTouLayer,
  frame: GridFrame | null,
  mpp: number | null,
  thresholds: LuanTouThresholds,
  notes: string[],
): LuanTouFinding[] {
  const doors = layer.points.filter((p) => p.kind === 'door')
  const stoves = layer.points.filter((p) => p.kind === 'stove')
  if (!doors.length) {
    notes.push('未标注入户门：门灶相对不判定。')
    return []
  }
  if (!stoves.length) {
    notes.push('未标注灶位：门灶相对不判定。')
    return []
  }
  const threshold = thresholdTable(thresholds).find((item) => item.key === 'menZaoAngleDeg')!
  const findings: LuanTouFinding[] = []
  for (const stove of stoves) {
    for (const door of doors) {
      const stoveToDoor = imageBearing(stove, door)
      const doorToStove = imageBearing(door, stove)
      const angleStove =
        stove.facingDeg === null ? null : angleBetweenDeg(stoveToDoor, stove.facingDeg)
      const angleDoor =
        door.facingDeg === null ? null : angleBetweenDeg(doorToStove, door.facingDeg)
      const distPx = distancePx(door, stove)
      const loc = frame ? locateInGrid(frame, stove) : null
      const bearingDeg = loc ? normalizeDeg(Math.atan2(loc.e, loc.n) * (180 / Math.PI)) : null
      const inThreshold = angleStove === null ? null : angleStove <= thresholds.menZaoAngleDeg
      const relativeTrue = frame ? normalizeDeg(doorToStove - frame.northDeg) : null
      findings.push({
        id: `men_zao:${door.id}:${stove.id}`,
        type: 'men_zao',
        name:
          inThreshold === null
            ? '门—灶连线（灶未标朝向）'
            : inThreshold
              ? '门灶相对（灶口朝门）'
              : '门—灶连线（未在阈值内）',
        palace: loc ? loc.palace : null,
        directionLabel: palaceLabel(loc ? loc.palace : null, frame !== null),
        bearingDeg,
        distanceMeters: mpp !== null ? distPx * mpp : null,
        angleDeg: angleStove,
        basis:
          (angleStove === null
            ? '灶未标朝向，无法计算灶口朝向线与灶→门连线的夹角；'
            : `灶口朝向线 ${degText(stove.facingDeg as number)}，灶→门连线图上方位 ${degText(stoveToDoor)}，夹角 ${degText(angleStove)}；`) +
          `门朝向线与门→灶连线夹角 ${angleDoor === null ? '未标定（门未标朝向）' : degText(angleDoor)}；` +
          (relativeTrue === null
            ? '灶相对门的方位未标定（北向未标定）；'
            : `灶在门的${PALACES[sectorPalaceOf(relativeTrue)].direction}方向（方位角 ${degText(relativeTrue)}）；`) +
          `两点相距 ${mpp !== null ? `${(distPx * mpp).toFixed(2)} m` : '未标定'}；` +
          `阈值 ≤ ${degText(thresholds.menZaoAngleDeg)}。`,
        inThreshold,
        threshold,
        source: MEN_ZAO_SOURCE,
        evidence: RULE_EVIDENCE,
        verification: VERIFICATION,
        dataGap: angleStove === null ? '灶未标朝向' : undefined,
      })
    }
  }
  return findings.sort((a, b) => (a.angleDeg ?? 999) - (b.angleDeg ?? 999))
}

function judgeToiletCenter(
  layer: LuanTouLayer,
  frame: GridFrame | null,
  mpp: number | null,
  notes: string[],
): LuanTouFinding[] {
  const toilets = layer.points.filter((p) => p.kind === 'toilet')
  if (!toilets.length) {
    notes.push('未标注厕位：厕占中宫不判定。')
    return []
  }
  if (!frame) {
    notes.push('未标定立极点或北向：厕占中宫不判定。')
    return []
  }
  const findings: LuanTouFinding[] = []
  for (const toilet of toilets) {
    const loc = locateInGrid(frame, toilet)
    if (loc.palace !== 5) continue
    const distPx = Math.hypot(loc.e, loc.n)
    findings.push({
      id: `toilet_center:${toilet.id}`,
      type: 'toilet_center',
      name: '厕占中宫',
      palace: 5,
      directionLabel: palaceLabel(5, true),
      bearingDeg: normalizeDeg(Math.atan2(loc.e, loc.n) * (180 / Math.PI)),
      distanceMeters: mpp !== null ? distPx * mpp : null,
      angleDeg: null,
      basis:
        `厕位落在九宫格中宫（九宫以立极点为中心，范围 ${(frame.halfE * 2).toFixed(0)}×${(frame.halfN * 2).toFixed(0)} 像素，` +
        `中宫为中心一格，与九宫叠加显示同口径）；距立极点 ${mpp !== null ? `${(distPx * mpp).toFixed(2)} m` : '未标定'}。`,
      inThreshold: true,
      source: TOILET_CENTER_SOURCE,
      evidence: RULE_EVIDENCE,
      verification: VERIFICATION,
    })
  }
  if (!findings.length) {
    notes.push(`已标注厕位 ${toilets.length} 处，均不在中宫。`)
  }
  return findings
}

/** 判定入口。`sittingDeg` 是工作台坐山线度（真北），与罗盘页读数同源。 */
export function judgeLuanTou(layer: LuanTouLayer, sittingDeg: number): LuanTouResult {
  const north = resolveNorth(layer.calibration, sittingDeg)
  const mpp = metersPerPixel(layer.calibration.scale)
  const frame = frameOf(layer, north.northDeg)
  const notes: string[] = []
  const pushNote = (note: string) => {
    if (!notes.includes(note)) notes.push(note)
  }

  if (!layer.calibration.origin) pushNote('未标定立极点：方位、落宫与距离均无法计算。')
  if (north.northDeg === null) pushNote('北向未标定：方位与落宫无法计算，夹角不受影响。')
  if (mpp === null) pushNote('比例尺未标定：距离与面积字段为「未标定」。')

  const missing = judgeMissingCorners(layer, frame, mpp, layer.thresholds, notes)
  const chuanTang = judgeChuanTang(layer, frame, mpp, layer.thresholds, notes)
  const menZao = judgeMenZao(layer, frame, mpp, layer.thresholds, notes)
  const toiletCenter = judgeToiletCenter(layer, frame, mpp, notes)

  const externalCount = layer.points.filter((p) => isExternalKind(p.kind)).length
  if (externalCount) {
    pushNote(`已标注 ${externalCount} 处外部形煞：仅标注，不判定。`)
  }

  // 呈现顺序：缺角按洛书宫序（1→9），穿堂与门灶按夹角升序（越接近正对越靠前），厕占中宫最后
  const missingFindings = [...missing.findings].sort(
    (a, b) => (a.palace ?? 99) - (b.palace ?? 99),
  )
  const findings = [...missingFindings, ...chuanTang, ...menZao, ...toiletCenter]

  return {
    north,
    grid: frame,
    gridNote: gridNoteOf(frame, layer),
    metersPerPixel: mpp,
    scaleNote: scaleNoteOf(layer, mpp),
    boundingRect: missing.boundingRect,
    points: reportPoints(layer, frame, mpp),
    findings,
    notes,
    thresholds: thresholdTable(layer.thresholds),
  }
}

/** 宫位文案（界面与导出共用，避免两处各写一份）。 */
export function palaceText(palace: PalaceId | null): string {
  return palace === null ? '—' : `${PALACES[palace].trigram}宫 · ${PALACES[palace].direction}`
}
