# 准确性续查与本地模式文案收口（2026-12-15）

范围：只查有证据的项，不调参凑结论；除 `verify` 与本地模式文案外不改判定口径。

## 1. 推运 1 月年盘：按年号 vs 立春归属（只出分歧说明，等裁决）

**现状**
- 推运选了月份时，`tuiyun.ts` 把 `{ year, asOfDate: YYYY-MM-15 }` 交给 `buildPaipanChart` / `buildPaipanReport`。
- 元运走 `periodForEvent(year, asOfDate)` → `periodForDate(date)`：按该日期的**立春归属年**取（2024-01-15 → 8 运）。
- 年盘走 `annualInfo(input.year)`：按**所选年号**取年干支、入中星、太岁、岁破、三煞（2024-01-15 → 甲辰年、三煞南）。
- 流月走 `monthlyForDate(date)`：按该日期的**立春归属年 + 交节换月**取（2024-01-15 → 乙丑月，属癸卯年）。
- 结果：跨立春前的 1 月，同一屏上「流年甲辰」与「流月乙丑（癸卯年）」的来源年不一致；元运已按立春归属，年盘没跟。

**两口径差异样例（实测 `buildPaipanChart` / `annualInfo` / `monthlyForDate`）**

| 日期 | 立春归属年 | 现口径年盘（按年号） | 立春归属年盘 | 现元运 | 按年号元运 | 流月（立春口径） |
|---|---|---|---|---|---|---|
| 2024-01-15 | 2023 | 甲辰 / 入中3 / 太岁辰 / 三煞南 | 癸卯 / 入中4 / 太岁卯 / 三煞西 | 8 | 9 | 乙丑（癸卯年） |
| 2025-01-15 | 2024 | 乙巳 / 入中2 / 太岁巳 / 三煞东 | 甲辰 / 入中3 / 太岁辰 / 三煞南 | 9 | 9 | 丁丑（甲辰年） |
| 2026-01-15 | 2025 | 丙午 / 入中1 / 太岁午 / 三煞北 | 乙巳 / 入中2 / 太岁巳 / 三煞东 | 9 | 9 | 己丑（乙巳年） |
| 2027-01-15 | 2026 | 丁未 / 入中9 / 太岁未 / 三煞西 | 丙午 / 入中1 / 太岁午 / 三煞北 | 9 | 9 | 辛丑（丙午年） |
| 2027-02-10 | 2027 | 丁未（与立春一致） | 丁未 | 9 | 9 | 壬寅 |
| 2030-01-01 | 2029 | 庚戌 / 入中6 / 太岁戌 / 三煞北 | 己酉 / 入中7 / 太岁酉 / 三煞东 | 9 | 9 | 丙子（己酉年） |

**影响面**
- 仅影响「所选月份在立春前（约 1 月 1 日–2 月 3/4 日）」的推运盘：流年层（年星、太岁、岁破、三煞）与流月层来源年不一致；元运只在跨运年（如 2024 年 1 月）与年号口径差 1 运。
- 桌面排盘页推运、窗口报告排盘节（`asOfDate=state.startDate` 的 1 月）、小程序报告 `buildReport`（`eventYear=anchorYear` 且锚点在 1 月）共享同一实现路径。
- 既有测试 `tests/paipan-tuiyun.test.ts` 锁定「推运 1 月年盘 `annual.year = 2024`（按年号）」；`tests/report.test.ts` 锁定 `asOfDate=2026-01-01` 时出月盘。改口径必须同步改这两处与 UI 说明。

**未改，等裁决**：若改「年盘也按立春归属年」，需明确 `PaipanInput.year` 的语义、修改年盘取值并同步上述测试；若保持按年号，则需在 UI/报告显式说明 1 月年盘按所选年号、元运/流月按立春的混合口径。

## 2. zeri Python 引擎盘点（不删）

