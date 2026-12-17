/**
 * 八字命盘报告（自包含 HTML，可浏览器「打印为 PDF」归档）。
 *
 * 版式复用 `shared.ts` 的 REPORT_CSS / escapeHtml，与择日报告保持同一套纸张风格。
 * 盘面数值全部来自 `@core/bazi` 的确定性输出，本文件只做排版，不新增任何判断。
 */
import type { BaziChart, BaziFlowMonth } from '@core/bazi'
import { BAZI_KOUJING_CONTRAST_NOTE } from '@core/koujing/copy'
import { buildBaziPreview } from '@core/bazi'
import {
  CAPACITY_LABELS,
  GONG_DIRECTION_LABELS,
  GONG_STATUS_LABELS,
  GONG_TYPE_LABELS,
  IDENTITY_TYPE_LABELS,
  LAYER_LABELS,
  OWNERSHIP_LABELS,
  RELATION_LABELS,
  ROOT_STATUS_LABELS,
  STAGE_GATE_LABELS,
  STAGE_STRENGTH_LABELS,
  STATE_REPLAY_LABELS,
  ZHENG_FAN_LABELS,
  chartHeader,
  pillarColumns,
  sevenColumns,
  wuxingBars,
} from '@desktop/bazi/model'
import { PRINT_HINT, REPORT_CSS, escapeHtml, list } from './shared'

export interface BaziReportMeta {
  generatedAt: string
  /** 当前选中的大运 / 流年 / 流月（可选） */
  dayun?: any | null
  liunian?: any | null
  month?: BaziFlowMonth | null
  /** 与所选时点对应的判盘结果（含 State Replay） */
  judgment?: any | null
}

const EXTRA_CSS = `
  .pillars { table-layout: fixed; }
  .pillars th, .pillars td { text-align: center; padding: 5px 4px; }
  .pillars th:first-child, .pillars td:first-child { width: 68px; text-align: left; color: #8a7f70; font-weight: 500; }
  .ganzhi { font-size: 20px; letter-spacing: .04em; }
  .stem { color: #2b2620; }
  .branch { color: #3f6b5a; }
  .muted { color: #8a7f70; }
  .hidden-line { font-size: 11px; line-height: 1.6; }
  .chips { display: flex; flex-wrap: wrap; gap: 4px; justify-content: center; }
  .chip { display: inline-block; padding: 0 6px; border: 1px solid rgba(43,38,32,.16); border-radius: 999px; font-size: 10px; color: #5e5548; }
  .bar-row { display: flex; align-items: center; gap: 8px; margin: 4px 0; }
  .bar-track { flex: 1; height: 8px; background: rgba(43,38,32,.08); border-radius: 4px; overflow: hidden; }
  .bar-fill { height: 100%; background: #3f6b5a; }
  .replay-grid { display: grid; grid-template-columns: repeat(4, 1fr); gap: 8px; margin: 8px 0; }
  .replay-cell { padding: 8px 10px; border: 1px solid rgba(43,38,32,.12); border-radius: 8px; background: #fff; break-inside: avoid; }
  .replay-cell b { display: block; font-size: 12px; }
  .replay-cell span { font-size: 11px; color: #5e5548; }
  .seven th, .seven td { text-align: center; font-size: 11px; padding: 4px 3px; }
  .seven th:first-child, .seven td:first-child { text-align: left; width: 56px; color: #8a7f70; }
  .path { padding: 8px 0; border-bottom: 1px dashed rgba(43,38,32,.12); break-inside: avoid; }
  .path:last-child { border-bottom: none; }
  .path-head { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
`

function chips(items: string[], empty = '—'): string {
  if (!items?.length) return `<span class="muted">${escapeHtml(empty)}</span>`
  return `<span class="chips">${items.map((item) => `<span class="chip">${escapeHtml(item)}</span>`).join('')}</span>`
}

