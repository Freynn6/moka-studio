/** 北京时间今天 0 点对应的 UTC 时刻 */
export function startOfTodayCN(now = new Date()) {
  const offset = 8 * 3600_000
  const cn = new Date(now.getTime() + offset)
  cn.setUTCHours(0, 0, 0, 0)
  return new Date(cn.getTime() - offset)
}
