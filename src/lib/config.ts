// 业务配置：额度、证件照规格、创意风格、精修背景。改这里不用改流程代码。

export type JobType = 'idphoto' | 'retouch' | 'creative'

/** 每人每天额度（北京时间自然日）。creative 按“份”计：单张风格 1 份（4 张），九宫格套系 2 份（9 张）。 */
export const DAILY_QUOTA: Record<JobType, number> = {
  idphoto: 30,
  retouch: 20,
  creative: 4,
}

export const UPLOAD_MAX_BYTES = 20 * 1024 * 1024
export const UPLOAD_TTL_DAYS = 7

// ---------- 证件照 ----------
export interface IdSpec {
  key: string
  name: string
  mm: [number, number]
  px: [number, number]
  /** 头顶到下巴占成品高度的比例 */
  headRatio: number
  /** 头顶距上边缘占成品高度的比例 */
  topMargin: number
  maxKB?: number
  /** 5 寸相纸排版：列 × 行 */
  sheet: [number, number]
}

export const ID_SPECS: IdSpec[] = [
  { key: '1c', name: '一寸', mm: [25, 35], px: [295, 413], headRatio: 0.5, topMargin: 0.1, sheet: [4, 2] },
  { key: '2c', name: '二寸', mm: [35, 49], px: [413, 579], headRatio: 0.5, topMargin: 0.1, sheet: [2, 2] },
  { key: 's2c', name: '小二寸', mm: [33, 48], px: [390, 567], headRatio: 0.5, topMargin: 0.1, sheet: [2, 2] },
  { key: 'exam', name: '考试报名', mm: [25, 35], px: [295, 413], headRatio: 0.5, topMargin: 0.1, maxKB: 200, sheet: [4, 2] },
  { key: 'pass', name: '护照', mm: [33, 48], px: [390, 567], headRatio: 0.58, topMargin: 0.08, sheet: [2, 2] },
  { key: 'us', name: '美国签证', mm: [51, 51], px: [600, 600], headRatio: 0.56, topMargin: 0.12, sheet: [2, 1] },
]

export const ID_BACKGROUNDS = {
  white: { name: '白底', hex: '#ffffff' },
  blue: { name: '蓝底', hex: '#438edb' },
  red: { name: '红底', hex: '#d9001b' },
} as const
export type IdBackground = keyof typeof ID_BACKGROUNDS

// ---------- 模卡精修 ----------
export const BACKDROPS = {
  white: { name: '纯白无缝', top: '#d8d9df', mid: '#f9f9fa' },
  grey: { name: '中灰无缝', top: '#8d909c', mid: '#d6d7dd' },
  sand: { name: '暖沙', top: '#bba38c', mid: '#ede2d5' },
  cool: { name: '雾蓝', top: '#8aa0ba', mid: '#e0e7ef' },
  black: { name: '黑色影棚', top: '#0b0b0e', mid: '#3b3b43' },
} as const
export type Backdrop = keyof typeof BACKDROPS

// ---------- 创意出图 ----------
// 模板即配方，见 recipes.ts
export { RECIPES as CREATIVE_STYLES, recipeByKey as styleByKey, buildPrompt } from './recipes'
export type { Recipe as CreativeStyle, Shot, RecipeOption } from './recipes'
