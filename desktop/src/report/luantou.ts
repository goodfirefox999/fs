/**
 * 窗口报告的「峦头标注与判定」节。
 *
 * 与桌面标注界面同源：几何来自 `buildOverlay()`，判定来自 `judgeLuanTou()`，
 * 量值文案来自 `@core/luantou/format`——报告里不会出现界面没有的算法。
 *
 * 底图处理：标注层带底图且体积在上限内时，以 data URL 内嵌进本节（报告仍自包含）；
 * 没导入或超出上限时明确写「底图未内嵌」，不留一块空白。
 */

import { buildOverlay } from '@core/luantou/overlay'
import {
  LUANTOU_CAVEAT,
  LUANTOU_IMPLEMENTED,
  LUANTOU_UNIMPLEMENTED,
  judgeLuanTou,
  type LuanTouResult,
} from '@core/luantou/judge'
import { LINE_KIND_LABELS } from '@core/luantou/model'
import { UNCALIBRATED, formatArea, formatDeg, formatMeters } from '@core/luantou/format'
import { EVIDENCE_LABELS, VERIFICATION_LABELS } from '@core/zeri/types'
import type { LuanTouLayer } from '@core/luantou/types'
import { escapeHtml, evidenceTag } from './shared'

/** 底图内嵌上限（data URL 字符数）：超过就写明未内嵌，避免报告体积失控。 */
export const EMBED_LIMIT = 4 * 1024 * 1024

export const NO_IMAGE_TEXT = '未导入底图（本节为标注叠加图）'
export const NOT_EMBEDDED_TEXT = '底图未内嵌（体积超出内嵌上限，本节为标注叠加图）'

function renderSvg(layer: LuanTouLayer, result: LuanTouResult): { svg: string; caption: string } {
  const overlay = buildOverlay(layer, result)
  const box = overlay.viewBox
  // 线宽与字号按图幅折算：300 像素的小图放大到版心时，字不会跟着放大成标题
  const unit = Math.max(box.width, box.height) / 800
  const font = (size: number) => (size * unit).toFixed(2)
  const stroke = (width: number) => (width * unit).toFixed(2)

  const embed = overlay.image && overlay.image.href.length <= EMBED_LIMIT
  const parts: string[] = []
  parts.push(
    `<svg class="lt-svg" viewBox="${box.x} ${box.y} ${box.width} ${box.height}" ` +
      'role="img" aria-label="峦头标注叠加图">',
  )
  if (overlay.image && embed) {
    parts.push(
      `<image href="${escapeHtml(overlay.image.href)}" x="${overlay.image.x}" y="${overlay.image.y}" ` +
        `width="${overlay.image.width}" height="${overlay.image.height}" preserveAspectRatio="none" />`,
    )
  } else {
    parts.push(
      `<rect x="${box.x}" y="${box.y}" width="${box.width}" height="${box.height}" fill="#fffdf8" />`,
    )
  }
  for (const cell of overlay.cells) {
    parts.push(
      `<polygon points="${cell.points}" fill="rgba(63,107,90,.04)" stroke="rgba(63,107,90,.55)" ` +
        `stroke-width="${stroke(1)}" stroke-dasharray="${stroke(6)} ${stroke(4)}" vector-effect="non-scaling-stroke" />`,
      `<text x="${cell.cx.toFixed(1)}" y="${cell.cy.toFixed(1)}" font-size="${font(13)}" ` +
        `fill="rgba(63,107,90,.8)" text-anchor="middle" dominant-baseline="middle">${escapeHtml(cell.label)}</text>`,
    )
  }
  if (overlay.boundingRect) {
    parts.push(
      `<polygon points="${overlay.boundingRect}" fill="none" stroke="rgba(176,138,79,.85)" ` +
        `stroke-width="${stroke(1)}" stroke-dasharray="${stroke(3)} ${stroke(3)}" vector-effect="non-scaling-stroke" />`,
    )
  }
  if (overlay.outline) {
    parts.push(
      `<polygon points="${overlay.outline.points}" fill="rgba(43,38,32,.05)" stroke="#2b2620" ` +
        `stroke-width="${stroke(2)}"${overlay.outline.closed ? '' : ` stroke-dasharray="${stroke(8)} ${stroke(5)}"`} ` +
        'vector-effect="non-scaling-stroke" />',
    )
  }
  for (const line of overlay.lines) {
    const color = line.kind === 'wall' ? '#5e5548' : '#b08a4f'
    parts.push(
      `<line x1="${line.x1}" y1="${line.y1}" x2="${line.x2}" y2="${line.y2}" stroke="${color}" ` +
        `stroke-width="${stroke(3)}" stroke-linecap="round"${line.kind === 'path' ? ` stroke-dasharray="${stroke(8)} ${stroke(6)}"` : ''} ` +
        'vector-effect="non-scaling-stroke" />',
    )
  }
  const mark = (segment: { x1: number; y1: number; x2: number; y2: number }, color: string, label: string) =>
    `<line x1="${segment.x1}" y1="${segment.y1}" x2="${segment.x2}" y2="${segment.y2}" stroke="${color}" ` +
    `stroke-width="${stroke(2)}" vector-effect="non-scaling-stroke" />` +
    `<text x="${segment.x2.toFixed(1)}" y="${segment.y2.toFixed(1)}" font-size="${font(13)}" fill="#2b2620" ` +
    `paint-order="stroke" stroke="#fff" stroke-width="${stroke(3)}">${escapeHtml(label)}</text>`
  if (overlay.axis) {
    parts.push(mark(overlay.axis, '#b08a4f', layer.calibration.axisPoints === 'sitting' ? '坐' : '向'))
  }
  if (overlay.northArrow) parts.push(mark(overlay.northArrow, '#a8442a', '北'))
  if (overlay.scale) parts.push(mark(overlay.scale, '#2b2620', overlay.scale.label))
  if (overlay.origin) {
    parts.push(
      `<circle cx="${overlay.origin.x}" cy="${overlay.origin.y}" r="${stroke(6)}" fill="#a8442a" stroke="#fff" stroke-width="${stroke(2)}" />`,
    )
  }
  for (const point of overlay.points) {
    if (point.facingX !== null && point.facingY !== null) {
      parts.push(
        `<line x1="${point.x}" y1="${point.y}" x2="${point.facingX}" y2="${point.facingY}" stroke="#3f6b5a" ` +
          `stroke-width="${stroke(2)}" vector-effect="non-scaling-stroke" />`,
      )
    }
    parts.push(
      `<circle cx="${point.x}" cy="${point.y}" r="${stroke(7)}" fill="${point.judged ? '#3f6b5a' : '#8a7f70'}" stroke="#fff" stroke-width="${stroke(2)}" />`,
      `<text x="${(point.x + 10 * unit).toFixed(1)}" y="${(point.y - 10 * unit).toFixed(1)}" font-size="${font(12)}" fill="#2b2620" ` +
        `paint-order="stroke" stroke="#fff" stroke-width="${stroke(3)}">${escapeHtml(point.label)}${point.judged ? '' : '（仅标注）'}</text>`,
    )
  }
  parts.push('</svg>')

  const caption = !overlay.image ? NO_IMAGE_TEXT : embed ? `底图已内嵌（${escapeHtml(layer.image?.name ?? '')}）` : NOT_EMBEDDED_TEXT
  return { svg: parts.join(''), caption }
}

