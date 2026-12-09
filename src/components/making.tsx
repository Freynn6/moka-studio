'use client'
// 生成中 → 结果：每出一张就由模糊变清晰地显示出来；可以离开，做好的图会存在「我的」
import { useCallback, useEffect, useState } from 'react'
import Link from 'next/link'
import { useApp } from '@/components/app'
import type { CatalogItem } from '@/lib/catalog'

type JobView = {
  status: 'queued' | 'running' | 'succeeded' | 'failed'
  position: number
  input: { style: string; pick?: number[] } | null
  output: { shots?: (string | null)[]; assetIds?: string[]; total?: number; names?: string[]; gridId?: string; missing?: string[]; refunded?: number } | null
  error: string | null
  createdAt: string
}

const file = (id: string, dl = false) => `/api/assets/${id}/file${dl ? '?download=1' : ''}`

export function Making({ id, items }: { id: string; items: CatalogItem[] }) {
  const { api, me, refreshMe, requireLogin } = useApp()
  const [job, setJob] = useState<JobView | null>(null)
  const [err, setErr] = useState('')
  const [open, setOpen] = useState<number | null>(null)
  const [coarse, setCoarse] = useState(false)
  useEffect(() => setCoarse(matchMedia('(pointer: coarse)').matches), [])

  // 只在登录状态变化时重新开始轮询；不能依赖整个 me 对象，
  // 否则完成后 refreshMe() 换了 me → 重新轮询 → 又 refreshMe()，无限请求
  const loggedIn = !!me?.user
  useEffect(() => {
    if (!loggedIn) return
    let alive = true
    let misses = 0
    const tick = async () => {
      try {
        const r = await api<{ job: JobView }>(`/api/jobs/${id}`)
        if (!alive) return
        setJob(r.job)
        misses = 0
        if (r.job.status === 'queued' || r.job.status === 'running') setTimeout(tick, 2500)
        else refreshMe()
      } catch (e) {
        // 偶发失败继续轮询，连续 5 次失败才显示错误
        if (!alive) return
        if (++misses < 5) setTimeout(tick, 4000)
        else setErr((e as Error).message)
      }
    }
    tick()
    return () => { alive = false }
  }, [api, id, loggedIn, refreshMe])

  const t = items.find((x) => x.key === job?.input?.style)
  const n = job?.output?.total ?? job?.input?.pick?.length ?? t?.shots.length ?? 9
  const nameOf = (i: number) => job?.output?.names?.[i] ?? (job?.input?.pick ? t?.shots[job.input.pick[i]] : t?.shots[i])
  // 旧任务只有 assetIds，没有逐张进度
  const shots: (string | null)[] = job?.output?.shots ?? job?.output?.assetIds ?? Array(n).fill(null)
  const done = shots.filter(Boolean).length
  const ready = shots.flatMap((s) => (s ? [s] : []))
  const finished = job?.status === 'succeeded'

  const downloadAll = useCallback(async () => {
    // 手机（iOS/安卓）连续下载只会存第一张；能分享文件就走系统分享面板，可以一次「存储到相册」
    if (navigator.canShare && matchMedia('(pointer: coarse)').matches) {
      try {
        const files = await Promise.all(ready.map(async (s, i) => { const b = await (await fetch(file(s))).blob(); return new File([b], `MOKA-${i + 1}.${b.type === 'image/png' ? 'png' : 'jpg'}`, { type: b.type }) }))
        if (navigator.canShare({ files })) return void (await navigator.share({ files }))
      } catch (e) { if ((e as Error).name === 'AbortError') return }
    }
    for (const s of ready) {
      const a = document.createElement('a')
      a.href = file(s, true); a.download = ''
      document.body.appendChild(a); a.click(); a.remove()
      await new Promise((r) => setTimeout(r, 400))
    }
  }, [ready])

  useEffect(() => {
    if (open == null) return
    const k = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(null)
      if (e.key === 'ArrowRight') setOpen((i) => (i! + 1) % ready.length)
      if (e.key === 'ArrowLeft') setOpen((i) => (i! - 1 + ready.length) % ready.length)
    }
    window.addEventListener('keydown', k)
    return () => window.removeEventListener('keydown', k)
  }, [open, ready.length])

  if (me && !me.user) return <main className="make gut"><div className="empty">登录后查看这组照片<button className="btn pri" onClick={() => requireLogin()}>登录</button></div></main>
  if (err) return <main className="make gut"><div className="empty">{err}<Link className="btn" href="/">回到发现</Link></div></main>
  if (!job) return <main className="make gut"><div className="head"><span className="it">loading…</span></div></main>

  const left = n - done
  const elapsed = (Date.now() - new Date(job.createdAt).getTime()) / 1000
  const perShot = done ? elapsed / done : 60 // 还没出图时按单张 2 分钟、2 张并行估
  const mins = Math.max(1, Math.round((perShot * left) / 60))
  const firstWait = shots.findIndex((s) => !s)

  if (job.status === 'failed' && !done) {
    return (
      <main className="make gut">
        <div className="head"><span className="it">not this time</span><h1>这组没拍成</h1><span className="k">{job.error}</span></div>
        <div className="row" style={{ justifyContent: 'center' }}>{t && <Link className="btn pri lg" href={`/t/${t.key}`}>再试一次</Link>}<Link className="btn lg" href="/">回到发现</Link></div>
      </main>
    )
  }

  return (
    <main className="make gut">
      {finished || job.status === 'failed' ? (
        <div className="head">
          <span className="it">{job.output?.missing?.length ? 'almost there' : n === 9 ? 'all nine, ready' : 'all done'}</span>
          <h1>{t?.name ?? '你的照片'} · {done} 张</h1>
          {job.output?.missing?.length ? <span className="k">{job.output.missing.join('、')} 没拍成{job.output.refunded ? `，已退回 ${job.output.refunded} 份额度` : ''}，可以再拍一组</span> : null}
        </div>
      ) : (
        <div className="head">
          <span className="it">developing…</span>
          <h1>{job.status === 'queued' ? `排队中，前面还有 ${job.position} 位` : done ? `已经拍好 ${done} 张` : '正在拍'}</h1>
          <div className="bar"><i style={{ width: `${(done / n) * 100}%` }} /></div>
          <span className="k">{done} / {n} · 大约还要 {mins} 分钟</span>
        </div>
      )}

      <div className={`mgrid ${n === 4 ? 'four' : ''} ${finished ? 'framed' : 'live'}`} style={{ ['--cell' as string]: t && t.aspect[0] > t.aspect[1] ? '3 / 2' : t && t.aspect[0] === t.aspect[1] ? '1 / 1' : '2 / 3' }}>
        {shots.map((s, i) =>
          s ? (
            <button key={i} className="cell" onClick={() => setOpen(ready.indexOf(s))} aria-label={`看大图：${nameOf(i) ?? i + 1}`}><img src={file(s)} alt={nameOf(i) ?? ''} /></button>
          ) : (
            <div key={i} className={`cell ${!finished && i === firstWait ? 'now' : 'wait'}`}>
              {(finished || i !== firstWait) && <><b>{i + 1}</b>{nameOf(i)}{(finished || job.status === 'failed') && <small>没拍成</small>}</>}
            </div>
          ),
        )}
      </div>

      {finished || job.status === 'failed' ? (
        <>
          <div className="acts3">
            {job.output?.gridId ? <a href={file(job.output.gridId, true)}><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true"><rect x="3.5" y="3.5" width="17" height="17" rx="3" /><path d="M9.2 3.5v17M14.8 3.5v17M3.5 9.2h17M3.5 14.8h17" /></svg>存拼图</a> : <Link href="/works"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true"><circle cx="12" cy="8.5" r="3.8" /><path d="M4.5 20c1.3-3.6 4.2-5.4 7.5-5.4s6.2 1.8 7.5 5.4" /></svg>我的作品</Link>}
            <Link href="/card"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true"><rect x="5" y="3" width="14" height="18" rx="2" /><rect x="8" y="6" width="8" height="7" rx="1" /><path d="M8 16h8" /></svg>做成模卡</Link>
            <Link href={t ? `/t/${t.key}` : '/'}><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true"><path d="M4 12a8 8 0 0 1 13.7-5.7L20 8.5M20 4v4.5h-4.5M20 12a8 8 0 0 1-13.7 5.7L4 15.5M4 20v-4.5h4.5" /></svg>再拍一组</Link>
          </div>
          <button className="btn pri lg" onClick={downloadAll}>{coarse ? `保存全部 ${done} 张` : `下载全部 ${done} 张`}</button>
          {coarse && <span className="fine" style={{ textAlign: 'center' }}>也可以点开大图，长按保存到相册</span>}
        </>
      ) : (
        <>
          <div className="tip" style={{ display: 'flex', gap: 12, alignItems: 'center' }}>
            <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="var(--accent)" strokeWidth="1.8" aria-hidden="true"><path d="M6 9a6 6 0 1 1 12 0c0 5 2 6.5 2 6.5H4S6 14 6 9z" /><path d="M10 19a2 2 0 0 0 4 0" /></svg>
            可以先离开，拍好的照片会存在「我的」
          </div>
          <Link className="btn lg" href="/">先去逛逛</Link>
        </>
      )}

      {open != null && ready[open] && (
        <div className="lightbox" onClick={(e) => e.target === e.currentTarget && setOpen(null)} role="dialog" aria-modal="true" aria-label="大图">
          <img src={file(ready[open])} alt="" />
          <button style={{ right: 20, top: 20 }} onClick={() => setOpen(null)} aria-label="关闭">×</button>
          {ready.length > 1 && <button style={{ left: 16 }} onClick={() => setOpen((open - 1 + ready.length) % ready.length)} aria-label="上一张">‹</button>}
          {ready.length > 1 && <button style={{ right: 16 }} onClick={() => setOpen((open + 1) % ready.length)} aria-label="下一张">›</button>}
          <a className="btn sm" style={{ position: 'absolute', bottom: 24, background: '#fff', borderColor: '#fff' }} href={file(ready[open], true)}>下载这张</a>
        </div>
      )}
    </main>
  )
}
