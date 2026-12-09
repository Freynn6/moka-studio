import crypto from 'node:crypto'
import { db } from '@/lib/db'
import { hashCode, isPhone } from '@/lib/auth'
import { HttpError, ok, route } from '@/lib/http'
import { startOfTodayCN } from '@/lib/time'

export const POST = route(async (req: Request) => {
  const { phone } = (await req.json()) as { phone?: string }
  if (!phone || !isPhone(phone)) throw new HttpError(400, '请输入正确的手机号')
  const ip = req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || 'local'

  const last = await db.smsCode.findFirst({ where: { phone }, orderBy: { createdAt: 'desc' } })
  if (last && Date.now() - last.createdAt.getTime() < 60_000) throw new HttpError(429, '发送太频繁，请 60 秒后再试')
  const today = await db.smsCode.count({ where: { phone, createdAt: { gte: startOfTodayCN() } } })
  if (today >= 10) throw new HttpError(429, '今天的验证码次数用完了')
  const ipHour = await db.smsCode.count({ where: { ip, createdAt: { gte: new Date(Date.now() - 3600_000) } } })
  if (ipHour >= 20) throw new HttpError(429, '请求太频繁，请稍后再试')

  const code = String(crypto.randomInt(0, 1_000_000)).padStart(6, '0')
  await db.smsCode.create({ data: { phone, ip, codeHash: hashCode(phone, code), expiresAt: new Date(Date.now() + 5 * 60_000) } })

  // TODO 生产：调用阿里云短信发送 code。开发环境只打印并回传，方便测试。
  const dev = process.env.NODE_ENV !== 'production'
  if (dev) console.log(`[sms] ${phone} 验证码 ${code}`)
  return ok({ sent: true, ...(dev ? { devCode: code } : {}) })
})
