import { db } from './db'
import { DAILY_QUOTA, type JobType } from './config'
import { startOfTodayCN } from './time'
import { HttpError } from './http'

/** 今天已用额度：失败的任务不计 */
export async function usedToday(userId: string, type: JobType) {
  const r = await db.job.aggregate({
    where: { userId, type, createdAt: { gte: startOfTodayCN() }, status: { not: 'failed' } },
    _sum: { units: true },
  })
  return r._sum.units ?? 0
}

export async function quotaSummary(userId: string) {
  const types = Object.keys(DAILY_QUOTA) as JobType[]
  const out: Record<string, { used: number; limit: number }> = {}
  for (const t of types) out[t] = { used: await usedToday(userId, t), limit: DAILY_QUOTA[t] }
  return out
}

export async function assertQuota(userId: string, type: JobType, units: number) {
  const used = await usedToday(userId, type)
  if (used + units > DAILY_QUOTA[type]) {
    const label = { idphoto: '证件照', retouch: 'AI 精修', creative: '创意出图' }[type]
    throw new HttpError(429, `今天的${label}额度用完了，明天 0 点恢复`, 'quota')
  }
}
