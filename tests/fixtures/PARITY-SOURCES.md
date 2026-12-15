# 对拍夹具来源与许可状态（2026-12-16）

本目录下两个与 zeri 对拍的夹具复制自归档研究原型仓库 `goodfirefox999/fs` 的 `main` 分支
（zeri，commit `48b50ec`，归档 tag `zeri-archive-20261216`），仅用于本仓内部回归/对拍，不对外再分发。

| 文件 | 来源路径（zeri 仓） | SHA-256 | 生成/说明 | 许可状态 |
|---|---|---|---|---|
| `parity-mountain.json` | `tests/fixtures/parity-mountain.json` | `6663c0d402299b36c98f327edf8b783d0d277f5c079c4b387e64c5c9d6ebb941` | 由 `zeri/tools/parity_snapshot.py` 生成；24 山 0~359.9° 共 3600 点；`tests/parity-mountain.test.ts` 读取，非边界点全等、12 个整界点允许已知口径分歧 | 内部使用（zeri `pyproject.toml`：`license = { text = "Proprietary-Internal" }`；`README.md`「许可与数据」：代码内部使用）；**无开源许可**，仅项目内部使用 |
| `ts_rule_ids.txt` | `core-rule/config/ts_rule_ids.txt` | `6d57b822dd0b4fadd3c0608fadb6c9f06002447661ba9c2c92cf8b5993c3cd3e` | 由 `fengshui-mp/scripts/export-zeri-rule-ids.mjs` 生成，列出 44 个 TS 规则 id；`scripts/export-zeri-rule-ids.mjs --check` 校验 id 集合一致（忽略注释头） | 同上（zeri 内部使用；文件由本仓脚本生成） |

说明：zeri 仓为研究原型、未进入产品运行时，规则库 0 条已考证；产品以 fengshui-mp 的 TS 引擎为准。
复制不改变 zeri 仓任何文件；两个夹具均逐字节复制并已校验 SHA-256 一致。
