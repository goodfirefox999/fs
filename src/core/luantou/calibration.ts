/**
 * 标定：北向与比例尺。
 *
 * 北向只有两个来源，且都与现有罗盘口径同源（真北、顺时针度数）：
 * - `sitting`：图上坐向线（用户标出的物理事实）+ 工作台坐山线度（罗盘读数）→ 图上真北方向；
 * - `manual`：用户手填的图上真北方向角，此时界面必须同时给出与坐向读数推得值的差。
 *
 * 不新造北向定义：图层里出现的所有方位角都是真北度数，
 * 与 `state.sittingDeg`（坐山线度）、罗盘页读数是同一套。
 */

import { distancePx, normalizeDeg, signedDeg } from './geometry'
import type { LuanTouCalibration, LuanTouScale } from './types'

export interface NorthResolution {
  /** 图上真北方向角；未标定为 null */
  northDeg: number | null
  mode: 'sitting' | 'manual' | null
  /** 按当前工作台坐山线度推得的图上真北方向角（手动模式下用于对照） */
  fromSittingDeg: number | null
  /** 手动值 − 按坐向读数推得值（度，−180..180）；两者不可比时为 null */
  deltaDeg: number | null
  /** 界面必须展示的关系说明 */
  note: string
}

function degText(value: number): string {
  return `${value.toFixed(1)}°`
}

/**
 * 由「图上坐向线 + 坐山线度」推图上真北方向角。
 *
 * 方位角的基准换算：真北方位角 = 图上方位角 − 图上真北方向角，
 * 所以 图上真北方向角 = 坐向线图上方位角 − 坐向线的真北方位角。
 * 坐向线指向坐山时真北方位角就是 `sittingDeg`；指向向首时是 `sittingDeg + 180`。
 */
export function northFromAxis(
  axisDeg: number,
  axisPoints: 'sitting' | 'facing',
  sittingDeg: number,
): number {
  const axisTrue = axisPoints === 'sitting' ? sittingDeg : sittingDeg + 180
  return normalizeDeg(axisDeg - axisTrue)
}

export function resolveNorth(calibration: LuanTouCalibration, sittingDeg: number): NorthResolution {
  const axis = calibration.axisDeg
  const fromSitting =
    axis !== null && Number.isFinite(sittingDeg)
      ? northFromAxis(axis, calibration.axisPoints, sittingDeg)
      : null

  if (calibration.northMode === 'manual' && calibration.northDeg !== null) {
    const northDeg = normalizeDeg(calibration.northDeg)
    const delta = fromSitting === null ? null : signedDeg(northDeg - fromSitting)
    const compare =
      fromSitting === null
        ? '未标定图上坐向线，无法与坐向读数对照。'
        : `按工作台坐山线度 ${degText(sittingDeg)} 推得的图上真北方向为 ${degText(fromSitting)}，` +
          `与手动值相差 ${delta !== null && delta > 0 ? '+' : ''}${delta === null ? '—' : degText(delta)}。`
    return {
      northDeg,
      mode: 'manual',
      fromSittingDeg: fromSitting,
      deltaDeg: delta,
      note:
        `图上真北方向 ${degText(northDeg)}（手动指定，图上正上方为 0°、顺时针）。${compare}` +
        '本图层的九宫与方位按手动值计算，不会随罗盘页读数自动变化。',
    }
  }

  if (fromSitting !== null) {
    return {
      northDeg: fromSitting,
      mode: 'sitting',
      fromSittingDeg: fromSitting,
      deltaDeg: 0,
      note:
        `图上真北方向 ${degText(fromSitting)}：由图上坐向线（指向${
          calibration.axisPoints === 'sitting' ? '坐山' : '向首'
        }，图上方位 ${degText(axis as number)}）与工作台坐山线度 ${degText(sittingDeg)}（真北）推得。` +
        '改罗盘页或择日页的坐山线度后，本图层北向随之变化。',
    }
  }

  return {
    northDeg: null,
    mode: null,
    fromSittingDeg: null,
    deltaDeg: null,
    note: '北向未标定：先标定立极点，再标定图上坐向线（或手动指定图上真北方向），否则方位与落宫无法计算。',
  }
}

/** 像素→米；标定点重合或距离非正时返回 null（按未标定处理，不编数）。 */
export function metersPerPixel(scale: LuanTouScale | null): number | null {
  if (!scale) return null
  const px = distancePx({ x: scale.ax, y: scale.ay }, { x: scale.bx, y: scale.by })
  if (!(px > 0) || !(scale.meters > 0)) return null
  return scale.meters / px
}
