import fs from 'node:fs'
import path from 'node:path'
import { createRequire } from 'node:module'
import { describe, expect, it } from 'vitest'

const require = createRequire(import.meta.url)
const { safeExportName, safeExportPath, FALLBACK_NAME, EXPORTS_SUBDIR } = require('../desktop/paths.cjs') as {
  safeExportName: (raw: unknown, fallback?: string, ext?: string) => string
  safeExportPath: (userData: string, raw: unknown, fallback?: string, ext?: string) => string
  FALLBACK_NAME: string
  EXPORTS_SUBDIR: string
}

const mainSource = fs.readFileSync(path.resolve(process.cwd(), 'desktop/main.cjs'), 'utf8')
const packageJson = JSON.parse(fs.readFileSync(path.resolve(process.cwd(), 'package.json'), 'utf8')) as {
  scripts: Record<string, string>
}

describe('导出文件名沙箱', () => {
  it('渲染进程只能贡献文件名，不能贡献目录', () => {
    expect(safeExportName('../../etc/passwd')).toBe('passwd.json')
    expect(safeExportName('/Users/panshi/.ssh/id_rsa')).toBe('id_rsa.json')
    expect(safeExportName('..\\..\\secrets\\a.json')).toBe('a.json')
    expect(safeExportName('/abs/path/中文档案.json')).toBe('中文档案.json')
  })

  it('退化输入回落默认名，且结果永不含路径分隔符', () => {
    for (const raw of ['', null, undefined, '.', '..', '...', '   ', '///', 'a\\..\\..']) {
      const name = safeExportName(raw)
      expect(name, String(raw)).toBe(FALLBACK_NAME)
    }
    for (const raw of ['a\\b\\c', '../x', 'x/../../y', 'name\u0000with.json', '  spaced  .json']) {
      const name = safeExportName(raw)
      expect(name, raw).not.toMatch(/[/\\]/)
      expect(name.endsWith('.json'), name).toBe(true)
    }
    expect(safeExportName('.hidden')).toBe('hidden.json')
  })

  it('限长并强制 .json 后缀', () => {
    const long = safeExportName('x'.repeat(300))
    expect(long.length).toBeLessThanOrEqual('x'.repeat(80).length + '.json'.length)
    expect(safeExportName('档案')).toBe('档案.json')
    expect(safeExportName('档案.JSON')).toBe('档案.JSON')
  })

  it('报告导出可指定 html 后缀，路径穿越同样被剥掉', () => {
    expect(safeExportName('择日复核-2026-11-18', '默认.html', 'html')).toBe(
      '择日复核-2026-11-18.html',
    )
    expect(safeExportName('报告.html', '默认.html', 'html')).toBe('报告.html')
    expect(safeExportName('../../etc/passwd', '默认.html', 'html')).toBe('passwd.html')
    expect(safeExportName('/abs/path/x', '默认.html', 'html')).toBe('x.html')
    expect(safeExportName('', '默认.html', 'html')).toBe('默认.html')
    // 非法后缀回落 json，不允许把路径片段塞进后缀
    expect(safeExportName('x', 'y.json', '../evil')).toBe('x.json')
    expect(safeExportName('x', 'y.json', 'html/../..')).toBe('x.json')
  })
})

