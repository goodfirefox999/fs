/**
 * 量值文案：界面与导出共用同一套写法，避免同一份数据出现两种说法。
 *
 * 铁律：比例尺未标定时距离与面积只能写「未标定」，不得编数。
 */

import { resolveMountain } from '../constants/shan24'

export const UNCALIBRATED = '未标定'

export function formatMeters(value: number | null): string {
  return value === null ? UNCALIBRATED : `${value.toFixed(2)} m`
}

export function formatDeg(value: number | null): string {
  return value === null ? '—' : `${value.toFixed(1)}°`
}

export function formatPercent(value: number): string {
  return `${(value * 100).toFixed(1)}%`
}

export function formatArea(px2: number, metersPerPixel: number | null): string {
  if (metersPerPixel === null) return UNCALIBRATED
  return `${(px2 * metersPerPixel * metersPerPixel).toFixed(2)} m²`
}

/** 真北方位角 → 「172.4°（午山）」；北向未标定时写明原因。 */
export function formatBearing(deg: number | null): string {
  if (deg === null) return '北向未标定'
  return `${deg.toFixed(1)}°（${resolveMountain(deg).name}山）`
}
