// @vitest-environment jsdom
/**
 * 桌面排盘推运（B5）回归锁。
 *
 * 钉住：推运时流年/流月/太岁/岁破/三煞与元运随所选时间联动重算、
 * 横幅与说明明示推运年份与档案用事年份的区别、不改档案与哈希、
 * 退出推运后盘面与解读逐字恢复。
 */
import { describe, expect, it } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import PaipanView from '@desktop/views/PaipanView.vue'
import { createState } from '@desktop/workbench'
import { workbenchInputPayload } from '@desktop/archive/model'
import { DEFAULT_LAYERS } from '@core/paipan/layers'

function fixedState() {
  const state = createState()
  state.mountShan = '乾'
  state.sittingDeg = 315
  state.startDate = '2026-03-01'
  state.subjects = [{ label: '主命1', date: '1975-06-01', gender: 'M' }]
  state.deceased = [{ label: '先父', date: '1938-04-12', gender: 'M' }]
  return state
}

function norm(text: string): string {
  return text.replace(/\s+/g, ' ').trim()
}

function mountView(state = fixedState()) {
  return mount(PaipanView, { props: { state, layers: [...DEFAULT_LAYERS] } })
}

function snapshot(wrapper: ReturnType<typeof mountView>) {
  return {
    cells: wrapper.findAll('.palace-grid .cell').map((item) => norm(item.text())),
    schools: wrapper.findAll('.school').map((item) => norm(item.text())),
    notes: wrapper.findAll('.notes .note').map((item) => norm(item.text())),
    palaces: wrapper.findAll('.palace-list li').map((item) => norm(item.text())),
  }
}

async function openTuiYun(wrapper: ReturnType<typeof mountView>) {
  await wrapper.find('.tuiyun-switch input').setValue(true)
  await flushPromises()
}

async function setTuiYun(
  wrapper: ReturnType<typeof mountView>,
  year: number,
  month: number | null,
) {
  await wrapper.findAll('.tuiyun-fields input')[0].setValue(year)
  await wrapper.find('.select.month').setValue(month === null ? '' : String(month))
  await flushPromises()
}