describe('主进程 IPC 输入面', () => {
  it('handler 集合固定，且没有任何 handler 读取渲染进程给的路径字段', () => {
    const channels = [...mainSource.matchAll(/ipcMain\.handle\('([^']+)'/g)].map((m) => m[1])
    expect(channels.sort()).toEqual([
      'archive:export',
      'archive:import',
      'archive:load',
      'archive:save',
      'luantou:list',
      'luantou:load',
      'luantou:remove',
      'luantou:save',
      // B3 流派预设：只存本机 userData/presets.json
      'presets:load',
      'presets:save',
      // B4 最近使用：只存摘要与引用 id，userData/recent.json
      'recent:load',
      'recent:save',
      'report:export',
    ])

    // 白名单：suggestedName 只贡献文件名，data 是档案内容，html 是报告正文。
    // 三者都不得参与路径拼接，下面逐条断言。
    const outside = [
      ...mainSource.matchAll(/payload\??\.(?!suggestedName|data|html)[A-Za-z_$]+/g),
    ].map((m) => m[0])
    expect(outside, `main.cjs 读取了计划外的渲染进程字段：${outside.join(', ')}`).toEqual([])
    expect(mainSource).toContain('exportTarget(payload?.suggestedName)')
    // 报告正文只写进文件内容，不参与路径
    expect(mainSource).toContain('fs.writeFileSync(tmp, payload.html')
    // 落盘目标只可能来自 userData 或系统保存对话框
    expect(mainSource).toContain('path.join(app.getPath(\'userData\'), \'archives.json\')')
    expect(mainSource).toMatch(/const tmp = `\$\{target\.filePath\}\.tmp`/)

    // 导入同样是「路径只来自系统对话框」：handler 不收任何渲染进程参数，
    // 文件路径由 showOpenDialog 的返回值决定，体积上限与 save 一致。
    const importAt = mainSource.indexOf("ipcMain.handle('archive:import'")
    expect(importAt, 'archive:import handler 必须存在').toBeGreaterThan(-1)
    const importBlock = mainSource.slice(importAt, importAt + 800)
    expect(importBlock).toContain('async () =>')
    expect(importBlock).toContain('dialog.showOpenDialog')
    expect(importBlock).toContain('target.filePaths[0]')
    expect(importBlock).toContain('ARCHIVE_MAX_BYTES')

    // 报告导出：同样只接受 HTML 文本与建议文件名，目录来自系统保存对话框
    const reportAt = mainSource.indexOf("ipcMain.handle('report:export'")
    expect(reportAt, 'report:export handler 必须存在').toBeGreaterThan(-1)
    const reportBlock = mainSource.slice(reportAt, reportAt + 900)
    expect(reportBlock).toContain('dialog.showSaveDialog')
    expect(reportBlock).toContain("exportTarget(payload?.suggestedName, '择日复核报告.html', 'html')")
    expect(reportBlock).toContain('ARCHIVE_MAX_BYTES')

    // 标注层：入参只有档案 id 与图层数据；id 过白名单，路径只来自 userData/luantou
    expect(mainSource).toContain('const LUANTOU_ID = /^[A-Za-z0-9_-]{1,80}$/')
    expect(mainSource).toContain('if (typeof id !== \'string\' || !LUANTOU_ID.test(id))')
    expect(mainSource).toContain("path.join(app.getPath('userData'), 'luantou', `${id}.json`)")
    const saveAt = mainSource.indexOf("ipcMain.handle('luantou:save'")
    expect(saveAt, 'luantou:save handler 必须存在').toBeGreaterThan(-1)
    const saveBlock = mainSource.slice(saveAt, saveAt + 900)
    expect(saveBlock).toContain('LUANTOU_MAX_BYTES')
    expect(saveBlock).toContain('fs.writeFileSync(tmp, text')
    expect(saveBlock).toContain('fs.renameSync(tmp, file)')
    const loadAt = mainSource.indexOf("ipcMain.handle('luantou:load'")
    const loadBlock = mainSource.slice(loadAt, loadAt + 700)
    // 读不出来就抛错，由渲染进程转只读，绝不覆盖原文件
    expect(loadBlock).toContain('throw new Error')
    expect(loadBlock).not.toContain('writeFileSync')

    // 流派预设（B3）：入参只有预设数组；路径只来自 userData/presets.json，读 handler 不写盘
    expect(mainSource).toContain("path.join(app.getPath('userData'), 'presets.json')")
    const presetSaveAt = mainSource.indexOf("ipcMain.handle('presets:save'")
    expect(presetSaveAt, 'presets:save handler 必须存在').toBeGreaterThan(-1)
    const presetSaveBlock = mainSource.slice(presetSaveAt, presetSaveAt + 900)
    expect(presetSaveBlock).toContain('PRESET_MAX_BYTES')
    expect(presetSaveBlock).toContain('fs.writeFileSync(tmp, text')
    expect(presetSaveBlock).toContain('fs.renameSync(tmp, file)')
    const presetLoadAt = mainSource.indexOf("ipcMain.handle('presets:load'")
    const presetLoadBlock = mainSource.slice(presetLoadAt, presetLoadAt + 800)
    expect(presetLoadBlock).not.toContain('writeFileSync')

    // 最近使用（B4）：入参只有条目数组；路径只来自 userData/recent.json，读 handler 不写盘
    expect(mainSource).toContain("path.join(app.getPath('userData'), 'recent.json')")
    const recentSaveAt = mainSource.indexOf("ipcMain.handle('recent:save'")
    expect(recentSaveAt, 'recent:save handler 必须存在').toBeGreaterThan(-1)
    const recentSaveBlock = mainSource.slice(recentSaveAt, recentSaveAt + 900)
    expect(recentSaveBlock).toContain('PRESET_MAX_BYTES')
    expect(recentSaveBlock).toContain('fs.writeFileSync(tmp, text')
    expect(recentSaveBlock).toContain('fs.renameSync(tmp, file)')
    const recentLoadAt = mainSource.indexOf("ipcMain.handle('recent:load'")
    const recentLoadBlock = mainSource.slice(recentLoadAt, recentLoadAt + 800)
    expect(recentLoadBlock).not.toContain('writeFileSync')
  })

  it('窗口保持沙箱化：无 nodeIntegration、contextIsolation 开启、禁止外链与新窗口', () => {
    expect(mainSource).toContain('nodeIntegration: false')
    expect(mainSource).toContain('contextIsolation: true')
    expect(mainSource).toContain('sandbox: true')
    expect(mainSource).toContain("setWindowOpenHandler(() => ({ action: 'deny' }))")
    expect(mainSource).toContain('will-navigate')
  })
})

describe('打包脚本', () => {
  it('desktop:dist 关闭自动发布：CI 环境下没有 GH_TOKEN 也能跑通', () => {
    const script = packageJson.scripts['desktop:dist']
    expect(script).toContain('electron-builder')
    expect(script).toContain('--mac')
    expect(script).toContain('--publish never')
  })
})

describe('导出对话框默认目录', () => {
  it('目录钉在 userData/exports，文件名仍走 safeExportName', () => {
    expect(EXPORTS_SUBDIR).toBe('exports')
    const dir = path.join('/tmp/ud', 'exports')
    expect(safeExportPath('/tmp/ud', '档案一.json')).toBe(path.join(dir, '档案一.json'))
    expect(safeExportPath('/tmp/ud', '择日窗口.html', '择日复核报告.html', 'html')).toBe(
      path.join(dir, '择日窗口.html'),
    )
    expect(safeExportPath('/tmp/ud', '择日复核', '择日复核报告.html', 'html')).toBe(
      path.join(dir, '择日复核.html'),
    )
  })

  it('渲染进程给的名字逃不出钉定目录', () => {
    const dir = path.join('/tmp/ud', 'exports')
    expect(safeExportPath('/tmp/ud', '../../etc/passwd')).toBe(path.join(dir, 'passwd.json'))
    expect(safeExportPath('/tmp/ud', '/Users/panshi/.ssh/id_rsa')).toBe(path.join(dir, 'id_rsa.json'))
    expect(safeExportPath('/tmp/ud', '')).toBe(path.join(dir, FALLBACK_NAME))
    expect(safeExportPath('/tmp/ud', '..')).toBe(path.join(dir, FALLBACK_NAME))
  })

  it('主进程两个导出 handler 都用钉定目录，并在弹框前把目录建好', () => {
    // 目录不存在时对话框会回落到系统记忆的目录（可能落在云盘托管目录），所以必须先 mkdir
    expect(mainSource).toContain('const target = safeExportPath(app.getPath(\'userData\'), raw, fallback, ext)')
    expect(mainSource).toContain('fs.mkdirSync(path.dirname(target), { recursive: true })')
    const exportAt = mainSource.indexOf("ipcMain.handle('archive:export'")
    const exportBlock = mainSource.slice(exportAt, exportAt + 700)
    expect(exportBlock).toContain('defaultPath: exportTarget(payload?.suggestedName)')
    const reportAt = mainSource.indexOf("ipcMain.handle('report:export'")
    const reportBlock = mainSource.slice(reportAt, reportAt + 900)
    expect(reportBlock).toContain("defaultPath: exportTarget(payload?.suggestedName, '择日复核报告.html', 'html')")
    // 两个 handler 都不再把裸文件名交给系统（裸文件名时目录由系统记忆决定）
    expect(mainSource).not.toMatch(/defaultPath:\s*safeExportName\(/)
  })
})
