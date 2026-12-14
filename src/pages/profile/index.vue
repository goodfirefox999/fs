<script setup lang="ts">
import { computed, ref } from 'vue'
import { onShow } from '@dcloudio/uni-app'
import { CITY_DECLINATIONS, nearestCity } from '@/core/engines/compassMath'
import { RULE_PACK_VERSION } from '@/core/zeri/version'
import { STORAGE_KEYS, readStorage, writeStorage } from '@/services/storage'
import { useAppStore } from '@/stores/app'
import { useArchiveStore } from '@/stores/archive'
import { useDraftStore } from '@/stores/draft'

const appStore = useAppStore()
const archiveStore = useArchiveStore()
const draft = useDraftStore()

const cityNames = CITY_DECLINATIONS.map((item) => item.city)
const selectedCityIndex = computed(() =>
  Math.max(
    0,
    CITY_DECLINATIONS.findIndex((item) => item.city === appStore.settings.city)
  )
)
const northOptions = [
  { key: 'MAGNETIC', label: '磁北' },
  { key: 'TRUE', label: '真北' },
] as const

const contentState = computed(() => {
  if (appStore.content) return `已加载 ${appStore.content.shuangxing.length} 组内容 · ${appStore.content.version}`
  if (appStore.contentLoading) return '正在加载内容包…'
  if (appStore.contentError) return appStore.contentError
  return '尚未加载内容包'
})

interface FeedbackEntry {
  content: string
  contact: string
  createdAt: number
}

onShow(() => {
  if (!appStore.content && !appStore.contentLoading) {
    void appStore.loadContent('')
  }
})

const feedbackText = ref('')
const feedbackContact = ref('')
const feedbackSending = ref(false)

async function submitFeedback() {
  if (feedbackSending.value) return
  const content = feedbackText.value.trim()
  if (content.length < 4) {
    uni.showToast({ title: '请填写至少 4 个字的反馈', icon: 'none' })
    return
  }
  feedbackSending.value = true
  try {
    // 本地模式：反馈只存在本机，不上传云端（没有可用的服务端，也不该把联系方式发出去）。
    const list = readStorage<FeedbackEntry[]>(STORAGE_KEYS.feedback, [])
    const next = [...list, { content, contact: feedbackContact.value.trim(), createdAt: Date.now() }]
    const ok = writeStorage(STORAGE_KEYS.feedback, next)
    feedbackText.value = ''
    feedbackContact.value = ''
    uni.showToast({
      title: ok ? '已保存到本机' : '保存失败',
      icon: 'none',
    })
  } finally {
    feedbackSending.value = false
  }
}

function pickCity(event: { detail: { value: number | string } }) {
  const index = Number(event.detail.value)
  const city = CITY_DECLINATIONS[index]
  if (!city) return
  appStore.setSettings({ city: city.city, declination: city.declination })
  draft.setCompass({ city: city.city, declination: city.declination })
}

function autoCity() {
  // 不再限定微信小程序：H5 / 桌面 WebView 同样走浏览器定位。
  uni.getLocation({
    type: 'wgs84',
    success: (result) => {
      const city = nearestCity(result.latitude, result.longitude)
      appStore.setSettings({ city: city.city, declination: city.declination })
      draft.setCompass({ city: city.city, declination: city.declination })
      uni.showToast({ title: `已选择${city.city}`, icon: 'none' })
    },
    fail: () => {
      uni.showToast({ title: '定位未授权，可手动选择城市', icon: 'none' })
    },
  })
}

function setNorth(type: 'MAGNETIC' | 'TRUE') {
  appStore.setSettings({ northType: type })
  draft.setCompass({ northType: type })
}

function setDeclination(value: string) {
  const dec = Number(value)
  if (!Number.isFinite(dec)) return
  appStore.setSettings({ declination: dec })
  draft.setCompass({ declination: dec })
}

function onDeclinationBlur(event: Event) {
  const detail = (event as unknown as { detail?: { value?: string } }).detail
  setDeclination(String(detail?.value ?? ''))
}

