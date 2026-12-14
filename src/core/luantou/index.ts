/**
 * 峦头（手动标注）模块入口。
 *
 * 纯函数，不依赖界面与存储：`judgeLuanTou()` 输入标注层 + 工作台坐山线度，
 * 输出「类型 + 方位 + 距离/夹角 + 依据」；`buildOverlay()` 给出叠加显示几何。
 */

export * from './types'
export * from './geometry'
export * from './grid'
export * from './calibration'
export * from './model'
export * from './judge'
export * from './format'
export * from './overlay'
