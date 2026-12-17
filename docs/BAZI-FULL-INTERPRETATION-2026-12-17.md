# Zhenyi-bazi 全仓解读与全面吸收记录（第二轮）

> 对象：`ZHENYI-ORG/Zhenyi-bazi`（真一盲派八字排盘，v2.0.2，**MIT License**，Copyright (c) 2026 ZhenYi）
> 仓库地址：<https://github.com/ZHENYI-ORG/Zhenyi-bazi>
> 本地完整克隆：`.refs/Zhenyi-bazi`（`git clone --depth 1`，HEAD `383a726437a81db2b87eed517ef5e6ccd30b7bd4`，2026-09-24，119 个文件 / 17 MB）
> 本轮原则：**把整个开源仓库完整下载下来逐文件解读**，凡是对「确定性排盘 + 可解释呈现 + 工程纪律」有价值的部分全部吸收；商业转化文案、品牌视觉与未开源部分明确说明取舍。

---

## 0. 一页结论

| 维度 | 上游内容 | 本轮处理 |
|---|---|---|
| 核心引擎（TS） | `src/core/*.ts`、`src/api.ts`、`src/server.ts` | 第一轮已整体移植到 `src/core/bazi/`，与上游回归向量逐字段一致（50 例对拍） |
| 判盘规则元数据 | `judgment/rules/*.json`（governance / source-registry / rule-dsl schema） | 第一轮已原样保留到 `src/core/bazi/judgment/rules/` |
| 数据文件 | `eot.json`、`nayin.json`、`shensha-rules.json` | 第一轮已吸收 |
| **神煞说明词典** | `public/assets/shensha-info.js`（59 类神煞 5 字段说明） | **本轮吸收**：`src/core/bazi/data/shensha-info.json` + `shenshaInfo.ts`；桌面 / 移动端点击神煞弹出说明 |
| **全国省市区经纬度** | `public/assets/china-regions.js`（34 省 / 393 市 / 3213 区县 + 坐标质量） | **本轮吸收**：`data/china-regions.json` + `regions.ts`；桌面 / 移动端三级选择自动回填经度与时区，并明示坐标质量 |
| **关系留意 / 四柱节点探索** | `result.html` 的 `relationHintText` 与 `renderJudgeNodeInspector` | **本轮吸收**：`inspect.ts`（`relationHints` / `pillarNodeRoles` / `buildNodeInspector`）+ 两端界面「盘面探索」 |
| **命局点睛（确定性预览机制）** | `preview-engine.js` + `preview-rules-v3.json`（348 条规则、取象数据、开篇渲染） | **吸收机制与取象数据**：`preview.ts` + `stem-imagery.json`，中性措辞的「命局点睛」卡片；**不搬运**商业渐隐 teaser / 登录 CTA / 营销标题 |
| **输入页交互** | `index.html`：三历切换、滚轮、三级地区+搜索+海外手动、真太阳时实时预览、即时排盘、保存命盘与分组 | **本轮吸收**：即时排盘、最近命盘（localStorage 去重/上限/删除）、省市区选择、坐标质量提示；其余（滚轮、分组、字体缩放）说明取舍 |
| **结果页交互** | `result.html`：4+1 页签、七柱联排、岁运工作台、State Replay、神煞弹层、节点探索、证据链折叠、←→ 键 | 第一轮已吸收主体；本轮补齐神煞弹层、关系留意、节点探索、乾造/坤造 |
| **判盘理论文档** | 白皮书 v1.0（1801 行）、ALGORITHM_DECISIONS（31 节）、SOURCE-BENCHMARK、RESEARCH-MATRIX、UI-REDESIGN、CHANGELOG | 逐节解读并摘要于本文 §2；核心规则已由引擎与对拍测试落实 |
| **AI 解读 / 商业后端** | 上游未开源（Prompt、报告链路、后端保留） | 不吸收；本项目不引入 AI 解读主流程 |
| **品牌视觉 / 图标** | logo、生肖 PNG（Noto Emoji）、插画、字体按钮图标 | 不复制（品牌与第三方视觉资产，避免混淆与包体膨胀） |

验证：全量 **78 个测试文件 / 871 例全部通过**（新增 `tests/bazi-absorb2.test.ts` 13 例），`npm run verify` 全绿；桌面 / H5 / 小程序构建成功；桌面 1180×720 与 H5 390×844 新截图无横向溢出。

