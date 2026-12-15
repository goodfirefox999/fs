/**
 * ad-hoc 签名（无 Apple Developer 证书时的兜底）。
 *
 * 背景：本机 `security find-identity -v -p codesigning` 查不到任何签名身份，
 * electron-builder 的 `mac.identity: null` 因此不签名。ad-hoc 签名（`codesign -s -`）
 * 只让本机能确定「这个包是本机自己打的」，**不能**让 Gatekeeper 在别的机器上放行，
 * 也不能公证。
 *
 * 本脚本只做两件事：
 * 1. 有签名身份时跳过（electron-builder 已按 Developer ID 签名，ad-hoc 会把签名抹掉）；
 * 2. 没有身份时对产物 .app 做 ad-hoc 签名，并回读 `codesign -dv` 作为证据。
 *
 * 不涉及任何账号凭据，也不改动系统安全设置。
 */
import fs from 'node:fs'
import path from 'node:path'
import { execFileSync, spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')

function identities() {
  const result = spawnSync('security', ['find-identity', '-v', '-p', 'codesigning'], {
    encoding: 'utf8',
  })
  const text = `${result.stdout ?? ''}${result.stderr ?? ''}`
  const match = /(\d+) valid identities found/.exec(text)
  return match ? Number(match[1]) : 0
}

function findApp() {
  const release = path.join(ROOT, 'release')
  if (!fs.existsSync(release)) return null
  for (const dir of fs.readdirSync(release)) {
    if (!dir.startsWith('mac')) continue
    const folder = path.join(release, dir)
    if (!fs.statSync(folder).isDirectory()) continue
    for (const name of fs.readdirSync(folder)) {
      if (name.endsWith('.app')) return path.join(folder, name)
    }
  }
  return null
}

if (process.platform !== 'darwin') {
  console.log('非 macOS：跳过 ad-hoc 签名')
  process.exit(0)
}

const count = identities()
if (count > 0) {
  console.log(`本机有 ${count} 个签名身份：electron-builder 已按 Developer ID 签名，跳过 ad-hoc 签名`)
  process.exit(0)
}

const app = findApp()
if (!app) {
  console.error('找不到 release/mac*/ *.app：先跑 electron-builder')
  process.exit(1)
}

console.log('本机无 Apple Developer 证书：未做 Developer ID 签名，改做 ad-hoc 签名')
execFileSync('codesign', ['--force', '--deep', '--sign', '-', app], { stdio: 'inherit' })

const readback = spawnSync('codesign', ['-dv', '--verbose=4', app], { encoding: 'utf8' })
const text = `${readback.stdout ?? ''}${readback.stderr ?? ''}`
console.log('--- codesign -dv --verbose=4 回读 ---')
console.log(text.trim())
if (!/Signature=adhoc/.test(text)) {
  console.error('回读结果不是 ad-hoc 签名，签名未生效')
  process.exit(1)
}
console.log('ad-hoc 签名完成（仅本机有效；换机仍会被 Gatekeeper 拦截，需右键打开或系统设置放行）')
