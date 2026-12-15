/**
 * 应用图标生成器（罗盘主题，程序自绘，不使用任何第三方素材）。
 *
 * 产出：
 * - desktop/assets/icon.png            1024×1024 源图（透明底）
 * - desktop/assets/iconset/icon_*.png  macOS icns 所需的全尺寸
 * - desktop/assets/icon.icns           由 iconutil 打包（仅 macOS）
 *
 * 画法：先在 2048 画布上按几何图元逐像素绘制（2 倍超采样），
 * 再用盒式滤波缩到各目标尺寸，边缘平滑。全程只用 Node 内置模块（zlib），不装依赖。
 *
 * 用法：npm run desktop:icon
 */
import fs from 'node:fs'
import path from 'node:path'
import zlib from 'node:zlib'
import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const ASSETS = path.join(ROOT, 'desktop/assets')
/** iconutil 只认 `.iconset` 结尾的目录名 */
const ICONSET = path.join(ASSETS, 'icon.iconset')

const MASTER = 2048

/** 调色板与桌面主题一致：墨、纸、金、朱。 */
const INK = [43, 38, 32, 255]
const PAPER = [251, 247, 239, 255]
const GOLD = [176, 138, 79, 255]
const CLAY = [168, 68, 42, 255]
const CLEAR = [0, 0, 0, 0]

/** 目标尺寸与 iconset 文件名（macOS 约定）。 */
const TARGETS = [
  ['icon_16x16.png', 16],
  ['icon_16x16@2x.png', 32],
  ['icon_32x32.png', 32],
  ['icon_32x32@2x.png', 64],
  ['icon_128x128.png', 128],
  ['icon_128x128@2x.png', 256],
  ['icon_256x256.png', 256],
  ['icon_256x256@2x.png', 512],
  ['icon_512x512.png', 512],
  ['icon_512x512@2x.png', 1024],
]

const buffer = new Uint8Array(MASTER * MASTER * 4)

function put(x, y, color) {
  if (x < 0 || y < 0 || x >= MASTER || y >= MASTER) return
  const at = (y * MASTER + x) * 4
  const alpha = color[3] / 255
  if (alpha >= 1 || buffer[at + 3] === 0) {
    buffer[at] = color[0]
    buffer[at + 1] = color[1]
    buffer[at + 2] = color[2]
    buffer[at + 3] = color[3]
    return
  }
  // 半透明按 alpha 合成到已有像素上
  const dst = buffer[at + 3] / 255
  const out = alpha + dst * (1 - alpha)
  buffer[at] = Math.round((color[0] * alpha + buffer[at] * dst * (1 - alpha)) / out)
  buffer[at + 1] = Math.round((color[1] * alpha + buffer[at + 1] * dst * (1 - alpha)) / out)
  buffer[at + 2] = Math.round((color[2] * alpha + buffer[at + 2] * dst * (1 - alpha)) / out)
  buffer[at + 3] = Math.round(out * 255)
}

/** 圆角矩形（超椭圆近似）：边长 side、圆角半径 radius，中心在画布中心。 */
function fillSquircle(side, radius, color) {
  const center = MASTER / 2
  const half = side / 2
  for (let y = 0; y < MASTER; y++) {
    for (let x = 0; x < MASTER; x++) {
      const dx = Math.abs(x + 0.5 - center)
      const dy = Math.abs(y + 0.5 - center)
      if (dx > half || dy > half) continue
      const qx = Math.max(dx - (half - radius), 0)
      const qy = Math.max(dy - (half - radius), 0)
      if (qx * qx + qy * qy <= radius * radius) put(x, y, color)
    }
  }
}

function fillDisc(radius, color) {
  const center = MASTER / 2
  for (let y = 0; y < MASTER; y++) {
    for (let x = 0; x < MASTER; x++) {
      const dx = x + 0.5 - center
      const dy = y + 0.5 - center
      if (dx * dx + dy * dy <= radius * radius) put(x, y, color)
    }
  }
}

function fillRing(outer, inner, color) {
  const center = MASTER / 2
  for (let y = 0; y < MASTER; y++) {
    for (let x = 0; x < MASTER; x++) {
      const dx = x + 0.5 - center
      const dy = y + 0.5 - center
      const d2 = dx * dx + dy * dy
      if (d2 <= outer * outer && d2 >= inner * inner) put(x, y, color)
    }
  }
}

/** 径向刻度：从 inner 到 outer 的等宽短条，角度以正北为 0、顺时针。 */
function fillTick(angleDeg, inner, outer, halfWidth, color) {
  const center = MASTER / 2
  const rad = (angleDeg * Math.PI) / 180
  const ux = Math.sin(rad)
  const uy = -Math.cos(rad)
  const reach = Math.ceil(outer) + halfWidth
  for (let y = Math.floor(center - reach); y <= Math.ceil(center + reach); y++) {
    for (let x = Math.floor(center - reach); x <= Math.ceil(center + reach); x++) {
      const dx = x + 0.5 - center
      const dy = y + 0.5 - center
      const along = dx * ux + dy * uy
      const across = Math.abs(dx * uy - dy * ux)
      if (along >= inner && along <= outer && across <= halfWidth) put(x, y, color)
    }
  }
}

