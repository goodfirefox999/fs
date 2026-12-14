import type { CompassReading } from '../types'

export interface ReadingConfidence {
  label: string
  tone: 'jade' | 'gold' | 'accent'
  detail: string
  isSensor: boolean
  /** 这条读数能否支撑线度级判断（分金 / 兼向 / 替卦） */
  supportsLineDegree: boolean
}

/**
 * 坐向读数的可信度。
 *
 * `stability` 只在罗盘采样时才有意义。旧实现把手动输入的稳定度写成满分，
 * 报告里因此显示「罗盘稳定性」为满值，会让用户以为读数经过采样。
 * 这里按输入方式分别说明这条读数能支撑到什么精度的判断。
 */
export function readingConfidence(
  reading: Pick<CompassReading, 'inputMethod' | 'stability'>,
): ReadingConfidence {
  if (reading.inputMethod === 'SENSOR') {
    const stability = Math.round(reading.stability)
    const stable = stability >= 92
    return {
      label: `罗盘采样 · 稳定度 ${stability}%`,
      tone: stable ? 'jade' : stability >= 85 ? 'gold' : 'accent',
      detail: stable
        ? '读数稳定，可用于线度级判断（分金、兼向、替卦）。'
        : '读数有抖动，线度级判断（分金、兼向、替卦）建议重新采样后再用。',
      isSensor: true,
      supportsLineDegree: stable,
    }
  }
  if (reading.inputMethod === 'MANUAL_SHAN') {
    return {
      label: '按山名选取 · 无线度',
      tone: 'accent',
      detail:
        '只知道属于哪一山，实际线度可能偏离山中心 ±7.5°，因此本档案不参与分金、兼向与替卦判断。',
      isSensor: false,
      supportsLineDegree: false,
    }
  }
  return {
    label: '手动输入度数',
    tone: 'gold',
    detail:
      '未经过罗盘采样，实际误差取决于测量方式；涉及分金、兼向与替卦时建议用罗盘复核。',
    isSensor: false,
    supportsLineDegree: false,
  }
}
