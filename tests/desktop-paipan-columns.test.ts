// @vitest-environment jsdom
/**
 * 桌面排盘三栏（B1）回归锁。
 *
 * 钉住两件事：
 * 1. 布局搬动后结论数据逐字不变 —— 四派卡片、盘面九宫、说明与口径行的渲染文本
 *    与三栏改造前捕获的 golden 完全一致；核心层 `buildPaipanReport` / `buildPaipanChart`
 *    的输出也与改造前逐字节一致。
 * 2. 三栏各归其位：左栏是输入与口径（复用择日页同一套控件）、中栏是盘面与分层开关、
 *    右栏是解读（口径行、格局清单、逐宫分析）。
 */
import fs from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import PaipanView from '@desktop/views/PaipanView.vue'
import { createState } from '@desktop/workbench'
import { DEFAULT_LAYERS, toggleLayer, type PalaceLayerId } from '@core/paipan/layers'
import { buildPaipanChart, buildPaipanReport } from '@core/paipan'
import { GRID_ORDER, PALACES } from '@core/constants/luoshu'

const VIEW_BEFORE = JSON.parse(
  fs.readFileSync(path.resolve(__dirname, 'fixtures/paipan-view-before.json'), 'utf8'),
) as {
  directTips: string[]
  alerts: string[]
  schools: string[]
  cells: string[]
  notes: string[]
}
const DATA_BEFORE = JSON.parse(
  fs.readFileSync(path.resolve(__dirname, 'fixtures/paipan-data-before.json'), 'utf8'),
) as { report: unknown; chart: unknown }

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

function mountView(layers: PalaceLayerId[] = [...DEFAULT_LAYERS]) {
  return mount(PaipanView, { props: { state: fixedState(), layers } })
}

describe('B1 三栏：结论数据与改造前逐字一致', () => {
  it('四派卡片、盘面九宫与说明的渲染文本与改造前相同', async () => {
    const wrapper = mountView()
    await flushPromises()
    expect(wrapper.findAll('.school').map((item) => norm(item.text()))).toEqual(VIEW_BEFORE.schools)
    expect(wrapper.findAll('.palace-grid .cell').map((item) => norm(item.text()))).toEqual(
      VIEW_BEFORE.cells,
    )
    expect(wrapper.findAll('.notes .note').map((item) => norm(item.text()))).toEqual(
      VIEW_BEFORE.notes,
    )
    expect(wrapper.findAll('.alert').map((item) => norm(item.text()))).toEqual(VIEW_BEFORE.alerts)
  })

  it('口径行文案不变：改造前在页首，改造后移到右栏', async () => {
    const wrapper = mountView()
    await flushPromises()
    // 页首只剩「坐向与人员沿用……」一条；口径行整句出现在右栏
    expect(wrapper.findAll('.paipan > .tip').map((item) => norm(item.text()))).toEqual([
      VIEW_BEFORE.directTips[0],
    ])
    expect(norm(wrapper.find('.col.right .koujing').text())).toBe(VIEW_BEFORE.directTips[1])
  })

  it('核心层输出与改造前逐字节一致（报告 + 盘面）', () => {
    const state = fixedState()
    const year = Number(state.startDate.slice(0, 4))
    const report = buildPaipanReport({
      mountShan: state.mountShan,
      sittingDeg: state.sittingDeg,
      year,
      asOfDate: state.startDate,
      members: state.subjects.map((person) => ({
        relation: person.label,
        birth: { date: person.date, gender: person.gender },
      })),
      deceased: state.deceased.map((person) => ({
        label: person.label,
        birth: { date: person.date, gender: person.gender },
      })),
    })
    const chart = buildPaipanChart({
      sittingDeg: state.sittingDeg,
      year,
      asOfDate: state.startDate,
    })
    expect(JSON.parse(JSON.stringify({ report, chart }))).toEqual(DATA_BEFORE)
  })
})

describe('B1 三栏：各栏内容归位', () => {
  it('左栏是输入与口径：用事年份 + 择日页那套控件', async () => {
    const wrapper = mountView()
    await flushPromises()
    const left = wrapper.find('.col.left')
    expect(left.exists()).toBe(true)
    expect(left.find('input.year').exists()).toBe(true)
    // 坐山、线度、晚子时、真太阳时、经度都是择日页同一组件的控件
    for (const selector of ['#shan', '#deg', '#latezi', '#truesolar', '#lon']) {
      expect(left.find(selector).exists(), `左栏缺少 ${selector}`).toBe(true)
    }
    expect(left.find('.tip.koujing').exists()).toBe(true)
  })

  it('中栏是盘面与分层开关，右栏是解读', async () => {
    const wrapper = mountView()
    await flushPromises()
    const center = wrapper.find('.col.center')
    const right = wrapper.find('.col.right')
    expect(center.find('.palace-grid').exists()).toBe(true)
    expect(center.findAll('.layer-chip')).toHaveLength(7)
    expect(center.find('.school').exists()).toBe(false)

    expect(right.find('.koujing').exists()).toBe(true)
    expect(right.findAll('.school')).toHaveLength(4)
    expect(right.find('.palaces').exists()).toBe(true)
    expect(right.findAll('.palace-list li')).toHaveLength(9)
    expect(right.find('.notes').exists()).toBe(true)
  })

  it('逐宫分析数值与盘面同源：九宫顺序与各层星数逐一对应', async () => {
    const wrapper = mountView()
    await flushPromises()
    const cells = wrapper.findAll('.palace-grid .cell').map((item) => norm(item.text()))
    const items = wrapper.findAll('.palace-list li')
    expect(items).toHaveLength(9)
    items.forEach((item, index) => {
      const cell = cells[index]
      const meta = PALACES[GRID_ORDER[index]]
      expect(norm(item.find('.palace-head').text()), `第 ${index + 1} 宫宫位不对应`).toBe(
        `${meta.trigram}宫${meta.direction}`,
      )
      const stars = norm(item.find('.palace-stars').text())
      for (const token of ['运', '山', '向', '年', '月']) {
        const hit = cell.match(new RegExp(`${token}(\\d)`))
        if (hit) expect(stars, `第 ${index + 1} 宫 ${token} 星与盘面不一致`).toContain(`${token} ${hit[1]}`)
      }
    })
  })

  it('逐宫分析按分层显示：关闭格局层后不列命中项，关闭数值层后不列该层星数', async () => {
    const wrapper = mountView(toggleLayer(DEFAULT_LAYERS, 'patterns'))
    await flushPromises()
    expect(wrapper.findAll('.palace-list li')).toHaveLength(9)
    expect(wrapper.findAll('.whole-hit')).toHaveLength(0)
    expect(wrapper.find('.palace-list').text()).not.toContain('单宫')

    const noShan = mountView(toggleLayer(DEFAULT_LAYERS, 'shan'))
    await flushPromises()
    expect(noShan.find('.palace-list').text()).not.toContain('山 ')
    expect(noShan.findAll('.palace-list li')).toHaveLength(9)
  })

  it('改左栏输入后三栏同步刷新：换坐山线度，盘面与解读一起变', async () => {
    const wrapper = mountView()
    await flushPromises()
    const before = norm(wrapper.find('.col.center .palace-grid').text())
    await wrapper.find('#deg').setValue(180)
    await wrapper.find('#deg').trigger('change')
    await flushPromises()
    const after = norm(wrapper.find('.col.center .palace-grid').text())
    expect(after).not.toBe(before)
    expect(norm(wrapper.find('.bar').text())).toContain('午山 180°')
    expect(wrapper.findAll('.col.right .school')).toHaveLength(4)
  })
})
