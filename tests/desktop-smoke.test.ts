// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'

/**
 * 桌面工作台挂载冒烟测试。
 *
 * 存在的理由：`vite build` 不执行组件，模板里引用未定义变量（如曾经漏掉的
 * `degMountain`）能一路通过构建，直到用户打开应用才白屏。
 * 这条测试把「挂载 → 切模块 → 保存档案」整条链路跑一遍。
 */
describe('桌面工作台', () => {
  it('渲染择日工作台、切到档案、保存一份档案', async () => {
    const saved: unknown[][] = []
    window.desktop = {
      platform: 'darwin',
      loadArchives: vi.fn(async () => ({ archives: [] })),
      saveArchives: vi.fn(async (list: unknown[]) => {
        saved.push(list)
        return { ok: true, file: '/tmp/archives.json' }
      }),
      exportArchives: vi.fn(async () => ({ ok: true, file: '/tmp/out.json' })),
      importArchives: vi.fn(async () => ({ ok: false })),
    }

    const App = (await import('@desktop/App.vue')).default
    const wrapper = mount(App)
    await flushPromises()

    expect(wrapper.text()).toContain('居境罗盘')
    expect(wrapper.text()).toContain('用事')
    // 左侧面板的「度落某山」依赖 degMountain，漏定义时这里会抛错
    expect(wrapper.text()).toContain('度落')
    // 择日侧口径行反向明示八字口径（与八字页共用同源常量）
    expect(wrapper.text()).toContain('择日按历日口径，八字模块为盲派口径，两者晚子时日柱可能不同。')

    const navs = wrapper.findAll('.mod')
    expect(navs.length).toBeGreaterThanOrEqual(5)
    const nav = (label: string) => {
      const button = navs.find((item) => item.text().trim() === label)
      expect(button, `导航缺少「${label}」`).toBeTruthy()
      return button!
    }

    // 排盘：四派必须并列出现，缺数据也要出卡片（标 PARTIAL）
    await nav('排盘').trigger('click')
    await flushPromises()
    for (const label of ['八宅', '玄空飞星', '流年紫白', '仙命']) {
      expect(wrapper.text(), `排盘页缺少「${label}」卡片`).toContain(label)
    }
    // 玄空卡片带格局判定层（附加层，不挤占四局）与核对状态
    expect(wrapper.text()).toContain('格局清单口径')
    expect(wrapper.text()).toContain('正零神方位')
    expect(wrapper.text()).toContain('原文未核对')
    // 次级区：结构性必中的单宫项不与主要格局同级平铺
    expect(wrapper.text()).toContain('单宫伏吟/反吟（结构性必中，仅供逐宫参考）')

    // 八字：盲派排盘（吸收自 Zhenyi-bazi），默认样例自动出盘
    await nav('八字').trigger('click')
    await flushPromises()
    for (const label of [
      '盲派排盘',
      '命局点睛',
      '四柱命盘',
      '天干留意',
      '地支留意',
      '大运',
      '流年',
      '流月',
      '神煞',
      '出生地（省 / 市 / 区县',
      '即时排盘',
      '最近命盘',
      '晚子时对照',
    ]) {
      expect(wrapper.text(), `八字页缺少「${label}」`).toContain(label)
    }
    // 口径差异明示（本盘口径卡）：与择日模块口径不同、属口径差异非计算错误
    expect(wrapper.text()).toContain(
      '本模块按盲派口径（0 点换日、早晚子时分排），与择日模块口径（晚子时默认归当日，可在口径面板切换）不同；' +
        '23:00–24:00 出生/用事时两边日柱可能不同，属口径差异非计算错误。',
    )
    // 晚子时对照默认样例 2027-01-06 23:30：三口径签核值 + 本程序使用方标注
    for (const text of [
      '子初换日',
      '丙戌日 · 戊子时',
      '早晚子分柱',
      '乙酉日 · 戊子时',
      '子正换日',
      '乙酉日 · 丙子时',
      '择日默认（晚子时＝归当日）',
      '八字模块（盲派：0 点换日、早晚子时分排）',
    ]) {
      expect(wrapper.text(), `晚子时对照缺少「${text}」`).toContain(text)
    }
    // 默认样例 1990-06-15 12:00 男（安徽宣城，Asia/Shanghai 夏令时 +9 → 真太阳时 10:53）：四柱 庚午 壬午 辛亥 癸巳
    expect(wrapper.text()).toContain('辛亥')
    expect(wrapper.text()).toContain('天乙贵人')
    expect(wrapper.text()).toContain('乾造')
    // 神煞说明弹层：点神煞 → 显示说明 → 关闭
    const shaBtn = wrapper.findAll('button.chip.ss').find((btn) => btn.text().trim() === '天乙贵人')
    expect(shaBtn, '四柱表应有可点击的神煞「天乙贵人」').toBeTruthy()
    await shaBtn!.trigger('click')
    await flushPromises()
    expect(wrapper.text()).toContain('一句话取象')
    expect(wrapper.text()).toContain('传统提示')
    const closeSha = wrapper.findAll('button').find((btn) => btn.text().includes('关闭 ×'))
    expect(closeSha, '神煞弹层应有「关闭 ×」').toBeTruthy()
    await closeSha!.trigger('click')
    await flushPromises()
    expect(wrapper.text()).not.toContain('一句话取象')

    // 专业岁运：七柱联排 + 第一主功状态重演
    const luckTab = wrapper.findAll('button').find((btn) => btn.text().trim() === '专业岁运')
    expect(luckTab, '八字页应有「专业岁运」页签').toBeTruthy()
    await luckTab!.trigger('click')
    await flushPromises()
    for (const label of ['七柱联排', '第一主功 · 岁运状态重演', '大运阶段门', '触发依据']) {
      expect(wrapper.text(), `八字岁运页缺少「${label}」`).toContain(label)
    }
    // 盲派判盘：盘面探索（节点高亮 + 点击查看）+ 候选路径
    const judgeTab = wrapper.findAll('button').find((btn) => btn.text().trim() === '盲派判盘')
    expect(judgeTab, '八字页应有「盲派判盘」页签').toBeTruthy()
    await judgeTab!.trigger('click')
    await flushPromises()
    for (const label of ['盘面探索', '候选做功路径', '根气分层', '关系事实', '证据链']) {
      expect(wrapper.text(), `八字判盘页缺少「${label}」`).toContain(label)
    }
    expect(wrapper.find('.inspector').exists(), '盘面探索应默认选中第一主线主体节点').toBe(true)
    expect(wrapper.find('.inspector').text()).toContain('当前意向')
    // 点击日柱地支节点，探索面板切换到该节点
    const dayBranchBtn = wrapper.findAll('.explore-node.branch').at(2)
    expect(dayBranchBtn, '应有四柱地支节点按钮').toBeTruthy()
    await dayBranchBtn!.trigger('click')
    await flushPromises()
    expect(wrapper.find('.inspector').text()).toContain('地支实体')

    // 罗盘：读数面板与采用按钮
    await nav('罗盘').trigger('click')
    await flushPromises()
    expect(wrapper.text()).toContain('换算结果')
    expect(wrapper.text()).toContain('坐山')

    // 峦头：未关联档案时不能标注，必须明示先保存档案
    await nav('峦头').trigger('click')
    await flushPromises()
    expect(wrapper.text()).toContain('先保存档案才有归属')
    expect(wrapper.text()).toContain('当前工作台未关联档案')

    // 档案
    await nav('档案').trigger('click')
    await flushPromises()
    expect(wrapper.text()).toContain('还没有档案')

    const saveBtn = wrapper.findAll('button').find((btn) => btn.text().includes('保存为档案'))
    expect(saveBtn, '档案页应有「保存为档案」按钮').toBeTruthy()
    await saveBtn!.trigger('click')
    await flushPromises()

    expect(saved).toHaveLength(1)
    expect(saved[0]).toHaveLength(1)
    expect(wrapper.text()).toContain('已保存')
    // 保存时一并写入评估快照，列表应展示「上次结论」
    expect(wrapper.text()).toContain('上次结论')

    // 峦头：关联档案后出标注工具、九宫开关与判定面板
    await nav('峦头').trigger('click')
    await flushPromises()
    for (const label of ['选择/移动', '立极点', '坐向线', '比例尺', '点位', '墙线', '动线', '轮廓']) {
      expect(wrapper.text(), `峦头页缺少工具「${label}」`).toContain(label)
    }
    expect(wrapper.text()).toContain('九宫叠加')
    expect(wrapper.text()).toContain('保存标注层')
    expect(wrapper.text()).toContain('本次标注未命中已实现判定')
    expect(wrapper.text()).toContain('北向未标定')
  })
})
