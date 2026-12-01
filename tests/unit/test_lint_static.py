"""静态一致性门槛的反证测试（2026-11-02 死模块事故）。

为什么每个 check 都要"先证明它会响，再证明它不乱响"
------------------------------------------------
lint 不变式最危险的失败模式是**恒真**：规则写得看起来对，但对任何输入都返回 []，
CI 永远绿、故障永远漏。所以每条 check 至少两个用例：
构造违规样本断言报警 + 移除触发条件断言沉默（AGENTS 纪律 3）。

这里用**合成仓库**（tmp_path 下按 SOURCE_ROOTS 摆文件）而不是真仓库，
因为真仓库的形态会变，合成样本才能锁住"什么条件下必须响"。
"""

from __future__ import annotations

import textwrap
from pathlib import Path

from types import SimpleNamespace

import yaml
from core_rule.policy import SchoolPolicy, SchoolSpec
from app_zeri.lint_static import (
    build_index,
    check_coverage_gaps,
    check_question_numbering,
    check_routing_consistency,
    check_ts_parity,
    dead_derive_functions,
    load_routing_baseline,
    load_ts_parity,
    load_ts_rule_ids,
    routing_findings,
    split_by_baseline,
    unimported_modules,
)


def _write(path: Path, text: str) -> Path:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(textwrap.dedent(text), encoding="utf-8")
    return path


def _repo(tmp: Path, *, called: bool, imported: bool) -> Path:
    _write(
        tmp / "core-symbol/src/core_symbol/model.py",
        """
        def derive_thing_facts(*, x):
            return {"x": x}
        """,
    )
    _write(
        tmp / "core-symbol/src/core_symbol/__init__.py",
        ("from .model import derive_thing_facts\n" if imported else "") + "from .lonely import lonely\n",
    )
    _write(
        tmp / "core-symbol/src/core_symbol/lonely.py",
        "def lonely():\n    return 1\n",
    )
    _write(
        tmp / "app-zeri/src/app_zeri/use.py",
        ("from core_symbol.model import derive_thing_facts\n\n"
         "def go():\n    return derive_thing_facts(x=1)\n") if called else "def go():\n    return 1\n",
    )
    return tmp


def _gaps(tmp: Path, body: dict) -> Path:
    path = tmp / "gaps.yaml"
    path.write_text(yaml.safe_dump(body, allow_unicode=True), encoding="utf-8")
    return path


FACTS_OK = [("thing", "本系统提供")]
FACTS_ABSENT = [("thing", "本系统不提供")]


class TestDeadDerive:
    def test_flags_uncalled_derive(self, tmp_path: Path) -> None:
        idx = build_index(_repo(tmp_path, called=False, imported=True))
        msgs = dead_derive_functions(idx)
        assert len(msgs) == 1 and "derive_thing_facts" in msgs[0]

    def test_silent_when_called_from_other_file(self, tmp_path: Path) -> None:
        idx = build_index(_repo(tmp_path, called=True, imported=True))
        assert dead_derive_functions(idx) == []

    def test_call_inside_same_file_does_not_count(self, tmp_path: Path) -> None:
        """自调用不算接上：同一文件内互调仍是死代码（这正是 zibai 事故的形态）。

        只被「死函数」调用的 helper 也算死 —— 按 AGENTS 字面规则（无外部调用点即失败），
        报出来是噪音但方向安全；反过来放过它，就会留下"外层修好了、内层还是死"的缝。
        """
        _write(
            tmp_path / "core-symbol/src/core_symbol/selfref.py",
            """
            def derive_outer(*, x):
                return derive_inner(x=x)

            def derive_inner(*, x):
                return x
            """,
        )
        dead = dead_derive_functions(build_index(tmp_path))
        assert any("derive_outer" in m for m in dead)
        assert any("derive_inner" in m for m in dead)

    def test_helper_reached_from_live_function_is_not_dead(self, tmp_path: Path) -> None:
        """外层被外部调用时，同文件内层 helper 随之存活（传递闭包的正向用例）。"""
        _write(
            tmp_path / "core-symbol/src/core_symbol/chain.py",
            """
            def derive_outer(*, x):
                return derive_inner(x=x)

            def derive_inner(*, x):
                return x
            """,
        )
        _write(
            tmp_path / "app-zeri/src/app_zeri/use.py",
            "from core_symbol.chain import derive_outer\n\n"
            "def go():\n    return derive_outer(x=1)\n",
        )
        assert dead_derive_functions(build_index(tmp_path)) == []