---

## 1. 仓库全貌（119 个文件逐组解读）

```text
Zhenyi-bazi/
├─ src/                         TypeScript 源码（零运行时依赖）
│  ├─ api.ts                    排盘入口 computePaipan：入参校验（性别/日期/时间/农历/闰月/经度/时区）
│  │                             → 真太阳时 → 四柱 → 神煞挂载 → 盲派判盘；支持「四柱直排」分支
│  ├─ server.ts                 原生 node:http 服务：POST /api/paipan、/api/liuyue、/api/judgment、/api.php
│  │                             （/api/judgment 支持 now/at 指定岁运重演时点，非法时间 422）
│  ├─ core/
│  │  ├─ LocalPaipan.ts         历法与四柱核心：VSOP 截断太阳黄经 + 章动 + ΔT 求 24 节气；
│  │  │                          朔望月/农历/闰月转换；立春分年、节令分月、0 点换日、夜子时独立纳干；
│  │  │                          十神/藏干/纳音/旬空/十二长生/胎元/命宫/身宫/胎息/小运；
│  │  │                          盲派虚岁起运、纳音交运事件、大运干支分运、四柱大限、五行评分
│  │  ├─ TrueSolarTimeCalculator.ts  经度差 + eot.json 均时差；IANA 时区按日期解析 UTC 偏移
│  │  │                          （1986–1991 中国夏令时自动生效）；DST 跳时报错、回拨标歧义
│  │  ├─ LocalChartAdapter.ts    命盘装配：直接四柱校验（五虎遁/五鼠遁/合法夜子时/出生年一致）；
│  │  │                          大运含 stem_phase/branch_phase 与交运窗口；流年带立春起止事件；
│  │  │                          buildFlowMonths 生成 12 节令流月；computeShenSha 挂载原局/大运/流年神煞
│  │  ├─ WuXingScorer.ts        同党（日主五行+生我五行）vs 异党启发式强弱
│  │  ├─ ShenShaMatcher.ts      规则匹配器：main/tags/sex 限定来源柱、目标柱与性别；
│  │  │                          7 种匹配形态（干→支、支→支/干、干支精确、干支→支、多干组合、五行→支）
│  │  ├─ judgment/
│  │  │  ├─ BlindJudgmentEngine.ts  盲派做功判盘 v1.9.0（1479 行）：14 层流水线（见 §2.1）
│  │  │  ├─ types.ts             FactNode/RelationFact/RelationSemantic/GongPath/BlindJudgmentResult…
│  │  │  └─ rules/               governance.json（4 状态 + 双轴分级 + 19 条硬规则）、
│  │  │                          source-registry.json（匿名来源等级）、rule-dsl.schema.json（规则 DSL）
│  │  └─ data/                   eot.json（366 日）、nayin.json（60 甲子+五行索引+权重）、
│  │                             shensha-rules.json（78 规则 / 59 类）
├─ dist/                        编译产物（与 src 同构；本项目直接移植 src）
├─ public/                      前端（纯静态单页，无框架）
│  ├─ index.html                排盘输入页（70 KB，见 §1.1）
│  ├─ result.html               排盘结果页（273 KB，见 §1.2）
│  └─ assets/
│     ├─ shensha-info.js        59 类神煞说明词典（summary/traditional/method/rule/detail）
│     ├─ china-regions.js       省市区三级 + 经纬度 + 质量标记（exact / code-fallback / current）
│     ├─ preview-engine.js      确定性预览引擎（featureBag + detector + 加权选一条 + 开篇渲染）
│     ├─ preview-rules-v3.json  348 条预览规则（12 族）+ 开篇模板 + 十天干取象 + 20 条四季气象
│     ├─ zhenyi-config.js       站点 / 登录地址配置
│     ├─ zodiac/*.png           十二生肖图标（Noto Emoji 来源）
│     └─ 其它                    字体缩放脚本、iOS 安装提示、Tabler 图标、logo 与插画
├─ docs/                        口径与设计文档（白皮书、ALGORITHM_DECISIONS、SHENSHA、API、
│                               ARCHITECTURE、TESTING、DATA_SOURCES、SOURCE-BENCHMARK、
│                               RESEARCH-MATRIX、IMPLEMENTATION v1.1/v1.2、UI-REDESIGN、CHANGELOG）
├─ tests/                       回归向量 7 组 + 判盘回归 23 条 + 原书结构基准 8 例 + 压力 120 盘
└─ .github/ CI（npm run check）、Issue / PR 模板、CONTRIBUTING、CHANGELOG、LICENSE（MIT）
```

