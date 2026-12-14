/**
 * 峦头（手动标注）图层的数据形状。
 *
 * 与理气/择日不同，峦头目前只有手动标注：底图、标定、图元都是用户画出来的，
 * 没有任何自动识别。图层**独立于桌面工作台档案存储**（不进 inputHash 判定链），
 * 详见 `desktop/src/luantou/store.ts` 的说明。
 *
 * 坐标约定（全模块只有这一套，不得另立）：
 * - 图上坐标：像素，原点在底图左上角，x 向右、y 向下；
 * - 图上方位角：图上正上方为 0°，顺时针为正（与罗盘读数同为顺时针，只是基准是图而不是北）；
 * - 真北方位角：真北为 0°，顺时针为正，与工作台 `sittingDeg`（坐山线度）同源同口径。
 */

import type { PalaceId } from '../types'
import type { EvidenceLevel, SourceRef, VerificationStatus } from '../zeri/types'

/** 图上坐标（像素）。 */
export interface ImagePoint {
  x: number
  y: number
}

/** 图层格式版本：字段增删一律升位并补迁移，不偷偷加可选字段。 */
export const LUANTOU_SCHEMA_VERSION = 1

export type LuanTouPointKind =
  | 'door'
  | 'window'
  | 'balcony'
  | 'stove'
  | 'bed'
  | 'toilet'
  | 'desk'
  | 'road_bow'
  | 'sharp_corner'
  | 'tian_zhan'
  | 'open_mouth'

export type LuanTouLineKind = 'wall' | 'path'

export interface LuanTouPoint {
  id: string
  kind: LuanTouPointKind
  x: number
  y: number
  /** 朝向角（图上方位角）；未标朝向为 null。语义随类型，见 `POINT_KIND_FACING_HINT`。 */
  facingDeg: number | null
}

export interface LuanTouLine {
  id: string
  kind: LuanTouLineKind
  ax: number
  ay: number
  bx: number
  by: number
}

export interface LuanTouOutline {
  points: ImagePoint[]
  /** 未闭合的轮廓不参与缺角判定，界面必须提示 */
  closed: boolean
}

export interface LuanTouScale {
  ax: number
  ay: number
  bx: number
  by: number
  /** 两点之间的实际距离（米） */
  meters: number
}

export interface LuanTouCalibration {
  /** 立极点：九宫格中心、方位与距离的基准 */
  origin: ImagePoint | null
  /** 图上坐向线方向角（图上方位角）；未标定为 null */
  axisDeg: number | null
  /** 坐向线指向的是坐山还是向首 */
  axisPoints: 'sitting' | 'facing'
  /**
   * 北向来源：
   * - `sitting`：由「图上坐向线 + 工作台坐山线度（真北）」推得，与罗盘读数同源；
   * - `manual`：用户手填的图上真北方向角。
   */
  northMode: 'sitting' | 'manual'
  /** manual 模式下的图上真北方向角 */
  northDeg: number | null
  /** 标定坐向线时采用的工作台坐山线度，仅用于展示与复核 */
  sittingDegAtCalibration: number | null
  /** 两点距离标定（像素→米）；未标定为 null */
  scale: LuanTouScale | null
}

export interface LuanTouImage {
  name: string
  width: number
  height: number
  /** 本机降采样后的 data URL；只存本机，不上传 */
  dataUrl: string
}

/**
 * 判定阈值：全部可调。默认值是**本工具的经验口径，没有古籍原文出处**，
 * 出处与核对状态见 `judge.ts` 的 `THRESHOLD_TABLE`；不得在任何文案里写成古法。
 */
export interface LuanTouThresholds {
  /** 缺角：某宫内「外接矩形 − 轮廓」面积 ÷ 该宫内外接矩形面积 ≥ 此值才列 */
  missingRatio: number
  /** 穿堂：门朝向线（由外向内）与 门→窗/阳台门 连线夹角 ≤ 此值 */
  chuanTangAngleDeg: number
  /** 门灶相对：灶口朝向线与 灶→门 连线夹角 ≤ 此值 */
  menZaoAngleDeg: number
}

export interface LuanTouLayer {
  schemaVersion: number
  /** 归属的桌面工作台档案 id */
  archiveId: string
  updatedAt: number
  image: LuanTouImage | null
  calibration: LuanTouCalibration
  points: LuanTouPoint[]
  lines: LuanTouLine[]
  outline: LuanTouOutline
  thresholds: LuanTouThresholds
}

export type LuanTouFindingType = 'missing_corner' | 'chuan_tang' | 'men_zao' | 'toilet_center'

export interface LuanTouFinding {
  id: string
  type: LuanTouFindingType
  /** 类型名（界面展示用；是否在阈值内已写进名称，不另给吉凶结论） */
  name: string
  /** 方位：落宫 + 方向文案 + 真北方位角；北向或立极点未标定时为空 */
  palace: PalaceId | null
  directionLabel: string
  bearingDeg: number | null
  /** 距离（米）；比例尺未标定或该条不适用时为 null，界面必须写「未标定」或「—」 */
  distanceMeters: number | null
  /** 夹角（度）；该条不适用时为 null */
  angleDeg: number | null
  /** 依据：一句话，只陈述量与阈值关系 */
  basis: string
  /** 是否落在阈值内；无法判定（缺朝向等）为 null */
  inThreshold: boolean | null
  /** 阈值与出处；该条不依赖阈值时缺省 */
  threshold?: LuanTouThresholdInfo
  source: SourceRef
  evidence: EvidenceLevel
  verification: VerificationStatus
  /** 数据缺口说明（如「门未标朝向」） */
  dataGap?: string
  /** 缺角专用：面积量 */
  area?: {
    missingPx2: number
    missingM2: number | null
    /** 占该宫内外接矩形面积的比例 */
    ratioOfPalace: number
    /** 占整个外接矩形面积的比例 */
    ratioOfOutline: number
  }
}

export interface LuanTouThresholdInfo {
  key: keyof LuanTouThresholds
  label: string
  value: number
  /** 阈值的单位说明，如「比例」「度」 */
  unit: string
  description: string
  source: SourceRef
  evidence: EvidenceLevel
  verification: VerificationStatus
}

export interface LuanTouPointReport {
  id: string
  kind: LuanTouPointKind
  label: string
  /** 外部形煞只标注、不判定 */
  judged: boolean
  palace: PalaceId | null
  palaceLabel: string
  /** 自立极点看的真北方位角 */
  bearingDeg: number | null
  bearingLabel: string
  distancePx: number | null
  distanceMeters: number | null
  /** 真北度数；未标朝向为 null */
  facingDeg: number | null
  facingLabel: string
}
