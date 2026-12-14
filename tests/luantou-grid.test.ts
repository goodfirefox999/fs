import { describe, expect, it } from 'vitest'
import { GRID_ORDER, PALACES, PALACE_IDS } from '@core/constants/luoshu'
import { fromNorthFrame } from '@core/luantou/geometry'
import {
  BOUNDARY_EPSILON,
  EDGE_TOLERANCE,
  GRID_PALACE_TABLE,
  buildGrid,
  cellSize,
  locateInGrid,
  palaceLabel,
  sectorPalaceOf,
  type GridFrame,
} from '@core/luantou/grid'

/** 立极点在 (150,150)、图上真北为 0°、半宽半高各 150 的正方形九宫：每格 100×100。 */
const frame: GridFrame = { origin: { x: 150, y: 150 }, northDeg: 0, halfE: 150, halfN: 150 }

describe('宫位表', () => {
  it('每宫的方位与 PALACES 的方向文案一致（北在上）', () => {
    const expected: Record<string, number> = {
      西北: 6,
      正北: 1,
      东北: 8,
      正西: 7,
      中宫: 5,
      正东: 3,
      西南: 2,
      正南: 9,
      东南: 4,
    }
    for (const cell of buildGrid(frame)) {
      expect(cell.palace, `宫 ${cell.palace} 的方向`).toBe(expected[PALACES[cell.palace].direction])
    }
  })

  it('与南上北下的 GRID_ORDER 相差 180° 旋转', () => {
    const rotated = [...GRID_ORDER].reverse()
    const flattened = GRID_PALACE_TABLE.flat()
    // GRID_ORDER 是行优先（南上）；旋转 180° 后行序、列序都倒过来
    expect(flattened).toEqual([rotated[6], rotated[7], rotated[8], rotated[3], rotated[4], rotated[5], rotated[0], rotated[1], rotated[2]])
    // 反过来读：把本表按「北在上」的行优先展开，旋转 180° 应回到 GRID_ORDER
    const northUp = [flattened[6], flattened[7], flattened[8], flattened[3], flattened[4], flattened[5], flattened[0], flattened[1], flattened[2]]
    expect([...northUp].reverse()).toEqual(GRID_ORDER)
  })

  it('九宫齐全、无重复', () => {
    const palaces = buildGrid(frame).map((cell) => cell.palace).sort()
    expect(palaces).toEqual([...PALACE_IDS].sort())
  })

  it('格范围：列自西向东、行自南向北，各占三分之一', () => {
    const { cellE, cellN } = cellSize(frame)
    expect(cellE).toBe(100)
    expect(cellN).toBe(100)
    const nw = buildGrid(frame).find((cell) => cell.palace === 6)!
    expect(nw.col).toBe(0)
    expect(nw.row).toBe(2)
    expect(nw.rect).toEqual({ minX: -150, maxX: -50, minY: 50, maxY: 150 })
    const se = buildGrid(frame).find((cell) => cell.palace === 4)!
    expect(se.col).toBe(2)
    expect(se.row).toBe(0)
    expect(se.rect).toEqual({ minX: 50, maxX: 150, minY: -150, maxY: -50 })
  })
})