### 1.1 `public/index.html` 输入页交互拆解

- **三历切换**：公历 / 农历 / 四柱（`pillars` 直排带 4 个六十甲子选择 + 出生年份 / 起运虚岁与月）。
- **时间选择**：5 列滚轮（年 / 月 / 日 / 时 / 分），农历模式含闰月开关与大小月天数联动。
- **出生地**：省 → 市 → 区县三级列表 + 全量搜索（省市区扁平化，最多 100 条结果）+ 面包屑；
  虚拟市级名（市辖区 / 县 / 自治区 / 省直辖县级行政区划）折叠显示；海外走「手动经纬度 + IANA 时区」面板。
- **坐标质量**：`q=code-fallback` 时在经纬度行尾提示「坐标为行政区中心估算」，不把回退中心点包装成精确坐标。
- **真太阳时实时预览**：改时间 / 地点即请求 `/api/paipan` 显示校正结果；关闭开关则按输入时间排盘。
- **即时排盘**：右侧常驻当前时间、农历、当前时刻四柱（`quickNow`）。
- **保存命盘**：localStorage 最多 80 条，按输入签名去重；支持分组（全部 / 家人 / 朋友 / 客户）、载入、删除。
- **字体缩放**：4 档（0.94 / 1 / 1.08 / 1.16），对全部文本节点按比例放大。
- **移动底部导航**：首页 / 排盘 / 解析。

### 1.2 `public/result.html` 结果页交互拆解

- **一级页签**：基本信息 / 基本命盘 / 专业岁运 / 判盘 / AI 解读（锁定，商业入口）。
- **基本信息**：命主卡（生肖图标、农历/公历、口径行）→ 六项信息（性别生肖 / 出生时间 / 真太阳时 /
  出生地点 / 节气）→ 四柱概览（大字 + 十神）→ 五行能量条（按最大值归一）→ 命盘辅助信息
  （胎元 / 命宫 / 身宫 / 胎息 / 起运 / 交运 / 大限 / 流月 / 五行 / 强弱）。
- **基本命盘**：乾造/坤造摘要 → 四柱表（主星 / 天干 / 地支 / 藏干 / 副星 / 星运 / 自坐 / 空亡 / 纳音 / 神煞；
  神煞默认显示前 4 个，其余「+N 展开」；点击神煞打开说明弹层：一句话取象 / 传统提示 / 查法 / 怎么看）→
  **天干留意 / 地支留意**（从判盘 `relations` 提取合冲害破刑三合三会去重摘要）→ 口径注脚。
- **专业岁运**：
  - 顶部当前岁运徽标（流月干支 + 流年）与 `‹ 上一流年 / 下一流年 ›`、大运 / 流年 / 流月选择器、回到当前；
  - 三张阶段卡：**01 大运阶段**（整柱、当前运干/运支主事、前后五年分运条、起止虚岁与起始年）、
    **02 流年应期**（干支、年份虚岁、交运年标记、立春起止）、**03 流月定位**（节令起、十神、节令区间、含交运节点提示）；
  - **七柱联排**：流月 | 流年 | 大运 | 年柱 | 月柱 | 日柱 | 时柱（主星 / 天干 / 地支 / 藏干 / 副星 / 纳音 / 神煞）；
  - 大运 / 流年 / 流月横条（当前大运与当前流年有「今」标记，交运年有「交」标记，流月显示节令名与日期）；
  - **第一主功 · 岁运状态重演**（原局 → 大运 → 流年 → 流月；阶段门 / 身份 / 根气 / 墓库 / 反客为主 / 组合 / 触发依据折叠）；
  - 起运 / 首交运 / 流年链提示与口径说明；**键盘 ← → 切换流年**；移动端首屏提示左右滑动（划一次后记住）。
