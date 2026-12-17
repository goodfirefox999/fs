/**
 * 全国省 / 市 / 区县三级联动与经纬度数据（原 public/assets/china-regions.js）。
 *
 * 数据来源：AreaCity 2025.251231.260403（MIT，xiangyuecn/AreaCity-JsSpider-StatsGov），
 * 由 ZHENYI-ORG/Zhenyi-bazi（MIT）整理为省市区 + 经纬度 + 坐标质量标记；
 * 本项目转为 JSON 模块并按原字段保留：c=行政区代码、n=名称、x=经度、y=纬度、q=坐标质量。
 * 坐标质量：exact（区县代表坐标）/ code-fallback（回退到上级行政区中心估算）/ current（现行坐标）。
 */

import regionsRows from './data/china-regions.json'

export interface RegionArea {
  c: string
  n: string
  x: number
  y: number
  q?: string
}

export interface RegionCity {
  c: string
  n: string
  x: number
  y: number
  s: RegionArea[]
}

export interface RegionProvince {
  c: string
  n: string
  x: number
  y: number
  s: RegionCity[]
}

const REGIONS = regionsRows as unknown as RegionProvince[]

export function getProvinces(): RegionProvince[] {
  return REGIONS
}

export function getProvince(provinceCode: string): RegionProvince | null {
  return REGIONS.find((p) => p.c === provinceCode) || null
}

export function getCities(provinceCode: string): RegionCity[] {
  return getProvince(provinceCode)?.s || []
}

export function getCity(provinceCode: string, cityCode: string): RegionCity | null {
  return getCities(provinceCode).find((c) => c.c === cityCode) || null
}

export function getAreas(provinceCode: string, cityCode: string): RegionArea[] {
  return getCity(provinceCode, cityCode)?.s || []
}

export function getArea(provinceCode: string, cityCode: string, areaCode: string): RegionArea | null {
  return getAreas(provinceCode, cityCode).find((a) => a.c === areaCode) || null
}

const VIRTUAL_CITY_NAMES = ['市辖区', '县', '自治区', '省直辖县级行政区划']

export function isVirtualCity(city: RegionCity | null | undefined): boolean {
  return Boolean(city && VIRTUAL_CITY_NAMES.includes(city.n))
}

export function friendlyCity(city: RegionCity | null | undefined, province: RegionProvince | null | undefined): string {
  if (!city) return ''
  return isVirtualCity(city) ? province?.n || city.n : city.n
}

/** 拼出「省 / 市 / 区县」路径，跳过虚拟市级名与重复名称。 */
export function regionPath(
  province: RegionProvince | null | undefined,
  city: RegionCity | null | undefined,
  area: RegionArea | null | undefined,
  sep = ' '
): string {
  const parts: string[] = []
  if (province) parts.push(province.n)
  if (city && !isVirtualCity(city) && city.n !== province?.n) parts.push(city.n)
  if (area && area.n !== '全境' && area.n !== city?.n) parts.push(area.n)
  return parts.join(sep)
}

export interface ResolvedRegion {
  province: RegionProvince
  city: RegionCity
  area: RegionArea
  label: string
  longitude: number
  latitude: number
  quality: string
}

/** 按三级代码解析出生地；任一级缺失或不存在返回 null。 */
export function resolveRegion(provinceCode: string, cityCode: string, areaCode: string): ResolvedRegion | null {
  const province = getProvince(provinceCode)
  const city = getCity(provinceCode, cityCode)
  const area = getArea(provinceCode, cityCode, areaCode)
  if (!province || !city || !area) return null
  return {
    province,
    city,
    area,
    label: regionPath(province, city, area),
    longitude: Number(area.x),
    latitude: Number(area.y),
    quality: area.q || 'exact',
  }
}

/** 坐标质量说明：与上游输入页的「坐标为行政区中心估算」提示一致。 */
export function coordQualityNote(quality: string | undefined): string {
  if (quality === 'code-fallback') return '坐标为行政区中心估算'
  if (quality === 'current') return '现行区县代表坐标'
  if (quality === 'manual') return '手动输入经纬度'
  if (quality === 'exact') return '区县代表坐标'
  return ''
}

/** 经纬度文字：东经/西经、北纬/南纬，保留两位小数。 */
export function coordText(longitude: number, latitude?: number | null, timezoneId?: string, quality?: string): string {
  if (!Number.isFinite(longitude)) return '—'
  const lat =
    latitude !== undefined && latitude !== null && Number.isFinite(latitude)
      ? `${latitude >= 0 ? '北纬' : '南纬'}${Math.abs(latitude).toFixed(2)} `
      : ''
  const lng = `${longitude >= 0 ? '东经' : '西经'}${Math.abs(longitude).toFixed(2)}`
  const tz = timezoneId ? ` · ${timezoneId}` : ''
  const q = coordQualityNote(quality)
  return `${lat}${lng}${tz}${q ? ` · ${q}` : ''}`
}
