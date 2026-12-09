'use client'
import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useSearchParams } from 'next/navigation'
import { QuotaHint, UploadButton, useApp, useJob, usePhotos, type Asset } from '@/components/app'
import { CardPage, DEFAULT_LOOK, FIELDS, TEMPLATES, paperOf, slotCount, tplByKey, type Info, type Kind, type Look } from '@/components/card-templates'
import { BACKDROPS, type Backdrop } from '@/lib/config'

type CardData = { tpl: string; assign: (string | null)[]; kind: Kind; info: Record<Kind, Info>; look: Look }
const DEFAULT: CardData = {
  tpl: 'agency',
  assign: [],
  kind: 'adult',
  look: DEFAULT_LOOK,
  info: {
    adult: { name: 'Your Name', cn: '你的名字', height: '', bust: '', waist: '', hip: '', shoe: '', tags: '平面 · 电商', agency: '', contact: '' },
    kids: { name: 'Your Name', cn: '小朋友', age: '', height: '', weight: '', shoe: '', size: '', tags: '童装电商 · 平面', agency: '家长联系', contact: '' },
  },
}
const PANELS = [['tpl', '模板'], ['photos', '照片'], ['info', '资料'], ['ai', 'AI 精修']] as const
type Panel = (typeof PANELS)[number][0]
const KIND_LABEL: Record<string, string> = { upload: '原图', retouched: '已精修', generated: '创意图' }

