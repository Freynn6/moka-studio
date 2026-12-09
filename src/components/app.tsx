'use client'
// 全局：当前用户、登录弹窗、提示条、接口调用、任务轮询、上传。
import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import Link from 'next/link'
import { usePathname } from 'next/navigation'

export type Asset = { id: string; kind: string; url: string; width: number; height: number; aigc: boolean; meta: Record<string, unknown> }
type Me = { user: { id: string; phone: string } | null; quota?: Record<string, { used: number; limit: number }> }

export class ApiError extends Error {
  constructor(public status: number, message: string, public code?: string) {
    super(message)
  }
}

type Ctx = {
  me: Me | null
  refreshMe: () => Promise<void>
  toast: (m: string) => void
  requireLogin: () => Promise<boolean>
  api: <T>(url: string, init?: RequestInit & { json?: unknown }) => Promise<T>
}
const AppCtx = createContext<Ctx>(null as unknown as Ctx)
export const useApp = () => useContext(AppCtx)

export function AppProvider({ children }: { children: React.ReactNode }) {
  const [me, setMe] = useState<Me | null>(null)
  const [msg, setMsg] = useState<string | null>(null)
  const [loginOpen, setLoginOpen] = useState(false)
  const waiters = useRef<((ok: boolean) => void)[]>([])
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined)

  const refreshMe = useCallback(async () => {
    const r = await fetch('/api/me')
    setMe(await r.json())
  }, [])
  useEffect(() => {
    refreshMe()
  }, [refreshMe])

  const toast = useCallback((m: string) => {
    setMsg(m)
    clearTimeout(timer.current)
    timer.current = setTimeout(() => setMsg(null), 2800)
  }, [])

  const requireLogin = useCallback(async () => {
    if (me?.user) return true
    // 账号信息还没加载完时先确认一次，避免已登录的人被弹登录框
    if (me === null) {
      const r = await fetch('/api/me').then((x) => x.json()).catch(() => null)
      if (r?.user) { setMe(r); return true }
    }
    setLoginOpen(true)
    return new Promise<boolean>((res) => waiters.current.push(res))
  }, [me])

  const closeLogin = (ok: boolean) => {
    setLoginOpen(false)
    waiters.current.splice(0).forEach((w) => w(ok))
  }

  const api = useCallback(
    async <T,>(url: string, init: RequestInit & { json?: unknown } = {}) => {
      const { json, ...rest } = init
      const r = await fetch(url, {
        ...rest,
        ...(json !== undefined ? { body: JSON.stringify(json), headers: { 'content-type': 'application/json' } } : {}),
      })
      const data = await r.json().catch(() => ({}))
      if (!r.ok) {
        if (r.status === 401) setLoginOpen(true)
        throw new ApiError(r.status, data.error || '请求失败', data.code)
      }
      return data as T
    },
    [],
  )

  return (
    <AppCtx.Provider value={{ me, refreshMe, toast, requireLogin, api }}>
      <TopBar />
      {children}
      {loginOpen && <LoginModal onDone={async (ok) => { if (ok) await refreshMe(); closeLogin(ok) }} />}
      {msg && <div className="toast" role="status">{msg}</div>}
    </AppCtx.Provider>
  )
}