**是否仍被使用：否（仅作离线研究/对拍资产）**
- `fengshui-mp` 运行时无任何 Python/子进程调用（仅 `scripts/adhoc-sign.mjs`、`gen-icon.mjs` 调系统 `codesign/iconutil`）。
- `package.json` 仅 `check:zeri-ids` 读取 `../zeri/core-rule/config/ts_rule_ids.txt` 做规则 id 集合校验；`tests/parity-mountain.test.ts` 读取 `../zeri/tests/fixtures/parity-mountain.json` 做二十四山对拍（夹具缺失会静默跳过）。
- zeri 仓自 2026-12-02 后无提交（HEAD `e8cc8b7`），86 条规则状态：待考证 74 / 定义级 10 / 有争议 2 / 已考证 **0**；本机实跑 `verify --course 2027-07-11T14:00 --azimuth 320 --task 修造` 得「无参与投票的已判定规则（0/0），可发布：否，4 条必需规则全待考证，未知 13」。

**遗留问题清单（源码复核仍在）**
1. `same_group` 同支自反：`core-symbol/src/core_symbol/ganzhi.py:155-169` 不要求 `a != b`；实测 `same_group('卯','卯','chong') === True`。
2. 正五行临官/帝旺颠倒：`core-symbol/src/core_symbol/zhengwuxing.py:108-114`，`木('卯','寅')` 等四项全反（临官应为寅/巳/申/亥，帝旺卯/午/酉/子）。
3. 通关漏「土水战」：`core-symbol/src/core_symbol/registry.py:245-262` 冲突对循环只有 6 项；实测土2水2 `conflicts=[]`、`tongguan=None`。
4. 确定性探针读不存在字段：`tools/determinism_probe.py:118-125` 读 `verdict`/`reasons`，`Judgment` 无此字段（指纹退化）。
5. 报告不可复现：`app-zeri/src/app_zeri/report.py:1023,1142` 写 `datetime.now()`。
6. CI 精度门禁空转：`.github/workflows/ci.yml` 未装 skyfield，精度用例跳过且 `gate_verdict` 退出码 4 被折叠为成功。
7. ruff 不阻断：`ci.yml:45` `ruff check ... || true`。
8. 0 条已考证，发布门槛恒不满足。

**与 TS 引擎不一致样例（实测）**

| 项 | TS 引擎 | Python zeri | 说明 |
|---|---|---|---|
| 2024-02-04 12:00 四柱 | 甲辰 丙寅 戊戌 戊午 | 癸卯 乙丑 戊戌 戊午 | TS 交节当日换年/月（既定口径）；Python 按立春时刻（16:27）前算旧年月 |
| 2027-07-11 14:00 四柱 | 丁未 丁未 辛卯 乙未 | 丁未 丁未 辛卯 乙未 | 一致 |
| 2027-01-15 10:00 四柱 | 丙午 辛丑 甲午 己巳 | 丙午 辛丑 甲午 己巳 | 一致 |
| 山界 7.5°/37.5°/…/337.5°（12 点） | 7.5°→癸（[中线-7.5, 中线+7.5) 半开） | 7.5°→子（floor 归前山） | 已知边界口径分歧，登记待裁定 |
| 2027-07-11 修造（乾山 320°） | 前置大煞 `rejected=true`，不进入五派评分 | 「未触发否决层」但 0 条已判定规则、发布=否 | 规则门槛/结论层级不同，不能互相当作同一结论 |

**归档建议（不直接删）**
1. 在 zeri 仓 README 顶部标注「研究原型，未进入产品，不再新增规则」，GitHub 仓库设为 archived 或打 `archive/research-2026-12` tag，并保留本机 bundle（现有 `zeri-*.bundle` 之外再打一份最终 bundle）。
2. 停掉 zeri 的 CI 定时/PR 投入（归档后 Actions 自然停止），保留 `core-rule/config/ts_rule_ids.txt` 与 `tests/fixtures/parity-mountain.json`；把这两个对拍夹具复制进 `fengshui-mp/tests/fixtures/`，让 mp 测试不再依赖外部仓路径。
3. 不删除任何 zeri 源码/规则/案例；如未来重启，只需取消归档并修上面 8 项。

## 3. `npm run verify` 跨仓 diff 失败：根因与修复

