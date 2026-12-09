import { db } from '@/lib/db'
import { createSession, hashCode, isPhone } from '@/lib/auth'
import { HttpError, ok, route } from '@/lib/http'

export const POST = route(async (req: Request) => {
  const { phone, code, agree } = (await req.json()) as { phone?: string; code?: string; agree?: boolean }
  if (!phone || !isPhone(phone) || !code) throw new HttpError(400, '请填写手机号和验证码')
  if (!agree) throw new HttpError(400, '请先阅读并同意用户协议和隐私政策')
  const rec = await db.smsCode.findFirst({ where: { phone }, orderBy: { createdAt: 'desc' } })
  if (!rec || rec.expiresAt < new Date()) throw new HttpError(400, '验证码已过期，请重新获取')
  if (rec.attempts >= 5) throw new HttpError(400, '尝试次数太多，请重新获取验证码')
  if (rec.codeHash !== hashCode(phone, code)) {
    await db.smsCode.update({ where: { id: rec.id }, data: { attempts: { increment: 1 } } })
    throw new HttpError(400, '验证码不对')
  }
  await db.smsCode.update({ where: { id: rec.id }, data: { expiresAt: new Date(0) } })
  const user = await db.user.upsert({ where: { phone }, update: {}, create: { phone } })
  await createSession(user.id)
  return ok({ ok: true })
})