describe('推运联动', () => {
  it('默认不推运：盘面与解读就是用事年份的现状', async () => {
    const wrapper = mountView()
    await flushPromises()
    expect(wrapper.find('.tuiyun-banner').exists()).toBe(false)
    expect(wrapper.find('.tuiyun-fields').exists()).toBe(false)
    const before = snapshot(wrapper)
    expect(before.cells[0]).toContain('年')
    expect(before.notes.some((note) => note.includes('按用事日期 2026-03-01'))).toBe(true)
  })

  it('开推运并选年月：流年/流月/太岁/岁破/三煞与元运一起变', async () => {
    const wrapper = mountView()
    await flushPromises()
    const before = snapshot(wrapper)

    await openTuiYun(wrapper)
    await setTuiYun(wrapper, 2020, 6)
    const after = snapshot(wrapper)

    expect(after.cells).not.toEqual(before.cells)
    expect(after.schools).not.toEqual(before.schools)
    expect(after.palaces).not.toEqual(before.palaces)

    // 流年紫白卡片写的是推运年份的年柱、太岁与三煞
    const feiXing = after.schools.find((text) => text.startsWith('流年紫白'))!
    expect(feiXing).toContain('2020 年（庚子）')
    expect(feiXing).toContain('太岁方位子')
    expect(feiXing).not.toContain('2026 年（丙午）')
    // 玄空元运按推运日期的立春归属年取：2020 年在八运
    const xuanKong = after.schools.find((text) => text.startsWith('玄空飞星'))!
    expect(xuanKong).toContain('8 运')
  })

  it('推运到同一元运内的别的年份：元运不变，流年与流月照变', async () => {
    const wrapper = mountView()
    await flushPromises()
    const before = snapshot(wrapper)
    await openTuiYun(wrapper)
    await setTuiYun(wrapper, 2027, 6)
    const after = snapshot(wrapper)
    expect(after.cells).not.toEqual(before.cells)
    expect(after.schools.find((text) => text.startsWith('流年紫白'))).toContain('2027 年（丁未）')
    expect(after.schools.find((text) => text.startsWith('玄空飞星'))).toContain('9 运')
  })

  it('跨运年：2024 年 1 月是八运，2 月是九运', async () => {
    const wrapper = mountView()
    await flushPromises()
    await openTuiYun(wrapper)

    await setTuiYun(wrapper, 2024, 1)
    const jan = snapshot(wrapper)
    expect(jan.schools.find((text) => text.startsWith('玄空飞星'))).toContain('8 运')
    expect(jan.notes[0]).toContain('2024-01-15')
    expect(jan.notes[0]).toContain('立春归属年（2023 年）')
    // 年盘与元运同属 2023 癸卯年/八运，不再出现「2024 年（甲辰）」自相矛盾
    const janFeiXing = jan.schools.find((text) => text.startsWith('流年紫白'))!
    expect(janFeiXing).toContain('2023 年（癸卯）')
    expect(janFeiXing).not.toContain('2024 年（甲辰）')
    expect(jan.notes.some((note) => note.includes('按 2024-01-15 的立春归属年（2023 年）取'))).toBe(true)

    await setTuiYun(wrapper, 2024, 2)
    const feb = snapshot(wrapper)
    expect(feb.schools.find((text) => text.startsWith('玄空飞星'))).toContain('9 运')
    expect(feb.notes[0]).toContain('2024-02-15')
    expect(feb.notes[0]).toContain('立春归属年（2024 年）')
    // 年盘随立春切换：2 月起归 2024 甲辰，变的是年盘、流月与元运
    expect(feb.cells).not.toEqual(jan.cells)
    expect(feb.schools.find((text) => text.startsWith('流年紫白'))).toContain('2024 年（甲辰）')
  })

  it('未选月份：只出流年、不出流月，元运按年号取并写明', async () => {
    const wrapper = mountView()
    await flushPromises()
    await openTuiYun(wrapper)
    await setTuiYun(wrapper, 2024, null)

    const snap = snapshot(wrapper)
    expect(snap.cells.every((cell) => !cell.includes('月'))).toBe(true)
    expect(snap.notes[0]).toContain('未做立春归属')
    expect(snap.schools.find((text) => text.startsWith('玄空飞星'))).toContain('9 运')
  })

  it('横幅与说明都明示推运年份与档案用事年份的区别', async () => {
    const wrapper = mountView()
    await flushPromises()
    await openTuiYun(wrapper)
    await setTuiYun(wrapper, 2027, 6)

    const banner = norm(wrapper.find('.tuiyun-banner').text())
    expect(banner).toContain('推运中')
    expect(banner).toContain('2027 年 6 月')
    expect(banner).toContain('档案用事年份仍是 2026 年')
    expect(banner).toContain('本页不改动档案')

    const notes = wrapper.findAll('.notes .note').map((item) => norm(item.text()))
    expect(notes[0]).toContain('档案用事年份为 2026 年')
    // 引擎那行「按用事日期」的说法在推运时不再出现
    expect(notes.some((note) => note.includes('按用事日期'))).toBe(false)
  })
})

describe('不改档案、退出恢复', () => {
  it('推运全程不改工作台状态与哈希 payload', async () => {
    const state = fixedState()
    const payloadBefore = JSON.stringify(workbenchInputPayload(state))
    const wrapper = mountView(state)
    await flushPromises()

    await openTuiYun(wrapper)
    await setTuiYun(wrapper, 2027, 6)
    await setTuiYun(wrapper, 2024, 1)
    expect(JSON.stringify(workbenchInputPayload(state))).toBe(payloadBefore)
    // 用事年份输入框在推运中锁定，退出后恢复可改
    expect(wrapper.find('.year-card input.year').attributes('disabled')).toBeDefined()
  })

  it('退出推运后盘面、解读与说明逐字恢复', async () => {
    const wrapper = mountView()
    await flushPromises()
    const before = snapshot(wrapper)

    await openTuiYun(wrapper)
    await setTuiYun(wrapper, 2027, 6)
    expect(snapshot(wrapper)).not.toEqual(before)

    await wrapper.find('.tuiyun-exit').trigger('click')
    await flushPromises()
    expect(wrapper.find('.tuiyun-banner').exists()).toBe(false)
    expect(snapshot(wrapper)).toEqual(before)
    expect(wrapper.find('.year-card input.year').attributes('disabled')).toBeUndefined()
  })

  it('关掉推运开关同样恢复原状', async () => {
    const wrapper = mountView()
    await flushPromises()
    const before = snapshot(wrapper)
    await openTuiYun(wrapper)
    await setTuiYun(wrapper, 2030, 12)
    await wrapper.find('.tuiyun-switch input').setValue(false)
    await flushPromises()
    expect(snapshot(wrapper)).toEqual(before)
  })
})