function renderPillars(chart: BaziChart): string {
  const cols = pillarColumns(chart)
  const head = `<tr><th></th>${cols.map((c) => `<th>${escapeHtml(c.label)}</th>`).join('')}</tr>`
  const row = (label: string, cell: (c: (typeof cols)[number]) => string) =>
    `<tr><td>${label}</td>${cols.map((c) => `<td>${cell(c)}</td>`).join('')}</tr>`
  const hidden = (c: (typeof cols)[number]) =>
    c.hidden.length
      ? `<div class="hidden-line">${c.hidden
          .map((h) => `${escapeHtml(h.stem)}<span class="muted">${escapeHtml(h.shi_shen)}</span>`)
          .join('<br>')}</div>`
      : '—'
  return `<table class="pillars">
    <thead>${head}</thead>
    <tbody>
      ${row('十神', (c) => escapeHtml(c.shiShen))}
      ${row('天干', (c) => `<span class="ganzhi stem">${escapeHtml(c.stem)}</span>`)}
      ${row('地支', (c) => `<span class="ganzhi branch">${escapeHtml(c.branch)}</span>`)}
      ${row('藏干', hidden)}
      ${row('纳音', (c) => escapeHtml(c.nayin))}
      ${row('星运', (c) => escapeHtml(c.xingYun))}
      ${row('自坐', (c) => escapeHtml(c.ziZuo))}
      ${row('空亡', (c) => escapeHtml(c.kongWang))}
      ${row('神煞', (c) => chips(c.shenSha))}
    </tbody>
  </table>`
}

function renderSeven(chart: BaziChart, dayun: any, liunian: any, month: BaziFlowMonth | null): string {
  const cols = sevenColumns(chart, dayun, liunian, month)
  if (!cols.length) return ''
  const head = `<tr><th></th>${cols
    .map((c) => `<th>${escapeHtml(c.label)}${c.sub ? `<br><span class="muted" style="font-weight:400">${escapeHtml(c.sub)}</span>` : ''}</th>`)
    .join('')}</tr>`
  const row = (label: string, cell: (c: (typeof cols)[number]) => string) =>
    `<tr><td>${label}</td>${cols.map((c) => `<td>${cell(c)}</td>`).join('')}</tr>`
  return `<table class="seven">
    <thead>${head}</thead>
    <tbody>
      ${row('十神', (c) => escapeHtml(c.shiShen))}
      ${row('天干', (c) => `<span class="serif" style="font-size:16px">${escapeHtml(c.stem)}</span>`)}
      ${row('地支', (c) => `<span class="serif" style="font-size:16px;color:#3f6b5a">${escapeHtml(c.branch)}</span>`)}
      ${row('藏干', (c) =>
        c.hidden.length
          ? `<div class="hidden-line">${c.hidden.map((h) => `${escapeHtml(h.stem)}<span class="muted">${escapeHtml(h.shi_shen)}</span>`).join('<br>')}</div>`
          : '—',
      )}
      ${row('纳音', (c) => escapeHtml(c.nayin))}
      ${row('神煞', (c) => (c.shenSha === null ? '<span class="muted">—</span>' : chips(c.shenSha)))}
    </tbody>
  </table>`
}