**根因**
1. 旧 verify 末尾在 `fengshui-mp` 仓内执行 `git diff --exit-code -- ../zeri/...`，路径在仓库外，git 直接 `fatal: ... is outside repository`。
2. `export-zeri-rule-ids.mjs` 输出头写入 `.ts` 文件数（`19 个 .ts` → 现 `21 个 .ts`），规则 id 未变也会产生 diff。

**修复**
- `scripts/export-zeri-rule-ids.mjs` 新增 `--check [清单路径]`：不写文件，只比对规则 id 行（忽略 `#` 注释头），不一致列出新增/缺失并以 1 退出；输出头不再写文件数。
- `package.json`：新增 `check:zeri-ids`；`verify` 改为 `typecheck:all && test && scan && check:zeri-ids`。
- 验收：`npm run verify` 真实退出码 **0**（`校验通过：44 个 TS 规则 id ... 一致`）。

## 4. 本地模式付费文案残留：逐处判定与清理

| 位置 | 原文案/代码 | 判定 | 处置 |
|---|---|---|---|
| `src/pages/guide/index.vue` 数据与隐私 | 权益缓存/云端已购权益/微信支付 | 付费残留 | 改为本机存储、无账号/联网校验/额外开通；删除「付费说明」整节 |
| `src/pages/archive/index.vue` 页脚 | 云端购买记录不会恢复 | 付费残留 | 改为删除仅影响本机、无法恢复 |
| `src/pages/wizard/index.vue` 摘要提示 | 完整分析需按份解锁 | 付费残留 | 改为完整内容随程序分发、离线可用 |
| `src/pages/profile/index.vue` `refreshContent` | 依赖 `unlockedIds[0]`，空则提示解锁 | 付费残留+死路径 | 直接 `loadContent('', true)`，删除解锁提示 |
| `src/pages/profile/index.vue` 清空弹窗/提示 | 已购权益不受影响 / 无需解锁 | 付费残留 | 去掉权益/解锁表述；删除废弃 `.unlock-*` 样式 |
| `src/core/content.ts` 未加载宫位文案 | 完整分析需解锁后查看 | 用户可见残留 | 改为「该宫位的完整内容尚未加载。」 |
| `src/core/engines/report.ts` 告警 | 已解锁但完整内容加载失败，请检查网络 | 用户可见残留 | 改为「完整内容加载失败，请重试；当前仍显示预览内容。」；同步更新 `tests/report.test.ts` 名称并新增文案断言 |
| `src/pages/report/index.vue` 注释/CSS 类名 | 付费墙、unlock-card | 内部实现 | 注释改写；类名改 `content-card/title/desc` |
| `src/pages/poster/index.vue` | `unlocked: false` | 无文案但旧参数 | 去掉该参数（海报只用盘面） |
| `src/stores/app.ts`、`src/services/storage.ts` | `entitlements`/`unlockedIds`/`grantEntitlement`/`resetEntitlements` | 本地模式无用途 | 删除状态与动作；`clearLocal` 仍清理遗留键 `jl_entitlements_v1` |
| `src/services/purchase.ts` | 虚拟支付客户端（全仓无引用） | 付费残留代码 | 删除 |
| `src/services/cloud.ts` 注释 | 付费解锁/权益校验 | 内部注释 | 改为「不计费、不做权限校验；cloudfunctions 仅历史遗留」 |
| `README.md` 小程序接入/支付变量/内容包/数据与隐私 | 支付环境变量、商品 990 分、按份解锁、云函数发货 | 文档与实际不符 | 重写为本地模式说明；`cloudfunctions/`、两个支付云函数测试标明为遗留资产；删除「按份解锁」「真实支付联调」 |
| `README.md` 目录注释 | 权益缓存/支付服务 | 文档残留 | 改为本地存储/预设与最近使用 |
| `src/core/content.ts#unlocked`、`src/core/engines/report.ts#ReportOptions.unlocked`、`tests/*` | 内部参数名/测试夹具 | 非用户文案，API 兼容保留 | 保留，不在 UI 出现 |
| `scripts/test-payment-dedup.cjs`、`test-refund-guard.cjs`、`cloudfunctions/*` | 遗留云函数与测试 | 非当前客户端文案，目录保留 | 保留并在 README 声明不部署；未删除云函数 |

清理后 `npm run scan` 通过（143 files）。