async function refreshContent() {
  const target = appStore.unlockedIds[0]
  if (!target) {
    uni.showToast({ title: '解锁一份完整分析后可加载内容包', icon: 'none' })
    return
  }
  await appStore.loadContent(target, true)
  uni.showToast({
    title: appStore.content ? '内容包已更新' : appStore.contentError || '加载失败',
    icon: 'none',
  })
}

function openGuide() {
  uni.navigateTo({ url: '/pages/guide/index' })
}

function openReport(id: string) {
  uni.navigateTo({ url: `/pages/report/index?id=${id}` })
}

function clearArchives() {
  uni.showModal({
    title: '清空档案',
    content: '将删除本机全部环境档案与当前选择，已购权益不受影响。',
    confirmText: '清空',
    confirmColor: '#8E3B2F',
    success: (result) => {
      if (!result.confirm) return
      archiveStore.clear()
      uni.showToast({ title: '已清空档案', icon: 'none' })
    },
  })
}

function clearAll() {
  uni.showModal({
    title: '清空本地数据',
    content: '将删除本机档案、意见反馈与个性化设置，且不可恢复。',
    confirmText: '全部清空',
    confirmColor: '#8E3B2F',
    success: (result) => {
      if (!result.confirm) return
      appStore.clearLocal()
      archiveStore.clear()
      draft.reset()
      uni.removeStorageSync(STORAGE_KEYS.feedback)
      uni.showToast({ title: '已清空本地数据', icon: 'none' })
    },
  })
}
</script>

<template>
  <view class="page with-tab">
    <view class="shell">
      <view class="page-head">
        <text class="eyebrow">PROFILE</text>
        <text class="head-title serif">我的</text>
        <text class="head-sub">设置与数据管理。</text>
      </view>

      <view class="card summary-card">
        <view class="summary-item">
          <text class="summary-num serif">{{ archiveStore.archives.length }}</text>
          <text class="summary-label">本机档案</text>
        </view>
        <view class="summary-line" />
        <view class="summary-item">
          <text class="summary-num serif summary-version">{{ RULE_PACK_VERSION }}</text>
          <text class="summary-label">规则包版本</text>
        </view>
        <view class="summary-line" />
        <view class="summary-item">
          <text class="summary-num serif">{{ appStore.content ? '81' : '—' }}</text>
          <text class="summary-label">内容组合</text>
        </view>
      </view>

      <view class="section-label">方位设置</view>
      <view class="card">
        <view class="setting-row">
          <view class="setting-main">
            <text class="setting-title">所在城市</text>
            <text class="setting-desc">用于填入参考磁偏角，可在罗盘页单独调整。</text>
          </view>
          <picker
            mode="selector"
            :range="cityNames"
            :value="selectedCityIndex"
            @change="pickCity"
          >
            <view class="picker-value">
              {{ appStore.settings.city || '未选择' }}
              <text class="picker-arrow">›</text>
            </view>
          </picker>
        </view>
        <view class="divider" />
        <view class="setting-row">
          <view class="setting-main">
            <text class="setting-title">磁偏角</text>
            <text class="setting-desc">东偏为正，西偏为负。仅作为读数记录，不自动换算。</text>
          </view>
          <input
            class="mini-input"
            type="digit"
            :value="String(appStore.settings.declination)"
            @blur="onDeclinationBlur"
          />
        </view>
        <view class="divider" />
        <view class="setting-row">
          <view class="setting-main">
            <text class="setting-title">北向口径</text>
            <text class="setting-desc">记录当前档案采用磁北还是真北读数。</text>
          </view>
          <view class="mini-seg">
            <button
              v-for="item in northOptions"
              :key="item.key"
              class="mini-seg-item"
              :class="{ active: appStore.settings.northType === item.key }"
              @click="setNorth(item.key)"
            >
              {{ item.label }}
            </button>
          </view>
        </view>
        <button class="btn btn-ghost btn-sm locate" @click="autoCity">按当前位置推荐城市</button>
      </view>

      <view class="section-label">内容包</view>
      <view class="card">
        <view class="row-between">
          <view class="setting-main">
            <text class="setting-title">完整内容包</text>
            <text class="setting-desc">{{ contentState }}</text>
          </view>
          <button class="btn btn-ghost btn-sm" :disabled="appStore.contentLoading" @click="refreshContent">
            刷新
          </button>
        </view>
        <view class="divider" />
        <text class="hint">
          本地模式：完整分析内容随程序分发，离线可用，无需解锁；每条结论旁标注证据等级（核 / 算 / 通 / 派），请勿把「通」「派」当作已确认的定论。
        </text>
      </view>

      <view class="section-label">数据与支持</view>
      <view class="card menu-card">
        <button class="menu-item" @click="openGuide">
          <text>使用说明与边界</text>
          <text class="menu-arrow">›</text>
        </button>
        <button class="menu-item" @click="clearArchives">
          <text>清空本机档案</text>
          <text class="menu-arrow">›</text>
        </button>
        <button class="menu-item danger-text" @click="clearAll">
          <text>清空全部本地数据</text>
          <text class="menu-arrow">›</text>
        </button>
      </view>

      <view class="card feedback-card">
        <view class="card-title"><text>意见反馈</text></view>
        <textarea
          v-model="feedbackText"
          class="textarea"
          maxlength="500"
          placeholder="遇到问题或有建议，可以写在这里"
        />
        <input
          v-model="feedbackContact"
          class="input feedback-contact"
          type="text"
          placeholder="联系方式（选填）"
        />
        <button class="btn btn-primary feedback-submit" :disabled="feedbackSending" @click="submitFeedback">
          {{ feedbackSending ? '保存中…' : '保存到本机' }}
        </button>
        <text class="hint">本地模式：反馈只保存在本机，不会上传，联系方式也不会发出。</text>
      </view>

      <view class="version">
        <text>居境罗盘 · 传统人居环境方位参考工具</text>
        <text>档案格式 v1 · 内容包 {{ appStore.content?.version || '待加载' }}</text>
      </view>
    </view>
  </view>
