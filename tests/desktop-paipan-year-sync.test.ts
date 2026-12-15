// @vitest-environment jsdom
/**
 * 排盘页用事年份与起始日联动回归锁（2026-12-15）。
 *
 * 旧实现 `year` 只在挂载时读一次 `state.startDate`：在排盘页左栏改「起始日期」后，
 * 用事年份不跟随，盘面/流年停在旧年，且 archiveYear 与 year 不一致导致 asOfDate 被丢弃。
 */
import { describe, expect, it } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import PaipanView from '@desktop/views/PaipanView.vue'
import { createState } from '@desktop/workbench'
import { DEFAULT_LAYERS } from '@core/paipan/layers'

function norm(text: string): string {
  return text.replace(/\s+/g, ' ').trim()
}

function mountView() {
  const state = createState()
  state.mountShan = '乾'
  state.sittingDeg = 315
  state.startDate = '2026-03-01'
  const wrapper = mount(PaipanView, { props: { state, layers: [...DEFAULT_LAYERS] } })
  return { state, wrapper }
}

describe('排盘：用事年份与起始日联动', () => {
  it('未手改用事年份时，起始日跨年 → 流年/盘面随年份同步', async () => {
    const { state, wrapper } = mountView()
    await flushPromises()
    expect(norm(wrapper.text())).toContain('2026 年（丙午）')

    state.startDate = '2027-03-01'
    await flushPromises()
    expect(norm(wrapper.text())).toContain('2027 年（丁未）')
    expect(norm(wrapper.text())).not.toContain('2026 年（丙午）')
  })

  it('手改用事年份后，起始日变动不覆盖手输年份', async () => {
    const { state, wrapper } = mountView()
    await flushPromises()

    await wrapper.find('input.year').setValue('2030')
    await flushPromises()
    expect(norm(wrapper.text())).toContain('2030 年（庚戌）')

    state.startDate = '2027-03-01'
    await flushPromises()
    expect(norm(wrapper.text())).toContain('2030 年（庚戌）')
    expect(norm(wrapper.text())).not.toContain('2027 年（丁未）')
  })

  it('用事年份被清空/越界时不崩溃：明示并按起始日年份回退', async () => {
    const { wrapper } = mountView()
    await flushPromises()

    await wrapper.find('input.year').setValue('')
    await flushPromises()
    expect(norm(wrapper.text())).toContain('用事年份需在 1900–2100 之间')
    expect(norm(wrapper.text())).toContain('2026 年（丙午）')
  })

  it('推运年份越界时明示错误并退回用事年份的盘，不把异常抛进渲染', async () => {
    const { wrapper } = mountView()
    await flushPromises()

    await wrapper.find('.tuiyun-switch input').setValue(true)
    await flushPromises()
    const inputs = wrapper.findAll('input.year')
    expect(inputs.length).toBeGreaterThanOrEqual(2)
    await inputs[1].setValue('1800')
    await flushPromises()
    expect(norm(wrapper.text())).toContain('推运年份超出 1900–2100')
    // 仍然渲染出用事年份的流年，而不是白屏
    expect(norm(wrapper.text())).toContain('2026 年（丙午）')
  })
})