function renderReplay(judgment: any): string {
  const sr = judgment?.timing?.state_replay
  if (!sr?.available) {
    return `<p class="muted">${escapeHtml(judgment?.timing?.note || '当前时点未进入大运区间，不生成岁运状态重演。')}</p>`
  }
  const cell = (title: string, state: any) => {
    if (!state) return `<div class="replay-cell"><b>${escapeHtml(title)}</b><span class="muted">—</span></div>`
    const label = STATE_REPLAY_LABELS[state.state] || state.state || '—'
    const changes = (state.changes || []).map((c: any) => c.detail).filter(Boolean)
    return `<div class="replay-cell">
      <b>${escapeHtml(title)}：${escapeHtml(label)}</b>
      <span>${state.engaged === undefined ? '' : state.engaged ? '已承接主线' : '未承接主线'}</span>
      ${changes.length ? `<div class="hidden-line">${changes.map((d: string) => `<div>· ${escapeHtml(d)}</div>`).join('')}</div>` : ''}
    </div>`
  }
  const gate = judgment.timing.stage_gate
  const identity = (judgment.timing.identity_resolutions || [])
    .flatMap((x: any) => (x.selected || []).map((c: any) => ({ layer: x.layer, ...c })))
    .filter((c: any) => c.major_eligible)
  const rootChanges = (judgment.timing.root_state_snapshot?.states || []).filter((x: any) => x.changed)
  const tombStates = judgment.timing.tomb_state_snapshot?.states || []
  const tombActions = judgment.timing.tomb_state_snapshot?.store_actions || []
  const fk = judgment.timing.fan_ke_wei_zhu
  const formations = (judgment.timing.composite_state?.snapshots || [])
    .flatMap((s: any) => (s.formations || []).map((f: any) => ({ stage: s.stage, ...f })))
    .filter((f: any, i: number, arr: any[]) => arr.findIndex((x) => x.signature === f.signature) === i)
  const triggers = judgment.timing.triggers || []

  return `
    <h3>原局第一主功</h3>
    <p><b>${escapeHtml(sr.original?.title || '—')}</b> · ${escapeHtml(GONG_TYPE_LABELS[sr.original?.type] || sr.original?.type || '')} · ${escapeHtml(GONG_STATUS_LABELS[sr.original?.status] || sr.original?.status || '')}</p>
    <div class="replay-grid">
      ${cell('原局', { state: sr.original?.status === 'effective' ? 'maintained' : sr.original?.status, engaged: true, changes: [] })}
      ${cell('大运', sr.dayun)}
      ${cell('流年', sr.liunian)}
      ${cell('流月', sr.liuyue)}
    </div>
    <h3>大运阶段门</h3>
    <p>${escapeHtml(STAGE_GATE_LABELS[gate?.status] || gate?.status || '—')} · ${escapeHtml(STAGE_STRENGTH_LABELS[gate?.strength] || gate?.strength || '—')}${gate?.note ? ` —— ${escapeHtml(gate.note)}` : ''}</p>
    ${identity.length ? `<h3>岁运身份</h3><ul>${identity.map((c: any) => `<li>${escapeHtml(LAYER_LABELS[c.layer] || c.layer)} · ${escapeHtml(IDENTITY_TYPE_LABELS[c.type] || c.type)}：${escapeHtml(c.detail || '')}（${escapeHtml(c.evidence_grade || '')} 级）</li>`).join('')}</ul>` : ''}
    ${rootChanges.length ? `<h3>根气阶段变化</h3><ul>${rootChanges.map((x: any) => `<li>${escapeHtml(x.stemChar)}：${escapeHtml(CAPACITY_LABELS[x.original_capacity] || x.original_capacity)} → ${escapeHtml(CAPACITY_LABELS[x.current_capacity] || x.current_capacity)}</li>`).join('')}</ul>` : ''}
    ${tombStates.length || tombActions.length ? `<h3>墓库当前状态</h3><ul>${[...tombStates, ...tombActions].map((x: any) => `<li>${escapeHtml(x.detail || `${x.inmate_char || x.inmateChar || ''}→${x.store_char || x.storeChar || ''}`)}</li>`).join('')}</ul>` : ''}
    ${fk?.qualified ? `<h3>反客为主</h3><p>${escapeHtml(fk.note || '')}</p><ul>${(fk.claims || []).map((c: any) => `<li>${escapeHtml(c.detail || '')}</li>`).join('')}</ul>` : ''}
    ${formations.length ? `<h3>组合状态（只确认形成）</h3><ul>${formations.map((f: any) => `<li>${escapeHtml(LAYER_LABELS[f.stage] || f.stage)}：${escapeHtml(f.kind || '')} ${escapeHtml((f.branches || []).join(''))}${f.newly_formed ? '（首次形成）' : ''} · 转化：${escapeHtml(f.transformation || 'not_auto_assumed')}</li>`).join('')}</ul>` : ''}
    <h3>当前时点触发依据</h3>
    ${triggers.length ? `<ul>${triggers.slice(0, 16).map((t: any) => `<li>[${escapeHtml(LAYER_LABELS[t.layer] || t.layer || '')}] ${escapeHtml(t.detail || '')}</li>`).join('')}</ul>` : '<p class="muted">当前时点没有直接应期触发，仅记录结构事实。</p>'}
  `
}