</template>

<style scoped>
.page-head {
  padding: 30rpx 4rpx 26rpx;
  border-bottom: 1rpx solid var(--line-gold);
}
.head-title {
  display: block;
  margin-top: 6rpx;
  color: var(--ink);
  font-size: 44rpx;
  letter-spacing: 0.1em;
}
.head-sub {
  display: block;
  margin-top: 8rpx;
  color: var(--ink-3);
  font-size: 22rpx;
  line-height: 1.7;
}
.card {
  border: 1rpx solid var(--line);
  background: var(--surface);
  box-shadow: var(--shadow-card);
}
.summary-card {
  display: flex;
  align-items: center;
  padding: 34rpx 20rpx;
  border: 1rpx solid var(--line-gold);
  border-top: 4rpx solid var(--gold);
  background: linear-gradient(135deg, var(--surface-warm) 0%, var(--surface-2) 100%);
  box-shadow: var(--shadow-card);
}
.summary-item {
  flex: 1;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 8rpx;
}
.summary-num {
  color: var(--accent-deep);
  font-size: 46rpx;
  line-height: 1.2;
}
.summary-num.summary-version {
  font-size: 22rpx;
  letter-spacing: 0.04em;
}

.summary-label {
  color: var(--ink-3);
  font-size: 21rpx;
  letter-spacing: 0.08em;
}
.summary-line {
  width: 1rpx;
  height: 62rpx;
  background: var(--line-gold);
}
.section-label {
  display: flex;
  align-items: center;
  gap: 12rpx;
  margin: 40rpx 6rpx 16rpx;
  color: var(--ink-3);
  font-size: 22rpx;
  letter-spacing: 0.18em;
}
.section-label::before {
  width: 5rpx;
  height: 24rpx;
  border-radius: 2rpx;
  background: var(--accent);
  content: '';
}
.setting-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 24rpx;
  min-height: 112rpx;
}
.setting-main {
  flex: 1;
  min-width: 0;
}
.setting-title {
  display: block;
  color: var(--ink);
  font-size: 27rpx;
  font-weight: 500;
  letter-spacing: 0.03em;
}
.setting-desc {
  display: block;
  margin-top: 7rpx;
  color: var(--muted);
  font-size: 21rpx;
  line-height: 1.7;
}
.picker-value {
  display: flex;
  align-items: center;
  justify-content: flex-end;
  gap: 8rpx;
  min-width: 150rpx;
  color: var(--accent-deep);
  font-size: 25rpx;
}
.picker-arrow {
  color: var(--gold);
  font-size: 32rpx;
  line-height: 1;
}
.mini-input {
  width: 150rpx;
  height: 64rpx;
  padding: 0 16rpx;
  border: 1rpx solid var(--line-gold);
  border-radius: var(--radius-sm);
  background: var(--surface-warm);
  color: var(--ink);
  font-size: 25rpx;
  text-align: right;
}
.mini-seg {
  display: flex;
  flex-shrink: 0;
  padding: 4rpx;
  border: 1rpx solid var(--line);
  border-radius: 999rpx;
  background: var(--surface-2);
}
.mini-seg-item {
  min-height: 52rpx;
  padding: 0 20rpx;
  border-radius: 999rpx;
  background: transparent;
  color: var(--ink-3);
  font-size: 22rpx;
  line-height: 52rpx;
}
.mini-seg-item::after {
  border: none;
}
.mini-seg-item.active {
  background: var(--surface);
  color: var(--accent-deep);
  box-shadow: 0 2rpx 10rpx var(--line-strong);
}
.locate {
  width: 100%;
  margin-top: 24rpx;
  color: var(--jade);
}
.divider {
  height: 1rpx;
  background: var(--line);
}
.row-between {
  gap: 20rpx;
}
.unlock-list {
  display: flex;
  flex-direction: column;
  gap: 12rpx;
}
.unlock-item {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 18rpx;
  padding: 20rpx;
  border: 1rpx solid var(--line);
  border-left: 3rpx solid var(--jade);
  border-radius: var(--radius-sm);
  background: var(--surface-warm);
}
.unlock-main {
  min-width: 0;
}
.unlock-title {
  display: block;
  overflow: hidden;
  color: var(--ink);
  font-size: 25rpx;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.unlock-meta {
  display: block;
  margin-top: 5rpx;
}
.menu-card {
  padding: 0 28rpx;
  border: 1rpx solid var(--line-gold);
  background: var(--surface);
}
.menu-item {
  display: flex;
  align-items: center;
  justify-content: space-between;
  width: 100%;
  min-height: 100rpx;
  padding: 0 4rpx;
  background: transparent;
  color: var(--ink);
  font-size: 27rpx;
  line-height: 1.4;
  text-align: left;
  letter-spacing: 0.03em;
}
.menu-item::after {
  border: none;
}
.menu-item + .menu-item {
  border-top: 1rpx solid var(--line);
}
.menu-arrow {
  color: var(--gold);
  font-size: 34rpx;
  font-weight: 300;
}
.danger-text {
  color: var(--danger);
}
.feedback-card {
  display: flex;
  flex-direction: column;
  gap: 18rpx;
  margin-top: 30rpx;
  border: 1rpx solid var(--line-gold);
  border-top: 4rpx solid var(--gold);
  background: var(--surface-warm);
  box-shadow: var(--shadow-card);
}
.feedback-card .card-title {
  color: var(--accent-deep);
  letter-spacing: 0.08em;
}
.feedback-card .textarea,
.feedback-card .input {
  border: 1rpx solid var(--line-gold);
  border-radius: var(--radius-sm);
  background: var(--surface);
  color: var(--ink);
}
.feedback-contact {
  height: 76rpx;
}
.feedback-submit {
  width: 100%;
  letter-spacing: 0.1em;
}
.feedback-card .hint {
  color: var(--muted);
  line-height: 1.7;
}
.dev-card {
  margin-top: 32rpx;
  padding: 24rpx 28rpx;
  border: 1rpx dashed var(--line-gold);
  border-radius: var(--radius);
  background: var(--gold-soft);
}
.dev-title {
  display: block;
  color: var(--gold);
  font-size: 23rpx;
  font-weight: 600;
}
.dev-desc {
  display: block;
  margin: 8rpx 0 16rpx;
  color: var(--ink-2);
  font-size: 21rpx;
  line-height: 1.7;
}
.version {
  display: flex;
  flex-direction: column;
  gap: 6rpx;
  margin-top: 44rpx;
  padding: 24rpx 0 20rpx;
  border-top: 1rpx solid var(--line);
  color: var(--muted);
  font-size: 20rpx;
  line-height: 1.7;
  text-align: center;
}
</style>