class TestUnimportedModule:
    def test_flags_module_never_imported(self, tmp_path: Path) -> None:
        idx = build_index(_repo(tmp_path, called=True, imported=False))
        # lonely 在 __init__ 里被 import，故只有首次构造时才可能漏；这里换个孤立模块验证
        _write(tmp_path / "core-symbol/src/core_symbol/orphan.py", "X = 1\n")
        idx = build_index(tmp_path)
        msgs = unimported_modules(idx)
        assert msgs == ["core_symbol.orphan 未被任何非测试文件 import（模块存在但不在调用链上）"]

    def test_silent_when_imported(self, tmp_path: Path) -> None:
        _repo(tmp_path, called=True, imported=True)
        _write(tmp_path / "core-symbol/src/core_symbol/orphan.py", "X = 1\n")
        _write(
            tmp_path / "core-symbol/src/core_symbol/__init__.py",
            "from .model import derive_thing_facts\nfrom .lonely import lonely\nfrom .orphan import X\n",
        )
        assert unimported_modules(build_index(tmp_path)) == []


class TestCoverageGapConsistency:
    def _index(self, tmp_path: Path, *, called: bool):
        return build_index(_repo(tmp_path, called=called, imported=True))

    def _gap(self, status: str, roots: list[str], derives: list[str]) -> dict:
        return {
            "gaps": [
                {
                    "id": "GAP-TEST",
                    "implementation": {"status": status, "fact_roots": roots, "derive": derives},
                }
            ]
        }

    def test_unimplemented_but_fact_provided_is_error(self, tmp_path: Path) -> None:
        idx = self._index(tmp_path, called=False)
        path = _gaps(tmp_path, self._gap("unimplemented", ["thing"], []))
        msgs = check_coverage_gaps(path, fact_registry=FACTS_OK, index=idx)
        assert any("登记为「未实现」" in m for m in msgs)

    def test_unimplemented_and_absent_is_silent(self, tmp_path: Path) -> None:
        idx = self._index(tmp_path, called=False)
        path = _gaps(tmp_path, self._gap("unimplemented", ["thing"], []))
        assert check_coverage_gaps(path, fact_registry=FACTS_ABSENT, index=idx) == []

    def test_unimplemented_but_derive_called_is_error(self, tmp_path: Path) -> None:
        idx = self._index(tmp_path, called=True)
        path = _gaps(tmp_path, self._gap("unimplemented", ["thing"], ["derive_thing_facts"]))
        msgs = check_coverage_gaps(path, fact_registry=FACTS_ABSENT, index=idx)
        assert any("已有调用点" in m for m in msgs)

    def test_implemented_but_no_call_is_error(self, tmp_path: Path) -> None:
        """这正是 2026-11-02 的形态：登记说已实现，代码里没人调。"""
        idx = self._index(tmp_path, called=False)
        path = _gaps(tmp_path, self._gap("implemented", ["thing"], ["derive_thing_facts"]))
        msgs = check_coverage_gaps(path, fact_registry=FACTS_OK, index=idx)
        assert any("无调用点" in m for m in msgs)

    def test_implemented_and_wired_is_silent(self, tmp_path: Path) -> None:
        idx = self._index(tmp_path, called=True)
        path = _gaps(tmp_path, self._gap("implemented", ["thing"], ["derive_thing_facts"]))
        assert check_coverage_gaps(path, fact_registry=FACTS_OK, index=idx) == []

    def test_implemented_but_fact_missing_is_error(self, tmp_path: Path) -> None:
        idx = self._index(tmp_path, called=True)
        path = _gaps(tmp_path, self._gap("implemented", ["thing"], []))
        msgs = check_coverage_gaps(path, fact_registry=FACTS_ABSENT, index=idx)
        assert any("均未在 FACT_REGISTRY 提供" in m for m in msgs)

    def test_illegal_status_is_error(self, tmp_path: Path) -> None:
        idx = self._index(tmp_path, called=True)
        path = _gaps(tmp_path, self._gap("maybe", ["thing"], []))
        assert any("implementation.status 非法" in m for m in check_coverage_gaps(
            path, fact_registry=FACTS_OK, index=idx))

    def test_gap_without_implementation_block_is_skipped(self, tmp_path: Path) -> None:
        """非实现类缺口（防线/产品信息）不要求 implementation 块。"""
        idx = self._index(tmp_path, called=True)
        path = _gaps(tmp_path, {"gaps": [{"id": "GAP-INFO", "claim": "产品级信息"}]})
        assert check_coverage_gaps(path, fact_registry=FACTS_OK, index=idx) == []


