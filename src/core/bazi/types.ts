/**
 * 八字模块对外类型。
 *
 * 命盘对象字段沿用上游 Zhenyi-bazi 的命名（bazi / shi_shen / hidden_stems /
 * da_yun / blind_judgment ...），以便回归向量逐字段对拍；
 * 这里给出常用字段的强类型，其余审计字段通过索引签名保留。
 */

export interface BaziPillar {
  heavenly_stem: string
  earthly_branch: string
}

export interface BaziHiddenStem {
  stem: string
  label: string
  element: string
  shi_shen: string
}

export interface BaziShiShen {
  year_stem: string
  year_branch: string
  month_stem: string
  month_branch: string
  day_stem: string
  day_branch: string
  hour_stem: string
  hour_branch: string
  [key: string]: string
}

export interface BaziInput {
  name?: string
  gender?: string | number
  birthday?: string
  birth_time?: string
  is_lunar?: boolean | number | string
  is_leap?: boolean | number | string
  use_true_solar_time?: boolean | number | string
  longitude?: number | string | null
  latitude?: number
  birth_region?: string
  timezone_id?: string
  birth_timezone_id?: string
  timezone_offset?: number | string | null
  birth_timezone_offset?: number | string | null
  input_mode?: string
  mode?: string
  direct_pillars?: Record<string, string>
  pillars?: Record<string, string>
  direct_birth_year?: string | number
  birth_year?: string | number
  direct_qiyun_year?: string | number
  qiyun_year?: string | number
  direct_qiyun_month?: string | number
  qiyun_month?: string | number
}

/** 命盘结果：常用字段有类型，审计/扩展字段按原结构保留。 */
export interface BaziChart {
  [key: string]: any
  bazi: {
    year_pillar: BaziPillar
    month_pillar: BaziPillar
    day_pillar: BaziPillar
    hour_pillar: BaziPillar
  }
  shi_shen: BaziShiShen
  hidden_stems: Record<'year' | 'month' | 'day' | 'hour', BaziHiddenStem[]>
  da_yun: any[]
  shen_sha: Record<'year' | 'month' | 'day' | 'hour', string[]>
  blind_judgment?: any
}

export type BaziResult = { ok: true; data: BaziChart } | { ok: false; message: string }

export interface BaziFlowMonth {
  index: number
  pillar: string
  heavenly_stem: string
  earthly_branch: string
  month_branch: string
  start_term: string
  end_term: string
  start_event: { term: string; year: number; date: string; time: string; window_start: string; event_start_parts: number[]; precision: string; time_basis: string }
  end_event: { term: string; year: number; date: string; time: string; window_start: string; event_start_parts: number[]; precision: string; time_basis: string }
  stem_shi_shen: string
  branch_shi_shen: string
  hidden_stems: BaziHiddenStem[]
  nayin: string
  boundary_rule: string
  localization_only: boolean
}