const NAV: [string, string, React.ReactNode][] = [
  ['/', '发现', <svg key="i" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true"><rect x="3.5" y="3.5" width="7" height="10" rx="2" /><rect x="13.5" y="3.5" width="7" height="6" rx="2" /><rect x="3.5" y="16.5" width="7" height="4" rx="2" /><rect x="13.5" y="12.5" width="7" height="8" rx="2" /></svg>],
  ['/card', '模卡', <svg key="i" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true"><rect x="5" y="3" width="14" height="18" rx="2" /><rect x="8" y="6" width="8" height="7" rx="1" /><path d="M8 16h8M8 18.5h5" /></svg>],
  ['/id', '证件照', <svg key="i" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true"><rect x="5.5" y="3" width="13" height="18" rx="2" /><circle cx="12" cy="10" r="3" /><path d="M8 18c.8-2.2 2.3-3.3 4-3.3s3.2 1.1 4 3.3" /></svg>],
  ['/works', '我的', <svg key="i" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true"><circle cx="12" cy="8.5" r="3.8" /><path d="M4.5 20c1.3-3.6 4.2-5.4 7.5-5.4s6.2 1.8 7.5 5.4" /></svg>],
]
const isOn = (path: string, h: string) => (h === '/' ? path === '/' || path.startsWith('/make') || path.startsWith('/t/') : path.startsWith(h))

function TopBar() {
  const { me, requireLogin } = useApp()
  const path = usePathname()
  return (
    <>
      <header className="top gut">
        <Link href="/" className="brand">MOKA</Link>
        <nav className="pnav">{NAV.map(([h, n]) => <Link key={h} href={h} className={isOn(path, h) ? 'on' : ''}>{n}</Link>)}</nav>
        {me?.user ? <Link href="/works" className="me" aria-label="我的">{me.user.phone.slice(-2)}</Link> : <button className="btn sm" onClick={() => requireLogin()}>登录</button>}
      </header>
      <nav className="tabbar">{NAV.map(([h, n, ic]) => <Link key={h} href={h} className={isOn(path, h) ? 'on' : ''}>{ic}{n}</Link>)}</nav>
    </>
  )
}

function LoginModal({ onDone }: { onDone: (ok: boolean) => void }) {
  const { api, toast } = useApp()
  const [phone, setPhone] = useState('')
  const [code, setCode] = useState('')
  const [agree, setAgree] = useState(false)
  const [wait, setWait] = useState(0)
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    if (!wait) return
    const t = setTimeout(() => setWait(wait - 1), 1000)
    return () => clearTimeout(t)
  }, [wait])
  const send = async () => {
    setErr('')
    try {
      const r = await api<{ devCode?: string }>('/api/auth/sms', { method: 'POST', json: { phone } })
      setWait(60)
      if (r.devCode) { setCode(r.devCode); toast(`开发环境验证码 ${r.devCode}，已自动填入`) }
    } catch (e) { setErr((e as Error).message) }
  }
  const login = async () => {
    setErr(''); setBusy(true)
    try {
      await api('/api/auth/login', { method: 'POST', json: { phone, code, agree } })
      onDone(true)
    } catch (e) { setErr((e as Error).message) } finally { setBusy(false) }
  }
  return (
    <div className="modal" onClick={(e) => e.target === e.currentTarget && onDone(false)}>
      <div className="box" role="dialog" aria-modal="true" aria-labelledby="login-title">
        <h3 id="login-title">手机号登录</h3>
        <div className="fld"><label htmlFor="phone">手机号</label><input id="phone" inputMode="numeric" maxLength={11} value={phone} onChange={(e) => setPhone(e.target.value.replace(/\D/g, ''))} /></div>
        <div className="row">
          <div className="fld" style={{ flex: 1 }}><label htmlFor="code">验证码</label><input id="code" inputMode="numeric" maxLength={6} value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))} /></div>
          <button className="btn" style={{ height: 40 }} disabled={phone.length !== 11 || wait > 0} onClick={send}>{wait ? `${wait} 秒` : '获取验证码'}</button>
        </div>
        <label className="check"><input type="checkbox" checked={agree} onChange={(e) => setAgree(e.target.checked)} />我已阅读并同意《用户协议》《隐私政策》</label>
        {err && <div className="callout warn">{err}</div>}
        <button className="btn pri lg" disabled={busy || phone.length !== 11 || code.length !== 6} onClick={login}>登录</button>
      </div>
    </div>
  )
}

/** 提交任务并轮询到结束 */
export function useJob<T = unknown>() {
  const { api, refreshMe } = useApp()
  const [state, setState] = useState<{ status: 'idle' | 'queued' | 'running' | 'succeeded' | 'failed'; position?: number; output?: T; error?: string }>({ status: 'idle' })
  const alive = useRef(true)
  // 开发模式的 StrictMode 会先卸载再挂载一次：挂载时要把 alive 设回 true
  useEffect(() => { alive.current = true; return () => { alive.current = false } }, [])
  const run = useCallback(async (body: unknown) => {
    setState({ status: 'queued' })
    let id: string
    try {
      id = (await api<{ job: { id: string } }>('/api/jobs', { method: 'POST', json: body })).job.id
    } catch (e) {
      setState({ status: 'failed', error: (e as Error).message })
      return null
    }
    for (let misses = 0; ;) {
      await new Promise((r) => setTimeout(r, 1500))
      if (!alive.current) return null
      let job: { status: 'queued' | 'running' | 'succeeded' | 'failed'; position: number; output: T; error: string }
      try {
        job = (await api<{ job: typeof job }>(`/api/jobs/${id}`)).job
        misses = 0
      } catch (e) {
        // 网络抖动时继续等；连续失败 5 次才放弃，并把原因告诉用户
        if (++misses < 5) continue
        setState({ status: 'failed', error: `查询进度失败：${(e as Error).message}` })
        return null
      }
      if (job.status === 'succeeded' || job.status === 'failed') {
        setState({ status: job.status, output: job.output, error: job.error })
        refreshMe()
        return job.status === 'succeeded' ? job.output : null
      }
      setState({ status: job.status, position: job.position })
    }
  }, [api, refreshMe])
  return { ...state, busy: state.status === 'queued' || state.status === 'running', run }
}

