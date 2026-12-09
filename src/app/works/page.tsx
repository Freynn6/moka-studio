'use client'
import { useEffect, useState } from 'react'
import Link from 'next/link'
import { useApp } from '@/components/app'
import { CREATIVE_NAMES } from '@/lib/names'

type W = { id: string; kind: string; title: string; cover: string | null; updatedAt: string; data: { jobId?: string; sheet?: string } }
type J = { id: string; style: string; output: { shots?: (string | null)[]; total?: number } | null }
const KIND = { card: '模卡', creative: '写真', idphoto: '证件照' } as Record<string, string>
const href = (w: W) => (w.kind === 'card' ? `/card?work=${w.id}` : w.kind === 'creative' ? (w.data.jobId ? `/make/${w.data.jobId}` : '/') : w.data.sheet ? `/api/assets/${w.data.sheet}/file` : '/id')

export default function WorksPage() {
  const { api, me, requireLogin, refreshMe, toast } = useApp()
  const [works, setWorks] = useState<W[] | null>(null)
  const [jobs, setJobs] = useState<J[]>([])
  const [tab, setTab] = useState('全部')
  useEffect(() => {
    if (me && !me.user) { setWorks([]); return }
    if (!me?.user) return
    api<{ works: W[] }>('/api/works').then((r) => setWorks(r.works))
    api<{ jobs: J[] }>('/api/jobs').then((r) => setJobs(r.jobs))
  }, [me, api])
  const remove = async (w: W) => {
    const what = w.kind === 'card' ? '这张模卡（用到的照片会保留）' : `「${w.title}」和里面的所有照片`
    if (!window.confirm(`删除${what}？删除后找不回来。`)) return
    try { await api(`/api/works/${w.id}`, { method: 'DELETE' }); setWorks((x) => (x ?? []).filter((y) => y.id !== w.id)); toast('已删除') }
    catch (e) { toast((e as Error).message) }
  }
  const list = (works ?? []).filter((w) => tab === '全部' || KIND[w.kind] === tab)

  return (
    <main className="feed gut">
      <div className="greet">
        <div><span className="it">my studio</span><h1>我的</h1></div>
        {me?.user && (
          <div className="chips">
            {['全部', '写真', '模卡', '证件照'].map((c) => <button key={c} className={`chip ${tab === c ? 'on' : ''}`} style={{ background: 'var(--surface)' }} onClick={() => setTab(c)}>{c}</button>)}
          </div>
        )}
      </div>
      {me && !me.user ? (
        <div className="empty">登录后，做过的照片都在这里<button className="btn pri" onClick={() => requireLogin()}>登录</button></div>
      ) : (
        <>
          {jobs.length > 0 && (
            <div className="masonry" style={{ marginBottom: 16 }}>
              {jobs.map((j) => {
                const done = j.output?.shots?.filter(Boolean).length ?? 0, n = j.output?.total ?? 0
                return (
                  <Link key={j.id} href={`/make/${j.id}`} className="tcard">
                    <div className="cv2 cell now" style={{ aspectRatio: '3 / 4', borderRadius: 0 }} />
                    <div className="meta"><b>{CREATIVE_NAMES[j.style] ?? '写真'}</b><span>正在拍 · {done}/{n || '…'}</span></div>
                  </Link>
                )
              })}
            </div>
          )}
          {works?.length === 0 && !jobs.length ? (
            <div className="empty">还没有作品<Link className="btn pri" href="/">去发现</Link></div>
          ) : (
            <div className="masonry">
              {list.map((w) => (
                <div key={w.id} className="tcard wk">
                  <Link href={href(w)}>
                    <div className="cv2" style={{ aspectRatio: w.kind === 'card' ? '4 / 3' : '3 / 4', background: 'var(--surface2)' }}>{w.cover && <img src={w.cover} alt="" style={w.kind === 'card' ? { objectFit: 'contain', padding: 12 } : undefined} />}</div>
                    <div className="meta"><b>{w.title}</b><span>{KIND[w.kind]} · {new Date(w.updatedAt).toLocaleDateString('zh-CN')}</span></div>
                  </Link>
                  <button className="wk-del" onClick={() => remove(w)} aria-label={`删除 ${w.title}`}>删除</button>
                </div>
              ))}
            </div>
          )}
          {me?.user && <div style={{ textAlign: 'center', marginTop: 32 }}><button className="btn sm" onClick={async () => { await api('/api/auth/logout', { method: 'POST' }); await refreshMe() }}>退出登录</button></div>}
        </>
      )}
    </main>
  )
}
