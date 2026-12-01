#!/usr/bin/env node
// 导出 src/core/zeri 下全部规则 id（D3_* 大煞 + 五派 packs ruleId），供 zeri 仓
// core-rule/config/ts_parity.yaml 的 lint 校验（ts-parity §4 第 2 条「禁止 TS 侧先上线未考证规则」）。
//
// 用法：node scripts/export-zeri-rule-ids.mjs [输出路径]
//   默认输出到 ../zeri/core-rule/config/ts_rule_ids.txt（两仓并排的工作区布局）。
//   提交前若 lint 报「TS 规则未登记映射」，先补 ts_parity.yaml 再提交，不要删清单项。
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { dirname, resolve, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { globSync } from 'node:fs'  // Node 22+；低版本回退见下方 _glob

const here = dirname(fileURLToPath(import.meta.url))
const root = resolve(here, '..')
const out = process.argv[2] ?? resolve(root, '..', 'zeri', 'core-rule', 'config', 'ts_rule_ids.txt')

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
  `# 源：fengshui-mp src/core/zeri（${files.length} 个 .ts）`,
  '',
].join('\n')
mkdirSync(dirname(out), { recursive: true })
writeFileSync(out, header + ruleIds.join('\n') + '\n')
console.log(`导出 ${ruleIds.length} 个 TS 规则 id → ${out}`)