/** 指针的一半：等腰三角形，尖端在 tip，底边在 center 两侧 halfWidth。 */
function fillNeedleHalf(direction, tip, halfWidth, color) {
  const center = MASTER / 2
  const ux = direction === 'N' ? 0 : 0
  const uy = direction === 'N' ? -1 : 1
  for (let y = 0; y < MASTER; y++) {
    for (let x = 0; x < MASTER; x++) {
      const dx = x + 0.5 - center
      const dy = y + 0.5 - center
      const along = dx * ux + dy * uy
      if (along < 0 || along > tip) continue
      if (Math.abs(dx) <= halfWidth * (1 - along / tip)) put(x, y, color)
    }
  }
}

function draw() {
  const S = MASTER
  // 底板：墨色超椭圆，留出 macOS 图标惯例的透明边
  fillSquircle(S * 0.84, S * 0.19, INK)
  // 外盘金环 + 纸面
  fillDisc(S * 0.375, GOLD)
  fillDisc(S * 0.355, PAPER)
  // 二十四山刻度（短）与八卦方位刻度（长、金）
  for (let index = 0; index < 24; index++) {
    const angle = index * 15
    if (index % 3 === 0) {
      fillTick(angle, S * 0.275, S * 0.352, S * 0.0075, GOLD)
    } else {
      fillTick(angle, S * 0.31, S * 0.352, S * 0.0045, INK)
    }
  }
  // 天池：细墨环 + 纸面
  fillRing(S * 0.215, S * 0.205, INK)
  fillDisc(S * 0.205, PAPER)
  // 指针：北朱、南墨，中心金钉
  fillNeedleHalf('N', S * 0.185, S * 0.028, CLAY)
  fillNeedleHalf('S', S * 0.185, S * 0.028, INK)
  fillDisc(S * 0.022, GOLD)
}

/** 盒式滤波缩放：把 MASTER 画布缩到 size×size。 */
function resize(size) {
  const out = new Uint8Array(size * size * 4)
  const ratio = MASTER / size
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      let r = 0
      let g = 0
      let b = 0
      let a = 0
      let n = 0
      const y0 = Math.floor(y * ratio)
      const x0 = Math.floor(x * ratio)
      const y1 = Math.min(MASTER, Math.floor((y + 1) * ratio))
      const x1 = Math.min(MASTER, Math.floor((x + 1) * ratio))
      for (let sy = y0; sy < y1; sy++) {
        for (let sx = x0; sx < x1; sx++) {
          const at = (sy * MASTER + sx) * 4
          const alpha = buffer[at + 3]
          // 预乘 alpha 再平均，避免透明边把颜色拉暗
          r += buffer[at] * alpha
          g += buffer[at + 1] * alpha
          b += buffer[at + 2] * alpha
          a += alpha
          n++
        }
      }
      const at = (y * size + x) * 4
      if (a === 0 || n === 0) continue
      out[at] = Math.round(r / a)
      out[at + 1] = Math.round(g / a)
      out[at + 2] = Math.round(b / a)
      out[at + 3] = Math.round(a / n)
    }
  }
  return out
}

const CRC_TABLE = (() => {
  const table = new Uint32Array(256)
  for (let n = 0; n < 256; n++) {
    let c = n
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
    table[n] = c >>> 0
  }
  return table
})()

function crc32(bytes) {
  let c = 0xffffffff
  for (const byte of bytes) c = CRC_TABLE[(c ^ byte) & 0xff] ^ (c >>> 8)
  return (c ^ 0xffffffff) >>> 0
}

function chunk(type, data) {
  const length = Buffer.alloc(4)
  length.writeUInt32BE(data.length)
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data])
  const crc = Buffer.alloc(4)
  crc.writeUInt32BE(crc32(body))
  return Buffer.concat([length, body, crc])
}

function encodePng(rgba, size) {
  const header = Buffer.alloc(13)
  header.writeUInt32BE(size, 0)
  header.writeUInt32BE(size, 4)
  header[8] = 8 // 位深
  header[9] = 6 // RGBA
  header[10] = 0
  header[11] = 0
  header[12] = 0
  const raw = Buffer.alloc((size * 4 + 1) * size)
  for (let y = 0; y < size; y++) {
    raw[y * (size * 4 + 1)] = 0 // 每行滤波器：None
    Buffer.from(rgba.buffer, y * size * 4, size * 4).copy(raw, y * (size * 4 + 1) + 1)
  }
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', header),
    chunk('IDAT', zlib.deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ])
}

fs.mkdirSync(ICONSET, { recursive: true })
draw()

const cache = new Map()
for (const [name, size] of TARGETS) {
  if (!cache.has(size)) cache.set(size, resize(size))
  const png = encodePng(cache.get(size), size)
  fs.writeFileSync(path.join(ICONSET, name), png)
  if (size === 1024) fs.writeFileSync(path.join(ASSETS, 'icon.png'), png)
}

let icns = 'skipped（非 macOS：icns 需 iconutil）'
if (process.platform === 'darwin') {
  const target = path.join(ASSETS, 'icon.icns')
  execFileSync('iconutil', ['-c', 'icns', ICONSET, '-o', target], { stdio: 'inherit' })
  icns = `${target}（${fs.statSync(target).size} 字节）`
}

console.log(`icon.png 1024×1024 → ${path.join(ASSETS, 'icon.png')}`)
console.log(`iconset ${TARGETS.length} 个尺寸 → ${ICONSET}`)
console.log(`icon.icns → ${icns}`)
void CLEAR
