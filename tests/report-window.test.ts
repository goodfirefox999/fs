import { describe, expect, it } from 'vitest'
import type { ZeRiResult } from '@core/types'
import { buildZeRi } from '@core/engines/zeri'
import { buildPaipanReport } from '@core/paipan'
import { RULE_PACK_VERSION } from '@core/zeri/version'
import { renderWindowReportHtml, type WindowReportMeta } from '@desktop/report/window'

const META: WindowReportMeta = {
  generatedAt: '2026-11-02 12:00',
  taskLabel: '动土修造',
  mountShan: '午',
  sittingDeg: 180,
  startDate: '2026-11-01',
  daysCount: 30,
  inputHash: 'abcdef0123456789'.padEnd(64, '0'),
}

function scan(): ZeRiResult {
  return buildZeRi({
    startDate: META.startDate,
    daysCount: META.daysCount,
    category: 'YANG_DONGTU',
    mountShan: META.mountShan,
    eventYear: 2026,
    familyBirths: [],
    maxResults: 20,
  })
}

describe('窗口报告', () => {
  const result = scan()
  const html = renderWindowReportHtml(result, META)

  it('是自包含 HTML，且带四个主要分节', () => {
    expect(html.startsWith('<!doctype html>')).toBe(true)
    expect(html).not.toMatch(/<script\s+src=/i)
    expect(html).not.toMatch(/<link[^>]+stylesheet/i)
    for (const section of ['一、概览', '二、候选日', '三、前置层排除统计', '四、筛选说明']) {
      expect(html, `缺少分节「${section}」`).toContain(section)
    }
  })

  it('概览给出扫描/排除/不符/候选四个数字', () => {
    expect(html).toContain(String(result.scanned))
    expect(html).toContain('前置层排除')
    expect(html).toContain('宜忌不符')
    expect(html).toContain('候选')
  })

  it('候选日表带五派倾向计数，而不是合并结论', () => {
    if (result.items.length) {
      expect(html).toContain('五派倾向')
      expect(html).toMatch(/宜 \d+ · 平 \d+ · 忌 \d+/)
      expect(html).toContain('不代表合并结论')
    }
  })

  it('排除统计带「三吉星仍被排除」的证据列', () => {
    if (result.rejections.length) {
      expect(html).toContain('三吉星仍被排除')
      expect(html).toContain('吉星不解大煞')
    }
  })

  it('带规则包版本、输入哈希与免责声明', () => {
    expect(html).toContain(RULE_PACK_VERSION)
    expect(html).toContain('abcdef01')
    expect(html).toContain('不构成工程安全')
    expect(html).toContain('不承诺准确率')
  })

  it('打印友好：页码规则、防跨页断裂、打印提示', () => {
    expect(html).toContain('@bottom-center')
    expect(html).toContain('counter(page)')
    expect(html).toContain('counter(pages)')
    expect(html).toContain('break-after: avoid')
    expect(html).toContain('break-inside: avoid')
    expect(html).toContain('print-hint')
    expect(html).toContain('页眉和页脚')
    expect(html).toMatch(/@media print[\s\S]*?\.print-hint\s*\{\s*display:\s*none/)
  })

  it('转义用户可控文本', () => {
    const injected = renderWindowReportHtml(result, {
      ...META,
      taskLabel: '<img src=x onerror=alert(1)>',
    })
    expect(injected).not.toContain('onerror=alert(1)>')
    expect(injected).toContain('&lt;img')
  })
})

describe('窗口报告内嵌排盘', () => {
  const result = scan()
  const paipan = buildPaipanReport({
    mountShan: '午',
    sittingDeg: 180,
    year: 2026,
    members: [{ relation: '主命1', birth: { date: '1975-06-01', gender: 'M' } }],
  })

  it('有排盘时出第八节，四派并列', () => {
    const html = renderWindowReportHtml(result, { ...META, paipan })
    expect(html).toContain('八、排盘（同一坐向）')
    for (const label of ['八宅', '玄空飞星', '流年紫白', '仙命']) {
      expect(html, `排盘节缺少「${label}」`).toContain(label)
    }
    expect(html).toContain('九、说明与边界')
  })

  it('排盘节带格局条目、命中宫位/星与核对状态', () => {
    const html = renderWindowReportHtml(result, { ...META, paipan })
    expect(html).toContain('格局清单口径')
    expect(html).toContain('正零神方位')
    expect(html).toContain('原文未核对')
    expect(html).toContain('已计算验证')
    expect(html).toContain('未实现（各派判定条件分歧或仅单源）')
    // 有排盘时说明段落如实写明格局层标「算」，不得沿用「没有任何一条达到算」
    expect(html).toContain('排盘格局层')
    expect(html).not.toContain('当前没有任何一条达到「核」或「算」')
  })

  it('排盘节把单宫伏吟／反吟放进次级区，并写明必中原因', () => {
    const html = renderWindowReportHtml(result, { ...META, paipan })
    expect(html).toContain('单宫伏吟/反吟（结构性必中，仅供逐宫参考）')
    expect(html).toContain('顺飞的盘必有一宫与元旦盘本宫数相加为十')
    expect(html).toContain('逆飞的盘必有一宫等于元旦盘本宫数')
    expect(html).toContain('不是稀有格局，也不表示凶兆')
  })

  it('城门条目在导出里带口径限制句，不宣称已开已用', () => {
    const html = renderWindowReportHtml(result, { ...META, paipan })
    if (html.includes('正城门') || html.includes('副城门')) {
      expect(html).toContain('须结合实地门路、水口与来去水核实')
      expect(html).toContain('不判定城门是否已开或已用')
    }
    expect(html).toContain('城门（正／副，旺星到位）')
  })

  it('无排盘时不出该节，章节编号顺延', () => {
    const html = renderWindowReportHtml(result, META)
    expect(html).not.toContain('排盘（同一坐向）')
    expect(html).toContain('八、说明与边界')
    // 没有排盘节时，择日规则仍无一条达到「核」或「算」
    expect(html).toContain('当前没有任何一条达到「核」或「算」')
  })
})

describe('窗口报告：三档与逐日排除', () => {
  const result = scan()
  const html = renderWindowReportHtml(result, META)

  it('含三档结论节、排序规则原文与逐日排除节', () => {
    expect(html).toContain('五、三档结论')
    expect(html).toContain('六、已排除的日子')
    expect(html).toContain(result.tierRule)
    expect(html).toContain(`三档在全部 ${result.eligible} 天合格候选中按当前口径排序选取`)
  })

  it('三档每档一行，含理由与差在哪', () => {
    for (const tier of result.tiers) {
      expect(html).toContain(tier.label)
      expect(html).toContain(tier.item.solarDate)
      expect(html).toContain(tier.reason)
    }
  })

  it('逐日排除明细逐条落地，条数与对账一致', () => {
    expect(html).toContain(`${result.excludedDays.length} 天`)
    for (const day of result.excludedDays.slice(0, 5)) {
      expect(html).toContain(day.solarDate)
    }
    expect(result.excludedDays).toHaveLength(result.rejected + result.unmatched)
  })

  it('仍然自包含：无外部脚本与样式', () => {
    expect(html).not.toMatch(/<script\s+src=/i)
    expect(html).not.toMatch(/<link[^>]+stylesheet/i)
  })

  it('含吉时换算节；未填经度时只显示时支并注明未换算', () => {
    // 本用例默认窗口没有候选日，换一个确有候选日的窗口验证吉时行
    const withCandidates = buildZeRi({
      startDate: '2026-03-01',
      daysCount: 60,
      category: 'YANG_RUZHAI',
      mountShan: '午',
      eventYear: 2026,
      familyBirths: [],
      maxResults: 20,
    })
    expect(withCandidates.items.length).toBeGreaterThan(0)
    const htmlWith = renderWindowReportHtml(withCandidates, {
      ...META,
      startDate: '2026-03-01',
      daysCount: 60,
    })
    expect(html).toContain('七、吉时换算')
    expect(htmlWith).toContain('未填经度，未换算钟表时间')
    expect(htmlWith).toContain('钟表时间＝真太阳时 − offset')
  })
})

describe('无候选窗口', () => {
  it('明确说「没有候选日」，而不是留空表', () => {
    const empty: ZeRiResult = {
      items: [],
      pool: [],
      scanned: 10,
      rejected: 10,
      unmatched: 0,
      eligible: 0,
      truncated: false,
      excludedByAlmanac: 0,
      excludedByHuangDao: 0,
      excludedByXiu: 0,
      rejections: [
        {
          name: '岁破',
          count: 10,
          review: false,
          source: '《协纪辨方书》',
          luckyStarDays: 2,
          luckyStarSamples: ['2026-11-03 值煞贡'],
          guidance: '本年岁破在午，坐午山兴工不可用',
        },
      ],
      excludedDays: [],
      tiers: [],
      tierRule: '占位规则',
      tierNote: '本窗无合格候选，三档为空。',
      notes: ['示例说明'],
    }
    const html = renderWindowReportHtml(empty, META)
    expect(html).toContain('没有候选日')
    expect(html).toContain('岁破')
    expect(html).toContain('值煞贡')
  })
})
