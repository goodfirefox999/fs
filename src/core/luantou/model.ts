/**
 * 图层的建档、规范化与文案表。
 *
 * 规范化的纪律与桌面工作台档案一致：类型或取值不合法直接报错，
 * 不把畸形数据灌进界面；读到更高版本的图层一律拒绝，不猜字段含义。
 */

import {
  LUANTOU_SCHEMA_VERSION,
  type ImagePoint,
  type LuanTouCalibration,
  type LuanTouLayer,
  type LuanTouLine,
  type LuanTouLineKind,
  type LuanTouPoint,
  type LuanTouPointKind,
  type LuanTouThresholds,
} from './types'

export class LuanTouError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'LuanTouError'
  }
}

export const POINT_KINDS: LuanTouPointKind[] = [
  'door',
  'window',
  'balcony',
  'stove',
  'bed',
  'toilet',
  'desk',
  'road_bow',
  'sharp_corner',
  'tian_zhan',
  'open_mouth',
]

export const POINT_KIND_LABELS: Record<LuanTouPointKind, string> = {
  door: '入户门',
  window: '窗',
  balcony: '阳台门',
  stove: '灶',
  bed: '床',
  toilet: '厕',
  desk: '书桌',
  road_bow: '道路反弓',
  sharp_corner: '尖角冲射',
  tian_zhan: '天斩',
  open_mouth: '开口',
}

/** 朝向角的语义随点位类型不同，界面必须按这里提示，否则用户不知道该朝哪边点。 */
export const POINT_KIND_FACING_HINT: Record<LuanTouPointKind, string> = {
  door: '门向（由内向外）',
  window: '窗所向（由内向外）',
  balcony: '阳台门所向（由内向外）',
  stove: '灶口所向',
  bed: '床头所向',
  toilet: '厕门所向',
  desk: '使用者面向',
  road_bow: '形煞所向（仅标注）',
  sharp_corner: '形煞所向（仅标注）',
  tian_zhan: '形煞所向（仅标注）',
  open_mouth: '形煞所向（仅标注）',
}

/** 外部形煞：需要外环境数据才能判定，本批只留标注类型，不判定。 */
export const EXTERNAL_POINT_KINDS: LuanTouPointKind[] = [
  'road_bow',
  'sharp_corner',
  'tian_zhan',
  'open_mouth',
]

export function isExternalKind(kind: LuanTouPointKind): boolean {
  return EXTERNAL_POINT_KINDS.includes(kind)
}

export const LINE_KINDS: LuanTouLineKind[] = ['wall', 'path']

export const LINE_KIND_LABELS: Record<LuanTouLineKind, string> = {
  wall: '墙线',
  path: '动线',
}

/**
 * 阈值默认值。
 *
 * 全部是经验口径，没有古籍原文出处；出处与核对状态见 `judge.ts` 的 `THRESHOLD_META`。
 */
export const DEFAULT_THRESHOLDS: LuanTouThresholds = {
  missingRatio: 1 / 3,
  chuanTangAngleDeg: 30,
  menZaoAngleDeg: 30,
}

export function createEmptyLayer(archiveId: string): LuanTouLayer {
  return {
    schemaVersion: LUANTOU_SCHEMA_VERSION,
    archiveId,
    updatedAt: Date.now(),
    image: null,
    calibration: {
      origin: null,
      axisDeg: null,
      axisPoints: 'sitting',
      northMode: 'sitting',
      northDeg: null,
      sittingDegAtCalibration: null,
      scale: null,
    },
    points: [],
    lines: [],
    outline: { points: [], closed: false },
    thresholds: { ...DEFAULT_THRESHOLDS },
  }
}

export function cloneLayer(layer: LuanTouLayer): LuanTouLayer {
  return JSON.parse(JSON.stringify(layer)) as LuanTouLayer
}