function Editor() {
  const sp = useSearchParams()
  const { api, me, requireLogin, toast } = useApp()
  const photos = usePhotos('upload,retouched,generated')
  const [d, setD] = useState<CardData>(DEFAULT)
  const [title, setTitle] = useState('我的模卡')
  const [workId, setWorkId] = useState<string | null>(sp.get('work'))
  const [panel, setPanel] = useState<Panel>('photos')
  const [sel, setSel] = useState<number | null>(null)
  const [backdrop, setBackdrop] = useState<Backdrop>('grey')
  const [level, setLevel] = useState<'natural' | 'light'>('natural')
  const [saved, setSaved] = useState<'idle' | 'saving' | 'saved'>('idle')
  const [exporting, setExporting] = useState(false)
  const pageRefs = useRef<(HTMLDivElement | null)[]>([])
  const retouch = useJob<{ results: { source: string; assetId: string }[] }>()

  const t = tplByKey(d.tpl)
  const kind: Kind = t.group === 'kids' ? 'kids' : d.kind
  const info = d.info[kind]
  const n = slotCount(t)
  const byId = useMemo(() => new Map(photos.assets.map((a) => [a.id, a])), [photos.assets])
  // 没手动指定的照片位，按照片库顺序依次填
  const slotIds = useMemo(() => {
    const pool = photos.assets.map((a) => a.id)
    return Array.from({ length: n }, (_, i) => {
      const id = d.assign[i]
      if (id && byId.has(id)) return id
      return pool.length ? pool[i % pool.length] : null
    })
  }, [d.assign, n, photos.assets, byId])
  const urls = slotIds.map((id) => (id ? byId.get(id)?.url ?? null : null))

  // 打开已有作品：每个作品只从服务器读一次。
  // 以前依赖整个 me 对象，任务结束刷新账号信息时会重读、用旧存档覆盖刚做的修改（比如精修结果）
  const loadedFor = useRef<string | null>(null)
  const [ready, setReady] = useState(!sp.get('work'))
  const uid = me?.user?.id
  useEffect(() => {
    if (!workId || !uid || loadedFor.current === workId) return
    loadedFor.current = workId
    api<{ work: { title: string; data: CardData } }>(`/api/works/${workId}`).then(({ work }) => {
      setTitle(work.title)
      setD({ ...DEFAULT, ...work.data, look: { ...DEFAULT_LOOK, ...work.data.look }, info: { ...DEFAULT.info, ...work.data.info } })
    }).catch(() => setWorkId(null)).finally(() => setReady(true))
  }, [workId, uid, api])

  // 自动保存：只在用户真的改过之后（dirty），且已有作品读取完成后才存；
  // 打开页面本身不会新建一张空白模卡，也不会用默认值覆盖已存的作品
  const baseline = useRef<string | null>(null)
  useEffect(() => { if (ready && baseline.current === null) baseline.current = JSON.stringify({ d, title }) }, [ready, d, title])
  useEffect(() => {
    if (!ready || baseline.current === null || JSON.stringify({ d, title }) === baseline.current) return
    if (!me?.user) return
    setSaved('saving')
    const timer = setTimeout(async () => {
      const data = { ...d, assign: slotIds }
      try {
        if (workId) await api(`/api/works/${workId}`, { method: 'PUT', json: { title, data, coverAssetId: slotIds[0] ?? undefined } })
        else {
          const r = await api<{ work: { id: string } }>('/api/works', { method: 'POST', json: { kind: 'card', title, data, coverAssetId: slotIds[0] ?? undefined } })
          setWorkId(r.work.id)
          history.replaceState(null, '', `/card?work=${r.work.id}`)
        }
        setSaved('saved')
      } catch { setSaved('idle') }
    }, 1200)
    return () => clearTimeout(timer)
  }, [d, title, ready]) // eslint-disable-line react-hooks/exhaustive-deps

  const setInfo = (k: string, v: string) => setD((x) => ({ ...x, info: { ...x.info, [kind]: { ...x.info[kind], [k]: v } } }))
  const pick = (id: string) => {
    if (sel == null) return toast('先点画布上的照片位，再选照片')
    setD((x) => { const a = [...slotIds]; a[sel] = id; return { ...x, assign: a } })
    setSel(sel + 1 < n ? sel + 1 : null)
  }

  const toRetouch = Array.from(new Set(slotIds.filter((id): id is string => !!id && byId.get(id)?.kind === 'upload')))
  const runRetouch = async () => {
    if (!(await requireLogin())) return
    const out = await retouch.run({ type: 'retouch', assetIds: toRetouch, backdrop, level })
    if (!out) return
    const map = new Map(out.results.map((r) => [r.source, r.assetId]))
    await photos.reload()
    setD((x) => ({ ...x, assign: slotIds.map((id) => (id && map.get(id)) || id) }))
    toast(`${out.results.length} 张照片精修完成`)
  }

  const exportFiles = useCallback(async (fmt: 'png' | 'pdf') => {
    // 还印着占位名字就导出，多半是忘了填
    const placeholder = (info.name || '').trim() === 'Your Name' || (info.cn || '').trim() === '你的名字'
    if (placeholder && !window.confirm('模卡上还是占位名字「Your Name / 你的名字」，确定就这样导出吗？\n\n点「取消」去「资料」里填名字。')) { setPanel('info'); return }
    setExporting(true); setSel(null)
    try {
      await new Promise((r) => setTimeout(r, 50))
      const { toPng } = await import('html-to-image')
      const shots: string[] = []
      for (const [i, el] of pageRefs.current.entries()) {
        if (!el || i >= t.pages.length) continue
        const targetW = Math.round((t.mm[0] / 25.4) * 300) // 300dpi
        shots.push(await toPng(el, { pixelRatio: targetW / el.offsetWidth, cacheBust: true }))
      }
      if (fmt === 'png') {
        shots.forEach((u, i) => { const a = document.createElement('a'); a.href = u; a.download = `${title}-${t.pages[i].label}.png`; a.click() })
      } else {
        const { jsPDF } = await import('jspdf')
        const [w, h] = t.mm, b = 3 // 3mm 出血
        const pdf = new jsPDF({ unit: 'mm', format: [w + b * 2, h + b * 2], orientation: w > h ? 'landscape' : 'portrait' })
        shots.forEach((u, i) => {
          if (i) pdf.addPage([w + b * 2, h + b * 2], w > h ? 'landscape' : 'portrait')
          pdf.addImage(u, 'PNG', 0, 0, w + b * 2, h + b * 2) // 底层放大一点铺满出血区
          pdf.addImage(u, 'PNG', b, b, w, h)
        })
        pdf.save(`${title}.pdf`)
      }
      toast(fmt === 'pdf' ? '已导出 PDF，在下载文件夹里' : `已导出 ${shots.length} 张图片，在下载文件夹里`)
    } catch (e) {
      console.error(e); toast('导出失败，请重试')
    } finally { setExporting(false) }
  }, [t, title, toast, info.name, info.cn])

  const pageW = (f: 'port' | 'land') => (f === 'port' ? 300 : 560)
  const setLook = <K extends keyof Look>(k: K, v: Look[K]) => setD((x) => ({ ...x, look: { ...x.look, [k]: v } }))
  const Seg = <K extends keyof Look>({ k, opts }: { k: K; opts: [Look[K], string][] }) => (
    <div className="seg">{opts.map(([v, label]) => <button key={v} className={d.look[k] === v ? 'on' : ''} onClick={() => setLook(k, v)}>{label}</button>)}</div>
  )

  return (
    <div className="ed">
      <nav className="rail" aria-label="编辑工具">
        {PANELS.map(([k, label]) => <button key={k} className={panel === k ? 'on' : ''} onClick={() => setPanel(k)}>{label}</button>)}
      </nav>
      <aside className="pnl">
        {panel === 'tpl' && (<>
          <span className="lbl">样式</span>
          <Seg k="tone" opts={[['orig', '原色'], ['warm', '暖调'], ['bw', '黑白']]} />
          <div className="papers">{([['auto', paperOf(t)], ['white', '#ffffff'], ['cream', '#f4efe6'], ['black', '#0c0c0e']] as const)
            .filter(([k, c]) => k === 'auto' || c !== paperOf(t))
            .map(([k, c]) => <button key={k} className={d.look.paper === k ? 'on' : ''} onClick={() => setLook('paper', k)} aria-label={{ auto: '版式原色', white: '白纸', cream: '米色纸', black: '黑纸' }[k]}><i style={{ background: c }} /></button>)}</div>
          <Seg k="font" opts={[['wide', '宽体'], ['serif', '衬线'], ['light', '细体']]} />
          <span className="lbl">版式</span>
          <div className="tgrid">{TEMPLATES.map((x) => (
            <button key={x.key} className={`tpick ${d.tpl === x.key ? 'on' : ''}`} onClick={() => setD((v) => ({ ...v, tpl: x.key, kind: x.group === 'kids' ? 'kids' : 'adult' }))}>
              <div className="tmini">{x.pages.map((pg, i) => <CardPage key={i} t={x} pageIndex={i} width={pg.f === 'port' ? (x.pages.length > 1 ? 50 : 64) : 112} urls={urls} info={info} kind={x.group === 'kids' ? 'kids' : 'adult'} look={d.look} />)}</div>
              <b>{x.cn}</b><span>{x.fmt.split(' · ')[0]}</span>
            </button>))}
          </div>
        </>)}
        {panel === 'photos' && (<>
          {sel != null ? <div className="callout">换第 {sel + 1} 张</div> : null}
          <div className="pgrid">
            <UploadButton consent={photos.consent} acceptConsent={photos.acceptConsent} onFiles={(f) => photos.upload(f)} />
            {photos.assets.map((a: Asset) => (
              <button key={a.id} className={`pitem ${sel != null && slotIds[sel] === a.id ? 'on' : ''}`} onClick={() => pick(a.id)}>
                <img src={a.url} alt="" /><span className="st">{KIND_LABEL[a.kind] ?? a.kind}</span>
              </button>
            ))}
          </div>
          <a className="reshoot" href="/?cat=风格写真">缺全身、侧身或坐姿？去风格写真补拍几张</a>
        </>)}
        {panel === 'info' && (<>
          <div className="seg">
            <button className={kind === 'adult' ? 'on' : ''} onClick={() => setD((v) => ({ ...v, kind: 'adult', tpl: t.group === 'kids' ? 'agency' : v.tpl }))}>成人模特</button>
            <button className={kind === 'kids' ? 'on' : ''} onClick={() => setD((v) => ({ ...v, kind: 'kids' }))}>童模</button>
          </div>
          <div className="form">
            <div className="fld"><label htmlFor="f-cn">中文名</label><input id="f-cn" value={info.cn} onChange={(e) => setInfo('cn', e.target.value)} /></div>
            <div className="fld"><label htmlFor="f-name">英文名 / 艺名</label><input id="f-name" value={info.name} onChange={(e) => setInfo('name', e.target.value)} /></div>
            {FIELDS[kind].map(([f, l, , u]) => <div key={f} className="fld"><label htmlFor={`f-${f}`}>{l}{u ? `（${u}）` : ''}</label><input id={`f-${f}`} inputMode="numeric" value={info[f] ?? ''} onChange={(e) => setInfo(f, e.target.value)} /></div>)}
            <div className="fld w"><label htmlFor="f-tags">擅长方向</label><input id="f-tags" value={info.tags} onChange={(e) => setInfo('tags', e.target.value)} /></div>
            <div className="fld w"><label htmlFor="f-agency">{kind === 'kids' ? '联系人' : '经纪公司'}</label><input id="f-agency" value={info.agency} onChange={(e) => setInfo('agency', e.target.value)} /></div>
            <div className="fld w"><label htmlFor="f-contact">电话 / 邮箱</label><input id="f-contact" value={info.contact} onChange={(e) => setInfo('contact', e.target.value)} /></div>
          </div>
        </>)}
        {panel === 'ai' && (<>
          <span className="lbl">背景</span>
          <div className="swatches">{(Object.keys(BACKDROPS) as Backdrop[]).map((k) => (
            <button key={k} className={`swb ${backdrop === k ? 'on' : ''}`} onClick={() => setBackdrop(k)}><i style={{ background: `linear-gradient(180deg, ${BACKDROPS[k].top}, ${BACKDROPS[k].mid} 55%, ${BACKDROPS[k].top})` }} />{BACKDROPS[k].name}</button>
          ))}</div>
          <span className="lbl">修饰程度</span>
          <div className="seg"><button className={level === 'natural' ? 'on' : ''} onClick={() => setLevel('natural')}>自然</button><button className={level === 'light' ? 'on' : ''} onClick={() => setLevel('light')}>轻度美颜</button></div>
          {retouch.status === 'failed' && <div className="callout warn">{retouch.error}</div>}
          {retouch.busy && <div className="prog"><i /></div>}
          <button className="btn pri lg block" disabled={!toRetouch.length || retouch.busy} onClick={runRetouch}>
            {retouch.busy ? '精修中…' : toRetouch.length ? `精修 ${toRetouch.length} 张` : '画布上没有需要精修的原图'}
          </button>
          <QuotaHint type="retouch" />
        </>)}
      </aside>
      <section className={`cv ${exporting ? 'exp' : ''}`}>
        <div className="cv-top">
          <input value={title} onChange={(e) => setTitle(e.target.value)} aria-label="作品名称" />
          <span className="hint">{!me?.user ? '登录后自动保存' : saved === 'saving' ? '保存中…' : saved === 'saved' ? '已保存' : ''}</span>
          <div className="row">
            <button className="btn" disabled={exporting} onClick={() => exportFiles('png')}>导出图片</button>
            <button className="btn pri" disabled={exporting} onClick={() => exportFiles('pdf')}>{exporting ? '导出中…' : '导出印刷 PDF'}</button>
          </div>
        </div>
        <div className="pages" onClick={(e) => e.target === e.currentTarget && setSel(null)}>
          {t.pages.map((p, i) => (
            <div key={`${t.key}-${i}`} className="pwrap">
              {t.pages.length > 1 && <span className="pl">{p.label}</span>}
              <CardPage ref={(el) => { pageRefs.current[i] = el }} t={t} pageIndex={i} width={pageW(p.f)} urls={urls} info={info} kind={kind} look={d.look} live={!exporting} sel={sel} onSlot={(gi) => { setSel(gi); setPanel('photos'); if (window.innerWidth <= 860) document.querySelector('.rail')?.scrollIntoView({ behavior: 'smooth' }) }} />
            </div>
          ))}
        </div>
        <div className="cv-top" style={{ position: 'sticky', bottom: 0, top: 'auto' }}><span className="tag">{t.name} · {t.fmt}</span></div>
      </section>
    </div>
  )
}

export default function CardPageRoute() {
  return <Suspense><Editor /></Suspense>
}