- **判盘**：
  - 首屏三问：**此盘在做什么**（第一主线 + 状态）/ **最终归谁**（成果归属）/ **当前岁运**（岁运时机）；
  - 四柱节点图：按第一主线主体（金色）/ 目标（灰色）/ 兼有高亮，点击任一干支展开节点探索
    （位置 / 十神 / 宾主 / 根气 / 来源 / 当前意向 / 参与关系 + 前 5 条关系）；移动端为底部弹层；
  - 做功流向卡（主体 → 作用 → 对象）、四个关键结果（方向 / 归属 / 正反 / 岁运）、次要主线、未来五年触发条；
  - 证据链默认折叠（规则 ID + 明细），可一键返回基本命盘。
- **AI 解读预览**（商业）：用 `preview-engine.js` 按日干+月令季节与结构特征从 348 条规则中确定性选一条，
  显示 `opening` + `visible_body` + 渐隐 `fade_teaser` + 登录 CTA。
- **保存图片**：Canvas 绘制高清长图（普通 / 专业两版）；**保存资料**：localStorage 保存当前命盘。

---

## 2. 判盘理论与规则治理解读（docs/ 摘要）

### 2.1 白皮书 v1.0：14 层确定性判盘架构

`Fact Engine → Relation Semantic → Contextual Guest–Host → Ten-God Intent → Qi-Shi → Dynamic Ti-Yong →
Gong Path → Gong Validator → Ownership → Zheng/Fan Arbiter → Mainline Arbiter → Xiang Engine →
Timing Engine → Evidence & Audit`。

核心命题（与代码逐条对应）：

1. **入手顺序不是旺衰优先**：先日干（先看合、再看生），日干无功看日支，再看禄 / 比劫，必要时转象法。
2. **宾主是分层的**：日主 vs 他干支、日柱 vs 他柱、日时 vs 年月、原局 vs 岁运、原局+大运 vs 流年——不是永久标签。
3. **体用是路径角色**：日主/印/禄/比劫偏体，财官偏用，食伤动态。
4. **十神意向层**：同一十神因所生/所制/所合对象改变意向（取财/取官/输出/生财/制官杀/官杀化印/印制食伤/财制印）。
5. **气势/党势独立建模**：单一强势 + 相生党势（如 火→土），不能只数元素个数。
6. **「有关系」≠「有功」**：做功路径必须过门禁（真实关系 + 体用对象 + 主体有能力 + 对象可达 + 路径连续 + 结果存在）。
7. **冲/合语义化**：冲动/冲开/冲去/冲破；合留/合绊/合动/合去，由语义层在规则门禁后判定。
8. **墓库独立子系统**：固定五行（辰水/戌火/丑金/未木）；对应≠入墓；冲墓≠自动开库；按时间层重算当前快照。
9. **做功五类 + 复合**：制用/合用/化用/生泄用/墓用 + 复合结构。
10. **功量不做伪精确分数**：只给 L0–L5 序位，不映射财富金额或官阶。
11. **成果归属**：四态枚举（主要归主/共享/更多落外部/待校验）+ 理由链 + 置信度。
12. **正局/反局独立裁决**：与「反向做功」区分。
13. **象法兜底**：无明显做功时允许降级为 `xiang_fallback`，不硬造格局。
14. **应期三层**：原局定题、大运定阶段、流年触发；流月只定位。

资料冲突（不写死）：三合成局 vs 化；旺衰权限；特殊暗合/暗冲/相绝；功量对应金额官阶；神煞权限。
规则治理：双轴分级（资料状态 `verified / school_specific / case_only / disputed` × 证据等级 `S/A/B/C`）；
生产准入只放 `verified|school_specific` 的 S/A 级；每条规则必须带 `source_refs`；`engineering_only` 不得伪装传统原法。
**19 条硬规则**（`governance.json`）覆盖：关系事实先于语义、有作用≠做功、未判归属不得写得财得官、
单个神煞不得改变第一主线、暗合暗冲未入白名单不得计算、墓库对应≠入墓、冲墓≠自动开库、
规则命中数量不得决定主线、岁运先解析身份、重大应期必须过阶段门、辰戌丑未无直接原身、
半禄只作降级候选、冲墓待仲裁、身份解析先于主线、盲派子卯归破不归刑、未来年份不按数量评强弱、
冲合先过语义、墓库按岁运重算快照。

### 2.2 ALGORITHM_DECISIONS v1.9（31 节要点）

