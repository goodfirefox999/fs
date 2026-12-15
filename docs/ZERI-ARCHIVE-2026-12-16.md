# zeri Python 引擎归档记录（2026-12-16）

## 归档动作（仅 zeri `main` 标记，不改规则/代码逻辑，不删文件）

- zeri 仓 `main`：`e8cc8b7 → 48b50ec`（仅 `README.md` 顶部新增「归档标记」11 行：研究原型、未进入产品运行时、86 条规则 0 条已考证、与 TS 引擎三例已知差异、产品以 fengshui-mp TS 引擎为准）。
- 标签：`zeri-archive-20261216`（annotated tag 对象 `54fb1ad` → commit `48b50ec`），已推送远端。
- 未修改任何 `.py` / `.yaml` / 规则 / 测试 / 文档其他文件；未删除任何文件；未动 `fengshui-collector`。
- 权限：zeri 仓推送 main 与 tag 均成功（本批唯一允许动 main 的段）。

## 两个对拍夹具复制进 fengshui-mp

| 本仓文件 | 来源（zeri `48b50ec`） | SHA-256 | 说明 |
|---|---|---|---|
| `tests/fixtures/parity-mountain.json` | `tests/fixtures/parity-mountain.json` | `6663c0d4…bb941` | 3600 点二十四山对拍基准 |
| `tests/fixtures/ts_rule_ids.txt` | `core-rule/config/ts_rule_ids.txt` | `6d57b822…3cd3e` | 44 个 TS 规则 id 清单（由本仓导出脚本生成） |

来源与许可状态详见 `tests/fixtures/PARITY-SOURCES.md`：两个夹具均为 zeri 内部使用资产
（Proprietary-Internal，无开源许可），仅本仓内部对拍/校验，不再分发。

代码接线：
- `tests/parity-mountain.test.ts` 优先读取本地 `tests/fixtures/parity-mountain.json`（保留环境变量与旧路径回退）。
- `scripts/export-zeri-rule-ids.mjs` 默认目标改为 `tests/fixtures/ts_rule_ids.txt`；`--check` 仍只比对规则 id 行（忽略注释头）。
- `package.json` 的 `verify` 末尾为 `check:zeri-ids`，不再读取外部 zeri 工作副本，不跨仓写文件。

## 验收

- `npm run verify` 真实退出码 0（输出：`校验通过：44 个 TS 规则 id 与 .../tests/fixtures/ts_rule_ids.txt 一致`）。
- 复制前后两个夹具 SHA-256 逐字节一致（上表）。