function renderJudgment(judgment: any): string {
  if (!judgment?.ok) {
    return `<p class="muted">${escapeHtml(judgment?.message || '判盘结果不可用')}</p>`
  }
  const facts = judgment.facts
  const p = judgment.mainline?.primary
  const paths = judgment.gong_paths || []
  const factsById: Record<string, any> = Object.fromEntries((facts?.nodes || []).map((n: any) => [n.id, n]))
  const label = (id: string) => {
    const n = factsById[id]
    if (!n) return id || '—'
    return `${n.char}${n.tenGod && n.tenGod !== '日元' ? ` · ${n.tenGod}` : n.isDayMaster ? ' · 日主' : ''}`
  }
  return `
    ${p ? `<div class="verdict"><b>${escapeHtml(p.title || '—')}</b> · ${escapeHtml(GONG_TYPE_LABELS[p.type] || p.type || '')} · ${escapeHtml(GONG_STATUS_LABELS[p.status] || p.status || '')} · ${escapeHtml(OWNERSHIP_LABELS[p.ownership?.result] || p.ownership?.result || '')}<br>${escapeHtml(judgment.presentation?.summary || '')}</div>` : '<p class="muted">未形成足够清晰的第一做功主线，系统已保守降级。</p>'}
    <h3>候选做功路径<span class="count">${paths.length} 条</span></h3>
    ${paths
      .map(
        (path: any) => `<div class="path">
          <div class="path-head"><b>${escapeHtml(path.title || '—')}</b>
            <span class="chip">${escapeHtml(GONG_TYPE_LABELS[path.type] || path.type || '')}</span>
            <span class="chip">${escapeHtml(GONG_STATUS_LABELS[path.status] || path.status || '')}</span>
            <span class="chip">${escapeHtml(path.gong_level || '—')}</span>
            <span class="chip">${escapeHtml(OWNERSHIP_LABELS[path.ownership?.result] || '')}</span>
            <span class="chip">${escapeHtml(GONG_DIRECTION_LABELS[path.gongDirection] || path.gongDirection || '')}</span>
            <span class="chip">${escapeHtml(ZHENG_FAN_LABELS[path.zhengFan] || path.zhengFan || '')}</span>
          </div>
          <div class="hidden-line">主体：${escapeHtml((path.actorNodes || []).map(label).join('、') || '—')} → 对象：${escapeHtml((path.targetNodes || []).map(label).join('、') || '—')}${path.bridgeNodes?.length ? `；桥接：${escapeHtml(path.bridgeNodes.map(label).join('、'))}` : ''}</div>
          ${path.rawReason ? `<div class="hidden-line">依据：${escapeHtml(path.rawReason)}</div>` : ''}
          ${(path.ownership?.reasonChain || []).length ? `<div class="hidden-line">归属：${escapeHtml(path.ownership.reasonChain.join('；'))}</div>` : ''}
        </div>`,
      )
      .join('') || '<p class="muted">无候选路径</p>'}
    <h3>根气分层</h3>
    <table class="grid">
      <thead><tr><th>明干</th><th>承载</th><th>状态</th><th>依据</th></tr></thead>
      <tbody>${(judgment.roots || [])
        .map(
          (root: any) => `<tr>
            <td>${escapeHtml(label(root.stemNodeId))}</td>
            <td>${escapeHtml(CAPACITY_LABELS[root.capacity_status] || root.capacity_status || '—')}</td>
            <td>${escapeHtml(ROOT_STATUS_LABELS[root.status] || root.status || '—')}</td>
            <td class="hidden-line">${escapeHtml((root.root_strata || []).map((x: any) => x.detail).join('；') || '无根气')}</td>
          </tr>`,
        )
        .join('')}</tbody>
    </table>
    <h3>气势与关系</h3>
    <p>气势：${escapeHtml((judgment.qishi?.dominant?.elements || []).join('、') || '—')}${judgment.qishi?.dominant?.targetElement ? ` → 目标五行 ${escapeHtml(judgment.qishi.dominant.targetElement)}` : ''}${judgment.qishi?.dominant?.confidence ? `（置信 ${escapeHtml(judgment.qishi.dominant.confidence)}）` : ''}</p>
    <p>关系：${escapeHtml(
      (judgment.relations || [])
        .map((r: any) => `${RELATION_LABELS[r.type] || r.type} ${(r.nodes || []).map(label).join('—')}`)
        .slice(0, 24)
        .join('；') || '—',
    )}</p>
    ${(judgment.warnings || []).length ? `<h3>边界提示</h3><ul>${(judgment.warnings || []).map((w: string) => `<li>${escapeHtml(w)}</li>`).join('')}</ul>` : ''}
  `
}