0 点换日 / 早晚子时 → 立春分年 / 节令分月 / 交节比较时刻 → 真太阳时默认开、可关（不宣称盲派原法强制）→
盲派虚岁起运（日差÷3，余一舍余二进，1–10 虚岁）→ 大运干支五年分运 → 纳音交运（木大寒寅、火清明前 3 午、
土芒种后 9 辰、金处暑申、水冬至前 3 亥；包含式虚数计日：-3→-2、+9→+8；双时辰窗口）→ 不纳入底层主盘
（银盘子/流年赶月/一掌经等）→ 交运进入真实时间轴、交运年双阶段 → 非当运部分可被合冲刑穿破或固定禄/原身重新引动 →
四柱大限背景 → 小运产品权重低 → 海外 IANA 时区与 DST → 流年立春 / 流月十二节令 → 坐标精度与估算提示 →
岁运身份先于主线 → 阶段门与反客为主 → 非当运身份引动 → 墓库状态机 → 盲派刑破专属 profile →
身份解析与主线解耦 → 冲合语义解析 → 墓库当前快照 → 未来年份不评强度 → 根气分层（v1.9，废弃 root_score）→
岁运只重演原局第一主功 → 阶段门不再由普通生克打开 → 组合只确认 formation 不自动 transformation。

### 2.3 版本演进（CHANGELOG）

- **v1.x 排盘底座**：从旧 PHP 引擎迁到 TS；真太阳时可选、0 点换日、盲派起运、干支分运、纳音交运；
  v1.5 交运进入真实时间轴；v1.6 全球时区/DST + 立春流年 + 节令流月；v1.7 交运包含式计数 + 身份解析 + 阶段门 +
  反客为主 + 墓库状态机；v1.8 盲派刑破 profile + 关系语义 + 墓库快照 + 未来年份去强度；v1.9 根气分层 +
  State Replay + 阶段门收紧 + 组合只确认形成。
- **v1.1–v1.3 判盘**：新增 `BlindJudgmentEngine`、`/api/judgment`、判盘页；v1.2 原书基准 8 例（冲制进候选、
  党势支持相生两元素、gongDirection 正/反向、普通邻支克降级）；v1.3 判盘页改为「先结论 → 关键结果 → 路径 → 依据」。
- **v2.0 专业岁运工作台**：七柱联排、大运干支五年分运展示、十二节令流月按需生成 `/api/liuyue`、
  历史/未来流月以节令起点 +2 分钟重跑 State Replay、流月内含交运节点提示、长图导出同步七柱。

### 2.4 测试体系（TESTING / SOURCE-BENCHMARK）

三层验证：程序回归（事实计算）→ 原书一致性（第一主线是否符合选定理论资料的明确分析）→ 真实命例金标准（尚未做）。
上游固定结果：Regression 10 + Extended 23 + Audit 29 + Direct pillars 36 + Judgment regression 23 +
Source consistency 8 + Stress 120。明确声明：这些数字**不是现实预测准确率**，术数理论不构成现代科学验证。

---

## 3. 本轮（第二轮）新增吸收清单

| 能力 | 上游来源 | 本项目落地 | 测试 |
|---|---|---|---|
| 神煞说明词典（59 类 × 5 字段） | `public/assets/shensha-info.js` | `src/core/bazi/data/shensha-info.json`、`shenshaInfo.ts`；桌面弹层 + 移动底部弹层 | `bazi-absorb2.test.ts` 覆盖 59 类、兜底、措辞 |
| 省市区三级 + 经纬度 + 质量 | `public/assets/china-regions.js`（AreaCity MIT） | `data/china-regions.json`、`regions.ts`；桌面三级下拉 + 坐标行、移动三列 picker | 解析宣州区、虚拟市级名、坐标文字 |
| 关系留意 | `result.html relationHintText` | `inspect.ts relationHints`；基本命盘四柱表下两行 | 样例盘与甲己合例 |
| 四柱节点探索 | `result.html renderJudgeNodeInspector` | `inspect.ts pillarNodeRoles / buildNodeInspector`；判盘页「盘面探索」卡（主体/目标/兼有高亮 + 六项信息 + 关系） | 节点信息、地支实体不编造根气 |
| 命局点睛（确定性预览） | `preview-engine.js` + `preview-rules-v3.json` 的取象数据 | `preview.ts buildBaziPreview` + `data/stem-imagery.json`；基本命盘卡 + 导出报告节 | 确定性、取象、主线回接、直排可用 |
| 即时排盘 | `index.html quickNow` | 桌面「即时排盘」按钮、移动同款 | 冒烟测试断言按钮存在 |
| 最近命盘 | `index.html savedProfiles` | `desktop/src/bazi/saved.ts`（localStorage，20 条、签名去重、删除、容错）+ 桌面左栏「最近命盘」 | 保存/去重/上限/删除/坏数据 |
| 乾造 / 坤造 | `result.html renderBasicSummary` | 桌面顶栏与摘要 chip | 冒烟测试 |
| 包体治理 | — | 桌面 Vite 将 `china-regions.json` 拆为独立 `regions-data` chunk（204 KB），核心引擎块保持 304 KB | `desktop:build` 无 500 KB 警告 |

