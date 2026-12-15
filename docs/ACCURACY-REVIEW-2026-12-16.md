# 年盘改立春口径（2026-12-16 签核）

## 1. 口径变更

年盘（年干支、入中星、太岁、岁破、三煞方位）不再读取公历年号，改为**按日期的立春归属年取**，
与年柱（`yearGanZhiForDate`）、玄空元运（`periodForDate`）、流月（`monthlyForDate`）同源：

- 新增 `src/core/engines/feixing.ts`：
  - `annualInfoForDate(date)`：`year = liChunYearOfDate(date)`，`yearGanZhi = yearGanZhiForDate(date)`，入中/太岁/岁破/三煞由该归属年推得；
  - `annualInfoForEvent(eventYear, eventDate?)`：仅当 `eventDate` 落在 `eventYear` 年内时按日期取，否则退回按用事年号（与 `periodForEvent` 同一边界）；
  - `annualSourceNote(eventYear, eventDate?)`：生成来源说明，例「流年紫白年盘：按 2024-01-15 的立春归属年（2023 年）取，为癸卯年。」；无日期/跨年日期时写明「按年号取……未做立春归属」。
  - `annualInfo(year)` 保留为「按立春归属年年号取」的纯函数（入参是归属年，不是公历年份）。
- 全部产品调用面改走日期口径：
  - 桌面推运/排盘：`buildPaipanChart` / `buildPaipanReport`（`annualInfoForEvent(input.year, input.asOfDate)`）。
  - 小程序报告锚点：`buildReport`（`annualInfoForEvent(archive.eventYear, anchor)`，锚点即 `asOfDate`）。
  - 窗口报告排盘节：由 `buildPaipanReport` 输出年盘与说明；`meta.paipanChart` 同步用日期口径；排盘节展示年盘来源说明。
  - 单日/窗口导出：单日 `ReportMeta.annualNote` 渲染「年盘口径」行（`desktop/src/App.vue` 传入）；窗口导出排盘节展示 `annualSourceNote`。
  - 报告页/说明页文案：小程序报告页顶部年份行与口径卡新增年盘来源；说明页「排盘与兼向的口径」增加年盘立春规则说明；桌面排盘说明区自动带出来源句。

## 2. 边界证据（tests/annual-lichun.test.ts + 实测）

| 日期 | 立春归属年 | 年干支 | 入中 | 太岁 | 岁破 | 三煞 | 元运 |
|---|---|---|---|---|---|---|---|
| 2024-02-03 | 2023 | 癸卯 | 4 | 卯 | 酉 | 西（申酉戌） | 8 |
| 2024-02-04（立春） | 2024 | 甲辰 | 3 | 辰 | 戌 | 南（巳午未） | 9 |
| 2027-01-15 | 2026 | 丙午 | 1 | 午 | 子 | 北（亥子丑） | 9 |
| 2030-01-01 | 2029 | 己酉 | 7 | 酉 | 卯 | 东（寅卯辰） | 9 |

另加 2020–2040 逐日不变式（7671 天）：`annualInfoForDate(date).year === liChunYearOfDate(date)`、`yearGanZhi === yearGanZhiForDate(date)`、`centerStar === annualInfo(y).centerStar`、`periodForDate(date) === periodFromYear(y)`。

## 3. 结论变化清单（仅年盘及其下游呈现/提示）

- **变化区间**：每年公历 1 月 1 日至立春前一日（约 2 月 3 日或 2 月 4 日，随立春时刻所在日期）。立春当日及以后结论不变。
  - 2024-01-01～2024-02-03：年盘由甲辰/入中3/太岁辰/岁破戌/三煞南 → 癸卯/入中4/太岁卯/岁破酉/三煞西。
  - 2027-01-01～2027-02-03：年盘由丁未/入中9/太岁未/岁破丑/三煞西 → 丙午/入中1/太岁午/岁破子/三煞北。
  - 2030-01-01～2030-02-03：年盘由庚戌/入中6/太岁戌/岁破辰/三煞北 → 己酉/入中7/太岁酉/岁破卯/三煞东。
- **具体受影响输出**：
  - 排盘「流年紫白」卡片：年星入中、太岁、岁破、三煞、五黄落宫；窗口报告盘面表流年列与排盘节。
  - 报告 `annualWarnings`（五黄到坐山/到向首、岁破、太岁、三煞）按新年盘触发或消失；小程序报告页顶部的年干显示、年盘行。
  - 桌面推运选 1 月：年盘与元运/流月同归上一年（如 2024 年 1 月为 2023 癸卯/八运/乙丑月），不再自相矛盾。
  - 单日/窗口导出：年盘口径行/排盘节年盘来源与年盘数值同步改变。
- **不变化**：五派择日判定（`evaluateDay`/`buildZeRi`）、择日规则包版本、档案 `inputHash`、档案 `lastEvaluation` 归因。规则包指纹测试（zen/rule-pack-version）快照覆盖 `evaluateDay`，不包含排盘年盘，且本次未改任何择日规则，因此 **RULE_PACK_VERSION 保持 2.0.0 不升版**。
- **顺带修复**：桌面/导出中「兼向类型 ZHENG」裸枚举改为中文（正针不兼/同卦宫同阴阳（不替）/阴阳互兼（用替卦）/出卦（必用替卦）），并同步 golden 夹具。

## 4. 既有 pin 改动（逐条）

1. `tests/paipan-tuiyun.test.ts`「推运盘面的元运随所选年月按立春归属切换」：`jan.annual.year` 期望 `2024 → 2023`（并补 癸卯/入中4/三煞西、feb 仍 2024 甲辰/入中3）。
2. `tests/paipan-layers.test.ts`「带用事日期……」：`result.annual.year` 期望 `2024 → 2023`（2024-02-03 立春前），补 癸卯/入中4/三煞西/乙丑月，测试名同步为「元运与年盘按立春归属年，流年/流月同源」。
3. `tests/fixtures/paipan-view-before.json`：note 文案新增年盘来源句；玄空兼向类型文案改为中文。
4. `tests/fixtures/paipan-data-before.json`：`report.notes` 新增年盘来源句；`XK_JIAN_XIANG` reason 改为中文。
5. `tests/desktop-tuiyun.test.ts`「跨运年」：补 2024 年 1 月断言（流年紫白 2023 癸卯、不含 2024 甲辰、8 运、说明区年盘来源句）。
6. `tests/export-koujing.test.ts`：单日导出补 `annualNote` 参数与「年盘口径」断言（未改原有口径行断言）。
7. 新增 `tests/annual-lichun.test.ts`（9 例）覆盖边界、2020–2040 逐日不变式、桌面/窗口/小程序/单日/基础状态五面同源。

## 5. 真机目视

Electron 隔离 userData、1180×720：排盘 → 开推运 → 2024 年 1 月：
- 横幅：`推运中：……按 2024 年 1 月 重算。档案用事年份仍是 2026 年……`
- 流年紫白：`年星入中 四绿入中`、`2023 年（癸卯）`、太岁卯、岁破酉、三煞西（申酉戌）；页面不出现 `2024 年（甲辰）`。
- 玄空飞星：`8 运`；说明区：`流年紫白年盘：按 2024-01-15 的立春归属年（2023 年）取，为癸卯年。`
- 无横向溢出；截图 `.screenshots/2026-12-16/desktop-tuiyun-2024-01-1180x720.png`。
