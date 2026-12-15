import type { ContentBundle } from '@/core/types'
import localContent from '@/core/data/shuangxing.json'

/**
 * 本地运行模式（2026-12-14 起）。
 *
 * 产品定位调整为「本地应用」：不再依赖小程序云端，因此
 *   - 完整内容随客户端打包（src/core/data/shuangxing.json），不再走云函数；
 *   - 不做任何账号、计费或权限校验；
 *   - 埋点与登录等云端调用全部停用。
 * cloudfunctions/ 目录仅作历史遗留保留，客户端不再调用。
 */

/** 完整分析内容：随包分发，离线可用。 */
export function localContentBundle(): ContentBundle {
  return localContent as unknown as ContentBundle
}

export function initCloud(): void {
  // 本地模式：无需初始化云开发。
}

export async function callCloudFunction<T>(
  name: string,
  data: Record<string, unknown> = {},
): Promise<T> {
  void name
  void data
  throw new Error('本地模式不调用云函数')
}

export async function fetchContent(archiveId: string): Promise<ContentBundle> {
  void archiveId
  return localContentBundle()
}

/** 本地模式：全部档案均可查看完整内容。 */
export async function checkEntitlement(archiveId: string): Promise<boolean> {
  void archiveId
  return true
}

export function trackEvent(event: string, props: Record<string, unknown> = {}): void {
  void event
  void props
  // 本地模式不做埋点。
}