**措辞合规处理**：`shensha-info.json` 中天乙贵人 detail 的一处措辞改为「并不等于一定富贵」（语义不变）；
`preview.ts` 为全新中性文案；`inspect.ts` 关系摘要沿用上游标签。`npm run scan` 通过（仅剩「吉凶 / 化解 / 风水」等谨慎词提示，语境均为传统概念说明或边界声明）。

---

## 4. 明确不原样搬入的部分（及理由）

1. **预览规则库 348 条商业文案**（`preview-rules-v3.json` 的 `visible_body` / `fade_teaser` / 登录 CTA /
   「人生作弊指南」标题 / A/B 测试）：属于付费墙转化设计，且含大量「唯一 / 必然 / 保证」等本项目合规扫描禁词。
   本项目是本地无付费墙工具，只吸收其**确定性机制**（日干+季节取象、优先级选一条、开篇渲染）与取象数据，
   不复制营销渐隐与诱导文案。原文件仍保留在 `.refs/Zhenyi-bazi/public/assets/preview-rules-v3.json` 供查阅。
2. **AI 解读页 / 深度报告**：上游锁定且 Prompt、报告链路、商业后端未开源；本项目产品边界也明确不把 AI 解读放入主流程。
3. **品牌与第三方视觉资产**：logo、生肖 PNG（Noto Emoji）、AI 图标、插画、字体按钮图标——不复制，避免品牌混淆与包体膨胀。
4. **Canvas 高清长图导出 / 字体缩放面板**：本项目已有桌面端自包含 HTML 报告（可打印为 PDF）与统一主题字号，不重复实现。
5. **滚轮时间选择 / 分组（家人朋友客户）/ 80 条保存**：移动端沿用原生 date/time picker 与更轻的最近命盘（20 条）；
   分组与滚轮属于交互偏好，不纳入本轮。

---

## 5. 验证与体积

- `npm run verify` 全绿：`typecheck:all`、`npm test`（**78 文件 / 871 例**）、`scan`、`check:zeri-ids`。
- 新增测试：`tests/bazi-absorb2.test.ts` 13 例；`tests/desktop-smoke.test.ts` 增补神煞弹层、盘面探索、即时排盘、最近命盘断言。
- 构建：`desktop:build`（core-engine 304 KB / regions-data 204 KB / vendor 350 KB / index 190 KB，无超限警告）、
  `build:h5`（1.7 MB）、`build:mp-weixin`（1.7 MB，主包仍在 2 MB 限制内；`core/bazi/regions.js` 224 KB）。
- 目视：`.screenshots/2026-12-17/` 新增 `desktop-bazi-chart2`、`desktop-bazi-shensha`、`desktop-bazi-explore`、
  `h5-bazi-preview`、`h5-bazi-shensha`、`h5-bazi-explore`，桌面 1180×720 与 H5 375 宽均无横向溢出。

## 6. 后续可做（不属于本轮）

- 小程序主包已 1.7 MB，若继续引入大体积数据（如完整预览规则、更多视觉资源）需启用分包。
- `china-regions.json` 为上游整理版本（AreaCity 2025.251231.260403），后续可随 AreaCity 更新同步。
- 如需「命局速览」更丰富，可把上游 348 条规则做脱敏 / 中性化改造后按需引入，但需先过合规扫描与内容审读。
- 上游 `docs/DATA_SOURCES.md` 提到的新设区县（和康县、和安县、岑岭县、草湖市）已随 `china-regions.json` 一并吸收。
