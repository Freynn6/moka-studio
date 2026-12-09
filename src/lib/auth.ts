// 手机号 + 验证码登录；会话是放在 httpOnly Cookie 里的 JWT。
import { SignJWT, jwtVerify } from 'jose'
import { cookies } from 'next/headers'
import crypto from 'node:crypto'
import { db } from './db'

const COOKIE = 'moka_session'
const secret = () => new TextEncoder().encode(process.env.AUTH_SECRET || 'dev-only-secret')

export async function createSession(userId: string) {
  const token = await new SignJWT({ sub: userId })
    .setProtectedHeader({ alg: 'HS256' })
    .setIssuedAt()
    .setExpirationTime('30d')
    .sign(secret())
  const jar = await cookies()
  jar.set(COOKIE, token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    path: '/',
    maxAge: 60 * 60 * 24 * 30,
  })
}

export async function clearSession() {
  ;(await cookies()).delete(COOKIE)
}

export async function currentUser() {
  const token = (await cookies()).get(COOKIE)?.value
  if (!token) return null
  try {
    const { payload } = await jwtVerify(token, secret())
    if (!payload.sub) return null
    return await db.user.findUnique({ where: { id: payload.sub } })
  } catch {
    return null
  }
}

export const hashCode = (phone: string, code: string) =>
  crypto.createHmac('sha256', secret()).update(`${phone}:${code}`).digest('hex')

export const isPhone = (s: string) => /^1[3-9]\d{9}$/.test(s)

export const maskPhone = (p: string) => p.slice(0, 3) + '****' + p.slice(7)
