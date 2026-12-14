import type { ContentBundle } from '@/core/types'
import localContent from '@/core/data/shuangxing.json'

/**
 * 本地运行模式（2026-12-14 起）。
 *
 * 产品定位调整为「本地应用」：不再做微信小程序，因此
 *   - 完整分析内容随客户端打包（src/core/data/shuangxing.json），不再走云函数；
 *   - 不再有付费解锁与权益校验；
 *   - 埋点与登录等云端调用全部停用。
 * cloudfunctions/ 目录保留但不再被客户端调用；若将来重新上架小程序，
 * 需要恢复这里的云端分支与支付/权益校验（见 git 历史）。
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

/** 本地模式：全部档案均为完整分析，无付费墙。 */
export async function checkEntitlement(archiveId: string): Promise<boolean> {
  void archiveId
  return true
}

export function trackEvent(event: string, props: Record<string, unknown> = {}): void {
  void event
  void props
  // 本地模式不做埋点。
}
