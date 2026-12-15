// @vitest-environment jsdom
/**
 * 桌面流派预设（B3）回归锁。
 *
 * 钉住：套用只批量设置既有开关并触发重扫、保存/删除落本机、重开恢复、
 * 非法内容转只读明示、预设名不进口径行、真机 IPC 路径传的是普通对象。
 *
 * 「重开」用 `vi.resetModules()` + 重新 import 模拟：预设 store 是模块级单例，
 * 重置模块后 state 与 ready 标志都回到初始，等价于应用重启。
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'

const KEY = 'jl_presets_v1'

async function freshApp() {
  vi.resetModules()
  const [{ default: ControlPanel }, workbench] = await Promise.all([
    import('@desktop/components/ControlPanel.vue'),
    import('@desktop/workbench'),
  ])
  return { ControlPanel, createState: workbench.createState }
}

type Panel = Awaited<ReturnType<typeof freshApp>>['ControlPanel']
type PanelState = ReturnType<Awaited<ReturnType<typeof freshApp>>['createState']>

function mountPanel(ControlPanel: Panel, state: PanelState) {
  const scans: number[] = []
  const wrapper = mount(ControlPanel, {
    props: { state },
    attrs: { onScan: () => scans.push(1) },
  })
  return { wrapper, scans }
}

function presetRows(wrapper: ReturnType<typeof mountPanel>['wrapper']) {
  return wrapper.findAll('.preset')
}

function clickPresetAction(
  wrapper: ReturnType<typeof mountPanel>['wrapper'],
  name: string,
  action: '套用' | '删',
) {
  const row = presetRows(wrapper).find((item) => item.find('.preset-head b').text() === name)
  expect(row, `预设「${name}」不存在`).toBeTruthy()
  const button = row!.findAll('button').find((item) => item.text().trim() === action)
  expect(button, `预设「${name}」缺少「${action}」`).toBeTruthy()
  return button!
}

beforeEach(() => {
  localStorage.clear()
  delete (window as { desktop?: unknown }).desktop
})

describe('桌面预设：套用', () => {
  it('三套内置预设各带出处说明与取值摘要', async () => {
    const { ControlPanel, createState } = await freshApp()
    const { wrapper } = mountPanel(ControlPanel, createState())
    await flushPromises()

    const rows = presetRows(wrapper)
    expect(rows).toHaveLength(3)
    expect(rows.map((row) => row.find('.preset-head b').text())).toEqual([
      '通书口径',
      '真太阳时口径',
      '四家占山全排',
    ])
    for (const row of rows) {
      expect(row.find('.preset-note').text().length).toBeGreaterThan(20)
      expect(row.find('.preset-summary').text()).toContain('晚子时')
    }
    // 预设卡不出现「当前口径」字样：口径行只在扫描范围卡里按实际取值拼装
    expect(wrapper.find('.preset-card').text()).not.toContain('当前口径')
  })

  it('套用只写八个开关并触发重扫；口径行按实际取值变化', async () => {
    const { ControlPanel, createState } = await freshApp()
    const state = createState()
    state.mountShan = '乾'
    state.sittingDeg = 315
    state.hourClock = '23:30'
    state.longitudeDeg = 104.1
    const { wrapper, scans } = mountPanel(ControlPanel, state)
    await flushPromises()

    await clickPresetAction(wrapper, '四家占山全排', '套用').trigger('click')
    await flushPromises()

    expect(state.sanShaMode).toBe('all')
    expect(state.chongSangMode).toBe('reject')
    expect(state.onlyHuangDao).toBe(true)
    expect(state.avoidXiuXiong).toBe(true)
    expect(state.lateZiMode).toBe('SAME_DAY')
    expect(state.trueSolarMode).toBe('OFF')
    // 其余输入不动
    expect(state.mountShan).toBe('乾')
    expect(state.sittingDeg).toBe(315)
    expect(state.hourClock).toBe('23:30')
    expect(state.longitudeDeg).toBe(104.1)
    expect(scans).toHaveLength(1)

    // 开关控件跟着变，口径行按实际取值重排（预设名不进口径行）
    expect((wrapper.find('#sansha').element as HTMLSelectElement).value).toBe('all')
    const line = wrapper.find('.tip.koujing').text()
    expect(line).toContain('晚子时＝归当日')
    expect(line).not.toContain('预设')
    expect(line).not.toContain('四家占山全排')
  })

  it('套用真太阳时口径但没填经度：口径行如实写未生效', async () => {
    const { ControlPanel, createState } = await freshApp()
    const { wrapper } = mountPanel(ControlPanel, createState())
    await flushPromises()

    await clickPresetAction(wrapper, '真太阳时口径', '套用').trigger('click')
    await flushPromises()
    expect(wrapper.find('.tip.koujing').text()).toContain('未填经度，真太阳时口径未生效')
  })

  it('与当前开关一致的预设打标记，改任一开关后标记消失', async () => {
    const { ControlPanel, createState } = await freshApp()
    const state = createState()
    const { wrapper } = mountPanel(ControlPanel, state)
    await flushPromises()

    const marked = () =>
      presetRows(wrapper)
        .filter((row) => row.findAll('.chip.ok').length > 0)
        .map((row) => row.find('.preset-head b').text())
    // 桌面默认开关与通书口径逐项相同
    expect(marked()).toEqual(['通书口径'])

    state.folkMode = 'warn'
    await flushPromises()
    expect(marked()).toEqual([])
  })
})

describe('桌面预设：保存 / 删除 / 重开恢复', () => {
  it('保存当前开关为自定义预设，删除后落盘同步', async () => {
    const { ControlPanel, createState } = await freshApp()
    const state = createState()
    state.sanShaMode = 'year'
    state.folkMode = 'warn'
    const { wrapper } = mountPanel(ControlPanel, state)
    await flushPromises()

    await wrapper.find('.preset-save input').setValue('我的口径')
    await wrapper.findAll('.preset-save button').find((b) => b.text() === '存为预设')!.trigger('click')
    await flushPromises()

    expect(presetRows(wrapper)).toHaveLength(4)
    const stored = JSON.parse(localStorage.getItem(KEY) ?? '[]')
    expect(stored).toHaveLength(1)
    expect(stored[0]).toMatchObject({
      name: '我的口径',
      builtIn: false,
      values: { sanShaMode: 'year', folkMode: 'warn', lateZiMode: 'SAME_DAY' },
    })
    // 输入框清空，提示写实际结果
    expect((wrapper.find('.preset-save input').element as HTMLInputElement).value).toBe('')
    expect(wrapper.text()).toContain('已保存预设「我的口径」')

    await clickPresetAction(wrapper, '我的口径', '删').trigger('click')
    await flushPromises()
    expect(presetRows(wrapper)).toHaveLength(3)
    expect(JSON.parse(localStorage.getItem(KEY) ?? '[]')).toHaveLength(0)
    expect(wrapper.text()).toContain('已删除预设「我的口径」')
  })

  it('重开后自定义预设仍在，套用恢复原取值', async () => {
    const first = await freshApp()
    const state = first.createState()
    state.trueSolarMode = 'HOUR_ONLY'
    state.jinShenMode = 'warn'
    const firstMount = mountPanel(first.ControlPanel, state)
    await flushPromises()
    await firstMount.wrapper.find('.preset-save input').setValue('时柱真太阳')
    await firstMount.wrapper
      .findAll('.preset-save button')
      .find((b) => b.text() === '存为预设')!
      .trigger('click')
    await flushPromises()
    firstMount.wrapper.unmount()

    const second = await freshApp()
    const nextState = second.createState()
    const secondMount = mountPanel(second.ControlPanel, nextState)
    await flushPromises()
    const rows = presetRows(secondMount.wrapper)
    expect(rows).toHaveLength(4)
    expect(rows[3].find('.preset-head b').text()).toBe('时柱真太阳')

    await clickPresetAction(secondMount.wrapper, '时柱真太阳', '套用').trigger('click')
    await flushPromises()
    expect(nextState.trueSolarMode).toBe('HOUR_ONLY')
    expect(nextState.jinShenMode).toBe('warn')
  })

  it('重名与空名拒绝并明示，不落盘', async () => {
    const { ControlPanel, createState } = await freshApp()
    const { wrapper } = mountPanel(ControlPanel, createState())
    await flushPromises()

    const save = async (name: string) => {
      await wrapper.find('.preset-save input').setValue(name)
      await wrapper.findAll('.preset-save button').find((b) => b.text() === '存为预设')!.trigger('click')
      await flushPromises()
    }
    await save('   ')
    expect(wrapper.text()).toContain('预设名称不能为空')
    await save('甲')
    await save('甲')
    expect(wrapper.text()).toContain('已存在同名预设「甲」')
    expect(JSON.parse(localStorage.getItem(KEY) ?? '[]')).toHaveLength(1)
  })
})

describe('桌面预设：只读保护与 IPC 边界', () => {
  it('本机内容非法时转只读并明示，不覆盖原内容', async () => {
    localStorage.setItem(KEY, JSON.stringify([{ id: 'p_bad', name: '坏', builtIn: false, values: {} }]))
    const { ControlPanel, createState } = await freshApp()
    const { wrapper } = mountPanel(ControlPanel, createState())
    await flushPromises()

    expect(presetRows(wrapper)).toHaveLength(3) // 只剩内置
    expect(wrapper.text()).toContain('本次会话不写入预设')
    await wrapper.find('.preset-save input').setValue('甲')
    await wrapper.findAll('.preset-save button').find((b) => b.text() === '存为预设')!.trigger('click')
    await flushPromises()
    expect(wrapper.text()).toContain('预设当前只读，未保存')
    // 原内容一字未改
    expect(localStorage.getItem(KEY)).toBe(
      JSON.stringify([{ id: 'p_bad', name: '坏', builtIn: false, values: {} }]),
    )
  })

  it('真机 IPC 路径：读取走 presets:load，保存传的是普通对象', async () => {
    const saved: unknown[][] = []
    const loadPresets = vi.fn(async () => ({ presets: [] }))
    const savePresets = vi.fn(async (list: unknown[]) => {
      // 桥接桩按真机纪律对入参做结构化克隆：响应式代理会在这里抛错
      saved.push(structuredClone(list))
      return { ok: true, file: '/tmp/presets.json' }
    })
    window.desktop = { platform: 'darwin', loadPresets, savePresets } as unknown as NonNullable<
      Window['desktop']
    >

    const { ControlPanel, createState } = await freshApp()
    const { wrapper } = mountPanel(ControlPanel, createState())
    await flushPromises()
    expect(loadPresets).toHaveBeenCalledTimes(1)

    await wrapper.find('.preset-save input').setValue('IPC 预设')
    await wrapper.findAll('.preset-save button').find((b) => b.text() === '存为预设')!.trigger('click')
    await flushPromises()

    expect(saved).toHaveLength(1)
    expect(saved[0]).toHaveLength(1)
    expect((saved[0][0] as { name: string }).name).toBe('IPC 预设')
    // 浏览器预览退回 localStorage：真机路径下不该写它
    expect(localStorage.getItem(KEY)).toBeNull()
  })

  it('主进程返回 readOnly 时本次会话不写入', async () => {
    const savePresets = vi.fn(async () => ({ ok: true }))
    window.desktop = {
      platform: 'darwin',
      loadPresets: vi.fn(async () => ({
        presets: [],
        readOnly: true,
        warning: '预设文件无法解析（测试），本次会话不写入预设。',
      })),
      savePresets,
    } as unknown as NonNullable<Window['desktop']>

    const { ControlPanel, createState } = await freshApp()
    const { wrapper } = mountPanel(ControlPanel, createState())
    await flushPromises()
    expect(wrapper.text()).toContain('预设文件无法解析')

    await wrapper.find('.preset-save input').setValue('甲')
    await wrapper.findAll('.preset-save button').find((b) => b.text() === '存为预设')!.trigger('click')
    await flushPromises()
    expect(savePresets).not.toHaveBeenCalled()
    expect(wrapper.text()).toContain('预设当前只读，未保存')
  })
})
