'use client'
import { useEffect, useState } from 'react'
import { QuotaHint, UploadButton, useApp, useJob, usePhotos } from '@/components/app'
import { ID_BACKGROUNDS, ID_SPECS, type IdBackground } from '@/lib/config'

export default function IdPage() {
  const { requireLogin, toast } = useApp()
  const photos = usePhotos('upload')
  const [pid, setPid] = useState<string | null>(null)
  const [spec, setSpec] = useState('1c')
  const [bg, setBg] = useState<IdBackground>('blue')
  const [beauty, setBeauty] = useState(true)
  const job = useJob<{ photoAssetId: string; sheetAssetId: string; bytes: number }>()
  useEffect(() => { if (!pid && photos.assets[0]) setPid(photos.assets[0].id) }, [photos.assets, pid])
  const sp = ID_SPECS.find((s) => s.key === spec)!

  const go = async () => {
    if (!(await requireLogin())) return
    if (!pid) return toast('先上传一张正脸照')
    await job.run({ type: 'idphoto', assetId: pid, spec, bg, beauty })
  }
  const out = job.status === 'succeeded' ? job.output : null
  const W = sp.mm[0] >= sp.mm[1] ? 200 : 170

  return (
    <main className="split rev gut">
      <section className="stage">
        {out ? (
          <>
            <div><img className="shot" src={`/api/assets/${out.photoAssetId}/file`} alt="证件照" style={{ width: W }} /><div className="cap">{sp.px[0]} × {sp.px[1]} px · {Math.round(out.bytes / 1024)} KB</div></div>
            <div style={{ flex: '1 1 260px', maxWidth: 380 }}><img className="shot" src={`/api/assets/${out.sheetAssetId}/file`} alt="5 寸相纸排版" /><div className="cap">5 寸 · {sp.sheet[0] * sp.sheet[1]} 张</div></div>
          </>
        ) : job.busy ? (
          <div className="empty"><div className="prog" style={{ width: 200 }}><i /></div><span role="status">正在抠图换底色，大约 20 秒</span></div>
        ) : (
          <div className={`empty ${pid ? '' : 'none'}`}>{pid ? <img src={photos.assets.find((a) => a.id === pid)?.url} alt="原图" style={{ maxHeight: 320, borderRadius: 12 }} /> : <span>上传一张正面照，证件照会显示在这里</span>}</div>
        )}
      </section>
      <aside className="card side">
        <div><span className="it">id photo</span><h1 className="serif" style={{ fontSize: 30 }}>证件照</h1></div>
        <div className="pgrid">
          <UploadButton consent={photos.consent} acceptConsent={photos.acceptConsent} multiple={false} onFiles={async (f) => { const a = await photos.upload(f); if (a[0]) setPid(a[0].id) }} />
          {photos.assets.slice(0, 7).map((a) => <button key={a.id} className={`pitem ${pid === a.id ? 'on' : ''}`} onClick={() => setPid(a.id)} aria-label="选这张"><img src={a.url} alt="" /></button>)}
        </div>
        <div className="specs">{ID_SPECS.map((s) => <button key={s.key} className={`spec ${spec === s.key ? 'on' : ''}`} onClick={() => setSpec(s.key)}><b>{s.name}</b><span>{s.mm[0]} × {s.mm[1]} mm{s.maxKB ? ` · ≤${s.maxKB}KB` : ''}</span></button>)}</div>
        <div className="bgs">{(Object.keys(ID_BACKGROUNDS) as IdBackground[]).map((k) => <button key={k} className={bg === k ? 'on' : ''} onClick={() => setBg(k)}><i style={{ background: ID_BACKGROUNDS[k].hex }} />{ID_BACKGROUNDS[k].name}</button>)}</div>
        <label className="check"><input type="checkbox" checked={beauty} onChange={(e) => setBeauty(e.target.checked)} />轻度修饰</label>
        {job.status === 'failed' && <div className="callout warn">{job.error}</div>}
        <button className="btn pri lg block" disabled={job.busy} onClick={go}>{job.busy ? '处理中…' : '生成证件照'}</button>
        {out && (
          <div className="row">
            <a className="btn block" style={{ flex: 1 }} href={`/api/assets/${out.photoAssetId}/file?download=1`}>下载单张</a>
            <a className="btn block" style={{ flex: 1 }} href={`/api/assets/${out.sheetAssetId}/file?download=1`}>下载排版图</a>
          </div>
        )}
        <QuotaHint type="idphoto" />
      </aside>
    </main>
  )
}