class TestRealRepoBaseline:
    """真仓库当前状态必须干净——它是这两条门槛的"零假设"。"""

    def test_real_repo_passes(self) -> None:
        root = Path(__file__).resolve().parents[2]
        idx = build_index(root)
        assert dead_derive_functions(idx) == []
        assert unimported_modules(idx) == []


class TestQuestionNumbering:
    """裁定记录编号的唯一性/连续性（并发追加的审计链防线）。"""

    def _file(self, tmp_path: Path, body: str) -> Path:
        path = tmp_path / "QUESTIONS.md"
        path.write_text(body, encoding="utf-8")
        return path

    def test_clean_sequence_is_silent(self, tmp_path: Path) -> None:
        path = self._file(tmp_path, "## Q-001 甲\n\n正文\n\n## Q-002 乙\n")
        assert check_question_numbering(path) == []

    def test_duplicate_is_error(self, tmp_path: Path) -> None:
        body = "## Q-001 甲\n\n## Q-002 乙\n\n## Q-001 丙\n"
        msgs = check_question_numbering(self._file(tmp_path, body))
        assert any("编号重复" in m and "Q-001" in m for m in msgs)

    def test_gap_is_error(self, tmp_path: Path) -> None:
        body = "## Q-001 甲\n\n## Q-003 丙\n"
        msgs = check_question_numbering(self._file(tmp_path, body))
        assert any("断号" in m and "Q-002" in m for m in msgs)

    def test_disposition_heading_does_not_collide(self, tmp_path: Path) -> None:
        """`## 处置更新 · Q-001` 不是新条目，不得被计入编号序列。"""
        body = "## Q-001 甲\n\n## Q-002 乙\n\n## 处置更新 · Q-001：已落地\n"
        assert check_question_numbering(self._file(tmp_path, body)) == []

    def test_missing_file_is_silent(self, tmp_path: Path) -> None:
        assert check_question_numbering(tmp_path / "absent.md") == []

    def test_real_repo_is_clean(self) -> None:
        root = Path(__file__).resolve().parents[2]
        assert check_question_numbering(root / "docs" / "QUESTIONS.md") == []


