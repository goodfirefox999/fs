// @vitest-environment jsdom
/**
 * 桌面「最近使用」（B4）回归锁。
 *
 * 钉住：显式重扫记查询、载入档案记档案、条目只存摘要与引用 id、
 * 档案被删后标已失效且不消失、恢复写回输入、清空、上限 10、重开恢复。
 *
 * 「重开」用 `vi.resetModules()` + 重新 import 模拟；存储走浏览器预览的 localStorage 退回路径。
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'

const RECENT_KEY = 'jl_recent_v1'

async function mountApp() {
  vi.resetModules()
  const { default: App } = await import('@desktop/App.vue')
  const wrapper = mount(App)
  await flushPromises()
  return wrapper
}

function stored(): Array<Record<string, unknown>> {
  return JSON.parse(localStorage.getItem(RECENT_KEY) ?? '[]')
}

function openRecent(wrapper: VueWrapper) {
  const button = wrapper.findAll('.recent-wrap .mod')[0]
  expect(button, '顶栏缺少「最近」入口').toBeTruthy()
  return button
}

function rows(wrapper: VueWrapper) {
  return wrapper.findAll('.recent-list li')
}

function navTo(wrapper: VueWrapper, label: string) {
  const button = wrapper.findAll('.mod').find((item) => item.text().trim() === label)
  expect(button, `导航缺少「${label}」`).toBeTruthy()
  return button!.trigger('click')
}

async function saveArchive(wrapper: VueWrapper, title: string) {
  await navTo(wrapper, '档案')
  await flushPromises()
  await wrapper.find('.title-input').setValue(title)
  const save = wrapper.findAll('button.btn').find((item) => item.text().includes('保存为档案'))
  expect(save, '档案页应有「保存为档案」').toBeTruthy()
  await save!.trigger('click')
  await flushPromises()
}

async function loadArchive(wrapper: VueWrapper, title: string) {
  await navTo(wrapper, '档案')
  await flushPromises()
  const row = wrapper.findAll('.archive .card, .archive li').find((item) => item.text().includes(title))
  expect(row, `档案列表缺少「${title}」`).toBeTruthy()
  const load = row!.findAll('button').find((item) => item.text().trim() === '载入')
  await load!.trigger('click')
  await flushPromises()
}

async function clickRecentRow(wrapper: VueWrapper, text: string) {
  await openRecent(wrapper).trigger('click')
  await flushPromises()
  const row = rows(wrapper).find((item) => item.text().includes(text))
  expect(row, `最近使用缺少「${text}」`).toBeTruthy()
  await row!.find('.recent-row').trigger('click')
  await flushPromises()
}

beforeEach(() => {
  localStorage.clear()
  delete (window as { desktop?: unknown }).desktop
  window.confirm = vi.fn(() => true)
})

describe('桌面最近使用：记录', () => {
  it('显式点「立即重扫」记一条查询；自动重扫不记', async () => {
    const wrapper = await mountApp()
    expect(stored()).toHaveLength(0)

    await wrapper.find('button.scan').trigger('click')
    await flushPromises()
    const list = stored()
    expect(list).toHaveLength(1)
    expect(list[0]).toMatchObject({ kind: 'query', refId: '', title: '查询' })
    expect(String(list[0].summary)).toContain('入宅安床')

    // 改输入触发自动重扫：不新增条目
    await wrapper.find('#deg').setValue(30)
    await wrapper.find('#deg').trigger('change')
    await flushPromises()
    expect(stored()).toHaveLength(1)
  })

  it('载入档案记一条档案条目，只存 id 与摘要', async () => {
    const wrapper = await mountApp()
    await saveArchive(wrapper, '甲档案')
    expect(stored().filter((item) => item.kind === 'archive')).toHaveLength(0)

    await loadArchive(wrapper, '甲档案')
    const archiveEntries = stored().filter((item) => item.kind === 'archive')
    expect(archiveEntries).toHaveLength(1)
    expect(archiveEntries[0].title).toBe('甲档案')
    expect(typeof archiveEntries[0].refId).toBe('string')
    expect(String(archiveEntries[0].refId)).not.toBe('')
    // 不复制档案内容：条目里没有人员、坐向明细与结论
    const text = JSON.stringify(archiveEntries[0])
    for (const key of ['subjects', 'deceased', 'reading', 'inputHash', 'lastEvaluation']) {
      expect(text).not.toContain(key)
    }
  })

  it('顶栏入口显示条数，面板列出条目与摘要', async () => {
    const wrapper = await mountApp()
    await wrapper.find('button.scan').trigger('click')
    await flushPromises()
    expect(openRecent(wrapper).text()).toContain('1')

    await openRecent(wrapper).trigger('click')
    await flushPromises()
    expect(wrapper.find('.recent-panel').text()).toContain('只存摘要与引用 id')
    expect(rows(wrapper)).toHaveLength(1)
    expect(rows(wrapper)[0].find('.recent-kind').text()).toBe('查询')
    expect(rows(wrapper)[0].find('.recent-summary').text()).toContain('起 90 天')
  })

  it('上限 10 条：第 11 条起把最旧的挤掉', async () => {
    const wrapper = await mountApp()
    for (let index = 1; index <= 11; index++) {
      await wrapper.find('#days').setValue(index % 2 === 0 ? 60 : 90)
      await wrapper.find('#start').setValue(`2027-0${(index % 9) + 1}-0${(index % 8) + 1}`)
      await wrapper.find('button.scan').trigger('click')
      await flushPromises()
    }
    const list = stored()
    expect(list).toHaveLength(10)
    expect(list.every((item) => item.kind === 'query')).toBe(true)
  })
})

describe('桌面最近使用：恢复 / 失效 / 清空 / 重开', () => {
  it('点查询条目写回用事、坐山与窗口，其余输入保持当前', async () => {
    const wrapper = await mountApp()
    // 记一条：午山 180°、2027-03-01 起 180 天、动土修造
    await wrapper.find('#shan').setValue('午')
    await wrapper.find('#shan').trigger('change')
    await wrapper.find('#start').setValue('2027-03-01')
    await wrapper.find('#days').setValue(180)
    await wrapper.findAll('.cat').find((item) => item.text().includes('动土修造'))!.trigger('click')
    await flushPromises()
    await wrapper.find('button.scan').trigger('click')
    await flushPromises()
    const recorded = String(stored()[0].summary)
    expect(recorded).toContain('动土修造 · 午山 180° · 2027-03-01 起 180 天')

    // 把输入改掉，再从最近使用恢复
    await wrapper.find('#shan').setValue('子')
    await wrapper.find('#shan').trigger('change')
    await wrapper.find('#start').setValue('2026-12-20')
    await wrapper.find('#days').setValue(30)
    await flushPromises()

    await clickRecentRow(wrapper, '动土修造 · 午山 180°')
    expect((wrapper.find('#shan').element as HTMLSelectElement).value).toBe('午')
    expect((wrapper.find('#deg').element as HTMLInputElement).value).toBe('180')
    expect((wrapper.find('#start').element as HTMLInputElement).value).toBe('2027-03-01')
    expect((wrapper.find('#days').element as HTMLSelectElement).value).toBe('180')
    expect(wrapper.find('.cat.on').text()).toContain('动土修造')
    expect(wrapper.find('.recent-panel').text()).toContain('其余输入保持当前')
  })

  it('档案被删后条目标已失效且不消失，点它只给明示', async () => {
    const wrapper = await mountApp()
    await saveArchive(wrapper, '待删档案')
    await loadArchive(wrapper, '待删档案')
    expect(stored().filter((item) => item.kind === 'archive')).toHaveLength(1)

    await navTo(wrapper, '档案')
    await flushPromises()
    const row = wrapper.findAll('.archive .card, .archive li').find((item) => item.text().includes('待删档案'))
    const remove = row!.findAll('button').find((item) => item.text().trim() === '删除')
    await remove!.trigger('click')
    await flushPromises()

    // 条目仍在清单里，只是失效
    expect(stored().filter((item) => item.kind === 'archive')).toHaveLength(1)
    await openRecent(wrapper).trigger('click')
    await flushPromises()
    const entry = rows(wrapper).find((item) => item.text().includes('待删档案'))
    expect(entry!.find('.chip.bad').text()).toBe('已失效')

    await entry!.find('.recent-row').trigger('click')
    await flushPromises()
    expect(wrapper.find('.recent-panel').text()).toContain('已不存在，条目已失效')
  })

  it('删一条与清空都落盘', async () => {
    const wrapper = await mountApp()
    await wrapper.find('button.scan').trigger('click')
    await flushPromises()
    await wrapper.find('#days').setValue(180)
    await wrapper.find('#start').setValue('2027-05-05')
    await wrapper.find('button.scan').trigger('click')
    await flushPromises()
    expect(stored()).toHaveLength(2)

    await openRecent(wrapper).trigger('click')
    await flushPromises()
    await rows(wrapper)[0].find('.linkbtn.del').trigger('click')
    await flushPromises()
    expect(stored()).toHaveLength(1)

    const clear = wrapper.findAll('.recent-panel .linkbtn').find((item) => item.text().trim() === '清空')
    await clear!.trigger('click')
    await flushPromises()
    expect(stored()).toHaveLength(0)
    expect(wrapper.find('.recent-panel').text()).toContain('还没有记录')
  })

  it('重开后清单仍在', async () => {
    const first = await mountApp()
    await first.find('button.scan').trigger('click')
    await flushPromises()
    first.unmount()

    const second = await mountApp()
    await openRecent(second).trigger('click')
    await flushPromises()
    expect(rows(second)).toHaveLength(1)
    expect(rows(second)[0].find('.recent-kind').text()).toBe('查询')
  })

  it('本机内容非法时转只读并明示，不覆盖原内容', async () => {
    const bad = JSON.stringify([{ id: 'r_1', kind: 'note', refId: '', title: '坏', summary: '', at: 1 }])
    localStorage.setItem(RECENT_KEY, bad)
    const wrapper = await mountApp()
    expect(wrapper.find('.recent-panel').exists()).toBe(false)

    await wrapper.find('button.scan').trigger('click')
    await flushPromises()
    await openRecent(wrapper).trigger('click')
    await flushPromises()
    expect(wrapper.find('.recent-panel').text()).toContain('本次会话不写入')
    expect(localStorage.getItem(RECENT_KEY)).toBe(bad)
  })
})
