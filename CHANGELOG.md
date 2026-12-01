# CHANGELOG

遵循 [Keep a Changelog](https://keepachangelog.com/)；版本号遵循语义化版本。

## [Unreleased]

### 诊断：择日引擎全年「零判定」的根因链 + routing/适用面互核门禁（2026-12-02）

实测（修祠/动土/安葬，2027 全年，含 `--allow-unverified`）：365 天全 `NEEDS_REVIEW`、共识比恒 `0/0`、
`publishable=false`。事实层健康（`facts.donggong.jianchu=收`、`wuhuang.hit_mountain=true` 均正确产出），
规则加载与命中也健康，断点在**74/86 条规则 status=待考证** → ADR-0014 规定命中只进 `demo_hits`，
`SchoolResult` 全空。这是纪律下的正确行为，但意味着引擎当前对用户「只能排除、不能推荐」。

同时发现 `school_policy.routing` 与规则 `applies_to.task_kinds` 两份手维护数据**互不校验**：
22 个事项路由了评分派却 0 条可评（沉默派 34 条）、8 条规则因漏路由永远跑不到（TX×4 对入宅、XK×4 对安葬）。

- `lint_static.check_routing_consistency` / `routing_findings` / `load_routing_baseline` / `split_by_baseline`：
  纯数据比对（不执行引擎）。参考层（doushou，默认不入路由）与 reject 层豁免；`evaluable=false` 不计入覆盖。
  已知矛盾登记 `core-rule/config/routing_baseline.yaml`（42 条，`blocked_by: Q-033`）：基线内 → 非阻断提示
  （不得静默，每条标 Q-033），基线外 → 阻断；修复一条删一条，基线僵尸同样红。
- **不直接修数据**：扩 task_kinds = 扩大命中面（AGENTS 第 8 条），走 Q-033 人类裁定。
- `make determinism` 双指纹与优化前逐位相同（`decision=2117634d5dbe9b4c output=730dd34c5e6bb6d0`）；
  test-fast 1524→1533（+9）；C19 lint 通过。诊断全文见工作区 `择日程序_深度诊断与优化路线_2026-12-02.md`。

### 对拍地基：ts-parity 规则 id 映射进代码（2026-12-02）

`docs/ts-parity.md` §5 自认「D3_* 与 PUB-* 完整映射尚未逐条建立、Python 侧无 ts-parity CI job」。
本轮把映射变成机器可读并接进 lint：

- `core-rule/config/ts_parity.yaml`：44 条 TS 规则（22 D3 + 22 五派）逐条登记 `ts ↔ py ↔ parity`，
  parity 五档（eligible/blocked/semantic_gap/python_missing/ts_missing）。**现状诚实登记：eligible 0 条**
  （无已考证规则），blocked 28 条，semantic_gap 3 条（金神七煞层级不同 / SH 冲山冲命合一条 / TX 五星 vs 加符），
  **python_missing 13 条**（TS 先行、Python 无对应：日破/时破/日家三煞/时家三煞/受死/四废/往亡/十恶大败/协纪诸事皆忌等）。
  另更正 ts-parity §2.1 一处：`D3_DAY_ON_YEAR_SAN_SHA` 原写对应 DG-SANXING-001，语义不同，改为 python_missing。
- `core-rule/config/ts_rule_ids.txt`：由 fengshui-mp `scripts/export-zeri-rule-ids.mjs`（mp `d2a43a5`）导出的 TS 规则 id 清单。
- `lint_static.check_ts_parity` 三条不变式：映射引用的 py id 必须存在；每条断言级 Python 规则必须登记
  （pairs 或 python_only，DEF-/ASSERT- 豁免）；给定 TS 清单时双向交叉——TS 新增规则未登记 → 阻断。
- 斗首 TS 侧为单包无逐条 ruleId，6 条 DS-* 列 python_only，不做包级伪映射。
- `rules lint` 接线 d3；tests +6（含真仓库 44 条清单精确一致断言）。

### 性能：全年穷举提速 ~15%（3.62s → 2.95–3.18s，2026-11-26）

cProfile 实测热点（v3 评审猜测的「逐候选×逐时辰叠加」不成立）：133,542 次判定各做一次
整个 params_snapshot 的 json.dumps（含恒定长 condition 文本）+ 一次性 Provenance 构造，
以及 _select_cached 键构造每调用重复序列化全量 rule_ids（43.8k 次 dumps）。

- `provenance.params_hash_fast_pre()`：condition/target 按规则预序列化后，
  哈希退化为「两个短字符串编码 + 一次 sha256」，与 `stable_hash` **逐字节一致**
  （等价性由 `tests/unit/test_perf_equivalence.py` 8 例锁死：中文/嵌套/转义/回退/缓存不串味）；
  非 JSON 安全类型自动回退原路径
- 引擎跳过一次性 Provenance 构造；`citation.to_dict()` 按实例 lru；
  `Judgment` 加 `slots=True`（无反射/无子类，已核实）
- `_select_cached` 重前缀（86 个 rule_ids 序列化）按 (fingerprint, version, rule_ids)
  lru 备忘，末段键仍逐调用经 `stable_cache_key` 构造
- `dsl._split_path` / `ganzhi._all_relations_between_zhi` 纯函数 lru（后者返回 list 防缓存污染）
- 全部新缓存点位过 `cache_key_lint`（C19-exempt 注记齐全）；
  规则预序列化备忘按 `id(rule.condition)` + 对象同一性校验键控，比 version 键更严
- 门禁：`make determinism` **双指纹与优化前逐位相同**（decision=2117634d…/output=730dd34c…）；
  test-fast 1524 passed；bench 3 项 slow 全过（本地 2.95–3.20s < 3.5s 预算）
 天文底座升级：Skyfield/DE440s 节气与均时差，及四离四绝证据链更正（2026-11-04）

### 节气精度：VSOP87 后备 → Skyfield/DE440s 可选高精度后端（ADR-0016）

新增 `core_time.skyfield_ephemeris`，`ZERI_EPHEMERIS_BACKEND=auto|vsop87|skyfield`
（默认 `auto`）；星历文件不入包，缺 `de440s.bsp` 时回落 VSOP87 并在报告标注
`precision: degraded`。报告 `manifest.ephemeris` 现输出
`{backend, precision, delta_t_s}`。

- 对拍基准：Swiss Ephemeris 2.10.03 + 官方 `sepl_18.se1`（SHA-256 记账），
  参考事实存 `tests/golden/data/solar_terms_swisseph.json`；
- 实测（2000–2100 × 24 节气）：TT 最大 **0.060 s**；2000–2030 UTC 最大 **0.060 s**
  （2050/2100 UTC 差 5.7/24.4 s 来自 ΔT 预测，TT 仍 <0.05 s）；
- 均时差 vs `swe.time_equ` 最大 **0.43 s**，仍走视黄经公式，未引入 Spencer 近似；
- ΔT 锚点改为 IERS/Skyfield 值（修正旧表在 2020 年代约 2 s 的系统偏差）；
- 修复求解器在 0°/360° 附近的差分未解缠问题（春分前后假导数约 −3600°/日）。

### 删除低精度历书锚点

`test_solar_terms_regression.py` 原 2024–2026 节气锚点系统性偏早 3–17 s
（2026 立春旧值 04:01:51，权威 04:02:07.9），整组移除；绝对精度改由
`test_ephemeris_precision.py` 对 Swiss 参考集验证，边界交叉测试保留。

### 四离四绝：Q-027 证据链更正，撤回「只忌出行」前提

重核四库本：卷十·用事宜忌「止不忌祭祀解除沐浴……餘事皆忌」+ 按语「故諸事不宜」，
安葬在「餘事皆忌」内；卷六义例四仅引李鼎祚「忌出行征伐」，是义例溯源不是完整适用范围；
卷十一安葬忌列未列四离四绝，不构成「不忌」。结论改为 **Q-027 建议 C（维持安葬硬否决）**，
方案 A 仅作显式偏离（需师承口径）。`docs/patches/0001-sili-sijue-scope.patch` 更名
`.withdrawn`，不得应用。签名核对单同步重算：A 级 5 条、B 级 1 条、C 级 4 条，
最少签 5 条、现实 6–7 条；「最少 3 条」撤回。

## [Unreleased] 阶段〇续：按评审登记三合的处置、三星的数据缺陷与签名边界（2026-11-03）

### SH-SANHEJU-001：出处与实现语义不符，登记待裁定（Q-025）

逐字核对浙图藏四库本影印（Internet Archive `06056507.cn`，卷六叶五 `#page/n9`）：
三合条原文是**月建三合日**——「曾門經曰三合者異位而同氣也…其日宜結會親姻和合交易
修營起土立木上梁○歷例曰正月在午戌二月在未亥…○考原曰三合者各與其月建會成三合局也」；
而 `SH-SANHEJU-001` 实现的是「日课三合局 vs 坐山/入首龙」，原引「卷二·本原」也不是
三合条目。**补 quote 修不好，语义裁定前不可签**。

- 规则 `citation.pian` 撤下错误的「卷二·本原」，暂不挂任何卷次（不拿卷六冒充对上）；
- `docs/QUESTIONS.md` 新增 **Q-025**，三选一：A 改语义为月建三合日 / B 拆成
  「月建三合日」+「坐山三合局」两条（后者需另找出处）/ C 降参考或弃用；建议 B；
- 影印文本边界一并登记：历例「十二月在丑巳」与三合局推演（丑月三合为巳酉）不符，
  走 A/B 时不得照抄，须按考原「各與其月建會成三合局」推演并记录版本差异。

### DG-SANXING-001：`data_integrity: broken`

`donggong_sanxing_60jiazi.json` 是固定三循环表，不随月建变化；董公/金符经三星按四季月
分组，甲午日在四季月应为卜木而非人专。故**全年所有三星命中都不可信**（不只是未月甲午）。
规则加 `data_integrity: broken` + 影响面说明；`rules lint` 新增 `data_integrity_broken`
机器可读组（当前精确集合 `{DG-SANXING-001}`），反证见
`test_donggong_pack.py::TestSanxingDataIntegrity`（broken 数据不得标已考证/定义级）。

### 月德合定字：把「不从文库本」的理由写进规则

`PUB-YUEDE-HE-001.notes` 补齐三条判据：① 影印字形与同书天德合「六月己」（卷五叶二十五）
同形，与同叶「戊在巳為金母」的闭口「巳」不同；② 甲己五合；③ 同叶考原「則己辛丁乙」。
维基文库该页自标「請根據四庫全書掃描版校對本頁」，不作定字依据。

### 给师傅的签名核对单

新增 `docs/signoff-2026-11-03.md`：可签 `SH-LIUHE-001` / 不可签 `SH-SANHEJU-001` /
数据待修 `DG-SANXING-001`，并强调「签名前提是原文、起例、适用范围三者都对上；
链路通 ≠ 可签」。签名后同一真实案例应得至少 1 票（sanhe），`publishable` 仍可能为 False。

## [Unreleased] 阶段〇续：评分层第一条「六合」补齐卷六影印原文（2026-11-03）

### SH-LIUHE-001 从死路径到可签规则

`facts.structure.liuhe_pairs` 从未在 `structure_facts` 中产出，规则恒降级「输入不足」；
原引「卷二·本原」也有误。今按影印原文改为**月建六合日**：
`core-symbol` 新增 `liuhe_day_facts`（正月在亥，逆行十二辰）并登记
`FactSpec("liuhe.is_day")`；规则条件改为 `facts.liuhe.is_day eq true`，
`verdict_type: vote`、`engine_eligible: true`（沿用默认）。

依据：浙江大学图书馆藏《欽定四庫全書·子部七·術數類》《協紀辨方書》卷六影印
（Internet Archive item `06056507.cn`，叶五十三
`https://archive.org/details/06056507.cn#page/n53`）：
「神樞經曰六合者日月合宿之辰也其日宜會賓客結婚姻立契券合交易○李鼎祚曰正月在亥
逆行十二辰○考原曰六合者月建與月將相合也」。适用范围依卷十一用事宜忌收窄为
安葬（「宜天徳月徳天徳合月徳合天赦天願六合鳴吠」）与嫁娶（「宜…六合不將」）；
卷十·六合「宜宴㑹結婚姻嫁娶…安葬」，修倉庫仅限与月恩四相时德併，故不泛化到修造。
原 explanation 的「日与坐山/主命六合」非本条原文，已在 notes 显式声明偏离，
如师傅要保留该口径应另立规则。

**仍为 `待考证`**：影印原文已核（A 级），`verified_by: null`，等师傅签名 +
`Verified-By:` trailer。**未签名前不投票**：真实案例（2027-07-14T09:00，未月甲午日，
坐山乾，安葬/破土）共识仍为 `0/0`；内存模拟签名（不落库）后为 `1/1`，
投票派 `['sanhe']`，正向证据 `SH-LIUHE-001`。

### 其它

- `dead_rule_baseline.yaml`：SH-LIUHE-001 已可命中，移出零命中集（非豁免）；
  未验证零命中 12→11 条。
- `test_verified_rules_have_citation.py`：新增卷六六合 quote 逐字锁定，
  并把 SH-LIUHE-001 纳入「已填 quote 不得投票」「升格须签名」两组测试。
- `test_sanhe_pack.py`：新增 `TestLiuheDay`（十二月支→六合支全表 + 条件/投票类型断言）。

## [Unreleased] 阶段〇：天德/月德/月德合/天赦 补齐卷五影印原文（2026-11-03）

### 四条规则从「只有转述」到「逐字核影印」

依据：浙江大学图书馆藏《欽定四庫全書·子部七·術數類》《協紀辨方書》卷五影印
（Internet Archive item `06056506.cn`，`https://archive.org/details/06056506.cn#page/nN`）。
逐叶核到：天德 叶九→叶十、月德 叶二十一、月德合 叶二十九、天赦 叶四十一。
`citation.quote` 现为影印原文（`quote_kind: 原文`），卷次「五」、篇名「义例三·…」、
`confidence: 高`、`book_authenticity: authentic`。

月德合「二六十月在?」定字：维基文库四库本作「巳」，影印本作「己」。判据三条：
① 争议字形与同书天德合「六月己」（叶二十五）同形（开口形），而与同叶「戊在巳為金母」
的闭口「巳」不同；② 月德合为月德之五合，甲→己；③ 同叶考原「則己辛丁乙」。
本规则从影印作「己」，差异与判据写入规则 notes；维基文库该页明确标注「請根據四庫
全書掃描版校對本頁」，属未校对文本，不作定字依据。

**四条仍为 `待考证`**：影印原文已核（A 级），但 `verified_by` 需人类签名 +
`Verified-By:` commit trailer，Agent 不得自行升格（AGENTS.md 硬禁 #1）。
新增 `tests/unit/test_verified_rules_have_citation.py`（8 用例）：锁住四条 quote
逐字等于影印转录、`已考证` 规则的 citation 完整性与签名齐备、已填 quote 的待考证
规则不得进 `select(include_unverified=False)`、定字从影印不从文库本。
`rules lint` 的 `quote_unsigned` 组按预期从 2 条增至 6 条（不是回归）。

## [Unreleased] 评审回路（十三）：Step Summary 汇总全部失败 + 登记相对门禁债务（2026-11-03）

### 失败项不再只活在 job log

run #33（commit `0537793`，9.0s 旧档）的红来自 slow bench 9.02s / 9.36s，
但 Step Summary 只有 `perf_smoke_seconds: 1.33`（通过），读 summary 的人无法
知道红在哪。新增 `tools/ci_summary.py`：按 `EXPECTED_SUITES`（cov / bench /
perf-smoke）对 `out/junit-*.xml` 做**对称差**——期望有、产物无 → ❌「缺失」；
产物有、期望无 → ❌「未登记」（只查单向只是把「bench 消失」换成「新增套件
漏登记」的静默）。`--scope ci|local`：默认 `ci`（fail closed）；反查范围是
`.github/workflows/*.y*ml` 全目录（与 check_yaml 同范围），任何 workflow 的
调用点都必须显式带 `--scope ci`——只查 `ci.yml` 会漏掉未来新增的
release/nightly。本地用 `local`：期望清单从 Makefile 的 `cov` 配方解析（即
`make cov` 实际产出的 cov + perf-smoke），缺失以 ⚠️ 提示、不升级为 ❌，不报
未登记、忽略 `out/` 里 test/golden 的历史遗留 junit。**bench 无本地生产者
（只在 `ci.yml` 里跑），不在本地核对范围，其通过性只能由 CI 证明——本地 ✅
不等于 CI ✅**（判定行显式写出）。套件表（passed/failed/errors/skipped/耗时/
判定）逐条展开失败用例的耗时与首行断言消息；没有产物时明确写「不是绿色证明」。
slow bench 步骤同时落 `out/junit-bench.xml`，workflow 末尾以 `if: always()`
写入 `$GITHUB_STEP_SUMMARY`。单测覆盖全通过、全失败、全缺失、删一个文件的
部分缺失、产物未登记、skip 原因、XML 损坏，并**双向**反查清单与 `ci.yml` +
`make cov` 的实际 `--junitxml` 产物名（集合必须完全相等）；另锁「本地清单 =
`make cov` 产物且 ⊆ 登记清单」以及「新增 workflow 显式 `--scope local`」的
反证。解析边界也 fail closed：调用点按参数解析 scope 值，同时接受
`--scope ci` 与 `--scope=ci`，缺省、重复或 `--scope=local` 都判红；
`local_expected()` 对**每一个** `--junitxml` 逐个解析：变量/条件分支/空值只要
出现一处（哪怕同一配方里还有一条字面量）就整体报错，绝不返回部分清单或空
清单伪装「全部通过」；注释行里的 flag 不收集，反斜杠续行按逻辑行拼接（与
workflow 扫描同一套语义）；判定行的套件名单从实际核对记录拼接，并有「新增
第三个本地套件必须出现在判定行」的渲染测试。计数口径：1243（回路十二）→
1247（+4 个 ci_summary 用例）→ 1252（4→9，+5）→ 1253（未登记反证 +1）→
1256（scope 三种行为 +3）→ 1257（替换 2 个旧用例、新增 CI 调用点反查，
净 +1）→ 1260（本地清单解析 +1、本地 CLI 只核对 cov/perf-smoke +1、
workflow 全扫反证 +1）→ 1263（等号写法反证 +1、Makefile 解析失败反证 +1、
判定行动态拼接 +1）→ 1265（部分不可解析反证 +1、注释/续行反证 +1）→
1273（卷五义例四规则逐字核影印、`test_verified_rules_have_citation.py` +8）→
1274（unknown 补救文案按「缺原文/缺签名」分流 +1），
不是口径漂移。

### CI 性能档补上回归线口径

`test_perf.py` 注释补记：13.0s 抓的回归线 = ADR-0014 本地 9.072s × 最坏 runner
比值 2.88 ≈ CI 口径 26s；13.0s 低于回归线、高于正常波动上界 9.36s。守卫测试
同步锚定「预算 < 回归线 70%」。26s 与 9.36s 都是静态采样值：注释明确 runner
比值变化（尤其变小，如 2.0× → 真实回归线 18.1s 而守卫上界仍 18.2s）时必须
连同守卫断言一起重算，不能只改预算。

### 登记：CI slow bench 应改相对门禁

`docs/DEVELOPMENT.md` 记录 7.0→9.0→13.0 的抖动追击与根因：CI 历史文件只上传
artifact、未 restore，相对门禁在 CI 无基线而失效。触发条件写明：下一次无本地
回归证据再被打穿时，先实现历史中位数 ×1.5 的相对门禁，不得继续上调绝对档。

### 状态核实

run #33 = `0537793`（9.0s 档）旧失败；main 上 `362752d` 的 run #35 已绿。

## [Unreleased] 评审回路（十二）：门禁顺序锁死 + skip 可见化 + 性能余量观察（2026-11-03）

### 覆盖率红时性能门禁不再静默消失

`cov` 的三项判定（整体 80% / 独立冒烟 / ratchet）改由同一个 `rc` 汇总：
`coverage report --fail-under=80` 失败后仍继续跑冒烟与 ratchet，末尾 `exit $rc`。
顺序上冒烟先于 ratchet——先拿便宜的性能信号，避免 ratchet 红时冒烟被挡。

新增接线锁 `test_cov_runs_smoke_and_ratchet_before_aggregate_exit`：断言三项判定
同处一个 `rc=0 … exit $rc` 段内，且冒烟 index 早于 ratchet。

### 推验证分支必须真的能触发 CI

`on.push.branches` 原只有 `main/master`——推 `ci/verify-py314` 不会跑任何 workflow，
「推临时分支实测 3.14.2」这个唯一阻塞项会变成空操作。现已加入 `ci/**` 与
`workflow_dispatch`，并有 `test_ci_runs_on_verification_branches` 锁定。

### 3.14.2 与 coverage 版本锁死

`pyproject` dev extras 与 CI 安装行都钉 `coverage==7.17.0`，CI 解释器钉
`3.14.2`（不是 `3.14`，避免补丁版漂移改变分支计数）。`floor(实测)` 零余量
只在版本完全一致时成立。

### skip 不再看起来像 pass

- `summarize_junit` 遇 skip 额外打 `⚠️ N skipped（非 pass）`，并逐个列出
  `↳ skipped: <用例> — <原因>`；`passed = tests - failures - errors - skipped`
  的修正保留。
- 新增 `--perf`：从 junit 读实业耗时并打 `perf_smoke_seconds: N.NN`。
- `conftest.pytest_terminal_summary`：检测到 `--cov` 且未设
  `ZERI_PERF_SMOKE_STANDALONE` 时，收尾黄字提示「性能冒烟已 skip，且没有独立
  进程补跑」——直接 `pytest --cov` 不再能看起来像性能已验。

### 性能余量提前可见

新增 `tools/perf_smoke_record.py`：每次冒烟追一行 `out/perf-smoke.jsonl`，写进
`$GITHUB_STEP_SUMMARY`；连续 2 次超 2.5s 时打 `::warning`。**不阻断**——阻断点
仍只有 3.0s 阈值，这个装置只负责让「余量在收窄」在踩线前可见。

### mutation 报告默认写 out/，并移出版本库

`make mutation` 默认 `out/mutation-report.md`（运行产物，不进 git）。
`docs/mutation-report.md` 已加入 `.gitignore` 并从索引移除，原文件归档到
`out/mutation-report.archived-2026-11-03.md`（本地保留，不入库）。需要把某次
结果作为审计证据入库时，用带日期的文件名并 `git add -f`。与
`bench_history.jsonl` 同类处理，杜绝「每次跑都改时间戳」污染提交历史。

### CI 全年性能档按 runner 实测重设（9.0 → 13.0s，本地 3.5s 不动）

代码未变的两轮 CI 实测：全年 6.59→9.02s、已考证模拟 7.34→9.36s；本地同版本
10 个样本稳定在 3.06–3.42s。runner 比值从 2.03× 漂到 2.88×，9.0s 档
（上界 ×1.22）被下一轮直接打穿，说明 22% 余量不足以覆盖 job-to-job 差异。
13.0s = 实测上界 9.36 × 1.39，仍远低于 O(n²) 回归的 CI 口径（~18s+）；
本地 3.5s 容量契约不变，相对门禁（历史中位数 ×1.5）不变。

## [Unreleased] 评审回路（十一）：文件级覆盖率地板 + 统一 Python 3.14 + 基线过松告警（2026-11-03）

### 包级 68% 不再替 cli.py 34% 背书

`tools/coverage_ratchet.py` 从包级扩到**包级 + 文件级**两层地板：

- 包级 `min`（core-* 92–96、app-zeri 68）与文件级 `min`（cli.py 34、
  case_runner.py 44、report.py 76、severity_cap 85、calibers 87、ranker 84、
  disagreement 86、jishen 87），低于任一层即失败；
- **包内低于 `target` 的文件没有文件级地板 = 失败**：新增低覆盖文件不能
  静默漏网，必须先决定「补测试还是登记缺口」；
- `make cov` 每次打印模块表 + 文件表（实测值与地板并排，不再需要翻
  coverage 报告）；
- `--update` 只建议把地板抬到 `floor(实测)`，不自动写文件；低于地板时拒绝
  update；
- 基线过松（实测 - 地板 > 2pp）只告警不阻断，防止为了不红而故意写低地板。

### 统一 Python 3.14.2，地板收紧到 floor(实测)

CI 由 3.12 改为 **3.14.2**（锁补丁版，与本地 venv 完全一致），消除分支计数差异
这个根因；地板从
「实测 - 1pp」收紧为 `floor(实测)`。若未来版本再次分叉，收紧条件写死为：
**连续 10 次 CI 与本地差值 < 0.3pp**，否则保留 1pp 余量并在 CHANGELOG 记
「已知宽松」。`min` 与 `target` 的语义写进 YAML 头注释：min 是地板（只许升）、
target 是目标（min 可高于 target），实测值允许在地板之上波动。

装包可行性已做外部核对（仍非 runner 实测）：`actions/python-versions` manifest
包含 3.14.2；`pyswisseph` 最新 2.10.3.2 **没有 cp314 wheel**，会走源码编译——
本地 3.14.2 已编译出 `swisseph.cpython-314-darwin.so`，CI 在 3.12 也是源码编译
（同样无 cp312 wheel），说明 Ubuntu 工具链具备；`lunar_python` 只有纯 Python
sdist。真实 runner 是否绿，仍需推送后确认。

### baseline YAML 的校验窗口确认

`dead_rule_baseline`（`tools/dead_rule_scan.py`）与 `verdict_baseline`
（`tests/unit/test_verdict_baseline.py`）都没有 `slow` 标记，在
`-m 'not slow'` 的 `make test-fast` / `make cov` 里都会跑，不存在「只在全量
测试才校验」的窗口；范围理由已写进 `tools/check_yaml.py` docstring。

### 性能历史改为运行产物

`tests/bench/bench_history.jsonl` 从 git 移除（`git rm --cached`）并加入
`.gitignore`；CI 样本仍写 `bench_history.ci.jsonl`（已忽略），新增
`upload-artifact` 步骤归档为 `bench-history-ci`。避免每次跑测试都产生 diff。

### CI 红灯根因：单月冒烟在 coverage 插桩下计时

GitHub Actions run `41570126713`（commit `227e038`）失败在
`test_single_month_budget_smoke`：单月 372 候选 2.62s > 2.0s；上一轮 run
`41568963513` 同样是该测试 2.07s。**不是 O(n²) 回归**，而是计时断言跑在
`pytest --cov` 里：coverage 插桩会放大耗时，CI runner 又比本地慢 2–3×。

修复分三层，不削弱性能门禁：

- 插桩下只断言候选数（372），计时断言 `pytest.skip` 并注明原因；
- `make cov` 末尾用**独立无插桩进程**跑一次单月冒烟（`out/junit-perf-smoke.xml`），
  本地 gate 与 CI 都保留性能门禁；CI 的 golden 步骤本来也会无插桩跑它；
- 预算按环境分档：本地 2.0s、CI 3.0s（O(n²) 回归实测 ~9s，3.0s 仍能抓住）。

同时修了 `tools/summarize_junit.py` 的报数 bug：`tests` 是总数，原实现直接
当 passed，导致「1220 passed + 1 skipped」被报成「1221 passed / 1 skipped」。
现在 `passed = tests - failures - errors - skipped`，全跳过也不再算绿。

### 推分支前的接线加固

- **覆盖率/性能/ratchet 全部跑完再汇总退出码**：`cov` 不再在第一个失败处停止。
  覆盖率红时性能冒烟仍会跑，性能红时 ratchet 仍会跑；避免「修完覆盖率再发现
  性能也红了」的两轮排查。
- **coverage 版本锁死 `7.17.0`**（`pyproject.toml` dev 依赖 + CI install）：
  ratchet 地板取 `floor(实测)`，coverage 版本漂移会改变分支计数。升级需重跑
  10 次 `make cov` 对比。
- **skip 可见**：`summarize_junit.py` 现在打印每条 skipped 的用例名与原因
  （`↳ skipped: ... — ...`）；gate 不再只给一个数字。CI 同时归档
  `out/junit-perf-smoke.xml`（`perf-smoke` artifact），性能耗时可追溯。
- **mutation 报告改为运行产物**：`make mutation` 默认写
  `out/mutation-report.md`；`docs/mutation-report.md` 只作归档副本，避免每次
  运行时间戳污染提交历史。

### 新增包流程写进测试

`tests/unit/test_coverage_ratchet.py` 文件头写明：`coverage.source` 加包 →
`make cov` 得实测 → YAML 加 `path/min/target` → 包内低覆盖文件在 `files`
登记 → `make gate`；第一步之后 source 不变式会立即变红提示补登记。

### 验证

- 新增/相关测试：26 passed（ratchet 15 + junit 汇总 4 + gate wiring 7，
  `out/junit-ratchet-summary.xml`）；
- `make gate`：通过；`cov` 1225 passed / 1 skipped（1226 个非 slow；跳过的是
  coverage 下的计时断言，原因随汇总行打印），性能冒烟独立 1 passed，包级 + 文件级全绿；
- `make test`：1229 passed（1226 非 slow + 3 slow，无 coverage，故无跳过）；
- 连续 10 次 `make cov`：`cli.py 34.1%`、`case_runner.py 44.4%`、`TOTAL 84%`
  与 ratchet 两表逐行一致，`floor(实测)` 的零余量在本地稳定；
- `make check-proxy`：`direct: 200 (https://github.com)`。

## [Unreleased] 评审回路（十）：分模块覆盖率 ratchet + 退出码 64 + 代理 URL 取证（2026-11-03）

### 整体 84% 不再替 app-zeri 68% 背书

新增 `tools/coverage_ratchet.py` + `tools/coverage_ratchet.yaml`，由 `make cov`
与 CI 覆盖率步骤调用：

- 五个包各自设地板（core-time 95、core-symbol 93、core-rule 91、
  core-eval 92、app-zeri 67），低于任一模块即失败；
- 每次 `make cov` 打印逐模块表，`app-zeri` 的低覆盖不再需要翻 coverage 报告；
- 基线只许升：`--update` 只建议把基线抬到当前整数地板（不自动写文件，避免
  覆盖取值理由注释），低于基线的模块会拒绝 update；手工下调须在提交信息说明理由；
- `tests/unit/test_coverage_ratchet.py` 锁住「`[tool.coverage.run].source` 的每个包
  都必须有基线」——新增包不能静默漏网。

`app-zeri` 取 67%（实测 68.06%），比评审建议的 65% 更紧；`cli.py` 34% 仍是
用户入口的真实风险，登记在 Q-008，不以降基线掩盖。基线留 1 个百分点吸收
CI（3.12）与本地 venv（3.14）的分支计数差异。

### 退出码 64 进 AGENTS 表

AGENTS 第 15 条退出码表补 `64 EX_USAGE` 行：CI 中直接调 `make determinism`
或原始探针 = 入口用错，不是产品/环境失败，修复方式是改用 `make gate`。
不再需要去查 `sysexits.h` 或当成 bug。

### 代理预检输出带探测 URL

`tools/check_proxy.py` 的 `direct:` 行改为
`direct: 200 (https://github.com)  via_proxy: 200`。200 只证明**这个 URL** 可达；
URL 出现在证据行里，才能区分「网络通」与「github 可达」，也避免
`git-receive-pack` 特定路径被拦时先去怀疑代理。默认探针仍是
`https://github.com`，`--url` 可改；新增测试断言自定义 URL 会回显。

### check_yaml 范围确认（不是盲区）

确认 `core-rule/config/*.yaml` 与 `calibers/*.yaml` 均有运行时 loader：
`school_policy` / `task_kinds` / `required_rules` / `consensus` / `calibers`
由 `core_rule.default_registry()` 在 `make lint` 中 `safe_load`，
`rules_manifest` / `coverage_gaps` 由 `rules lint` 读取，
`dead_rule_baseline` 由 `tools/dead_rule_scan.py`、`verdict_baseline` 由
`tests/unit/test_verdict_baseline.py` 读取。workflow YAML 是唯一没有 loader 的
YAML（写坏只会静默不跑），因此 `check_yaml` 只覆盖它；范围理由已写进工具 docstring。

### D 桶测试补字段语义前提

`tests/unit/test_d_bucket_annotation.py` 的 `rule_lib_version` 断言补注释：
前提是 `loader.load_ruleset()` 对 raw YAML 做内容哈希；若未来改成手动递增
版本号，该断言需同步调整，否则会退化成「有人记得改版本号」。

### 验证

- 新增/相关测试：34 passed（`out/junit-ratchet.xml`）；
- `python tools/coverage_ratchet.py`：五模块均不低于基线；
- `make gate`：见本轮收尾记录（`make cov` 重新采集 + ratchet + lint + 确定性适配层）。

## [Unreleased] 评审回路（九）：覆盖率门禁修复 + 确定性防绕过 + 代理路径取证（2026-11-03）

### 覆盖率门禁：75% 是旧 `.coverage`，不是当前欠账

`make gate` 原来只跑 `test-fast`（不含 `--cov`），随后 `coverage report` 读上一次
遗留的 `.coverage`，报出 75%；再跟 `|| true`，覆盖率门禁名存实亡。fresh
`make cov` 实测 **84%**（5076 statements / 672 miss / 201 partial，1204 个非 slow
测试），因此本轮先修数据源与吞错，不设 ratchet：

- `gate: check-yaml cov lint`，`cov` 用 `pytest --cov` 重新采集 `.coverage`；
- 删除 `coverage report --fail-under=80 || true`；
- 新增 `tests/unit/test_gate_wiring.py`：锁住 gate 依赖 cov、无 `|| true`、
  CI 只走确定性适配层；
- `app-zeri` 68% 仍是真实缺口（cli 34%、case_runner 44%、report 77%），
  已如实更新 Q-008；没有靠降门禁或删断言掩盖。

### 确定性门禁防绕过

CI 中直接 `make determinism` 以 64 拒绝；直接调 `determinism_probe.py --gate`
在 `CI=true` 且无适配层 token 时也以 64 拒绝。适配层显式设置
`ZERI_DETERMINISM_ADAPTER=1`，唯一 CI 入口仍是 `make gate`。
AGENTS 第 17 条与 `test_gate_wiring` / `test_determinism_gate` 共同锁住。

### D 桶差异断言精确化

`tests/unit/test_d_bucket_annotation.py` 增加 `rule_lib_version` **必须变化**的断言，
并在注释写明：「未归类规则」节不是「忽略差异」，而是精确断言
「减少集合 == 本次命中的 D 桶规则」；未来差异集合变大，测试必红。

### 代理预检输出实际路径

`tools/check_proxy.py` 固定输出三行：`env_proxy/git_config_proxy`、
`direct/via_proxy`、`push_route`；curl 非零退出码带 `rc=`，避免「打印 200
但实际失败」的误读。`make push` 先打印本次将走的路径，再执行 `git push`。

### YAML 全文件校验

新增 `tools/check_yaml.py` 与 `make check-yaml`，接入 `make gate` 与 CI：
对 `.github/workflows/*.yml` 做全文件 `yaml.safe_load`，不只修 `C19:` 一处。

### 验证

- `make gate`：通过（覆盖率 84%，无 `out/output-fail.flag`）；
- `make test`：1207 passed = 1204 个非 slow + 3 个 slow（`out/junit-full.xml`）；
- `make test-fast` / `make cov`：1204 passed / 3 deselected
  （`out/junit-fast.xml`、`out/junit-cov.xml`）；
- 新增/相关测试：49 passed（`out/junit-new2.xml`）；
- `make lint` / `make check-yaml` / 20 seed 确定性比对：通过；
- `make mutation`：28/28 被抓住。

## [Unreleased] 评审回路（八）：OUTPUT_FAIL CI 处置 + D 桶行为锁 + Q-024 补题（2026-11-03）

### `make gate` 对 OUTPUT_FAIL 的处置固定为「方案 1」

新增 `tools/determinism_gate.py`：只把退出码 3 降级为 0，并写
`out/output-fail.flag`（JSON，含 seed 指纹与 stderr）；1（PRODUCT_FAIL）与
2（ENV_SUSPECT）仍原样阻断。`make determinism` 保留原始退出码（3 仍是 3），
供人工复核；只有 `make gate` 走适配层。CI 增加读取 flag 的 `::warning` 与
job summary 步骤，确保「带警告通过」不会退化成「无声通过」。
AGENTS.md 新增确定性门禁第 15 条，把 0/1/2/3 的处置写成表。

### D 桶 12 条：判定零变更从推理升级为机器锁

新增 `tests/unit/test_d_bucket_annotation.py`：

- 删掉 12 条的显式 `verdict_type` 后，`effective_verdict_type` 仍必须推断为 `gate`
  （锁住推断路径，防止以后改推断逻辑时显式标注与推断悄悄分叉）；
- 用「落标前规则库」做 before，断言决策面 `_eval_summary` 与输出面 `_eval_output`
  逐字节一致；
- 报告除两处元数据外逐字节一致，并把唯一允许的差异钉死：
  「未归类规则」节减少的集合 == 本次评估命中的 D 桶规则；manifest 的
  `rule_lib_version` 因 YAML 内容变化而变。

> **口径修正**：完整报告并非逐字节一致。落标前这 12 条会出现在「未归类规则」节，
> 落标后消失——这是标注行为本身。测试先归一化「未归类」节与 `rule_lib_version`，
> 再断言其余全文一致；不把元数据变化伪装成零差异。

### Q-024 题面补齐两个裁定前置

- 方案 B 若被选中，必须同时定义 `severity` 与 `verdict_type_when_hit` 的优先级、
  冲突处置与单一真相源；未定义则 B 不可选。
- C 桶「定义级 10 条」的类型学并入 Q-024：第四种类型（`definition`/`structural`）
  还是移出规则层走事实层；一并回答对 `structural` 桶、`unlabeled_count`、
  `publishable` 的影响。

### 输出指纹边界写死

`tools/determinism_probe.py` 与 `docs/research/paipan-roadmap-2026-11.md` 明确：
输出指纹覆盖的是**排序后的最终输出**，证明「用户最终看到的文本稳定」，
不证明「生成过程稳定」；未排序 reasons/conflicts、set/dict 迭代序不在承诺范围内，
若未来有接口暴露未排序列表，必须另加指纹。

### push 前代理预检

新增 `tools/check_proxy.py` 与 `make check-proxy` / `make push`：
区分「环境变量丢失」「代理不可达」「上游不可达」三种情况，避免下次 502 时
只能看到同一种超时。`make push` 先预检再 `git push`。

### 验证

- 新增/相关测试 `tests/unit/test_d_bucket_annotation.py`、
  `tests/unit/test_determinism_gate_wrapper.py`、`tests/unit/test_check_proxy.py`
  与 `tests/unit/test_determinism_gate.py` 扩展：33 passed（`out/junit-new.xml`）；
- `make test-fast`：1188 passed / 3 deselected（`out/junit-fast.xml`）；
- `make test`：1191 passed（`out/junit-full.xml`）；
- `make lint` 通过；`make gate` 通过（无 `out/output-fail.flag`）；
- 20 seed 确定性比对：`decision=83f0cf3a054a42ec output=b3c32e087535335c`；
- `make mutation`：28/28 存活检查通过（`out/mutation-report.md`；归档副本在 `docs/mutation-report.md`）。

## [Unreleased] 评审回路（七）：两级指纹 + 变异测试 + Q-024（2026-11-03）

### 确定性门禁升级：决策指纹 / 输出指纹分开断言

原来只有一个指纹，覆盖 `state/tier/publishable/vectors/per_school` —— **决策面**。
缺口：`reasons` / `conflicts` / `demo_hits` / `reference` / `rank_score` 不在其中，
若某条 reason 的拼接依赖 set 迭代序，探针不红而**报告文本会变**——
用户看到"同一日课两次查询给了不同解释"，比 tier 翻更伤信任。

现在分两级（**不合并**，合并会把"文本漂"读成"决策漂"）：

| 级别 | 覆盖 | 失败含义 | 退出码 |
|---|---|---|---|
| 决策 | state / tier / publishable / vectors / per_school 计数 | 产品坏了，必须停 | 1 `PRODUCT_FAIL` |
| 输出 | reasons（排序）/ conflicts（排序）/ demo_hits / reference / rank_score（round 6） | 报告文本不确定，可带警告发布但不能无声 | 3 `OUTPUT_FAIL` |

**20 seed 实测**：`decision=83f0cf3a054a42ec output=b3c32e087535335c`，两面均一致
→ 缺口当前**未发生**，两级指纹属防御性动作（按评审口径进 P2，不是"已坏"）。

### 变异测试补两条（Q2 从"反退化"到"反错误"）

反退化测试只能证明"输出不是常量"，证明不了"输出正确"。新增：

- `jianchu-offset`：建除位次整体 +1（建日不再是月建日）→ 被抓住；
- `huangdao-star-swap`：青龙/明堂对调 → 被抓住。

`tools/mutation_check.py -k <key>` 可单独复现。

### C 第二批：D 桶 12 条落标，棘轮 75 → 63

判据 `hard_veto=True 且 severity=禁用`。`effective_verdict_type` 本来就把这一组合推断为
`gate`，补显式只把推断变声明——**判定零变更**（返回值、tier 分布不变；
报告「未归类」清单少这 12 条，属标注本身的目的）。

C/E/F 三桶**未动**：机械套用会标错（`SH-CHONGSHAN-MARKER-001` 与 `PUB-XIANGSHOU-001`
正文写"仅输出标记/仅作提示"，应为 reference），且标错一条会让共识分母从 `3/4` 变 `3/5`。

### 新开 Q-024：条件性 verdict_type

`DG-JIANCHU-001`（建除）声明"可用"、正文"命中破/闭一般不利"——同一条规则方向随命中变，
`vote` 与 `reference` 都不对。这是**单值枚举表达不了条件性判定**，不是标注没想好。
候选方案 A（`conditional` + `direction_rule`）/ B（`verdict_type_when_hit` 映射）/
C（拆成两条规则）已列进 Q-024，裁定前该类规则保持 `unspecified`。

### 归属表加到期条件

`commit-provenance.md` 中置信「中」的条目依赖一次性 mtime 快照，**2026-11-10 前**
无新证据即降级为「归属未知」。没有到期条件的"待补证据"会退化成永久模糊状态，
而模糊状态在 bisect 场景下比"未知"更危险。

### 推送

3 个纯文档提交已上远端（`ee52dbe..e4b676a`）。此前 GitHub 502 的对照结论：
代理进程在监听、其他主机 200、`github.com` 也 200 —— 是**上游瞬时故障**，
不是配置漂移（`git config` 无代理设置，全靠环境变量）。

## [Unreleased] 评审回路（六）：链验证默认分批 + 解释器预检 + 环境归因纪律（2026-11-03）

### 推送到远端（本次唯一的不可逆动作，已执行）

- `origin/main`: `64f5be5 → ee52dbe`（**快进**，`merge-base --is-ancestor` 先验，非 force）；
- 先推 tag `backup/pre-rewrite-2026-11-03`（旧链下机保护），再推 main——顺序与
  "先 main 后 tag"相反，理由是**先建立退路再覆盖指针**：tag 不动 main，零风险。
- 推前审查：9 个提交作者字段统一 `zeri-agent`；三个热文件（engine/ranker/arbitration）
  的差异全部属于 ADR-0015（去跨派均值、整数比共识、reference 桶），无外来改动；
  `jianchu.py` / `huangdao.py` / `determinism_probe.py` 系并行会话产出，均有测试
  （`test_paipan_fixed.py`）与文档（`paipan-roadmap-2026-11.md`）覆盖，**未拆分**——
  两条线是同一交付物的两片，拆分只会制造人为归属并让已验证的链重新变红。
- **归属口径**：9 个提交作者字段统一 `zeri-agent <agent@local>`，**无法从 git 历史区分
  会话来源**（四个写入线共用同一身份，`git blame` 看到的都是同一个人）。
  归属一律以 `docs/research/commit-provenance.md` 为准；该表逐提交标注
  「线0 / A / B / C」+ 依据 + 置信度，并显式声明"混合"条目的判断依赖一次性 mtime 快照。

### 报告文案变更（用户可见，判定逻辑未变）

- 原文案：`- 五黄到坐山：年 是 ｜ 月 否 …`
- 新文案：`- 五黄到坐山（宫级，一宫三山同受）：年 是 ｜ 月 否 …`

**为什么改**：底层字段 `wuhuang_hit_mountain` 的实现一直是**宫级**（一宫三山同受），
名字却写 mountain，文案照抄山名 → 读报告的人会以为是"只有宫心那一山算"。
新文案把粒度写进句子里。

**判定逻辑有没有变**：没有。字段值、命中面、`tier` 分布、`publishable` 全不变，
只是同一判定的措辞更准确。**师傅看到文案变化，不等于标准变了**——若两者同时变，
会在本文件单独列出（参见 0.5.0「破坏性变更」节的做法）。

### 工具与纪律

- `verify_rewrite_chain.py` **默认分批**（`--batch-size` 3，每批一个短命子进程，批间
  `worktree prune`），`--all-at-once` 才一次跑完；默认不跑 lint。动因：全链单进程实测
  SIGKILL(137)，"靠人记得去掉 lint"不是工程解。
- `Makefile` 新增 `check-python`：`.venv` 缺失时打印可粘贴的建 venv 命令，
  `test/test-fast/cov/golden` 全部前置，不再甩 `ModuleNotFoundError`。
- **AGENTS 约束 11**：归因"环境问题"前必须先做**调用方式对照实验**
  （参数/标志/包装器各变一次），无对照即视为未验证猜测。`-q` 与 toybox `grep`
  两次误判的共同形态都是"可复现的调用方式差异被记成环境事实"。
- SOP 已知坑表补 SIGKILL 行；grep 审计 C-09 补处置：mtime 是一次性证据，
  给出可复跑的替代证据（`git log --diff-filter=A` 定位首现提交），并说明它只能答
  "何时进入仓库"、不能答"谁写的"（作者字段两路会话共用同一身份）。

### 修复：五黄命中粒度"一名两义"（Q-018 之二）

`facts.zibai.*.wuhuang_hit_mountain` 的实现是**宫级**（一宫三山同受），名字写 mountain，
报告又按「五黄到坐山」渲染。现拆成 `wuhuang_hit_palace`（宫级，三条 `PUB-ZIBAI-*-001`
引用）与 `wuhuang_hit_mountain`（山级，仅宫心那一山）。**行为不变**（原本就是宫级，
只换引用名），报告文案改为「五黄到坐山（宫级，一宫三山同受）」。
新增 `TestWuhuangGranularity` 3 例。`PUB-WUHUANG-001` 仍用山级，未动。

## [Unreleased] 评审回路（四）：分片独立验证 + grep 根因修正 + 防腐化补锁（2026-11-03）

### 分片验证：每个提交单独检出全绿（bisect 安全性不再是推理，是执行结论）

历史经一次受控重写（原链打 tag `backup/pre-rewrite-2026-11-03`，双 bundle 备份），
原因是片1 携带的仓库级断言 `TestRepoIsClean` 依赖引擎修复，**单独检出必然红**。
处置：该断言拆到 `tests/integration/test_c20_repo_clean.py`（随引擎修复落地），
工具片只保留 fixture 反证。每个 SHA 在独立 worktree 用 junitxml 验证
（**pytest `-q` 下汇总行在本沙箱不可见**——11-03 边界复核：非 -q 可见，junitxml
恒可见，仍是权威数字来源；另 `-q` 是我当时所有调用的一致写法，故此前全踩中）：

| SHA | 内容 | tests | failures/errors | rules lint |
|---|---|---|---|---|
| `8f2217f` | 片1 工具/门禁 | 865 | 0 / 0 | 通过 |
| `2b3229b` | 片2+3 代码 | 1142 | 0 / 0 | 通过 |
| `504de49` | 片4 文档 | 1142 | 0 / 0 | 通过 |
| `8e79f43` | 补丁应用（tip） | 1146 | 0 / 0 | 通过 |

### grep 假阴性根因修正：不是"判二进制"，是 toybox BRE 不支持 `\|`

字节级复查：全仓 .py **0 个 NUL、0 个非 UTF-8**——原诊断（"文件被判二进制"）是错的。
真根因：本沙箱 `grep --version` = **toybox 0.8.13**，BRE 的 `\|` 被当字面量 →
**静默零匹配**。对照实验（A/B/C/D/E，可 `tools/verify_claims.py --demo` 复跑）：
`grep -a "A\|B"` → 0 命中；`grep -aE "A|B"` → 16 命中。
Q-020/Q-021 的"宣称与树不一致"疑云就此解除：**两条宣称均属实**
（TestSanshaScope 4 例、TestJianxiangCaliber 5 例、jianxiang.yaml 两口径，全过）。
`docs/research/concurrent-write-forensics-2026-11-02.md` §6.6 已改写（保留误诊史）；
AGENTS 约束新增第 9 条（交替必须 `-E` 或 Python；跨环境异常空输出先打 `--version`）。

### 新增工具与门禁

- `tools/verify_claims.py`：宣称核对器，四列输出（宣称 → 实际路径 → 用例名 → 结果），
  Q-020/Q-021 归档见 `docs/research/q020-q021-verification.md`；退出码 0 = 全部核实。
- `dead_rule_scan.assert_buckets_exist`：REQUIRED_BUCKETS 五桶（vetoes/cautions/
  positives/demo_hits/reference）必须存在，引擎删桶/改名时**响亮失败**——
  补回 getattr 兜底换掉的硬失败（评审第二节）。真仓库零假设测试直接对照
  SchoolResult 的 dataclass 字段。
- `lint_static.check_demo_veto_wiring`（rules lint 第 e 项）：封死联调开关的三条
  腐化通路——`os.getenv("DEMO_VETO")` / `os.environ.get(...)` / `os.environ[...]`，
  及配置 YAML 携带 `demo_veto` 键。报告横幅（🚧 含演示否决）已存在，位置测试锁定。
- `tests/unit/test_verdict_baseline.py` + `core-rule/config/verdict_baseline.yaml`：
  verdict_type 迁移**棘轮**——全仓未标注数（当前 75/86）只减不增；减少也要求
  显式下调基线并勾选清单。清单落盘 `docs/c2-migration-checklist.md`。
- 报告「未归类规则」节：14 条**全部列出不截断**，每条附规则文件路径。
- demo 隔离 golden 快照：`tests/golden/demo_consensus_snapshot.json`
  （4 派 demo-only + 1 派沉默 + 1 派闸门 → 0/0，计票语义漂移会直接进 review diff）。
- `_total_rank` 锁补正向边界用例：单派内按 rank_score 排序**不**触发本锁（防误删锁）。
- `tools/new_question.py` 纪律：已归档编号永不复用；并发以提交时间为准、后到顺延，
  不做 --reserve 占位（空壳 Q 号比撞号更难清理）。
- Q-015 期限改**绝对日期**（2026-12-31 / 2027-02-28 / 不设期限）。

## [Unreleased] 共识度整数比 + C20 禁聚合门禁（ADR-0015，2026-11-02 深夜）

主题：**把"不要加权求和"从文档里的原则，变成 CI 会拦住你的门禁。**

### 变更（对外结构有增无删）

- **共识度改为整数比**：`five_school_output._consensus_detail` 新增
  `consensus_ratio`（`"4/5"`）、`voters`、`non_voters`（含 `reason`）、
  `gate_veto_schools`、`threshold`；**不再提供任何浮点共识分**。
  `_consensus` 字符串保留，取值集合不变（`favorable/unfavorable/mixed/neutral`）。
- **阈值外置**：新增 `core-rule/config/consensus.yaml`（`min_agree_num` / `min_agree_den`），
  按事项可覆写（**当前留空：事项级门槛属术数口径，待人工裁定**）；
  加载器拒绝浮点与布尔阈值（`0.6` 直接报错）。
- **投票分账**：闸门层（`layer: reject`）只否决**不计票**；参考层
  （`layer: reference`，斗首）不计票；`scoring` 层但本轮无判定者按**沉默派**处理，
  **不进分母**。三者全部写入 `non_voters` 并带原因。
- **排序键末位**：`-_mean_rank_score` → `-positive_count`（整数计数）。
- **tier 推导**去掉 `_total_rank`（跨派均值）。说明：`score_weight` 上限 1.0、
  分母为派数，该分支在 `positive>=1` 时恒不能单独成立，删除不改变可达分布。
- **报告**新增「共识度（整数比，**非总分**）」节：只出比值与名单，含每个未投票者的原因。

### 新增门禁 C20：禁聚合总分

- `tools/check_no_aggregate_score.py`：AST 扫描 `core-eval/src` + `app-zeri/src`，
  禁止 `/ len(...)`、`statistics.mean` 类调用、以及重建 `mean/average` 命名的函数；
  豁免须 `# lint-exempt: <≥8 字理由>`，`--list` 可逐个受审；已接入 `make gate`。
- 现有 5 处描述统计（分歧度 ×2、案例评测率 ×3）显式豁免，理由均写明"不进排序键"。

### 测试

- `tests/unit/test_no_aggregate_score_lint.py`（13 例：含"去掉除法即沉默"反证、
  空理由豁免被拒、仓库洁净、`sort_key` 无除法定点守卫）
- `tests/unit/test_consensus_ratio.py`（16 例：整数交叉相乘、配置拒浮点/拒布尔、
  投票与未投票名单互斥且覆盖全部参评派）
- `tests/unit/test_report_consensus_section.py`（7 例：报告不得出现浮点分值）

### 文档

- 新增 `docs/adr/0015-consensus-integer-ratio.md`（含"为什么不选 Borda"）
- `AGENTS.md` 硬禁止 11–14（共识整数比 / 阈值外置 / 投票分账 / 排序键只许计数）

## [Unreleased] 评审回路：死代码门禁 + 并发取证 + C 第一批（2026-11-02 深夜）

主题：**这轮最严重的不是新增规则，是"模块写了却没接上"和"仓库有第二个人在写"。**
两条都做成机器可查，不再靠"下次仔细点"。

### 新增门禁 1：死代码（`zeri rules lint` 第 14 项）

- `app-zeri/src/app_zeri/lint_static.py`：AST 扫描 `core-symbol/` 下全部公开 `derive_*`，
  要求**定义文件之外**至少一个调用点；同文件内被"活函数"间接调用算活（传递闭包），
  只被死函数调用仍算死。
- 同时检查"模块存在但没人 import"——`zibai.py` 事故的另一种形态。
- 反证测试：`tests/unit/test_lint_static.py`（15 例，含"构造违规必响 + 移除触发条件必沉默"）。
- 真仓库基线：当前 9 个 `derive_*` 全部可达、14 个符号层模块全部被 import。

### 新增门禁 2：登记一致性（同第 14 项）

- `coverage_gaps.yaml` 每条登记新增机器可核块：

  ```yaml
  implementation:
    status: unimplemented   # 或 implemented
    fact_roots: [wutu]
    derive: []
  ```

- 判据：标 `unimplemented` 却已注册事实/已有调用点 → fail；标 `implemented` 却查不到
  事实或调用点 → fail（后者正是本次事故形态）。
- 当前 7 条实现类登记全部自洽；`GAP-ZIBAI-DAYYUAN` 由「未实现」改写为「已实现但有口径未裁定」。

### C 第一批：判定类型三字段（只迁 10 条，不空迁 85 条）

- `Rule` 新增 `verdict_type`（gate/vote/reference）、`layer`、`engine_eligible`、
  `ineligible_reason`；未标注时按 `hard_veto + severity` 推断（老规则零改动能加载）。
- Loader 四条硬约束：枚举合法；`engine_eligible=false` 必须带理由；理由与 true 不得并存；
  `已考证/定义级` 不得标 false。
- 引擎新增 `reference` 桶：命中可见、不进 vetoes/cautions/positives，不影响
  state/tier/publishable/rank；报告新增「参考层」节并显示理由编码。
- 10 条新规则标注：五黄月盘 = gate（参评）；日/时盘 = gate 但 `day_yuan_undecided`（参考层）；
  年紫白四吉 = reference（`no_primary_source_four_auspicious`）；值宿吉/凶 = reference
  （`coarse_label_no_primary_source`）；天德/月德/月德合/天赦 = vote（不进否决层）。
- lint 两条不变式：`layer=reference` 不得 `engine_eligible`；参考层不得进必需集。
- 顺带修 `tools/dead_rule_scan.py` 的命中桶遗漏：`HIT_BUCKETS` 不含 `reference`，
  会把全部参考层规则误判成零命中（本轮 5 条）。

### Q-015：不干等，先跑影子数据

- `tools/zibai_yuan_shadow.py`：以「换节即换元」为激进上界，对 2025–2027 逐日比对两读法。
- 结果（`docs/research/q015-day-yuan-shadow.md`）：不一致率 **54%–99%**，星位差 1–4，
  六个节气段各上百天 —— 争议不是边界特例，而是整段计数起点不同。
- 结论只写"差多少"，不写"谁对"；B 明确标注"非抄本依据"。

### 并发写入：取证 + 流程化

- `docs/research/concurrent-write-forensics-2026-11-02.md`：以文件 mtime 定位他进程
  （`huangdao.py` 22:53、`jianchu.py` 22:52、`shensha.py` 22:55、`mountain.py` 22:56、
  `determinism_probe.py` 23:45），并记录 `ps` 在沙箱不可得。
- `tools/worktree_guard.py`：提交前列出改动并分「噪声/白名单/需确认」三组；
  `--strict` 供 pre-commit 用；不自动 add/commit（4 例纯函数测试）。
- 明确**单写者原则**与"新增 Q 前先 grep 最大编号"（本轮已发生 Q-018 被他进程占用）。

### 方法论沉淀

- `docs/research/verification-patterns.md`：把"找一条独立恒等式 + 全时段扫描 + 扰动反证"
  写成模板，列出 9 条已落地恒等式（值宿=星期、建除=月建/月破、紫白=洛书互逆、日柱=儒略日…），
  以及 5 个**没有恒等式**、只能等原典的模块（日盘起元、值宿吉凶、天德卦位、斗首吉凶、卦运）。

- **关于 117 文件的大提交（可检索说明）**：该提交把「A 共识计票」与「C 第一批契约」
  合并在一起，原因是按功能拆分会产生**检出后跑不过测试**的中间提交
  （engine 需要 `Rule.engine_eligible`、规则需要 loader 接受 `verdict_type`），
  对 `git bisect` 反而有害。按目录 review 用 `git show <sha> -- core-eval/`（或 core-rule/app-zeri）。
  **每个提交都单独检出跑过测试**，结论见下节「分片验证」。
### 评审回路（二）：热文件取证 + 三条反证测试 + 0/0 前置提示
- **`verdict_type` 未标注不再兜底为 `vote`**（补丁已应用）：`effective_verdict_type`
  返回 `unspecified`，`gate` 推断保留（硬否定只能是闸门）；loader 拒绝显式 `"unspecified"`；
  报告新增「未归类规则」节（本次评估涉及的规则 + 「未归类 ≠ 投票」说明）。

- **取证三个热文件**（`engine.py`/`ranker.py`/`arbitration.py`）：AST 证明
  `_total_rank`/`_mean_rank_score` 已从语法树消失（仅注释留史）；`consensus_ratio`/`non_voters`/
  `reference` 三套符号共存且贯通 → 不存在整文件覆盖。**不可证**的部分（逐行归属）已写明，
  不以"测试全绿"冒充。见 `docs/research/concurrent-write-forensics-2026-11-02.md` §6。
- **抓到真实覆盖形态**：`QUESTIONS.md` 里 Q-018/Q-020/Q-021 各出现两次（问题本体 + 另一会话的
  「处置更新」）。三处改为 `## 处置更新 · Q-nnn`，并新增 lint 不变式 `check_question_numbering`
  （重复/断号即失败，6 例反证）——这是"测试全绿但审计链已坏"的实例。
- **`_total_rank` 删除反证**（`tests/unit/test_no_total_rank.py`，10 例）：源码锁（AST 无该符号）
  + 行为锁（`sort_key` 末位是整数 `positive_count`，且对 `rank_score` 不敏感）。
- **共识分账测试**（`tests/unit/test_consensus_accounting.py`，10 例）：闸门只进
  `gate_veto_schools` 不计票；参考层必在 `non_voters` 且理由 `layer_reference`、不进分母；
  沉默派 `no_verdict` 不进分母；分母 == 「scoring 层且有判定」的派数。
- **0/0 强制提示**（`report.zero_voter_notice`）：无已考证规则投票时，结论紧后面输出
  「不构成择日结论」；有闸门否决时**先说不构成结论、再说谁否决**（顺序锁进测试）。
  演示票凑出的 1/1 同样触发——"有票"必须是真票。
- **待应用补丁**（`docs/patches/verdict-type-unspecified.md`）：`effective_verdict_type` 不再
  兜底为 `vote`，未标注返回 `unspecified`。因 `models.py` 是热文件，本轮只落文档、不改代码。
- **裁定一页纸**（`docs/research/decision-sheet-2026-11.md`）：Q-022 阴宅门槛 / Q-015 日盘起元
  （附 54%–99% 影子数据）/ Q-016 时禽，三项勾选 + 签名，含"不签会怎样"。

## [0.6.2] - 2026-11-02

主题：**把"偶发失败"从感觉变成判据** + 三条纪律落地（A 路线）+ 影子规则第一次真正跑起来（C 路线）。

### 取证：偶发失败的真因是**并发写入者**，不是哈希序

新增 `tools/determinism_probe.py`：对 5 个固定日课（含立春前后、立冬后、子时）走公开入口
（`build_context` → `evaluate`），把 facts 与判定摘要规范化后取 sha256 指纹。

| 实验 | 结果 |
|---|---|
| 20 个不同 `PYTHONHASHSEED`（0–19）跑探针 | **指纹全同**（20/20）→ 事实层与判定层不依赖集合/字典迭代序 |
| 另 4 个 seed（0/7/99/12345，改动后复测） | 全同 |

**结论**：产品入口的「同输入必同输出」**成立**，`PYTHONHASHSEED` 不是变量。

那偶发失败从哪来？在循环跑 `tests/unit + tests/golden` 的过程中抓到了直接证据：

| 时刻 | 观测 | 说明 |
|---|---|---|
| 00:05:23 | `tests/unit/test_rule_verdict_type.py` 出现（12 项，C 第一批契约测试） | 我没有创建这个文件 |
| 00:08:45 | `core-eval/src/core_eval/disagreement.py` 被改 | 当时我在跑 mtime 快照，未编辑任何文件 |
| 00:08:52 | `app-zeri/src/app_zeri/case_runner.py` 被改 | 同上 |
| 循环第 9 次 | 失败于**那个刚出现的新测试文件**（`test_ineligible_rejected_for_verified`，断言的是另一条 loader 错误的文案） | pytest 导入时文件还在写 |

**真因**：本次会话期间**有另一个写入者持续修改同一工作树**（`core-eval` 的
arbitration / disagreement / ranker、`core-rule` 的 models / `__init__`、
`app-zeri/case_runner.py` 等非本会话拥有的文件在运行中被改动）。
这同时解释了此前三个"像哈希序"的特征：

1. **每次失败落在不同测试**——因为每次 pytest 启动时的树不一样；
2. **单独跑不复现**——单独跑的时间窗里恰好没有写入；
3. **固定 `PYTHONHASHSEED=0` 后"好了"**——纯属巧合（那两次刚好没撞上写入）。

因此：**"偶发失败"不是算法缺陷，是实验方法缺陷**。产品侧不需要修改；
需要修改的是纪律——见下条。

### 纪律增补：稳定性实验必须冻结工作树

- `AGENTS.md` 补丁纪律第 7 条（新增）：跑"N 次重复/偶发复现"类实验期间**不得改动工作树**，
  也不得与他人共享同一工作树并行编辑；报"偶发率"时必须声明是否冻结。
- 本会话自身也踩了两次（第 5 次失败＝新增规则未登记基线；第 7 次失败＝对照实验把规则文件
  临时移走、shell 被 SIGTERM 打断未恢复）。**这两次都不该记在"产品 flake"账上**，
  已在本条更正，不再计入失败率。

> 上一版 CHANGELOG 曾把失败率归因为"并发跑多个 pytest 进程"，方向对了一半：
> 争用确实存在，但真正的写入者是**编辑器侧**而非测试侧。报数纪律同 AGENTS.md
> 计数来源条：结论必须来自受控实验。

### A 路线：三条纪律从文档变成门禁

- **`AGENTS.md` 硬禁止第 8/9 条**（新增）：死规则修复**不得**顺手改命中面；
  扩大/缩小 `hit_*` 范围必须走「QUESTION → 影子规则（`engine_eligible: false`）→
  观察一版 → 人类裁定」，不得直接改 `severity`/`condition`/默认值。
  这条是为 Q-018 而写的：它看起来"补个漏就完了"，补上就是改变行为分布。
- **`AGENTS.md` 硬禁止第 10 条**（新增）：确定性优先于新功能——禁止依赖 `set`/`dict`
  迭代序、数值用整数或整数比、口径组必须显式 `default`、改事实层必须跑探针。
- **数值纪律进 `docs/DEVELOPMENT.md` §5.2**，并配两条 lint 不变式（`rules lint`）：
  - `_check_calibers`：每个口径文件必须**显式**声明 `default`。原因：加载器缺省时会退化成
    `next(iter(calibers))`＝"YAML 第一个键"，让书写顺序变成语义（顺序依赖温床）。
  - `_check_no_float_literals`：规则条件里不得出现浮点字面量（含嵌套 `all`/`between`）。
    原因：浮点让判定依赖求值顺序与累加路径，`0.1+0.2≠0.3` 落在 `gte/between` 边界就翻面。
    当前 86 条规则实测 0 处违规。
- 两条不变式各配**反证测试**（构造违规样本→断言报警；移除触发条件→断言沉默），
  见 `tests/unit/test_lint_invariants.py`（9 项）。只断言"当前恰好为空"不算验证。

### C 路线：影子模式落在真实待裁项上（Q-018）

- 新增 `PUB-WUHUANG-PALACE-001`：`verdict_type: gate` + `engine_eligible: false` +
  `ineligible_reason: hit_range_pending_human`，条件为 `facts.wuhuang.year.hit_palace`
  （整宫三山）。与 `PUB-WUHUANG-001`（`hit_mountain`，宫心一山）的差值＝
  八干山是否计入五黄，正是 Q-018 的争议本体。
- 配套 2 个 RT 向量：HIT 向量刻意构造成 `hit_palace=true` 且 `hit_mountain=false`，
  把这个分歧点钉死在测试里。
- **影子模式语义测试** `tests/unit/test_shadow_rule.py`（5 项）：命中必须进 `reference` 桶
  （看得见），且**不得**进 `vetoes/cautions/positives/unknowns/structural/controversial/demo_hits`，
  且开/关命中后 `state`/`tier`/`publishable`/`vectors`/各派 `rank_score` **逐字相同**。
  ——"观察不投票"从此是机器可验证的，不是 docstring。
- 规则库 85 → **86 条**（待考证 73→74，public 57→58），`rules_manifest.yaml` 同步。

### Q-020 上锁：三煞不做宫级扩展（不加字段，加测试）

- `sansha_of` docstring 增图表明写：亥(322.5–337.5)/子(352.5–7.5)/丑(22.5–37.5) 之间
  留有空档 337.5–352.5°＝**壬山**；按八宫并集会扩到 9 山过宽，"按三山精确匹配"则壬山不算。
  **这是概念层不自洽，不是实现遗漏**，故不加 `hit_palace`。
- 锁定测试 `TestSanshaScope`（4 项）：三山必须命中；**壬山必须不命中**；
  三煞事实**不得出现** `hit_palace`/`palace_mountains`。
  没有这把锁，下一个"好心"的开发者会把它当漏判补上。

### Q-021 解耦：兼向阈值变成数值口径（默认不变）

- `CaliberSpec` 增 `params` 字段，承载**数值型**口径；新增 `calibers/jianxiang.yaml`
  两组口径（`zheng6_jian45`＝3.0° 默认 / `zheng9_jian3`＝4.5°）。
- `build_context` 读口径取 `threshold_deg` 传入 `jian_xiang`，并在 `site.jian_caliber`
  与 `site.jian_threshold_deg` 回显；`_day_key` 纳入口径名。
- **默认值保持 3.0，行为零变化**（金标准案例两说结论一致，故不受影响）。
  师傅裁定后改 config 即可，不用改代码、不用重跑测试。
- 测试 `TestJianxiangCaliber`（5 项）：默认 3.0；偏 3.5° 的坐向默认判「兼亥」、
  切到 4.5° 口径改判正针且 `shan_jia_zhi` 变 `None`；口径在 manifest 回显；非法口径报错。

### 未做（明确记录，避免被当成遗漏）

- **天星 4 条规则未改 `engine_eligible=false`**。它们当前 `severity: 可用`，
  只进 positives（可影响 `TIER_PREFERRED`）。改成不投票属**结论强度变更**，
  按新增的硬禁止第 8/9 条须走影子路径（先观察一版再裁定），不宜顺手动。
  已登记为下一轮 C 迁移的独立项。
- 75 条规则的 `verdict_type` 显式标注（当前 loader 允许 `None`＝"迁移期允许"）。
  属纯元数据、行为中性，可与上述天星项合并成一次迁移 PR。

### 第二失败源：`dead_rule_scan` 的超时余量太薄（独立于上面的并发写入）

这一条在上一版里被我写成"顺带一提的环境观察"，位置错了——它是**独立且会叠加的失败源**：

| 事实 | 数值 |
|---|---|
| 扫描窗口 | 5 事项 × 3 命主 fixture × 3 年 × 12 月 × 5 日 × **11 坐向** ≈ **29,700** 次 `build_context` |
| 单次实测 | **129.6 s**（此前只有 `>120 s` 的粗估，因为被 120 s 的工具超时打断过） |
| 测试给的超时 | 600 s（余量 ≈ 4.6×，看起来够，但机器上再有第二个大进程就不是了） |
| pytest 观感 | 超时与断言失败**都显示为 `FAILED`** —— 分不清"产品错了"还是"机器慢了" |

**处置一：结果缓存（129.6 s → 0.13 s，输出逐字节一致）**

- 键 = 工具自身 + 全部规则 YAML + 基线 + manifest + school_policy + 各包 `src/**/*.py`
  的 `(路径, 大小, mtime_ns)` + 窗口常量 + Python 版本。**任一输入变化即换键**，
  所以"改了规则却读到旧结论"不可能发生。
- 缓存落 `out/.cache/dead_rule_scan/<fp>.json`（`out/` 已被 .gitignore 忽略），
  原子替换写入；损坏/形状不对一律当**未命中**（宁可重算 130 s，不可拿错结果）。
- `--update-baseline` 与 `--no-cache` 直接绕过缓存。
- 反证测试 `tests/unit/test_dead_rule_scan_cache.py`（9 项）：改规则文件→键变、
  改窗口常量→键变、改引擎源码→键变、缓存损坏→未命中、缓存目录必须在 `out/` 下。

**处置二：探针/CI 区分 `TIMEOUT` 与 `FAILED`**

`tools/determinism_probe.py` 的退出码现在是判据：

| 码 | 含义 | 该做什么 |
|---|---|---|
| 0 | 指纹一致 | 通过 |
| 1 | **PRODUCT_FAIL**：跨 seed 指纹不一致 | 查产品 |
| 2 | **ENV_SUSPECT**：耗时 > 基线中位数 2× | 查机器（并发进程/换页），**不得**判产品不确定 |

- 新增 `--gate [seeds]`（默认 `0,1,2,3`）：一条命令跑完多 seed 比对，
  输出 `DETERMINISTIC: <指纹>`；不必再手写 shell 循环。
- 耗时基线滚动保存 `_BASELINE_SAMPLES=20` 个样本取中位数，落 `out/.cache/determinism_baseline.json`；
  基线缺失/损坏按首次运行处理（**不能**因为基线坏了就报 ENV_SUSPECT）。
- 测试 `tests/unit/test_determinism_gate.py`（9 项）：慢→2、快→0、损坏基线→0、
  单 seed 无效、门禁真跑两 seed 一致。

### 取证补充：写入者画像（内容级证据，不只是 mtime）

上一版只用了 mtime，这一轮补了**内容级**证据与时间线：

| 证据 | 结论 |
|---|---|
| `git log --all --since`、`git reflog`：HEAD 仍是 `64f5be5`（06:27 那次提交） | 会话期间**没有任何 git 写入**（无提交/无 reset/无 stash 变动） |
| `git worktree list`：仅 1 个 worktree；无 `.git/index.lock` | 不是多 worktree/锁竞争 |
| `tests/unit/test_rule_verdict_type.py` 在会话开始时的 `find` 清单里**不存在**，00:05:23 出现 | 内容级新建，不是 mtime 刷新 |
| `models.py` 新增 `effective_verdict_type` 属性；`Makefile` gate 新增 `tools/check_no_aggregate_score.py` | 写入内容与本路线图（A 的"禁综合分" + C 的 verdict 契约）**同向且连贯** |
| `.codeartsdoer`(.16:07) / `.zwork`(.11:41) / `.arts`(.15:26) 均数小时未动 | 不是这些工具在活动 |
| 00:12 取内容 md5 基线 → 00:16 复检：6 个可疑文件 md5 **全部未变**，mtime 停在 00:08:52 | 写入是一段**集中突发**，之后停止 |

**结论**：是一次**有主题、成体系的并行编辑**（新增 C 契约测试 + verdict 推断属性 + gate 钩子），
不是随机损坏、不是同步工具触碰、也没有走 git。最可能是另一个 agent 会话在同一工作树上
按同一份 A/C 路线图作业。**`ps`/`lsof` 在沙箱内被拒（operation not permitted），
进程身份无法由本会话确认**——需人类执行：

```bash
ps aux | grep -E "python|pytest|agent|cursor|claude" | grep -v grep
lsof +D /Users/panshi/Documents/trae_projects/风水/zeri 2>/dev/null | grep -vE "\.git/|__pycache__"
```

**在身份确认前不合 C**（按用户裁定）。本会话已停止对 6 个热文件的写入，
只动 `tools/*` 与新增测试文件。

## [0.6.1] - 2026-11-02

主题：**只审「死规则」那一层** —— 起例固定、结果唯一、没有派别辩解空间的排盘计算。
本轮不动任何规则的 `status`，不动任何权重，只修「取错输入」和「算错粒度」，
并把两条埋在派别数据文件里的固定起例提升为一等事实。

### 修复（P0，算错而非算不出）

- **年五黄与年紫白互相矛盾（方位相反）**：`shensha.wuhuang_year` 直接把**公历年**
  当紫白年用，而立春（2/3–2/5）才是紫白的换年点。后果是每年 1 月 1 日至立春之间，
  `facts.wuhuang.year` 取到的是**下一年**的入中星，与同一张盘上的 `facts.zibai.year`
  恰好相差两位五、方位相反。以 2027-01-15 为例：年紫白仍属 2026（一白入中、五黄在离/正南），
  旧实现报 2027（九紫入中、五黄在坎/正北）——一南一北，结论完全反。
  现改为 `wuhuang_year_of_date()` 唯一入口，紫白年由 `zibai.zibai_year_of` 判定，
  与年紫白同源；`_FLY_ORDER` / `_year_center_star` 两份重复实现一并删除，只留 `zibai` 一份。
- **四废日按公历月取季**：`registry._get_season` 用 3-5/6-8/9-11/12-2 判四季，而四废口诀
  「春庚申辛酉、夏壬子癸亥、秋甲寅乙卯、冬丙午丁巳」以**四立**为界。故立春（2/4）到 3/1、
  立冬（11/7）到 12/1 之间的日课会整段取错季节、查错表。改为按节气月支判季
  （`_season_of_month_zhi`）。实证：2027-02-10 庚申（寅月）旧实现查冬表 → 漏判，
  现判四废；2027-11-23 丙午（亥月）旧实现查秋表 → 漏判，现判四废。

### 新增（固定起例，纯结构事实，不进 severity）

- **建除十二神**提升为一等事实 `facts.jianchu.{day,hour}`（原先是 `facts.donggong.jianchu`，
  且董公 JSON 一缺就整段变 `None`——而建除与董公派其实无关）。位次公式
  `(目标支序 − 月建支序) mod 12`，唯一入口 `core_symbol/jianchu.py`。
- **十二黄黑道（青龙十二神）**新增 `facts.huangdao.{day,hour}`：原先系统只认「勾陈」一颗
  黑道星，既答不出「今天是青龙还是白虎」，也答不出「这个时辰是不是黄道时」。
  起例「子午临申、丑未戌上、寅申加子、卯酉归寅、辰戌龙位、巳亥午中」起青龙顺行十二神。
  **黄/黑分组不入事实层**（那是吉凶断言），只导出 `HUANG_DAO_STARS` / `HEI_DAO_STARS`
  两张参考表供规则层用 `in` 表达。
- **交叉校验**：新起例推出的勾陈位与既有 `donggong_gouchen_heidao.json` **逐月 12/12 吻合**
  ——两张独立录入的表彼此自洽（不等于已取得原典）。

### 变更（只加字段，不改规则）

- `facts.wuhuang.year` 增 `zibai_year` / `palace_mountains` / `hit_palace` / `hit_palace_facing`；
  `hit_mountain` 语义**保持不变**（仍是"宫心那一山"），以免规则行为被动漂移（QUESTION Q-018）。
- `facts.donggong` 增 `heidao_star`（十二神名）；`is_heidao` 语义不变（仍为"勾陈日"，QUESTION Q-019）。
- `facts.tiaohou` 去掉裸 `except Exception`：数据文件缺失时 `applied=None` 并写明原因，
  不再把"文件坏了"伪装成"该格无调候"。
- 无用事日时 `facts.wuhuang.year.*` 的命中字段给 `None` 而非 `False`——
  三值逻辑下得到 unknown，规则降级为存疑，不会伪装成"没有命中"。
- `mountain.__all__` 补 `jian_xiang` / `ZHI_MOUNTAIN_INDEX`（原先定义在模块内但对外不可见）；
  `jian_xiang` docstring 与默认阈值自相矛盾（写 9° 正针、却用 3.0 阈值）已澄清，
  两说登记为 QUESTION Q-021，**默认值不变**。

### 测试

- 新增 `tests/unit/test_paipan_fixed.py`（28 项）：建除两条恒等式（建日=月建日、
  破日=月破日）逐月遍历、黄黑道 12/12 勾陈交叉校验、五黄立春前后换年自洽、
  五黄宫级命中覆盖庚辛、四废季节两个"旧口径必错"的日期、时家逐时重算不串味。
- 全量：`pytest` 全绿；`rules lint` 通过（无引用/签名/结构问题）。

### 已知问题（未修，需环境或人类介入）

- **测试套件偶发非确定（未定位）**：本轮共跑 12 次全量 `pytest`，观测到 2 次失败，且
  **两次落在不同测试**——`test_engine.py::test_no_hit_means_ok_but_unknown_keeps_needs_review`
  报 `state=不可用`（预期"可用"，即某条否决规则在无命中时仍触发），以及
  `test_required_and_negative.py::TestAdr0014EvidenceCap::test_lint_check_id_groups_exact_sets`
  的子进程 `rules lint` 输出集合比对失败。两者单独跑、按目录组合跑均 8/8 复现不出；
  固定 `PYTHONHASHSEED=0` 连跑 2 次全绿，之后随机种子连跑 4 次也全绿——**样本不足以定因**，
  故只登记不修，避免用"猜一个原因"换掉真实原因。
- 初步判断方向（供下一轮排查）：两处都涉及"跨调用共享的可变状态或集合遍历序"。
  建议的取证方式：全量跑 N 次，失败时打印 `ev.per_school[*].vetoes` 的 rule_id 与
  `groups` 的实际集合差（当前断言消息吞掉了实际值，需要先改断言的消息体——属测试增强，
  须单独提交）。这与本项目"同输入必同输出"的红线直接相关，优先级高于任何新功能。

## [0.6.0] - 2026-11-02

主题：**把“躺在盘上的模块”接进引擎** —— 紫白四盘（含时盘）、二十八宿值日、天德/月德/天赦。
本轮全部为「事实层 + 口径 + 规则」的增量，**没有任何一条规则升级为已考证**。

### 修复（P0，一致性：死模块 + 文档与代码互相打脸）

- **`zibai.py` 是死代码**：`derive_zibai_facts` 自 Phase 10 写好后**从未被调用**，
  `facts.zibai` 不存在、无任何规则可引用；与此同时 `coverage_gaps.yaml` 写“紫白日/时未实现”、
  README 写“未实现”，三处状态互相矛盾。现接入 `derive_facts`（年/月/日）+
  `overlay_hour_facts`（时），并改写缺口条目为「日盘起元口径未裁定」（`GAP-ZIBAI-DAYYUAN`）。
- **时盘必须在候选级重算**：日级缓存键不含时柱（0.5.0 的 P0 形态）。
  `derive_zibai_hour` 抽成唯一入口，阴阳遁由日盘结果传回，避免“同日子时星串到午时”。
  回归护栏：`test_hour_plate_differs_across_hours_same_day`（子时六白 / 午时九紫）。

### 新增（Phase 11）

**紫白四盘接入**
- `facts.zibai.{year,month,day,hour}`：入中星、九宫分布、五黄/二黑宫位、坐山所得星、五黄是否到山。
- 口径 `zibai_fly`（顺飞/逆飞），只作用于日/时盘；年/月盘恒顺飞（通书共识）。
- 规则 4 条：`PUB-ZIBAI-MONTH/DAY/HOUR-001`（五黄到山，慎用）、`PUB-ZIBAI-JI-001`（年紫白四吉到山，推荐）。

**二十八宿值日**
- `core-symbol/core_symbol/xiu.py`：七元起宿（一元甲子起虚），锚点 `1996-01-28`
  （甲子日 + 星期日 + 虚宿，三重校验），公式 `宿序 = (10 + 距锚点天数) mod 28`。
- **机器自校验**：宿之七政（木金土日月火水，按宿序 mod 7）必须等于当日星期；
  逐日扫 1900-2100 共 73,414 天**零违例**。表错一位即在此暴露。
- 外部对算：2026-11-02 = 毕、2027-07-11 = 昴，与三个黄历站点各自一致。
- 规则 2 条：`PUB-XIU-XIONG-001`（慎用）/ `PUB-XIU-JI-001`（可用），吉凶标签取《玉匣记》
  十四/十四粗标签，`notes` 明写“粗化不等于精确”。

**吉神表**
- `core-symbol/core_symbol/jishen.py`：天德（干或卦宫）、月德、月德合、天赦。
- 口径 `tiande_guaxiang`（整宫并集/渊海单支/考原单支）：两说在卦宫层面一致，
  分歧只在“取单支还是整宫”，故默认整宫，另两说保留并在报告回显。
- 规则 4 条：`PUB-TIANDE-001`、`PUB-YUEDE-001`、`PUB-YUEDE-HE-001`、`PUB-TIANSHE-001`；
  一律 `hard_veto=false`，**不进否决层**（《协纪辨方书》有“虽吉星不能解”之文，专指岁破）。

**报告**
- 新增「盘面事实（值宿 / 紫白 / 吉神，非吉凶）」节：无规则命中时也展示值宿、四盘入中、
  五黄到山、本月德位。节末固定桥接说明“结构/盘面确定 ≠ 结论确定”。

### 变更

- `rules_manifest.yaml`：75 → 85 条；`待考证` 63 → 73；`public` 47 → 57。
- `coverage_gaps.yaml`：删除「紫白日/时未实现」（已闭环），新增
  `GAP-ZIBAI-DAYYUAN`（日盘起元口径）与 `GAP-XIU-SHISHI`（值宿时禽 + 逐事项宜忌）；
  机器行由 8 条变 9 条，对应的金标准断言同步。
- `tools/gen_rules_phase11.py`：本轮 10 条规则 + 20 个 RT 向量的一次性生成器（产物入库）。

### 踩坑记录

1. **RT 向量的 overrides 多套了一层 `facts:`**：`_overrides` 把 `facts.<path>` 拆成
   `root="facts"` 后又返回 `{"facts": {root: node}}`，实际写成 `facts.facts.*`。
   后果不是报错，而是**20 个向量全部静默 MISS**（路径取值落到基准值 False）。
   教训与 AGENTS「补丁必须 fail-fast」同源：生成器里加 `assert root == "facts"` 与回读断言。
2. **`_strip_hits` 夹具必须跟上事实面**：新增规则后金标准 ctx 自带命中（昴为凶宿、年紫白一白），
   “无命中→可用”的测试随即名不副实。扩展夹具时给值宿用了哨兵值（28 宿非吉即凶，无中立值）。
3. **新规则在 `--allow-unverified` 下进“演示命中”而非 positives**：这是 ADR-0014 决策 3 的
   既有语义，不是漏接；报告里能看到规则、解释与出处。

### 测试锚点

| 结论 | 锚点 |
|---|---|
| 值宿锚点三重校验 | `tests/unit/test_xiu.py::TestAnchor::test_anchor_is_jiazi_sunday_xu` |
| 星期恒等式 1900-2100 零违例 | `tests/unit/test_xiu.py::TestWeekdayInvariant::test_no_violation_1900_2100` |
| 外部黄历对算 | `tests/unit/test_xiu.py::TestExternalCrossCheck` |
| 月紫白口诀表 | `tests/unit/test_zibai_facts.py::TestMonthPlate::test_koujue_table` |
| 时盘跨时辰不串味 | `tests/unit/test_zibai_facts.py::TestDayHourPlates::test_hour_plate_differs_across_hours_same_day` |
| 口径切换只动日/时盘 | `tests/unit/test_zibai_facts.py::TestCaliber::test_ni_flips_day_and_hour_only` |
| 天德 12 月表 = 口诀 | `tests/unit/test_jishen.py::TestTianDe::test_table_matches_koujue` |
| 天德两说并集 == 整宫 | `tests/unit/test_jishen.py::TestTianDe::test_gua_calibers_cover_same_gong` |
| 月德只取阳干 | `tests/unit/test_jishen.py::TestYueDe::test_only_yang_stems` |
| 规则库计数与向量引用 | `zeri rules lint`（85 条 / 20 个新向量全部存在） |

### 已知限制（本轮不实现）

- 日盘起元：符头法未实现（`GAP-ZIBAI-DAYYUAN`）。
- 值宿时禽、值宿逐事项宜忌（`GAP-XIU-SHISHI`）。
- 乌兔太阳、河洛理数、奇门/六壬：按原登记不动。
- 全部 10 条新规则 `status: 待考证`、`citation.quote: null`——补原文与签名前不产生可发布结论。

## [0.5.0] - 2026-11-02

### 修复（P0，正确性：跨时辰事实串味）

- **`build_context` 的事实缓存键缺时柱**（真实 bug，非测试问题）。
  - 症状：同一天的 12 个时辰候选共用「当日首个子时」算出的 `facts`，
    14:00 的日课会拿到 00:00 的刑冲害关系。表现是金标准案例（乙未时）在跑过
    全年生成后突然丢失「三未重复」结构判定，反而多出不相干的害/刑。
  - 根因：缓存注释写「derive_facts 不含时辰参数」，但 `derive_facts` 收到的是
    **四柱**（含时柱），`facts.structure`（刑冲害破合/重复计数/三合局）、
    `facts.xunkong.hits`、`facts.tongguan`、`facts.sanhe_ju` 都随时支变化。
  - 后果：生成器给出的 tier 与结构判定按「当日首个子时」计，**跨时辰结论全错**；
    更隐蔽的是 `test_brute_force_matches_sampled` 因暴力对照走同一缓存而「一致通过」，
    形成假阴性。
  - 修复：键改为四柱全名（`candidate_facts`），并把注释改成「键必须含时柱」。
    实测 `derive_facts` 单次 ≈0.09 ms（星历/玄空内部按日 lru_cache），
    4380 候选的额外代价 ≈0.4 s。

### 新增（Phase 9：斗首五行）

- **`core-symbol/core_symbol/doushou.py`**：二十四山斗首五行表（≠正五行）、
  十干化气（五运）、五星定位（元辰/贪狼/廉贞/武曲/破军）、番化诀、
  三元格/三武格、得位（五行寄生十二宫）。
- **斗首规则包 6 条**（DS-HUAQI v2 + DS-SANYUAN/DS-SANWU/DS-POJUN/DS-LIANZHEN/DS-DEWEI）。
  - `DS-HUAQI-001` v1 用「天干五合」近似化气是**错误建模**，v2 改为查真化气计数。
- **`reference` 层**（`school_policy.layer` 新增取值）：斗首 `enabled: true` 但
  **不进默认路由**——spec §5 的「五派输出」是逐字契约，且斗首吉凶强度未考证，
  不应直接改 tier。用户显式 `schools=("doushou",)` 才评估。
- **口径 `doushou_tu_changsheng`**：土行长生位「申（土寄坤）/寅（土寄艮）」两说，
  默认 shen，报告强制回显，两说对土行得位可给出相反结论。
- **前端**：`packs/doushou.ts` + `DayDetail` 参考层表格（只给星名与生克，不给吉凶着色），
  `DayEvaluation.doushou` 与五派并列但不进仲裁权重。

### 变更

- `rules_manifest.yaml`：70 → 75 条；修正两处历史笔误（`sanhe` 4 条从未登记、
  `tianxing` 缩进错位成顶层键）。
- `dead_rule_baseline.yaml`：斗首 6 条登记为 `reference_layer_not_routed`
  （不是 unknown 门控，原因不同）。

### 已知限制（本轮不实现，已登记 coverage_gaps）

- **紫白日/时**：三元日紫白须以符头定上中下元，与「甲子日一白顺行」简法结论不同，
  未取得可核抄本前不实现（年紫白已有）。
- **乌兔太阳**：排山图/截法图排布未见可核抄本，口诀转述互相矛盾。
- **奇门/六壬**：用神取法决定结论，属占断体系，超出「可审计可反驳」定位。
- **河洛理数**：配卦口径未裁定，且与玄空大卦部分重叠。

## [0.4.0] - 2026-11-01

针对第三轮评审的 P0：**必需集准入与可判定闭合**、**publishable 语义边界**、
**负向用例与验收信号**、**两轴组合边界**。

### 破坏性变更

- **必需集结构重写**（ADR-0012）：`required_rules.yaml` 改为
  `default.core` + `default.person_dependent` + `overrides[task_kind]`。
  - 修造 10 条（全 `hard_veto`），有命主时 12 条
  - 嫁娶/纳采 只剩 2 条（四离四绝）—— 12 类共用一组是错的
- **`ASSERT-REPEAT-001` 移出必需集**（选 A）：它是 `severity=慎用`、`hard_veto=false`，
  按准入条件 1 本不该进集；且"三见为滞"来源性质存疑，不宜作发布门槛。
- **`required_blockers` 语义收紧**：未考证的必需规则**即使求值为 False 也算阻塞**
  （"不犯"的结论基于未考证条件，不可作发布依据）。
  基准案例现在显示"必需集 10 条，已可判定 0 条"，而不是之前的"10/10"。

### 新增

**必需集准入四条 + 可判定闭合 lint**
- `_check_required_set()`：校验 hard_veto / target / school / person 依赖分组 / 事项覆盖
- 违反报 `required_set_unresolvable` 并列出阻塞链

**publishable 语义边界（安全底线）**
- `required_rules.yaml` 注释与报告显式声明"可发布 ≠ 可用"
- 报告新增「约定回显」节（ym_time_ref / hour_time_ref / day_boundary 组合）
- 报告「结构判定」节加桥接说明："结构确定 ≠ 结论确定"
- 报告「确定命中」空表加状态说明（"当前无"不等于"没问题"）
- manifest 显示 input_hash / facts_hash 前 8 位，便于人工对比两次运行

**负向用例与验收信号（不依赖真实考证）**
- `tests/golden/test_required_and_negative.py`：
  - 合成已考证否决规则 → 断言"确定命中"/`不可用（确定）`/`REJECTED`
  - 合成待考证规则 → 断言只渲染"演示性不可用"
  - **把 10 条必需规则全部替换为已考证 → `publishable is True`**（验收信号）
- `TestRequiredSetMeta`：每条必需规则必须 hard_veto / 非 hour / 非参考层 / 不依赖 person

**两轴组合边界**
- `test_mixed_year_changed_day_not`：2021 立春 22:58，民用时 23:10 + 真太阳时 22:29
  → **年柱已换（辛丑）、日柱未换（壬午）** 的合法组合
- 全真太阳时 → 年柱庚子；全民用时 → 年柱辛丑 + 日柱癸未
- 报告「约定回显」同时列出两条基准

**变异矩阵分级**
- `--level core`（10 个，PR 门禁）/ `--level full`（26 个，nightly）
- 自动写 `docs/mutation-report.md`（存活列表留档，存活即失败）
- 容量目标合并为单一 2s（删除 3s 阈值，避免两个数互相矛盾）

### 修复

- **规则选择缓存串味**（真实 bug）：`_select_cached` 的 key 只用 `ruleset.version`，
  动态构造的 RuleSet 复用同一 version 时，合成规则被带到后续评估。
  → key 加入 `ruleset.rule_ids`（预计算元组，避免 456k 次字符串操作开销）。
- **`RuleSet.rule_ids` 预计算**：性能从超预算恢复到 1.7s 量级。

### 已知限制

- 必需集 10 条全部待考证 → `publishable` 仍为 false（正确状态）
- 日级事实缓存未做（性能余量约 15%）
- `remedy_fields` / `--explain-missing` 未做
- 单规则隔离用例只覆盖变异暴露的缺口，未做全量 52 条
- CLI JSON schema 测试未加

## [0.3.0] - 2026-11-01

针对 2026-11-01 第二轮评审的 P0/P1 改造。核心：**定义级不再携带吉凶 severity**、
**publishable 基于必需集**、**时间基准可拆分**、**变异矩阵扩到 26 个**。

### 破坏性变更（行为变更，非纯 bugfix）

- **定义级 severity 只能是「记录」**（ADR-0009，推翻 ADR-0007 的 severity 设计）。
  10 条 `DEF-*` 从 `慎用/可用` 改为 `记录`，**不再进入 strong_avoid、不影响 tier**。
  对应吉凶主张拆为 8 条 `ASSERT-*`（待考证）。规则 44 → **52**。
- **默认时间基准回到 `civil`**（ADR-0011）：v0.2 曾把四柱统一到 `hour_ref`；
  v0.3 拆成 `ym_time_ref` / `hour_time_ref` 两个独立配置，默认 `auto`（= 跟随
  `use_true_solar_time`，默认 False 即全民用时）。混合口径成为可选项而非硬编码。

### 新增

**定义级 severity 白名单（P0）**
- 新增 severity 值 `记录`（定义级专用，不在吉凶序列内，`SEVERITY_ORDER = -1`）
- 加载期三条硬校验 + `rules lint` CI 兜底
- 8 条 `ASSERT-*`：自刑为凶 / 相冲为凶 / 三刑为凶 / 六害为凶 / 相破为凶 /
  三见为滞 / 旬空为凶 / 干冲为凶（全部 `待考证`，`citation.quote: null`）

**报告措辞三分（P0）**
- `participation` 新增 `演示`：`--allow-unverified` 下命中的待考证规则标为"演示命中"
- 结论措辞：`不可用（确定）` / `演示性不可用（不作为排除依据）` / `存疑` / `可用`
- 否决项表格分「确定命中」与「演示命中」两组
- 「存疑」给出原因分解：强忌 n ｜ 冲突 n ｜ 未知 n

**必需规则集与 publishable（P1，评审强调"别跳"）**
- `core-rule/config/required_rules.yaml`：14 个事项的必需规则（修造等 12 项共用同一套 10 条）
- `publishable` 改为"必需集全部可判定 + 无冲突 + 非 REJECTED"，非必需 unknown **不阻塞**
- 报告新增「必需规则集：共 10 条，已可判定 9 条」+ 未可判定项清单
- **验收信号**：修造只差 `ASSERT-REPEAT-001` 一条原文即可第一次 `publishable=true`

**时间基准拆分与 fact_hash（P0）**
- `CalendarConfig.ym_time_ref` / `hour_time_ref`（`auto|civil|true_solar`）
- 年/月柱用 `ym_ref`，日/时柱用 `hour_ref`；**日柱换日跟随 `hour_ref`**
- `fact_hash` 纳入完整约定（日界/时间基准/口径），避免"同 fact 不同口径"误判一致
- `tests/golden/test_boundary_and_convention.py`：8 个边界用例（含真太阳时前后移导致换日翻转）

**变异矩阵扩到 26 个（P2）**
- 覆盖：算子边界（in/gte/between/count_gte/same_group kind）、三态转换、tier 分支、
  冲突检测、unknown 分类、定义级白名单、publishable 必需集、演示标记、
  节气黄经、置闰、五虎遁/五鼠遁、旬空表、纳音表、二十四山顺序、分歧度公式、排序方向
- **过程中又发现 6 个测试缺口**（publishable 必需集短路、unknown 分类串味、
  same_group kind 被忽略、二十四山只抽查首尾、TIER_RANK 顺序、演示标记无断言），已补测
- 现 **26/26 全部被抓住**

**CI 增补**
- `rules lint` 新增：必需规则引用完整性、定义级 severity 白名单、规则清单一致性
- `core-rule/config/rules_manifest.yaml`：52 条（42 待考证 + 10 定义级）

### 修复

- **四柱时间基准**：v0.2 的"统一到 hour_ref"改为可配置的两轴（见 ADR-0011），
  默认回到惯例口径；日柱换日仍严格跟随 `hour_ref`（同一量同一基准）。
- **`_convention_hash` 抽出**：供 engine 与测试复用，避免两处逻辑漂移。

### 已知限制

- 断言级 42 条仍 `待考证`；修造链路差 1 条（`ASSERT-REPEAT-001`）即可 publishable
- 日级事实缓存未做（性能余量约 7%，1.86s/2s）
- `loose` 档仍无 CLI 入口
- 必需集选取本身是人的判断（Q-011 待确认）
- 三级剪枝、FastAPI/PWA（M10）未实现

## [0.2.0] - 2026-11-01

针对 2026-11-01 评审意见的十条改造。核心目标：让已有成果**可见**、让结论**可信**、防止**回退**。

### 新增

**定义级规则分层（ADR-0007）—— 评审第 1 条**
- 新增 `status: 定义级` 与 `citation.kind: spec|classic`，区分"干支算术推论"与"吉凶断言"
- 10 条结构规则迁移为 `DEF-*`（自刑/六冲/三刑/六害/相破/重复/旬空/干冲/三合/山家三合）
- `Evaluation.structural` 独立字段 + 报告「结构判定（定义级，已确定）」节
- 加载期三条硬约束：`citation.kind=spec` + 规格条款 + 不得为硬否决（防"断言伪装成定义"）
- 规则总数 42 → 44（34 待考证 + 10 定义级），测试向量 84 → 88

**unknown 三分类（评审第 4 条）**
- `missing_input` / `caliber_undecided` / `unverified_rule` + 每条的 `remedy`（解除条件）
- `vectors.unknown_by_reason` 分开统计；报告「未知」节按原因分类并给出行动指引

**无解 / 无结论区分（评审第 7 条）**
- `NoSolutionReason` 三值：`all_rejected` / `no_conclusion_pending_verification` / `constraints_conflict`
- `Evaluation.publishable` 与 `GenResult.is_publishable` 作为布尔位进 JSON
- 报告首行显式标注"本次无结论（非无解），不得当作该窗口无可用日"

**冲突拆分（评审第 2 条）**
- 新增 `rule_conflict`（同一派内两条规则互相抵消），携带 `rule_a/rule_b/severities/citations`
- 与 `state_divergence`（派别间不一致）语义分离，不再混用
- 各派记录 `fact_hash`，不一致时引擎直接抛错（防分歧度被输入差异污染）

**口径注册表（评审第 3 条）**
- `core-rule/config/calibers/{sansha,nayin}.yaml` + `CaliberRegistry`
- 三煞：`direction_group`（方位组，标"有争议"）vs `named_sansha`（判到劫/灾/岁，标"待考证"）
- 纳音：`undecided`（默认，不推断）/ `chuanshan` / `fenjin` / `zhengzhen`
- 未裁定口径给出**对比式提示**：每个可选值 + 状态 + `requires`（缺什么表）
- 报告「口径回显」节强制展示；CLI `--caliber key=value`

**稳健集 / 敏感集（评审第 5 条 / 建议 ①）**
- `--robustness`：坐向 ±angle_uncertainty + 真太阳时 + 日界 扰动矩阵
- 输出稳健集（state 不变）/ 敏感集（翻转 + 触发原因）+ `radius_deg`

**strictness 三档语义 + severity 按派别覆盖（评审第 4 条）**
- `strict`：断言级慎用升级为否决；`normal`：存疑；`loose`：降为提示
- `severity_overrides: {school: severity}`，加载期校验不得把否决降成"推荐"
- ADR-0008 记录与评审建议的差异（normal 保留"存疑"而非降到 ACCEPTABLE）

**节气回归面与边界交叉（评审第 6 条 / 建议 ②）**
- `tests/golden/test_solar_terms_regression.py`：11 个权威锚点（±2 分钟）
- 1900-2100 每 10 年 × 24 节气**求解器自检**（代回黄经偏差 < 1e-4°）
- 1900-2100 立春**回归年线性**校验（相邻年差 365.2422±0.2 天，抓算法失稳）
- 立春 ±10 分钟 × 日界(早/晚) × 真太阳时(开/关) **交叉用例**

**变异测试抽查（评审第 8 条 / 建议 ④）**
- `tools/mutation_check.py`：8 处定点变异（in→nin、>=→>、between 边界、自刑表塞"未"、
  三煞方位错位、禁用不判不可用、日柱偏移、unknown 不拉 tier）
- 首轮发现 **2 处存活**（between 边界、unknown 拉 tier），已补测；现 8/8 全部被抓住

**性能与门禁（评审第 9/10 条）**
- 规则选择预索引（`_SELECT_CACHE`，key 含 ruleset.version）
- `tests/bench/bench_history.jsonl` 基准追踪 + 回归阈值（历史中位数 1.5×）
- 新增「已考证模拟」压测（`allow_unverified=True` 全规则参与，阈值 3s）
- 规则清单 `core-rule/config/rules_manifest.yaml` + `rules lint` 校验总数/状态/派别分布
  （防"文档说 44 条、磁盘 52 条"的漂移）

### 修复

- **四柱时间基准不统一**：真太阳时开启时，年/月柱用民用时、时柱用真太阳时，内部矛盾。
  现四柱统一基于"命理时间"（`hour_ref`）。由 `test_true_solar_time_shifts_year_boundary` 守住。
- **`jie_before` 全量排序**：每次遍历 3 年 72 节气并排序 → 改为只查本年/上年（性能）。
- **`stable_hash(ctx)` 逐规则调用**：131k 次 JSON 序列化 → 每候选一次。
- **`_term_dates` 未缓存**：每候选重建 24 项 dict → `lru_cache`。

### 已知限制

- 断言级 34 条仍 `待考证`（缺原文），`publishable` 恒为 false —— 这是正确状态
- `loose` 档无 CLI 入口（风险高，需显式加参数）
- 性能余量约 7%（1.86s / 2s），优化路径：日级事实缓存（未做）
- 三级剪枝、FastAPI/PWA（M10）仍未实现

## [0.1.0] - 2026-11-01

首个可运行版本。覆盖 M0-M9（M10 服务化未实现）。

### 新增

**事实层 core-time**
- VSOP87D 截断太阳视黄经（L0 64 项 … L5 1 项）+ 章动 + 光行差 + FK5 修正，精度 < 5″
- 节气牛顿迭代反解（24 节气，容差 0.5 s），实测与权威历书差 ~15 s
- ΔT 锚点线性插值（Espenak & Meeus）
- 真太阳时（经度时差 + 均时差）
- 四柱：年界（立春/正月初一）、月界（节气/农历月）、日界（子初/子正）全部可配置
- 农历定朔定气 + 无中气置闰，正确处理闰十一月（2033 闰冬月已验证）

**符号层 core-symbol**
- 干支关系全表（三合/三会/六合/六冲/六害/三刑/相破/自刑/半合）
- 纳音（60 项）、旬空（六旬）
- 二十四山、兼向判定（3° 阈值）、分金槽位（每山 5 槽）
- 派生事实注册表：三煞/太岁/岁破/月破/年五黄/四离四绝/旬空（提供），
  月五黄/阴府/都天煞/伏兵大祸/天地官符/大小月建/杨公忌/重丧/三丧/妨翁姑/妨父母（不提供）

**规则层 core-rule**
- DSL：`all/any/not` + 12 算子 + 三值逻辑（Kleene）+ 深度限制 + 命名空间白名单
- 生命周期状态机（5 态 + 迁移表 + 签名要求）
- 加载期校验：字段/枚举/条件树/引文完整性/tests 数量/rule_id 格式
- 派别策略与事项模板（24 项）全部数据化
- 42 条规则 YAML（全部 `待考证`）+ 84 条规则级测试向量

**判定层 core-eval**
- 三态判定（唯一权威定义）+ 分层向量 + 四级 tier
- 派别并列（`per_school`，不合并分数）
- 三类冲突检测（verdict_conflict / state_divergence / policy_divergence）
- 分歧度公式（`1 - 众数频次/派数`，口径固定）
- 敏感性分析（真太阳时/日界/年界/坐向 ±3°）
- 分层排序 + Pareto 前沿
- 独立结构检测器（自刑仅辰辰/午午/酉酉/亥亥，未未不是自刑）

**应用层 app-zeri**
- CLI：`verify` / `gen` / `rules lint` / `rules diff` / `cases run`
- 复核器、生成器（全量评估 + 无解说明）
- Markdown/JSON 报告 + manifest（输入哈希/规则库版本/引擎版本/历法口径）
- 案例运行器（四份报告 + Cohen's kappa + 打乱对照）
- 输出 JSON Schema + 极简契约校验器

**工程**
- 438 个测试（单元/属性/金标准/契约/性能），覆盖率 83%
- 金标准案例 GS-2027-0711（四柱/三合扶山/三未非自刑/阴府 unknown/tier 非 PREFERRED）
- CI 门禁：测试 + 覆盖率 + 规则 lint + status 签名 + 无网络扫描 + 性能预算
- 6 份 ADR + 9 项 QUESTION 登记

### 修复（开发期踩坑，记录以防回归）

- **均时差公式系数混用**：Meeus 28.3 的 L0 有"每儒略世纪 36000.76983°"与
  "每儒略千年 360007.6982779°"两个版本，初期混用导致 EoT 偏差约 400 分钟
  （真太阳时把 23:30 算成 15:30）。已修正并在 `ephemeris.py` 注释中标注。
- **农历闰月月号错位**：闰月沿用"下一月"月号，导致 2020 报闰五月（应闰四月）。
  改为"沿用上一月月号"，并重构为 `_cycle_months`（以冬至月为十一月）以支持年末闰月。
- **事实键名冲突**：`facts.taisui` 的 value 含 `azimuth`（数值），与规则想访问的
  `azimuth.zhi`（子结构）冲突，导致太岁规则永远 unknown。改为 `azimuth_deg`。
- **三值逻辑误用**：阴府规则写成 `all[exists(value), count_gte(hits,1)]`，
  因 `False ∧ unknown = False` 导致"事实不可得"被误判为"不命中"。改为单原子 `exists`。
- **性能**：`stable_hash(ctx)` 曾逐规则调用（131k 次 JSON 序列化），4380 候选耗时 3.6 s。
  改为每候选算一次 + `jie_before` 只查本年/上年 + `_term_dates` 缓存 → 1.49 s。
- **Pareto/排序传参错误**：生成器把 `VerifyResult` 传给期望 `Evaluation` 的排序函数。
- **结构检测半合 `next()` 抛 StopIteration**：未判空即取三合局。
- **方位角浮点边界**：`-1e-43 % 360` 返回 360.0，违反 [0,360) 不变量。

### 已知限制

- 规则库 42 条全部 `待考证`，系统默认不产生正式结论（见 Q-001）
- 月五黄、阴府、都天煞等 11 项事实不提供（见 Q-002~Q-006）
- 未实现三级剪枝（当前为全量评估，性能仍达标）
- 未实现 FastAPI/PWA（M10）
- 案例库仅 1 条 A 级案例（见 Q-009）
- 历史时区变更不支持
- 覆盖率 `core-eval/sensitivity.py` 与 `app-zeri` 部分分支未覆盖（见 Q-008）

### 未实现（按规格属后续里程碑）

- M10：FastAPI 服务、PWA、案例库浏览界面、PDF 报告导出
- 三级剪枝（年/月级粗筛）
- `--relax` 放宽硬约束流程
- 多节点同日/异日约束求解