class TestRoutingConsistency:
    """routing 与规则适用面是两份独立维护的数据，必须机器核对（2026-12-02 诊断 §1.4）。

    两份样本都是合成的：真仓库当前**就有** 22 个事项路由了评分派却 0 条可评、8 条规则
    因漏路由永远跑不到——这条 check 上线即红，由 Q-033 承接修复，不许为了变绿放宽检查。
    """

    @staticmethod
    def _policy(routing: dict[str, tuple[str, ...]]) -> SchoolPolicy:
        schools = {
            name: SchoolSpec(name=name, layer=layer)
            for name, layer in (("public", "reject"), ("zhengwuxing", "scoring"),
                                ("donggong", "scoring"), ("sanhe", "scoring"))
        }
        return SchoolPolicy(schools=schools, routing=routing, default_route=("public",))

    @staticmethod
    def _rule(rid: str, school: str, tasks: tuple[str, ...], evaluable: bool = True, status: str = "待考证") -> SimpleNamespace:
        return SimpleNamespace(rule_id=rid, school=school, applies_to=SimpleNamespace(task_kinds=tasks),
                               evaluable=evaluable, status=status)

    def test_routed_school_without_rules_is_flagged(self) -> None:
        policy = self._policy({"动土": ("public", "zhengwuxing", "donggong")})
        rules = [self._rule("ZWX-1", "zhengwuxing", ("动土",)), self._rule("DG-1", "donggong", ("安葬",))]
        msgs = check_routing_consistency(policy, rules, task_kinds=("动土", "安葬"))
        assert any("动土" in m and "donggong" in m and "0 条" in m for m in msgs), msgs

    def test_rule_unreachable_because_not_routed_is_flagged(self) -> None:
        policy = self._policy({"安葬": ("public", "zhengwuxing")})
        rules = [self._rule("DG-1", "donggong", ("安葬",))]
        msgs = check_routing_consistency(policy, rules, task_kinds=("安葬",))
        assert any("DG-1" in m and "安葬" in m and "未路由" in m for m in msgs), msgs

    def test_consistent_repo_is_silent(self) -> None:
        policy = self._policy({"安葬": ("public", "zhengwuxing", "donggong")})
        rules = [self._rule("ZWX-1", "zhengwuxing", ("安葬",)), self._rule("DG-1", "donggong", ("安葬",))]
        assert check_routing_consistency(policy, rules, task_kinds=("安葬",)) == []

    def test_unevaluable_rules_do_not_count_as_coverage(self) -> None:
        """evaluable=false 的规则不进评估集，不能拿来证明「该派对这事项有规则」。"""
        policy = self._policy({"安葬": ("public", "donggong")})
        rules = [self._rule("DG-1", "donggong", ("安葬",), evaluable=False)]
        msgs = check_routing_consistency(policy, rules, task_kinds=("安葬",))
        assert any("安葬" in m and "donggong" in m for m in msgs), msgs

    def test_reject_layer_and_task_kinds_empty_are_exempt(self) -> None:
        """reject 层（public）不做评分，不要求事项覆盖；task_kinds 为空=不限事项，视为覆盖全部。"""
        policy = self._policy({"出行": ("public",)})
        rules = [self._rule("PUB-1", "public", ()), self._rule("ZWX-ALL", "zhengwuxing", ())]
        assert check_routing_consistency(policy, rules, task_kinds=("出行",)) == []

    def test_reference_layer_not_routed_is_by_design(self) -> None:
        """参考层（斗首）「默认不入路由、显式勾选才评估」是 school_policy 的明文设计，不得报为漏路由。"""
        policy = self._policy({"安葬": ("public", "zhengwuxing")})
        policy.schools["doushou"] = SchoolSpec(name="doushou", layer="reference")
        rules = [self._rule("ZWX-1", "zhengwuxing", ("安葬",)), self._rule("DS-1", "doushou", ("安葬",))]
        assert check_routing_consistency(policy, rules, task_kinds=("安葬",)) == []

    def test_real_repo_findings_match_baseline_exactly(self) -> None:
        """真仓库：check 看见的矛盾 = 基线登记的矛盾，一条不多（新漂移会阻断）一条不少（基线无僵尸）。

        修复一条就从 routing_baseline.yaml 删一条——基线里有而仓库已无 → 基线过期，同样红。
        """
        import core_rule
        root = Path(__file__).resolve().parents[2]
        reg = core_rule.default_registry()
        findings = routing_findings(reg.policy, list(reg.ruleset.rules), task_kinds=tuple(reg.task_kinds))
        silent, unreachable, q = load_routing_baseline(root / "core-rule" / "config" / "routing_baseline.yaml")
        assert q == "Q-033"
        live = {key for kind, key, _ in findings}
        assert live == (silent | unreachable), {
            "新漂移(未登记)": sorted(live - (silent | unreachable)),
            "基线僵尸(已修未删)": sorted((silent | unreachable) - live),
        }
        problems, warnings = split_by_baseline(findings, silent, unreachable, q)
        assert problems == []
        assert len(warnings) == len(findings) and all("Q-033" in w for w in warnings)

    def test_new_drift_is_blocking_and_stale_baseline_is_visible(self) -> None:
        """基线外的新矛盾 → problems（阻断）；基线里的 → warnings 但仍出现（不得静默）。"""
        policy = self._policy({"安葬": ("public", "zhengwuxing", "donggong")})
        rules = [self._rule("ZWX-1", "zhengwuxing", ("安葬",))]   # donggong 对安葬 0 条
        findings = routing_findings(policy, rules, task_kinds=("安葬",))
        assert [k for _, k, _ in findings] == [("silent", "安葬", "donggong")]
        problems, warnings = split_by_baseline(findings, set(), set(), "Q-033")
        assert len(problems) == 1 and "Q-033" in problems[0] and warnings == []
        problems, warnings = split_by_baseline(findings, {("silent", "安葬", "donggong")}, set(), "Q-033")
        assert problems == [] and len(warnings) == 1

    def test_baseline_loader_missing_file_is_all_drift(self) -> None:
        assert load_routing_baseline(Path("/nonexistent/routing_baseline.yaml")) == (set(), set(), None)