function thresholdText(value: number, unit: string): string {
  return unit === '比例' ? `${(value * 100).toFixed(1)}%` : `${value.toFixed(1)}°`
}

/** 渲染整节（不含 `<h2>` 标题，章节号由窗口报告统一编排）。 */
export function renderLuanTouSection(layer: LuanTouLayer, sittingDeg: number): string {
  const result = judgeLuanTou(layer, sittingDeg)
  const { svg, caption } = renderSvg(layer, result)

  const pointRows = result.points
    .map(
      (point) => `
      <tr>
        <td>${escapeHtml(point.label)}</td>
        <td class="num">${escapeHtml(point.palaceLabel)}</td>
        <td class="num">${escapeHtml(point.bearingLabel)}</td>
        <td class="num">${escapeHtml(point.facingLabel)}</td>
        <td class="num">${escapeHtml(formatMeters(point.distanceMeters))}</td>
        <td class="muted">${point.judged ? '参与判定' : '仅标注，不判定'}</td>
      </tr>`,
    )
    .join('')

  const wallCount = layer.lines.filter((line) => line.kind === 'wall').length
  const pathCount = layer.lines.length - wallCount
  const outlineText = result.boundingRect
    ? `外接矩形面积 ${formatArea(result.boundingRect.areaPx2, result.metersPerPixel)}`
    : '未求出外接矩形'

  const findingRows = result.findings
    .map(
      (finding) => `
      <tr>
        <td class="serif">${escapeHtml(finding.name)}</td>
        <td class="num">${escapeHtml(finding.directionLabel)}${
          finding.bearingDeg === null ? '' : `<div class="muted">${escapeHtml(finding.bearingDeg.toFixed(1))}°（真北）</div>`
        }</td>
        <td class="num">${escapeHtml(formatMeters(finding.distanceMeters))}</td>
        <td class="num">${escapeHtml(formatDeg(finding.angleDeg))}</td>
        <td>${escapeHtml(finding.basis)}</td>
        <td>
          ${
            finding.threshold
              ? `<div>${escapeHtml(finding.threshold.label)}：${escapeHtml(thresholdText(finding.threshold.value, finding.threshold.unit))}</div>
          <div class="muted">${escapeHtml(finding.threshold.source.title)}</div>`
              : '<span class="muted">不依赖阈值</span>'
          }
          <div>${evidenceTag(finding.evidence)}<span class="muted"> · ${escapeHtml(VERIFICATION_LABELS[finding.verification])}</span></div>
          <div class="muted">${escapeHtml(finding.source.title)}</div>
        </td>
      </tr>`,
    )
    .join('')

  const thresholdRows = result.thresholds
    .map(
      (item) => `
      <tr>
        <td>${escapeHtml(item.label)}</td>
        <td class="serif num">${escapeHtml(thresholdText(item.value, item.unit))}</td>
        <td class="muted">${escapeHtml(item.description)}</td>
        <td>
          ${escapeHtml(item.source.title)}
          <div class="muted">${escapeHtml(item.source.locus ?? '')}</div>
        </td>
        <td>${evidenceTag(item.evidence)}<span class="muted"> · ${escapeHtml(VERIFICATION_LABELS[item.verification])}</span></td>
      </tr>`,
    )
    .join('')

  return `
  <p class="note">
    口径：北向为真北，与本报告的坐山线度 ${escapeHtml(sittingDeg)}°（真北）同源；
    九宫以立极点为中心、按真北旋转，中宫范围与九宫叠加显示同口径；
    距离与面积未标定比例尺时写「${UNCALIBRATED}」。${escapeHtml(LUANTOU_CAVEAT)}
  </p>
  <ul>
    <li>北向：${escapeHtml(result.north.note)}</li>
    <li>九宫：${escapeHtml(result.gridNote)}</li>
    <li>比例尺：${escapeHtml(result.scaleNote)}</li>
  </ul>
  <figure class="lt-figure">
    ${svg}
    <figcaption>${caption}</figcaption>
  </figure>

  <h3>标注清单<span class="count">点位 ${result.points.length} · 线段 ${layer.lines.length} · 轮廓顶点 ${layer.outline.points.length}</span></h3>
  ${
    result.points.length
      ? `<table class="grid">
    <thead>
      <tr><th>点位</th><th>落宫</th><th>方位（真北）</th><th>朝向</th><th class="num">距立极点</th><th>备注</th></tr>
    </thead>
    <tbody>${pointRows}</tbody>
  </table>`
      : '<p class="note">未标注任何点位。</p>'
  }
  <p class="note">
    线段 ${layer.lines.length} 条（${LINE_KIND_LABELS.wall} ${wallCount}、${LINE_KIND_LABELS.path} ${pathCount}）；
    户型轮廓 ${layer.outline.points.length} 个顶点，${layer.outline.closed ? '已闭合' : '未闭合（缺角不判定）'}，${escapeHtml(outlineText)}。
  </p>

  <h3>判定<span class="count">${result.findings.length} 条</span></h3>
  ${
    result.findings.length
      ? `<table class="grid">
    <thead>
      <tr><th>类型</th><th>方位</th><th class="num">距离</th><th class="num">夹角</th><th>依据</th><th>阈值与出处</th></tr>
    </thead>
    <tbody>${findingRows}</tbody>
  </table>
  <p class="note">「未在阈值内」的条目同样列出，便于对照量值；本节不作吉凶判断。</p>`
      : `<p class="verdict">本次标注未命中已实现判定。已实现：${escapeHtml(LUANTOU_IMPLEMENTED.join('；'))}。</p>`
  }

  <h3>阈值出处</h3>
  <table class="grid">
    <thead>
      <tr><th>阈值</th><th class="num">当前值</th><th>口径</th><th>出处</th><th>证据等级与核对状态</th></tr>
    </thead>
    <tbody>${thresholdRows}</tbody>
  </table>
  <p class="note">阈值均可调；默认值是经验口径，标「${escapeHtml(EVIDENCE_LABELS.school)}」、${escapeHtml(VERIFICATION_LABELS.unverified)}，不是古法。</p>

  <h3>数据缺口与降级</h3>
  ${
    result.notes.length
      ? `<ul>${result.notes.map((note) => `<li>${escapeHtml(note)}</li>`).join('')}</ul>`
      : '<p class="note">无：标定与图元齐全。</p>'
  }
  <p class="note">未实现：${escapeHtml(LUANTOU_UNIMPLEMENTED.join('；'))}。</p>
`
}
