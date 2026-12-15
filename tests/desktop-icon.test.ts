import fs from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'

/**
 * 桌面图标与打包签名配置（第 7 段）回归锁。
 *
 * 钉住：图标是程序自绘产物且尺寸齐全（icns 所需 10 个尺寸 + 1024 源图）、
 * 打包配置真的用这张图标、窗口图标有存在性保护、dist 脚本在无证书时只做 ad-hoc 签名。
 */

const ROOT = process.cwd()
const ASSETS = path.join(ROOT, 'desktop/assets')

function pngSize(file: string): { width: number; height: number; colorType: number } {
  const bytes = fs.readFileSync(file)
  expect(bytes.subarray(0, 8).toString('hex'), `${file} 不是 PNG`).toBe('89504e470d0a1a0a')
  expect(bytes.subarray(12, 16).toString('ascii')).toBe('IHDR')
  return {
    width: bytes.readUInt32BE(16),
    height: bytes.readUInt32BE(20),
    colorType: bytes[25],
  }
}

describe('图标产物', () => {
  it('源图是 1024×1024 的 RGBA PNG', () => {
    const size = pngSize(path.join(ASSETS, 'icon.png'))
    expect(size).toEqual({ width: 1024, height: 1024, colorType: 6 })
  })

  it('iconset 含 macOS icns 所需的全部尺寸', () => {
    const expected: Record<string, number> = {
      'icon_16x16.png': 16,
      'icon_16x16@2x.png': 32,
      'icon_32x32.png': 32,
      'icon_32x32@2x.png': 64,
      'icon_128x128.png': 128,
      'icon_128x128@2x.png': 256,
      'icon_256x256.png': 256,
      'icon_256x256@2x.png': 512,
      'icon_512x512.png': 512,
      'icon_512x512@2x.png': 1024,
    }
    const dir = path.join(ASSETS, 'icon.iconset')
    expect(fs.readdirSync(dir).sort()).toEqual(Object.keys(expected).sort())
    for (const [name, size] of Object.entries(expected)) {
      const actual = pngSize(path.join(dir, name))
      expect(actual.width, name).toBe(size)
      expect(actual.height, name).toBe(size)
    }
  })

  it('icon.icns 存在且是 icns 容器', () => {
    const bytes = fs.readFileSync(path.join(ASSETS, 'icon.icns'))
    expect(bytes.subarray(0, 4).toString('ascii')).toBe('icns')
    expect(bytes.length).toBeGreaterThan(10_000)
  })

  it('生成器只用 Node 内置模块，不引入第三方素材或依赖', () => {
    const source = fs.readFileSync(path.join(ROOT, 'scripts/gen-icon.mjs'), 'utf8')
    const imports = [...source.matchAll(/from '([^']+)'/g)].map((match) => match[1])
    expect(imports.length).toBeGreaterThan(0)
    for (const name of imports) {
      expect(name.startsWith('node:'), `生成器引入了非内置模块：${name}`).toBe(true)
    }
    expect(source).not.toMatch(/https?:\/\//)
  })
})

describe('打包与签名配置', () => {
  it('electron-builder 用这张图标，并把窗口图标打进包', () => {
    const config = fs.readFileSync(path.join(ROOT, 'desktop/electron-builder.yml'), 'utf8')
    expect(config).toContain('icon: desktop/assets/icon.icns')
    expect(config).toContain('- desktop/assets/icon.png')
    // 本机无证书：不声明身份，签名交给 dist 脚本里的 ad-hoc 步骤
    expect(config).toContain('identity: null')
  })

  it('窗口图标有存在性保护，文件不在就不设', () => {
    const main = fs.readFileSync(path.join(ROOT, 'desktop/main.cjs'), 'utf8')
    expect(main).toContain("const windowIcon = path.join(__dirname, 'assets', 'icon.png')")
    expect(main).toContain('icon: fs.existsSync(windowIcon) ? windowIcon : undefined')
  })

  it('dist 脚本在打包后做 ad-hoc 签名；图标可单独重生成', () => {
    const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8')) as {
      scripts: Record<string, string>
    }
    expect(pkg.scripts['desktop:icon']).toBe('node scripts/gen-icon.mjs')
    expect(pkg.scripts['desktop:dist']).toContain('electron-builder')
    expect(pkg.scripts['desktop:dist']).toContain('--publish never')
    expect(pkg.scripts['desktop:dist']).toContain('node scripts/adhoc-sign.mjs')
  })

  it('ad-hoc 签名脚本：有身份就跳过，没有才签，并回读证据', () => {
    const source = fs.readFileSync(path.join(ROOT, 'scripts/adhoc-sign.mjs'), 'utf8')
    expect(source).toContain("['find-identity', '-v', '-p', 'codesigning']")
    expect(source).toContain("['--force', '--deep', '--sign', '-', app]")
    expect(source).toContain("['-dv', '--verbose=4', app]")
    expect(source).toContain('Signature=adhoc')
    // 不涉及任何账号凭据
    expect(source).not.toMatch(/APPLE_ID|APPLE_PASSWORD|notarytool|altool/i)
  })
})
