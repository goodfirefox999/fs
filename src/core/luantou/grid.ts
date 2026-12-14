/**
 * 九宫格：以立极点为中心、按北向旋转的 3×3 格。
 *
 * 口径（全项目只有这一份，判定与叠加显示共用）：
 * - 格的范围取「以立极点为中心、恰好覆盖图元外接矩形的矩形」，
 *   立极点落在外接矩形中心时，各宫就是外接矩形的三等分（通行的九宫立极口径）；
 *   立极点偏离中心时各宫不等宽，界面与报告都必须照实写明。
 * - 宫位按宫的方位取后天八卦：西北乾 6、正北坎 1、东北艮 8、正西兑 7、中宫 5、
 *   正东震 3、西南坤 2、正南离 9、东南巽 4，与 `PALACES` 的方向文案一致。
 * - **落宫边界**：格内归一化坐标 g（0–3）。内界线（g = 1、2）上归坐标较大的一侧
 *   （东侧 / 北侧），即 col = floor(g + ε)；格外沿（g = 0 或 g = 3）归格内——
 *   格外沿就是户型外墙线，门、窗这类点位本来就压在墙上，判成「格外」没有意义。
 *   外沿之外 `EDGE_TOLERANCE` 格宽以内同样按外沿归格内（标注点击有一两像素误差）；
 *   再往外才算「格外」，不落宫、不判定。ε = 1e-9 格宽，只用来吸收浮点误差。
 */

import type { PalaceId } from '../types'
import { PALACES } from '../constants/luoshu'
import { toNorthFrame, type Rect } from './geometry'
import type { ImagePoint } from './types'

export interface GridFrame {
  origin: ImagePoint
  /** 图上真北方向角 */
  northDeg: number
  /** 东向半宽（像素） */
  halfE: number
  /** 北向半高（像素） */
  halfN: number
}

export interface GridCell {
  palace: PalaceId
  /** 0=西、1=中、2=东 */
  col: number
  /** 0=南、1=中、2=北 */
  row: number
  /** 该宫在北向坐标系里的范围（x=e、y=n） */
  rect: Rect
}

export interface GridLocation {
  e: number
  n: number
  col: number | null
  row: number | null
  palace: PalaceId | null
}

/** 界线上归坐标较大一侧时用来吸收浮点误差的容差（单位：格宽）。 */
export const BOUNDARY_EPSILON = 1e-9

/**
 * 外沿容差（单位：格宽）：格外沿之外这么多以内按外沿归格内。
 *
 * 门、窗、阳台门压在户型外墙线上，点击标注难免偏出一两个像素；
 * 九宫格又恰好贴着外接矩形，不留这点容差，墙上的点位会随机落成「格外」。
 */
export const EDGE_TOLERANCE = 0.02

/**
 * 宫位表：`[行（南→北）][列（西→东）]`。
 *
 * 与 `GRID_ORDER`（南上北下的传统排法）相差 180° 旋转：
 * [4,9,2 / 3,5,7 / 8,1,6] 旋转 180° 得 [6,1,8 / 7,5,3 / 2,9,4]（北在上），
 * 把「北在上」翻成「行号自南向北」即本表。测试里钉住这一关系。
 */
export const GRID_PALACE_TABLE: PalaceId[][] = [
  [2, 9, 4],
  [7, 5, 3],
  [6, 1, 8],
]

export function cellSize(frame: GridFrame): { cellE: number; cellN: number } {
  return { cellE: (frame.halfE * 2) / 3, cellN: (frame.halfN * 2) / 3 }
}

export function buildGrid(frame: GridFrame): GridCell[] {
  const { cellE, cellN } = cellSize(frame)
  const cells: GridCell[] = []
  for (let row = 0; row < 3; row++) {
    for (let col = 0; col < 3; col++) {
      cells.push({
        palace: GRID_PALACE_TABLE[row][col],
        col,
        row,
        rect: {
          minX: -frame.halfE + col * cellE,
          maxX: -frame.halfE + (col + 1) * cellE,
          minY: -frame.halfN + row * cellN,
          maxY: -frame.halfN + (row + 1) * cellN,
        },
      })
    }
  }
  return cells
}

export function locateInGrid(frame: GridFrame, p: ImagePoint): GridLocation {
  const north = toNorthFrame(p, frame.origin, frame.northDeg)
  const { cellE, cellN } = cellSize(frame)
  const gx = (north.x + frame.halfE) / cellE
  const gy = (north.y + frame.halfN) / cellN
  // 内界线归较大一侧（floor）；格外沿（g = 0 / 3）及其容差带钳回格内；越过容差才算格外
  const clamp = (g: number) => Math.min(Math.max(Math.floor(g + BOUNDARY_EPSILON), 0), 2)
  const inside =
    gx >= -EDGE_TOLERANCE &&
    gy >= -EDGE_TOLERANCE &&
    gx <= 3 + EDGE_TOLERANCE &&
    gy <= 3 + EDGE_TOLERANCE
  const col = clamp(gx)
  const row = clamp(gy)
  return {
    e: north.x,
    n: north.y,
    col: inside ? col : null,
    row: inside ? row : null,
    palace: inside ? GRID_PALACE_TABLE[row][col] : null,
  }
}

/** 宫位文案：「坎宫 · 正北」；格外为「格外」；无宫位为「未标定」。 */
export function palaceLabel(palace: PalaceId | null, calibrated: boolean): string {
  if (palace) return `${PALACES[palace].trigram}宫 · ${PALACES[palace].direction}`
  return calibrated ? '格外' : '未标定'
}

const SECTOR_PALACES: PalaceId[] = [1, 8, 3, 4, 9, 2, 7, 6]

/**
 * 真北方位角 → 八方位宫位（每宫 45°，以正方位居中）。
 *
 * 界线同样归角度较大一侧：22.5° 归东北、337.5° 归正北。
 */
export function sectorPalaceOf(bearingDeg: number): PalaceId {
  const index = Math.floor((((bearingDeg % 360) + 360) % 360 + 22.5) / 45) % 8
  return SECTOR_PALACES[index]
}
