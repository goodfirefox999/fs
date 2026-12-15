// @vitest-environment jsdom
/**
 * 单日详情的用户可见字段都必须翻译：不得出现裸枚举（PARTIAL/unverified）、
 * 内部规则编号（ZWX_* / D3_*）或「校验状态」原值。
 */
import { describe, expect, it } from 'vitest'
import { mount } from '@vue/test-utils'
import { evaluateDay } from '@core/zeri/evaluate'
import DayDetail from '@desktop/components/DayDetail.vue'

describe('桌面单日详情：医疗/规则字段可读性', () => {
  it('不含裸枚举与内部规则编号', () => {
    let evaluation = evaluateDay({
      date: '2026-03-01',
      category: 'YANG_RUZHAI',
      mountShan: '午',
      sittingDeg: 180,
      eventYear: 2026,
      subjects: [{ date: '1975-06-01', gender: 'M' }],
      deceased: [{ date: '1950-06-15', gender: 'M' }],
    })
    for (let offset = 1; offset < 60 && evaluation.dasha.rejected; offset++) {
      const date = new Date(Date.UTC(2026, 2, 1 + offset)).toISOString().slice(0, 10)
      evaluation = evaluateDay({
        date,
        category: 'YANG_RUZHAI',
        mountShan: '午',
        sittingDeg: 180,
        eventYear: 2026,
        subjects: [{ date: '1975-06-01', gender: 'M' }],
        deceased: [{ date: '1950-06-15', gender: 'M' }],
      })
    }
    expect(evaluation.dasha.rejected).toBe(false)
    const wrapper = mount(DayDetail, { props: { evaluation } })
    const text = wrapper.text()
    expect(text).not.toMatch(/\b[A-Z][A-Z0-9]*_[A-Z0-9_]+\b/)
    expect(text).not.toMatch(/\b(PARTIAL|FULL|UNAVAILABLE|unverified|verified_by_human)\b/)
    expect(text).toContain('校验状态 原文未核对')
    // 五派卡片状态与校验标签走中文映射
    expect(text).not.toContain('PARTIAL')
  })

  it('合议冲突的规则编号显示中文规则名', () => {
    const evaluation = evaluateDay({
      date: '2026-12-02',
      category: 'YANG_DONGTU',
      mountShan: '午',
      sittingDeg: 180,
      eventYear: 2026,
      subjects: [{ date: '1975-06-01', gender: 'M' }],
    })
    const wrapper = mount(DayDetail, { props: { evaluation } })
    expect(wrapper.text()).not.toMatch(/\b[A-Z][A-Z0-9]*_[A-Z0-9_]+\b/)
  })
})
