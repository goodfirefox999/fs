#!/usr/bin/env node
// 导出 src/core/zeri 下全部规则 id（D3_* 大煞 + 五派 packs ruleId），供 zeri 仓
// core-rule/config/ts_parity.yaml 的 lint 校验（ts-parity §4 第 2 条「禁止 TS 侧先上线未考证规则」）。
//
// 用法：
//   node scripts/export-zeri-rule-ids.mjs [输出路径]          写入清单
//   node scripts/export-zeri-rule-ids.mjs --check [已有清单]   只校验 id 集合一致，不写文件
//   默认目标为 tests/fixtures/ts_rule_ids.txt（复制自 zeri 归档夹具，见
//   tests/fixtures/PARITY-SOURCES.md 与 docs/ZERI-ARCHIVE-2026-12-16.md）。
//   zeri 已归档为研究原型，本仓 verify 不再依赖外部 zeri 工作副本；需要同步时可显式传路径。
//
// 校验只比对规则 id 行（忽略 # 注释头）：头部曾经写入 .ts 文件数，随仓库增删文件
// 漂移，导致「规则没变但 verify 必红」；跨仓 diff 也不能在 mp 仓内用 git diff 判定。
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { dirname, resolve, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { globSync } from 'node:fs'  // Node 22+；低版本回退见下方 _glob

const here = dirname(fileURLToPath(import.meta.url))
const root = resolve(here, '..')
const args = process.argv.slice(2)
const checkMode = args.includes('--check')
const outArg = args.find((arg) => !arg.startsWith('--'))
const out = outArg ?? resolve(root, 'tests', 'fixtures', 'ts_rule_ids.txt')

function walk(dir) {
  const out = []
  for (const e of globSync('*.ts', { cwd: dir }).map((f) => join(dir, f))) out.push(e)
  for (const d of globSync('*/', { cwd: dir }).map((f) => join(dir, f))) out.push(...walk(d))
  return out
}

const files = walk(join(root, 'src', 'core', 'zeri'))
const ids = new Set()
// D3_* 大煞：dasha.ts 里 `id: 'D3_...'`
// 五派 packs：`ruleId: 'XXX'`
const re = /\b(?:id|ruleId):\s*'([A-Z][A-Z0-9_]+)'/g
for (const f of files) {
  const src = readFileSync(f, 'utf8')
  for (const m of src.matchAll(re)) ids.add(m[0].slice(m[0].indexOf("'") + 1, -1))
}
// 只保留规则形态的 id：D3_ 前缀，或五派前缀（DG_/SH_/TX_/XK_/ZWX_）。
// 排除 school 枚举（DONG_GONG/TIAN_XING/...）与表名（DAGUA_YUN_TABLE 等）——它们不是规则。
const ruleIds = [...ids].filter((id) => /^(D3_|DG_|SH_|TX_|XK_|ZWX_)/.test(id)).sort()
if (ruleIds.length === 0) {
  console.error('未发现任何规则 id，检查 src/core/zeri 路径')
  process.exit(1)
}
const header = [
  '# 由 fengshui-mp/scripts/export-zeri-rule-ids.mjs 生成，勿手改；提交前重跑。',
  '# 源：fengshui-mp src/core/zeri',
  '',
].join('\n')

function readIds(file) {
  return readFileSync(file, 'utf8')
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line && !line.startsWith('#'))
}

if (checkMode) {
  let existing
  try {
    existing = readIds(out)
  } catch (error) {
    console.error(`无法读取规则 id 夹具 ${out}：${error instanceof Error ? error.message : String(error)}`)
    process.exit(1)
  }
  const added = ruleIds.filter((id) => !existing.includes(id))
  const removed = existing.filter((id) => !ruleIds.includes(id))
  if (added.length || removed.length || existing.join('\n') !== ruleIds.join('\n')) {
    console.error('TS 规则 id 与 zeri 侧 ts_rule_ids.txt 不一致：')
    if (added.length) console.error(`  TS 新增未登记：${added.join(', ')}`)
    if (removed.length) console.error(`  清单多出但 TS 已无：${removed.join(', ')}`)
    if (!added.length && !removed.length) console.error('  规则集合相同但顺序不同，请重跑 export:zeri-ids')
    process.exit(1)
  }
  console.log(`校验通过：${ruleIds.length} 个 TS 规则 id 与 ${out} 一致`)
} else {
  mkdirSync(dirname(out), { recursive: true })
  writeFileSync(out, header + ruleIds.join('\n') + '\n')
  console.log(`导出 ${ruleIds.length} 个 TS 规则 id → ${out}`)
}