class TestTsParityMapping:
    """双引擎规则 id 映射（ts-parity §2 机器可读版）的三条不变式，合成样本反证。"""

    @staticmethod
    def _mapping(pairs, python_only=()):
        return {"pairs": pairs, "python_only": list(python_only)}

    def test_py_id_must_exist(self) -> None:
        m = self._mapping([{"ts": "D3_X", "py": "PUB-NOPE", "parity": "blocked"}])
        msgs = check_ts_parity(m, {"PUB-A"}, None, path_label="t")
        assert any("PUB-NOPE" in x and "不存在" in x for x in msgs), msgs

    def test_every_assertion_rule_must_be_registered(self) -> None:
        m = self._mapping([], python_only=["PUB-A"])
        msgs = check_ts_parity(m, {"PUB-A", "PUB-B", "DEF-X", "ASSERT-Y"}, None, path_label="t")
        assert msgs == ["t: 规则 PUB-B 未登记映射（pairs 或 python_only）——两仓同步纪律要求同轮登记"], msgs

    def test_parity_enum_and_consistency(self) -> None:
        m = self._mapping([
            {"ts": "A", "py": "PUB-A", "parity": "weird"},
            {"ts": "B", "py": "PUB-A", "parity": "python_missing"},
            {"ts": "C", "py": None, "parity": "blocked"},
        ])
        msgs = check_ts_parity(m, {"PUB-A"}, None, path_label="t")
        assert any("parity='weird'" in x for x in msgs)
        assert any("python_missing 却给了" in x for x in msgs)
        assert any("parity=blocked 但 py 为空" in x for x in msgs)

    def test_ts_ids_cross_check_both_directions(self) -> None:
        m = self._mapping([{"ts": "D3_OLD", "py": None, "parity": "python_missing"}])
        msgs = check_ts_parity(m, set(), {"D3_NEW"}, path_label="t")
        assert any("D3_OLD" in x and "导出清单里不存在" in x for x in msgs), msgs
        assert any("D3_NEW" in x and "未登记映射" in x for x in msgs), msgs

    def test_consistent_mapping_is_silent(self) -> None:
        m = self._mapping([{"ts": "D3_A", "py": ["PUB-A", "PUB-B"], "parity": "blocked"}], python_only=["PUB-C"])
        assert check_ts_parity(m, {"PUB-A", "PUB-B", "PUB-C", "DEF-Z"}, {"D3_A"}, path_label="t") == []

    def test_real_repo_mapping_is_consistent_with_rule_lib_and_ts_export(self) -> None:
        import core_rule
        root = Path(__file__).resolve().parents[2]
        reg = core_rule.default_registry()
        m = load_ts_parity(root / "core-rule" / "config" / "ts_parity.yaml")
        ts_ids = load_ts_rule_ids(root / "core-rule" / "config" / "ts_rule_ids.txt")
        assert m is not None and ts_ids is not None
        assert len(ts_ids) == 44, "TS 导出清单数量变了：mp 侧规则增删，先更新 ts_parity.yaml 再提交"
        msgs = check_ts_parity(m, {r.rule_id for r in reg.ruleset.rules}, ts_ids, path_label="ts_parity.yaml")
        assert msgs == [], "\n".join(msgs)
        # 对拍资格现状必须诚实：当前 0 条 eligible（无已考证规则）
        parities = [p["parity"] for p in m["pairs"]]
        assert parities.count("eligible") == 0 and parities.count("blocked") > 0