describe('落宫边界（口径钉死）', () => {
  it('格内点落在本宫', () => {
    expect(locateInGrid(frame, { x: 20, y: 20 }).palace).toBe(6) // 西北
    expect(locateInGrid(frame, { x: 150, y: 20 }).palace).toBe(1) // 正北
    expect(locateInGrid(frame, { x: 280, y: 20 }).palace).toBe(8) // 东北
    expect(locateInGrid(frame, { x: 20, y: 150 }).palace).toBe(7) // 正西
    expect(locateInGrid(frame, { x: 150, y: 150 }).palace).toBe(5) // 中宫（立极点本身）
    expect(locateInGrid(frame, { x: 280, y: 150 }).palace).toBe(3) // 正东
    expect(locateInGrid(frame, { x: 20, y: 280 }).palace).toBe(2) // 西南
    expect(locateInGrid(frame, { x: 150, y: 280 }).palace).toBe(9) // 正南
    expect(locateInGrid(frame, { x: 280, y: 280 }).palace).toBe(4) // 东南
  })

  it('界线上归坐标较大的一侧（东侧 / 北侧）', () => {
    // 西格与中宫的分界 x=100：归中宫
    expect(locateInGrid(frame, { x: 100, y: 150 }).palace).toBe(5)
    // 中宫与东格的分界 x=200：归东格
    expect(locateInGrid(frame, { x: 200, y: 150 }).palace).toBe(3)
    // 南格与中宫的分界 y=200：归中宫（北侧）
    expect(locateInGrid(frame, { x: 150, y: 200 }).palace).toBe(5)
    // 中宫与北格的分界 y=100：归北格
    expect(locateInGrid(frame, { x: 150, y: 100 }).palace).toBe(1)
    // 四宫交点 (200,100)：归东北
    expect(locateInGrid(frame, { x: 200, y: 100 }).palace).toBe(8)
  })

  it('界线的另一侧（坐标较小）仍归原宫', () => {
    expect(locateInGrid(frame, { x: 99.999, y: 150 }).palace).toBe(7)
    expect(locateInGrid(frame, { x: 199.999, y: 150 }).palace).toBe(5)
    expect(locateInGrid(frame, { x: 150, y: 100.001 }).palace).toBe(5)
    expect(locateInGrid(frame, { x: 150, y: 199.999 }).palace).toBe(5)
    expect(locateInGrid(frame, { x: 150, y: 200.001 }).palace).toBe(9)
  })

  it('容差只吸收浮点误差：界线上归较大一侧，差 1e-6 像素仍归较小一侧', () => {
    expect(BOUNDARY_EPSILON).toBe(1e-9)
    expect(locateInGrid(frame, { x: 100 - 1e-6, y: 150 }).palace).toBe(7)
    // 旋转后界线上的点会带浮点误差：北向坐标恰为 e = −50（西格与中宫的分界）
    const rotated: GridFrame = { origin: { x: 0, y: 0 }, northDeg: 30, halfE: 150, halfN: 150 }
    const onBoundary = fromNorthFrame({ x: -50, y: 0 }, rotated.origin, rotated.northDeg)
    expect(locateInGrid(rotated, onBoundary).palace).toBe(5)
    const justInsideWest = fromNorthFrame({ x: -50 - 1e-6, y: 0 }, rotated.origin, rotated.northDeg)
    expect(locateInGrid(rotated, justInsideWest).palace).toBe(7)
  })

  it('格外沿归格内（外墙线上的门、窗本来就压在外沿上）；外沿容差带内同归格内；越过才「格外」', () => {
    expect(EDGE_TOLERANCE).toBe(0.02)
    expect(locateInGrid(frame, { x: 300, y: 150 }).palace).toBe(3) // 东外沿 → 震宫
    expect(locateInGrid(frame, { x: 150, y: 0 }).palace).toBe(1) // 北外沿 → 坎宫
    expect(locateInGrid(frame, { x: 0, y: 150 }).palace).toBe(7) // 西外沿 → 兑宫
    expect(locateInGrid(frame, { x: 150, y: 300 }).palace).toBe(9) // 南外沿 → 离宫
    expect(locateInGrid(frame, { x: 300, y: 300 }).palace).toBe(4) // 东南角
    // 容差带：外沿外 2% 格宽（此例 2 像素）以内按外沿归格内
    expect(locateInGrid(frame, { x: 301.9, y: 150 }).palace).toBe(3)
    expect(locateInGrid(frame, { x: -1.9, y: 150 }).palace).toBe(7)
    expect(locateInGrid(frame, { x: 150, y: -1.9 }).palace).toBe(1)
    // 越过容差才算格外
    expect(locateInGrid(frame, { x: 302.1, y: 150 }).palace).toBeNull()
    expect(locateInGrid(frame, { x: -10, y: 150 }).palace).toBeNull()
    expect(locateInGrid(frame, { x: 150, y: 400 }).palace).toBeNull()
    expect(locateInGrid(frame, { x: 300, y: 302.1 }).palace).toBeNull()
  })

  it('宫位文案：落宫、格外、未标定三种', () => {
    expect(palaceLabel(1, true)).toBe('坎宫 · 正北')
    expect(palaceLabel(5, true)).toBe('中宫 · 中宫')
    expect(palaceLabel(null, true)).toBe('格外')
    expect(palaceLabel(null, false)).toBe('未标定')
  })
})

describe('按北向旋转', () => {
  it('图上真北指向图右（90°）时：图右是坎宫、图下是震宫', () => {
    const rotated: GridFrame = { origin: { x: 150, y: 150 }, northDeg: 90, halfE: 150, halfN: 150 }
    expect(locateInGrid(rotated, { x: 250, y: 150 }).palace).toBe(1)
    expect(locateInGrid(rotated, { x: 50, y: 150 }).palace).toBe(9)
    expect(locateInGrid(rotated, { x: 150, y: 250 }).palace).toBe(3)
    expect(locateInGrid(rotated, { x: 150, y: 50 }).palace).toBe(7)
    expect(locateInGrid(rotated, { x: 250, y: 250 }).palace).toBe(8) // 图右下 = 东北
    expect(locateInGrid(rotated, { x: 50, y: 250 }).palace).toBe(4) // 图左下 = 东南
  })

  it('不等宽的格（立极点偏离中心时）仍按格宽归一', () => {
    const wide: GridFrame = { origin: { x: 0, y: 0 }, northDeg: 0, halfE: 300, halfN: 150 }
    // 东向半宽 300：列宽 200，分界在 e = −100 / 100；北向半高 150：行高 100，分界在 n = −50 / 50
    expect(locateInGrid(wide, { x: -101, y: 0 }).palace).toBe(7)
    expect(locateInGrid(wide, { x: -100, y: 0 }).palace).toBe(5)
    expect(locateInGrid(wide, { x: 99, y: 0 }).palace).toBe(5)
    expect(locateInGrid(wide, { x: 100, y: 0 }).palace).toBe(3)
    expect(locateInGrid(wide, { x: 0, y: -49 }).palace).toBe(5)
    expect(locateInGrid(wide, { x: 0, y: -50 }).palace).toBe(1)
  })
})

describe('八方位扇区', () => {
  it('正方位居中、每宫 45°', () => {
    expect(sectorPalaceOf(0)).toBe(1)
    expect(sectorPalaceOf(45)).toBe(8)
    expect(sectorPalaceOf(90)).toBe(3)
    expect(sectorPalaceOf(135)).toBe(4)
    expect(sectorPalaceOf(180)).toBe(9)
    expect(sectorPalaceOf(225)).toBe(2)
    expect(sectorPalaceOf(270)).toBe(7)
    expect(sectorPalaceOf(315)).toBe(6)
  })

  it('界线归角度较大一侧', () => {
    expect(sectorPalaceOf(22.4)).toBe(1)
    expect(sectorPalaceOf(22.5)).toBe(8)
    expect(sectorPalaceOf(337.4)).toBe(6)
    expect(sectorPalaceOf(337.5)).toBe(1)
    expect(sectorPalaceOf(-10)).toBe(1)
    expect(sectorPalaceOf(720)).toBe(1)
  })
})