/** 我的照片 + 上传（首次上传前要勾选人脸信息处理同意） */
export function usePhotos(kinds = 'upload') {
  const { api, me, toast, requireLogin } = useApp()
  const [assets, setAssets] = useState<Asset[]>([])
  const [consent, setConsent] = useState(false)
  const [uploading, setUploading] = useState(0)
  // 九宫格拼图不是单张照片，不出现在选照片的地方
  const load = useCallback(async () => {
    setAssets((await api<{ assets: Asset[] }>(`/api/assets?kind=${kinds}`)).assets.filter((x) => !x.meta?.grid))
  }, [api, kinds])
  const reload = useCallback(async () => {
    if (!me?.user) { setAssets([]); return }
    // 偶发失败（网络抖动、服务重启）重试一次，再不行提示
    await load().catch(() => new Promise((r) => setTimeout(r, 1500)).then(load)).catch(() => toast('照片列表没加载出来，请刷新页面'))
  }, [load, me, toast])
  useEffect(() => { reload() }, [reload])
  useEffect(() => {
    try { setConsent(localStorage.getItem('moka-consent') === '1') } catch {}
  }, [])
  const upload = useCallback(async (files: FileList | File[]) => {
    if (!(await requireLogin())) return []
    const list = Array.from(files)
    const out: Asset[] = []
    setUploading((n) => n + list.length)
    for (const f of list) {
      const fd = new FormData()
      fd.set('file', f)
      fd.set('consent', '1')
      try {
        const a = (await api<{ asset: Asset }>('/api/assets', { method: 'POST', body: fd })).asset
        out.push(a)
        // 传好一张立刻显示，不依赖后面刷新列表成功
        setAssets((v) => [a, ...v.filter((x) => x.id !== a.id)])
      } catch (e) { toast((e as Error).message || '上传失败，请重试') }
      finally { setUploading((n) => n - 1) }
    }
    // 可能刚在上传途中登录：这里的 me 还是旧的，直接按新会话拉一次（失败不影响已显示的照片）
    await load().catch(() => {})
    return out
  }, [api, load, requireLogin, toast])
  const acceptConsent = () => {
    setConsent(true)
    try { localStorage.setItem('moka-consent', '1') } catch {}
  }
  return { assets, reload, upload, consent, acceptConsent, uploading }
}

export function UploadButton({ onFiles, consent, acceptConsent, multiple = true, label = '上传', opener }: { onFiles: (f: File[]) => void; consent: boolean; acceptConsent: () => void; multiple?: boolean; label?: string; opener?: React.MutableRefObject<(() => void) | null> }) {
  const { toast } = useApp()
  const ref = useRef<HTMLInputElement>(null)
  const [ask, setAsk] = useState(false)
  const open = () => (consent ? ref.current?.click() : setAsk(true))
  if (opener) opener.current = open
  return (
    <>
      <button className="upl" onClick={open} aria-label={label || '上传照片'}><b>+</b>{label}</button>
      <input ref={ref} type="file" multiple={multiple} hidden accept="image/jpeg,image/png,image/webp" onChange={(e) => {
        const all = Array.from(e.target.files ?? []); e.target.value = ''
        const fs = all.filter((f) => /^image\/(jpeg|png|webp)$/.test(f.type))
        if (fs.length < all.length) toast('暂不支持 HEIC 等格式，请在相册里导出为 JPG 后再上传')
        if (fs.length) onFiles(fs)
      }} />
      {ask && createPortal(
        <div className="modal" onClick={(e) => e.target === e.currentTarget && setAsk(false)}>
          <div className="box" role="dialog" aria-modal="true">
            <h3>上传前请确认</h3>
            <p className="hint">照片含人脸信息，属于敏感个人信息。我们只用它为你生成图片：原图 7 天后自动删除，不会用来训练模型。请只上传你本人或已获授权的照片，儿童照片需由监护人上传。</p>
            <div className="row" style={{ justifyContent: 'flex-end' }}>
              <button className="btn" onClick={() => setAsk(false)}>取消</button>
              <button className="btn pri" onClick={() => { acceptConsent(); setAsk(false); setTimeout(() => ref.current?.click(), 0) }}>同意并选择照片</button>
            </div>
          </div>
        </div>,
        document.body,
      )}
    </>
  )
}

export function QuotaHint({ type, inline }: { type: 'idphoto' | 'retouch' | 'creative'; inline?: boolean }) {
  const { me } = useApp()
  const q = me?.quota?.[type]
  if (!q) return null
  const unit = type === 'creative' ? '份' : type === 'retouch' ? '张' : '次'
  const txt = `今天还剩 ${Math.max(0, q.limit - q.used)} ${unit}`
  return inline ? <>{txt}</> : <p className="hint">{txt}</p>
}