export function makeElementId(prefix: string): string {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`
}

function asRecord(raw: unknown, label: string): Record<string, unknown> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new LuanTouError(`${label}必须是对象`)
  }
  return raw as Record<string, unknown>
}

function pickFinite(value: unknown, label: string): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    throw new LuanTouError(`${label}必须是有限数字`)
  }
  return value
}

function pickNullableFinite(value: unknown, label: string): number | null {
  if (value === undefined || value === null) return null
  return pickFinite(value, label)
}

function pickPoint(raw: unknown, label: string): ImagePoint {
  const record = asRecord(raw, label)
  return { x: pickFinite(record.x, `${label}.x`), y: pickFinite(record.y, `${label}.y`) }
}

function pickId(raw: unknown, label: string, seen: Set<string>): string {
  if (typeof raw !== 'string' || !raw.trim()) throw new LuanTouError(`${label}必须是非空字符串`)
  if (seen.has(raw)) throw new LuanTouError(`${label}重复：${raw}`)
  seen.add(raw)
  return raw
}

function pickEnum<T extends string>(value: unknown, allowed: readonly T[], fallback: T, label: string): T {
  if (value === undefined || value === null) return fallback
  if (typeof value === 'string' && (allowed as readonly string[]).includes(value)) return value as T
  throw new LuanTouError(`${label}非法：${JSON.stringify(value)}`)
}

function normalizeCalibration(raw: unknown): LuanTouCalibration {
  const record = asRecord(raw, '标定')
  let scale: LuanTouCalibration['scale'] = null
  if (record.scale !== undefined && record.scale !== null) {
    const item = asRecord(record.scale, '比例尺')
    const meters = pickFinite(item.meters, '比例尺实际距离')
    if (!(meters > 0)) throw new LuanTouError('比例尺实际距离必须大于 0')
    scale = {
      ax: pickFinite(item.ax, '比例尺点 A.x'),
      ay: pickFinite(item.ay, '比例尺点 A.y'),
      bx: pickFinite(item.bx, '比例尺点 B.x'),
      by: pickFinite(item.by, '比例尺点 B.y'),
      meters,
    }
  }
  return {
    origin: record.origin === undefined || record.origin === null ? null : pickPoint(record.origin, '立极点'),
    axisDeg: pickNullableFinite(record.axisDeg, '坐向线方向角'),
    axisPoints: pickEnum(record.axisPoints, ['sitting', 'facing'] as const, 'sitting', '坐向线指向'),
    northMode: pickEnum(record.northMode, ['sitting', 'manual'] as const, 'sitting', '北向来源'),
    northDeg: pickNullableFinite(record.northDeg, '图上真北方向角'),
    sittingDegAtCalibration: pickNullableFinite(record.sittingDegAtCalibration, '标定时坐山线度'),
    scale,
  }
}

function normalizeThresholds(raw: unknown): LuanTouThresholds {
  const record = asRecord(raw, '阈值')
  const thresholds: LuanTouThresholds = { ...DEFAULT_THRESHOLDS }
  for (const key of Object.keys(DEFAULT_THRESHOLDS) as Array<keyof LuanTouThresholds>) {
    if (record[key] === undefined || record[key] === null) continue
    const value = pickFinite(record[key], `阈值 ${key}`)
    if (!(value > 0) || value > 180) throw new LuanTouError(`阈值 ${key} 超出范围：${value}`)
    thresholds[key] = value
  }
  if (thresholds.missingRatio > 1) throw new LuanTouError('缺角比例阈值不能大于 1')
  return thresholds
}

function normalizeImage(raw: unknown): LuanTouLayer['image'] {
  if (raw === undefined || raw === null) return null
  const record = asRecord(raw, '底图')
  const dataUrl = record.dataUrl
  if (typeof dataUrl !== 'string' || !dataUrl.startsWith('data:image/')) {
    throw new LuanTouError('底图必须是 data:image/ 开头的 data URL')
  }
  return {
    name: typeof record.name === 'string' ? record.name : '底图',
    width: pickFinite(record.width, '底图宽'),
    height: pickFinite(record.height, '底图高'),
    dataUrl,
  }
}

/** 外部 JSON（本机存储、导入）进入图层前的闸门。 */
export function normalizeLayer(raw: unknown, archiveId: string): LuanTouLayer {
  const record = asRecord(raw, '标注层')
  const version = record.schemaVersion
  if (typeof version !== 'number' || !Number.isInteger(version) || version < 1) {
    throw new LuanTouError('标注层缺少 schemaVersion')
  }
  if (version > LUANTOU_SCHEMA_VERSION) {
    throw new LuanTouError(
      `标注层版本 ${version} 高于本程序支持的 ${LUANTOU_SCHEMA_VERSION}，请升级后再打开`,
    )
  }

  const seen = new Set<string>()
  const points: LuanTouPoint[] = []
  if (record.points !== undefined && record.points !== null) {
    if (!Array.isArray(record.points)) throw new LuanTouError('点位必须是数组')
    for (const item of record.points) {
      const point = asRecord(item, '点位')
      points.push({
        id: pickId(point.id, '点位 id', seen),
        kind: pickEnum(point.kind, POINT_KINDS, 'door', '点位类型'),
        x: pickFinite(point.x, '点位.x'),
        y: pickFinite(point.y, '点位.y'),
        facingDeg: pickNullableFinite(point.facingDeg, '点位朝向角'),
      })
    }
  }

  const lines: LuanTouLine[] = []
  if (record.lines !== undefined && record.lines !== null) {
    if (!Array.isArray(record.lines)) throw new LuanTouError('线段必须是数组')
    for (const item of record.lines) {
      const line = asRecord(item, '线段')
      lines.push({
        id: pickId(line.id, '线段 id', seen),
        kind: pickEnum(line.kind, LINE_KINDS, 'wall', '线段类型'),
        ax: pickFinite(line.ax, '线段.ax'),
        ay: pickFinite(line.ay, '线段.ay'),
        bx: pickFinite(line.bx, '线段.bx'),
        by: pickFinite(line.by, '线段.by'),
      })
    }
  }

  const outlineRecord = asRecord(record.outline ?? { points: [], closed: false }, '户型轮廓')
  if (!Array.isArray(outlineRecord.points)) throw new LuanTouError('户型轮廓顶点必须是数组')
  const outlinePoints = outlineRecord.points.map((item, index) =>
    pickPoint(item, `户型轮廓第 ${index + 1} 个顶点`),
  )

  return {
    schemaVersion: LUANTOU_SCHEMA_VERSION,
    archiveId,
    updatedAt: pickNullableFinite(record.updatedAt, '更新时间') ?? Date.now(),
    image: normalizeImage(record.image),
    calibration: normalizeCalibration(record.calibration ?? {}),
    points,
    lines,
    outline: { points: outlinePoints, closed: outlineRecord.closed === true },
    thresholds: normalizeThresholds(record.thresholds ?? {}),
  }
}
