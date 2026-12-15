const path = require('node:path')

const FALLBACK_NAME = '居境罗盘档案.json'

/**
 * 渲染进程只能决定导出文件的「名字」，不能决定落盘目录。
 * 按两种目录分隔符切段取最后一段（POSIX 与 Windows 路径都吃得下），
 * 剥控制字符、去前导点（防 .hidden 与 ..）、限长 80 字符，最后强制后缀。
 *
 * `ext` 默认 json；报告导出传 'html'。后缀只允许字母数字，避免被塞进路径片段。
 */
function safeExportName(raw, fallback = FALLBACK_NAME, ext = 'json') {
  const safeExt = /^[a-z0-9]+$/i.test(String(ext)) ? String(ext) : 'json'
  const cleaned = String(raw ?? '').replace(/[\u0000-\u001f\u007f]/g, '')
  const segments = cleaned.split(/[/\\]+/).filter(Boolean)
  const last = segments.length ? path.basename(segments[segments.length - 1]) : ''
  const base = last.replace(/^\.+/, '').trim().slice(0, 80).trim()
  if (!base) return fallback
  const suffix = new RegExp(`\\.${safeExt}$`, 'i')
  return suffix.test(base) ? base : `${base}.${safeExt}`
}

/** 导出文件的默认目录（应用 userData 下的子目录）。 */
const EXPORTS_SUBDIR = 'exports'

/**
 * 导出对话框的默认路径：目录钉在 `userData/exports/`，文件名仍走 `safeExportName`。
 *
 * 不给目录时，macOS 会用系统记忆的上次目录——可能落在云盘托管目录，
 * 与「数据只存本机」的口径相悖。目录由主进程在弹框前建好，这里只做纯拼接，便于单测。
 */
function safeExportPath(userData, raw, fallback = FALLBACK_NAME, ext = 'json') {
  return path.join(String(userData), EXPORTS_SUBDIR, safeExportName(raw, fallback, ext))
}

module.exports = { safeExportName, safeExportPath, FALLBACK_NAME, EXPORTS_SUBDIR }