export function renderBaziReportHtml(chart: BaziChart, meta: BaziReportMeta): string {
  const header = chartHeader(chart)
  const bars = wuxingBars(chart)
  const strength = chart.day_master_strength
  const judgment = meta.judgment || chart.blind_judgment
  const rules = chart.paipan_rules || {}
  const ruleRows = Object.entries(rules)
    .filter(([, v]) => v !== undefined && v !== null && String(v) !== '')
    .map(([k, v]) => `<tr><th>${escapeHtml(k)}</th><td>${escapeHtml(String(v))}</td></tr>`)
    .join('')

  const hasDayunYears = (chart.da_yun || []).some((d: any) => d.start_year)
  const dayunRows = (chart.da_yun || [])
    .filter((d: any) => hasDayunYears)
    .map(
      (d: any) => `<tr>
        <td>${escapeHtml(d.index)}</td>
        <td class="serif">${escapeHtml(d.pillar)}</td>
        <td>${escapeHtml(d.stem_shi_shen || '—')} / ${escapeHtml(d.branch_shi_shen || '—')}</td>
        <td>${escapeHtml(d.start_age ?? '—')}</td>
        <td>${escapeHtml(d.start_year ?? '—')}</td>
        <td>${escapeHtml(d.start_event?.window_start || '—')}</td>
        <td>${escapeHtml((d.shen_sha || []).join('、') || '—')}</td>
      </tr>`,
    )
    .join('')

  return `<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<title>八字命盘报告${chart.birth_year ? ` · ${escapeHtml(chart.birth_year)}` : ''}</title>
<style>${REPORT_CSS}${EXTRA_CSS}</style>
</head>
<body>
<div class="sheet">
  <h1>八字命盘报告</h1>
  <p class="meta">生成时间：${escapeHtml(meta.generatedAt)} · 引擎：盲派排盘（移植自真一盲派 Zhenyi-bazi，MIT）· 判盘引擎 ${escapeHtml(judgment?.engine_version || '—')}</p>

  <h2>命局点睛</h2>
  ${(() => {
    const preview = buildBaziPreview(chart)
    return `<p><b>${escapeHtml(preview.opening)}</b></p><p>${escapeHtml(preview.visible)}</p><p class="muted">${escapeHtml(preview.tags.join(' · '))} · ${escapeHtml(preview.meta)}</p>`
  })()}

  <h2>基本信息</h2>
  <table class="kv">
    ${header.map((row) => `<tr><th>${escapeHtml(row.label)}</th><td>${escapeHtml(row.value)}</td></tr>`).join('')}
  </table>
  <h3>五行评分</h3>
  ${bars
    .map(
      (b) => `<div class="bar-row"><span style="width:20px">${escapeHtml(b.element)}</span><div class="bar-track"><div class="bar-fill" style="width:${b.percent}%"></div></div><span class="num" style="width:64px;text-align:right">${b.value.toFixed(2)}（${b.percent}%）</span></div>`,
    )
    .join('')}
  ${strength ? `<p>日主${escapeHtml(strength.day_wx || '')}：同党 ${escapeHtml(strength.self_score)} / 异党 ${escapeHtml(strength.other_score)} · ${strength.strong ? '偏强' : '偏弱'}（启发式评分，仅供结构参考）</p>` : ''}

  <h2>四柱命盘</h2>
  ${renderPillars(chart)}

  <h2>大运（盲派：十年一柱，前五年运干、后五年运支）</h2>
  <table class="grid">
    <thead><tr><th>序</th><th>大运</th><th>十神（干/支）</th><th>起运虚岁</th><th>起始年</th><th>交运窗口</th><th>神煞</th></tr></thead>
    <tbody>${hasDayunYears ? dayunRows : '<tr><td colspan="7" class="muted">四柱直排未填写出生年份 / 起运，不生成大运与流年。</td></tr>'}</tbody>
  </table>

  <h2>七柱联排（流月 · 流年 · 大运 · 四柱）</h2>
  ${meta.month || meta.liunian || meta.dayun ? renderSeven(chart, meta.dayun, meta.liunian, meta.month || null) : '<p class="muted">未选择岁运时点。</p>'}
  ${meta.liunian?.liunian_start_event ? `<p class="note">流年 ${escapeHtml(meta.liunian.year)} ${escapeHtml(meta.liunian.ganzhi)}：立春 ${escapeHtml(meta.liunian.liunian_start_event.window_start)} 起至次年立春前；${meta.month ? `流月 ${escapeHtml(meta.month.pillar)}：${escapeHtml(meta.month.start_term)} ${escapeHtml(meta.month.start_event.window_start)} 起至 ${escapeHtml(meta.month.end_term)} ${escapeHtml(meta.month.end_event.window_start)} 前（十二节令，仅作月份定位）。` : ''}</p>` : ''}

  <h2>第一主功 · 岁运状态重演</h2>
  ${renderReplay(judgment)}

  <h2>盲派判盘</h2>
  ${renderJudgment(judgment)}

  <h2>排盘口径</h2>
  <table class="kv">${ruleRows || '<tr><td class="muted">—</td></tr>'}</table>
  <p class="note">${escapeHtml(BAZI_KOUJING_CONTRAST_NOTE)}</p>

  <h2>神煞（原局）</h2>
  ${(['year', 'month', 'day', 'hour'] as const)
    .map((key) => {
      const label = { year: '年柱', month: '月柱', day: '日柱', hour: '时柱' }[key]
      return `<p><b>${label}</b>：${escapeHtml((chart.shen_sha?.[key] || []).join('、') || '—')}</p>`
    })
    .join('')}

  <footer>
    规则来源与边界：本报告由确定性规则引擎生成，不依赖 AI 生成主线。八字排盘、真太阳时、盲派起运 / 纳音交运、神煞规则与盲派做功判盘核心移植自
    ZHENYI-ORG/Zhenyi-bazi（真一盲派八字排盘，MIT License，https://github.com/ZHENYI-ORG/Zhenyi-bazi），本项目仅做类型补全、结构适配与呈现；
    关系事实与吉凶语义分层，所有 candidate 状态只表示结构变化、需继续仲裁，不直接等同现实事件。命理内容仅作传统文化参考，不构成医疗、投资、法律、婚姻或任何决策建议。
    <br>${escapeHtml(PRINT_HINT)}
  </footer>
</div>
</body>
</html>`
}
