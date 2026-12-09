import { NextResponse } from 'next/server'
import { currentUser } from './auth'

export class HttpError extends Error {
  constructor(public status: number, message: string, public code?: string) {
    super(message)
  }
}

export const ok = (data: unknown, init?: ResponseInit) => NextResponse.json(data, init)

/** 包一层：统一错误格式 { error, code } */
export function route<A extends unknown[]>(fn: (...a: A) => Promise<Response>) {
  return async (...a: A) => {
    try {
      return await fn(...a)
    } catch (e) {
      if (e instanceof HttpError) return NextResponse.json({ error: e.message, code: e.code }, { status: e.status })
      console.error(e)
      return NextResponse.json({ error: '服务出了点问题，请稍后再试' }, { status: 500 })
    }
  }
}

export async function requireUser() {
  const u = await currentUser()
  if (!u) throw new HttpError(401, '请先登录', 'auth')
  return u
}
