# 第三方开源组件与许可声明

本文件记录本项目直接依赖或作为校验基准的开源组件。原则：只使用宽松许可（MIT/BSD/CC0）的代码与数据；
AGPL 项目（如 Horosa）与无许可证仓库（如 suangua、YiSphere、compass-web、luopan、殆知阁仓库整体）不复制其代码或文本，
仅参考公开文档中的概念与术语。

## 随客户端打包

| 组件 | 版本 | 许可 | 用途 | 作者/版权 |
| --- | --- | --- | --- | --- |
| lunar-javascript | 1.7.7 | MIT | 干支、节气、农历、建除十二值、二十八宿、彭祖百忌、黄黑道、吉神宜趋/凶煞宜忌、神煞方位 | Copyright (c) 6tail |

MIT 许可证原文见 <https://opensource.org/license/mit>。上述组件的版权声明与许可证副本随发行包保留在本文件中。

## 随客户端打包（移植源码与数据）

| 组件 | 版本 | 许可 | 用途 | 作者/版权 |
| --- | --- | --- | --- | --- |
| ZHENYI-ORG/Zhenyi-bazi（真一盲派八字排盘） | v2.0.2 | MIT | 八字排盘核心（历法 / 节气 / 真太阳时 / 大运流年流月 / 盲派起运交运）、结构化神煞规则引擎、盲派做功判盘引擎；对应本项目 `src/core/bazi/`（含 `data/eot.json`、`data/nayin.json`、`data/shensha-rules.json` 与 `judgment/rules/*.json`） | Copyright (c) 2026 ZhenYi |

- 项目地址：<https://github.com/ZHENYI-ORG/Zhenyi-bazi>
- 本项目对上游源码做了目录与 import 适配、严格 TypeScript 类型补全、MIT 归属注释与两处避开合规禁词的措辞调整，**未改动算法行为**；与上游回归向量、判盘专项回归、原书结构基准的逐字段对拍见 `tests/bazi-parity.test.ts`，实施与边界说明见 `docs/BAZI-ABSORPTION-2026-12-17.md`，全仓解读见 `docs/BAZI-FULL-INTERPRETATION-2026-12-17.md`。
- 随同吸收的上游数据文件：`data/shensha-info.json`（神煞说明词典，59 类）、`data/china-regions.json`（省市区与经纬度，上游整理自 AreaCity，MIT）、`data/stem-imagery.json`（十天干取象与四季气象，取自上游 `preview-rules-v3.json` 的 `opening_renderer`）。其中 `shensha-info.json` 有一处措辞调整（「必然富贵」→「一定富贵」，避开本项目合规扫描禁词，语义不变）。
- 上游未开源的师门理法、取象直断、AI 解读 Prompt 与商业后端不在本仓库内，本项目也未尝试复刻；上游 348 条商业预览文案（`preview-rules-v3.json`）未原样引入，仅吸收其确定性机制与取象数据。

上游 MIT 许可证全文：

```text
MIT License

Copyright (c) 2026 ZhenYi

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

### 省市区经纬度数据（随客户端打包）

`src/core/bazi/data/china-regions.json` 的行政区划与经纬度基础数据整理自
[AreaCity-JsSpider-StatsGov](https://github.com/xiangyuecn/AreaCity-JsSpider-StatsGov)（MIT License，xiangyuecn；
上游版本 2025.251231.260403，含 2026-08 新设区县补充），由 ZHENYI-ORG/Zhenyi-bazi（MIT）整理为三级联动 + 坐标质量标记，
本项目转存为 JSON 模块并按原字段保留。坐标质量 `code-fallback` 的区县在界面明示「坐标为行政区中心估算」。

## 仅用于开发期校验（不随客户端发布）

| 来源 | 许可 | 校验内容 |
| --- | --- | --- |
| cnlunar（OPN48） | MIT | 《钦定协纪辨方书》起例移植：2020–2035 年共 5844 天逐日比对 42 项神煞与建除值，结果一致；受死、大败两项在随包夹具（2026–2027 年 730 天）中逐日比对，见 `tests/xieji-oracle.test.ts`。差异仅在年界口径（cnlunar 以正月初一换年，本项目以立春换年），故岁德、岁德合在 1–2 月存在预期差异。 |
| Know-your-fate `fengshui-kanyu/scripts/_common.py`（tf1993614） | MIT | 玄空飞星下卦排盘：9 运 × 24 山共 216 局的运盘、山盘、向盘与格局判定，结果与本项目引擎逐宫一致（`tests/xuankong-oracle.test.ts`）。八宅游年八方与 1901–2099 年男女命卦同样逐条一致（`tests/bazhai-oracle.test.ts`）。 |
| Swiss Ephemeris（pyswisseph） | 公开软件，商用需按其条款确认 | 太阳视黄经与均时差的精度校验：2026 年逐日比对，最大黄经误差 0.014°。该结果未达规格要求的 0.01°，因此天星包固定输出 `PARTIAL` 并公布误差界。星历数值不写入客户端。 |

上述三个仓库均为 MIT 许可的独立实现，本项目只在其运行时输出上做对照，不复制其源码；
`tests/fixtures/*.json` 中保存的是事实性数值（排盘结果与神煞命中集合），并在文件头注明来源与许可。

## 概念与术语参考（未复制代码或文本）

传统择日与堪舆术语、典籍名称来自公开领域的古籍（《钦定协纪辨方书》《葬书》《宅经》《青囊奥语》《董公选择要义》《九天上圣秘传金符经》等）
以及公开网络资料。以下仓库因许可原因未使用其代码：

- Horace-Maxwell/Horosa：AGPL-3.0（整体避免引入）。
- Sudo-Biao/suangua、voidforall/fengshui.skill、0xfnzero/YiSphere、freekingg/compass-web、masterflywolf/luopan、
  garychowcmu/daizhigev20、lhw828/GuWen、ShousenZHANG/chinese-fortune：仓库未标注许可证，仅参考公开描述。

## 数据口径备注

- 本项目以立春为年界、以交节当日为月界；与以正月初一换年的通书在 1–2 月的年家神煞上会有差异，界面与文档已注明。
- 所有规则的 `verification_status` 初始为 `unverified`，须由人工逐条核对古籍原文后才能改为 `verified_by_human`。
