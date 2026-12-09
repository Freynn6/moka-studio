'use client'
// 发现页（模板卡片）→ 模板页 /t/[模板]（先看清这组会拍出什么）→ 放照片 → 生成，跳到 /make/[任务]
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { QuotaHint, UploadButton, useApp, usePhotos } from '@/components/app'
import type { CatalogItem } from '@/lib/catalog'
import type { SwapInfo, SwapOption } from '@/lib/poses'

const CATS = ['写真', '九宫格', '风格写真', '职业照', '节日', '合照'] as const
const cover = (t: CatalogItem) => (t.kind === 'recipe' ? 4 : 0)
const TINTS = ['var(--blush)', 'var(--sage)', 'var(--butter)', 'var(--mist)', 'var(--blush)', 'var(--mist)']

/** 卡片拼图：一大两小，有示例图用示例图，没有就用色块写分镜名 */
function Collage({ t }: { t: CatalogItem }) {
  const pick = t.kind === 'recipe' ? [4, 1, 5] : [0, 1, 2]
  return (
    <div className="collage" style={{ background: t.tint }}>
      {pick.map((i, k) => (
        <div key={k} className={k === 0 ? 'c0' : ''} style={{ background: t.tint, color: t.ink }}>
          {t.samples?.[i] ? <img src={t.samples[i]} alt="" /> : <span>{t.shots[i]}</span>}
        </div>
      ))}
      <span className="badge">{t.kind === 'style' ? `${t.shots.length} 个姿势 · 自选` : `${t.shots.length} 张 · ${t.kind === 'recipe' ? '九宫格' : '单张'}`}</span>
      <span className="flag">{t.samples ? '示例 · AI 生成' : '示例待生成'}</span>
    </div>
  )
}

export function Feed({ items }: { items: CatalogItem[] }) {
  const [cat, setCat] = useState<string>('全部')
  // /?cat=风格写真 这类链接直接打开对应分类
  useEffect(() => { const c = new URLSearchParams(window.location.search).get('cat'); if (c && (CATS as readonly string[]).includes(c)) setCat(c) }, [])
  const list = useMemo(() => items.filter((x) => cat === '全部' || x.cat.includes(cat as never)), [items, cat])
  const sections = useMemo(() => CATS.map((c) => {
    const all = items.filter((x) => x.cat.includes(c as never))
    return { c, all, top: all.slice(0, 3) }
  }).filter((x) => x.all.length), [items])
  const pickCat = (c: string) => { setCat(c); window.scrollTo({ top: 0, behavior: 'smooth' }) }
  const card = (t: CatalogItem, i: number) => (
    <Link key={t.key} href={`/t/${t.key}`} className="tcard" style={{ animationDelay: `${Math.min(i, 8) * 40}ms` }}>
      <Collage t={t} />
      <div className="meta">
        <div className="nm"><b>{t.name}</b><span className="it">{t.en}</span></div>
        <span className="line">{t.blurb}</span>
        <div className="tags">{t.tags.map((g) => <span key={g}>{g}</span>)}</div>
      </div>
    </Link>
  )
  return (
    <main className="feed gut">
      <div className="greet">
        <div>
          <span className="it">pick a look, keep your face</span>
          <h1>选一组喜欢的，换成你</h1>
        </div>
        <div className="chips" role="tablist">
          {['全部', ...CATS].map((c, i) => (
            <button key={c} role="tab" aria-selected={cat === c} className={`chip ${cat === c ? 'on' : ''}`} style={{ background: i ? TINTS[i - 1] : 'var(--surface)' }} onClick={() => pickCat(c)}>{c}</button>
          ))}
        </div>
      </div>
      {cat === '全部' ? (
        // 「全部」按分类分段，每类先放 3 个，其余点「看全部」进分类，手机上不用划很久
        sections.map(({ c, all, top }) => (
          <section key={c} className="fsec">
            <div className="fsec-h">
              <h2>{c}<small>{all.length} 个</small></h2>
              {all.length > top.length && <button className="more" onClick={() => pickCat(c)}>看全部 {all.length} 个 ›</button>}
            </div>
            <div className="tgrid3">{top.map(card)}</div>
          </section>
        ))
      ) : (
        <div className="tgrid3">{list.map(card)}</div>
      )}
    </main>
  )
}

// ---------------- 模板页 ----------------
const MAX_PICK = 6

export function TemplatePage({ t, more, swap }: { t: CatalogItem; more: CatalogItem[]; swap?: SwapInfo | null }) {
  const router = useRouter()
  const { me, toast } = useApp()
  const q = me?.quota?.creative
  const isStyle = t.kind === 'style'
  const [idx, setIdx] = useState(0)
  const [step, setStep] = useState(false)
  const [picks, setPicks] = useState<Record<string, string>>(() => Object.fromEntries(t.options.map((o) => [o.key, o.choices[0]])))
  // 风格写真：选了哪几个姿势（按选择顺序）
  const [sel, setSel] = useState<number[]>(() => (isStyle ? [0, 1, 2, 3].filter((i) => i < t.shots.length) : []))
  const [grp, setGrp] = useState('全部')
  const [showMq, setShowMq] = useState(false)
  // 配方：第几张换成了哪个姿势
  const [poses, setPoses] = useState<Record<string, string>>({})
  const [swapAt, setSwapAt] = useState<number | null>(null)

  const total = t.shots.length
  const n = isStyle ? sel.length : total
  const minutes = n >= 9 ? '5–10' : '3–6'
  // 风格写真选 4 张以内算 1 份，5–6 张算 2 份（和服务端一致）
  const units = isStyle ? (n <= 4 ? 1 : 2) : t.units
  const out = !!q && q.limit - q.used < units
  const pad = (i: number) => String(i + 1).padStart(2, '0')
  const ratio = `${t.aspect[0]} / ${t.aspect[1]}`
  const groups = isStyle ? ['全部', ...new Set((t.poses ?? []).map((p) => p.group))] : []
  const swapped = (i: number) => (poses[i] ? swap?.options[i]?.find((o) => o.id === poses[i]) : undefined)
  const nameOf = (i: number) => { const o = swapped(i); return o ? `${o.size} · ${o.name}` : t.shots[i] }
  const closeSwap = useCallback(() => setSwapAt(null), [])
  const changed = Object.keys(poses).length

  const toggle = (i: number) => {
    setIdx(i)
    if (sel.includes(i)) return setSel(sel.filter((x) => x !== i))
    if (sel.length >= MAX_PICK) return toast(`一次最多选 ${MAX_PICK} 个`)
    setSel([...sel, i])
  }

  const pic = (i: number) => {
    const sw = swapped(i)
    if (sw) return sw.mq ? <img src={sw.mq} alt={sw.name} className="mq" /> : <em>{sw.name}</em>
    if (isStyle && showMq && t.poses?.[i]) return <img src={t.poses[i].mq} alt={t.shots[i]} className="mq" />
    return t.samples?.[i] ? <img src={t.samples[i]} alt={t.shots[i]} /> : <em>{t.shots[i]}</em>
  }

  const shotTile = (i: number) => {
    const order = sel.indexOf(i)
    const on = isStyle ? order >= 0 : i === idx
    const click = isStyle ? () => toggle(i) : () => { setIdx(i); if (window.innerWidth <= 760) window.scrollTo({ top: 0, behavior: 'smooth' }) }
    return (
      <div key={i} className="shot-w">
        <button className={`shot ${on ? 'on' : ''}`} onClick={click} aria-pressed={isStyle ? on : undefined} aria-label={isStyle ? `${on ? '取消' : '选'}姿势：${t.shots[i]}` : `第 ${i + 1} 张：${nameOf(i)}`}>
          <span className="pic" style={{ aspectRatio: ratio, background: t.tint, color: t.ink }}>
            {pic(i)}
            {isStyle && <span className={`ord ${on ? 'on' : ''}`}>{on ? order + 1 : ''}</span>}
          </span>
          <span className="cap">{!isStyle && <b>{pad(i)}</b>}{nameOf(i)}</span>
        </button>
        {swap && <button className={`swap-b ${poses[i] ? 'on' : ''}`} onClick={() => setSwapAt(i)}>{poses[i] ? '已换姿势' : '换姿势'}</button>}
      </div>
    )
  }

  const visible = t.shots.map((_, i) => i).filter((i) => !isStyle || grp === '全部' || t.poses?.[i]?.group === grp || sel.includes(i))

  return (
    <main className="tpl gut">
      <nav className="crumb"><Link href="/">发现</Link> / {t.name}</nav>

      {/* 手机：顶部大图，点下面的小图切换 */}
      <div className="m-hero" style={{ aspectRatio: t.aspect[0] >= t.aspect[1] ? ratio : '4 / 5', background: t.tint, color: t.ink }}>
        {swapped(idx)?.mq ? <img key={`s${idx}`} src={swapped(idx)!.mq!} alt={nameOf(idx)} className="mq" /> : t.samples?.[idx] && !swapped(idx) ? <img key={idx} src={t.samples[idx]} alt={t.shots[idx]} /> : <em>{t.en}<small>{nameOf(idx)}</small></em>}
        <Link href="/" className="back" aria-label="返回"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><path d="M15 5l-7 7 7 7" /></svg></Link>
        <span className="count">{idx + 1} / {total}</span>
        <span className="aigc">{swapped(idx) ? '换成的姿势' : t.samples ? '示例 · AI 生成' : '示例待生成'} · {nameOf(idx)}</span>
      </div>

      <div className="tpl-body">
        <section className="shots-col">
          <div className="shots-h">
            <h2>{isStyle ? `选姿势 · ${sel.length} / ${MAX_PICK}` : `这组会拍出 ${n} 张`}</h2>
            {isStyle
              ? <button className={`opt ${showMq ? 'on' : ''}`} onClick={() => setShowMq((v) => !v)} aria-pressed={showMq}>看姿势</button>
              : <span className="note">{t.samples ? '示例 · AI 生成 · 换成你后场景和构图不变' : '示例图生成中，先看分镜'}</span>}
          </div>
          {groups.length > 2 && (
            <div className="row2" role="group" aria-label="姿势分组">
              {groups.map((g) => <button key={g} className={`opt ${grp === g ? 'on' : ''}`} onClick={() => setGrp(g)}>{g}</button>)}
            </div>
          )}
          <div className={`shots ${total === 4 ? 'four' : ''} ${t.aspect[0] > t.aspect[1] ? 'wide' : ''}`}>
            {visible.map(shotTile)}
          </div>
        </section>

        <aside className="info">
          <div>
            <span className="it">{t.en}</span>
            <h1>{t.name}</h1>
            <p className="desc">{t.blurb}。{t.desc}</p>
            {t.credit && <p className="credit">{isStyle ? '姿势与示例' : '配方与示例'}来自 <a href={t.credit.url} target="_blank" rel="noreferrer">Promicat</a>（{t.credit.license}）· 本站整理了中文说明</p>}
          </div>
          <div className="tags m-only">{!isStyle && t.tags.map((g) => <span key={g}>{g}</span>)}<span>{isStyle ? `${total} 个姿势` : `${n} 张`} · {t.aspect.join(':')}</span></div>
          <dl className="spec">
            {!isStyle && <><dt>场景</dt><dd>{t.spec.scene}</dd>
              <dt>光线</dt><dd>{t.spec.light}</dd>
              <dt>服装</dt><dd>{t.spec.outfit}</dd>
              <dt>色调</dt><dd>{t.spec.tone}</dd></>}
            <dt>保留</dt><dd>你的{t.keep}</dd>
            <dt>规格</dt><dd>{isStyle ? `选几个出几张，${t.aspect.join(':')}` : `${n} 张 ${t.aspect.join(':')}${t.group === 'set' && n === 9 ? ' + 一张九宫格拼图' : ''}`}</dd>
            {changed > 0 && <><dt>换姿势</dt><dd>{changed} 张 <button className="link" onClick={() => setPoses({})}>全部还原</button></dd></>}
          </dl>
          {t.samples && !isStyle && (
            <div className="swap">
              <span className="you">你的<br />正脸照</span>
              <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="var(--accent)" strokeWidth="1.8" aria-hidden="true"><path d="M5 12h14M13 6l6 6-6 6" /></svg>
              <img src={t.samples[t.group === 'set' ? 4 : 0]} alt="" />
              <span>一张清晰的正脸照<br />就能出整组</span>
            </div>
          )}
          {t.options.length > 0 && (
            <div className="opts">
              {t.options.map((o) => (
                <div key={o.key} className="row2" role="group" aria-label={o.label}>
                  <span className="ol">{o.label}</span>
                  {o.choices.map((c) => <button key={c} className={`opt ${picks[o.key] === c ? 'on' : ''}`} onClick={() => setPicks((p) => ({ ...p, [o.key]: c }))}>{c}</button>)}
                </div>
              ))}
            </div>
          )}
          {t.notFor && <div className="tip">{t.notFor}</div>}
          <div className="cta sticky-cta">
            <button className="btn pri lg" disabled={out || n === 0} onClick={() => setStep(true)}>{out ? '今天的额度用完了，明天 0 点恢复' : n === 0 ? '先选一个姿势' : isStyle ? `用我的照片拍这 ${n} 张` : '用我的照片做同款'}</button>
            <span className="fine">大约 {minutes} 分钟 · 用 {units} 份额度{isStyle && n === 4 ? '（再多选 1 个要 2 份）' : ''}{q ? <> · <QuotaHint type="creative" inline /></> : null}</span>
          </div>
        </aside>
      </div>

      {more.length > 0 && (
        <section className="more">
          <h2>也许你也喜欢</h2>
          <div className="more-row">
            {more.map((m) => (
              <Link key={m.key} href={`/t/${m.key}`}>
                <span className="pic" style={{ background: m.tint, color: m.ink }}>{m.samples ? <img src={m.samples[cover(m)]} alt="" /> : <em>{m.en}</em>}</span>
                <b>{m.name}</b>
              </Link>
            ))}
          </div>
        </section>
      )}

      {swap && swapAt !== null && (
        <PoseSheet
          title={`第 ${swapAt + 1} 张 · ${swap.shots[swapAt]?.size ?? ''}`}
          options={swap.options[swapAt] ?? []}
          blocked={swap.blocked[swapAt] ?? []}
          current={poses[swapAt] ?? swap.shots[swapAt]?.pose}
          onPick={(id) => {
            const i = swapAt
            setPoses((p) => { const x = { ...p }; if (id === swap.shots[i]?.pose) delete x[i]; else x[i] = id; return x })
            setIdx(i)
            setSwapAt(null)
          }}
          onClose={closeSwap}
        />
      )}

      {step && (
        <PhotoStep
          t={t} n={n} picks={picks}
          extra={isStyle ? { pick: sel } : changed ? { poses } : {}}
          onClose={() => setStep(false)}
          onStarted={(id) => router.push(`/make/${id}`)}
        />
      )}
    </main>
  )
}

// ---------------- 弹层：Esc 关闭、锁背景滚动、焦点进来并困在里面、关掉后回到原来的按钮 ----------------
function useModal(onClose: () => void) {
  const box = useRef<HTMLDivElement>(null)
  const close = useRef(onClose)
  close.current = onClose
  useEffect(() => {
    const back = document.activeElement as HTMLElement | null
    const items = () => [...(box.current?.querySelectorAll<HTMLElement>('button, a[href], input, summary, [tabindex]:not([tabindex="-1"])') ?? [])].filter((x) => !x.hasAttribute('disabled'))
    items()[0]?.focus()
    const k = (e: KeyboardEvent) => {
      // 上面还盖着别的弹层（登录、上传确认）时不管，交给最上面那个
      const all = document.querySelectorAll('[aria-modal="true"]')
      if (all[all.length - 1] !== box.current) return
      if (e.key === 'Escape') return close.current()
      if (e.key !== 'Tab') return
      const l = items()
      if (!l.length) return
      const first = l[0], last = l[l.length - 1]
      if (e.shiftKey && (document.activeElement === first || !box.current?.contains(document.activeElement))) { e.preventDefault(); last.focus() }
      else if (!e.shiftKey && (document.activeElement === last || !box.current?.contains(document.activeElement))) { e.preventDefault(); first.focus() }
    }
    window.addEventListener('keydown', k)
    document.body.style.overflow = 'hidden'
    return () => { window.removeEventListener('keydown', k); document.body.style.overflow = ''; back?.focus?.() }
  }, [])
  return box
}

// ---------------- 换姿势 ----------------
function PoseSheet({ title, options, blocked, current, onPick, onClose }: {
  title: string; options: SwapOption[]; blocked: { name: string; reason: string }[]; current?: string
  onPick: (id: string) => void; onClose: () => void
}) {
  const box = useModal(onClose)
  return (
    <div className="sheet-bg" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div className="pose-sheet" role="dialog" aria-modal="true" aria-label="换姿势" ref={box}>
        <div className="ph-top">
          <button className="x" onClick={onClose} aria-label="关闭"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" /></svg></button>
          <h2>换姿势</h2>
          <span className="sub">{title}</span>
        </div>
        <div className="pose-grid">
          {options.map((o) => (
            <button key={o.id} className={`pose-o ${o.id === current ? 'on' : ''}`} onClick={() => onPick(o.id)} aria-pressed={o.id === current}>
              <span className="th">{o.mq ? <img src={o.mq} alt="" loading="lazy" /> : <span>{o.name}</span>}</span>
              <b>{o.name}</b>
              <small className={o.warn ? 'w' : ''}>{o.note}</small>
            </button>
          ))}
        </div>
        {blocked.length > 0 && (
          <details className="blocked">
            <summary>这个场景拍不了的 {blocked.length} 个</summary>
            <ul>{blocked.map((b) => <li key={b.name}>{b.name}<span>{b.reason}</span></li>)}</ul>
          </details>
        )}
      </div>
    </div>
  )
}

// ---------------- 放照片（手机全屏，电脑居中） ----------------
function PhotoStep({ t, n, picks, extra, onClose, onStarted }: {
  t: CatalogItem; n: number; picks: Record<string, string>; extra: { pick?: number[]; poses?: Record<string, string> }
  onClose: () => void; onStarted: (id: string) => void
}) {
  const { api, requireLogin, toast, refreshMe } = useApp()
  const photos = usePhotos('upload')
  const [pid, setPid] = useState<string | null>(null)
  const [en, setEn] = useState('')
  const [cn, setCn] = useState('')
  const [busy, setBusy] = useState(false)
  const [nameErr, setNameErr] = useState(false)
  const opener = useRef<(() => void) | null>(null)

  useEffect(() => { if (!pid && photos.assets[0]) setPid(photos.assets[0].id) }, [photos.assets, pid])
  const box = useModal(onClose)

  const photo = photos.assets.find((a) => a.id === pid)
  const go = async () => {
    if (!(await requireLogin())) return
    if (!pid) return opener.current?.()
    if (t.needsName && !en.trim() && !cn.trim()) {
      setNameErr(true)
      return document.getElementById('cn')?.focus()
    }
    setBusy(true)
    try {
      const r = await api<{ job: { id: string } }>('/api/jobs', { method: 'POST', json: { type: 'creative', assetId: pid, style: t.key, options: picks, ...extra, ...(t.needsName ? { name: { en: en.trim() || cn.trim(), cn: cn.trim() || en.trim() } } : {}) } })
      refreshMe()
      onStarted(r.job.id)
    } catch (e) { toast((e as Error).message); setBusy(false) }
  }

  return (
    <div className="sheet-bg" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div className="pstep" role="dialog" aria-modal="true" aria-label="放一张你的照片" ref={box}>
        <div className="ph-top">
          <button className="x" onClick={onClose} aria-label="返回"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><path d="M15 5l-7 7 7 7" /></svg></button>
          <div className="steps" aria-label="第 2 步，共 3 步">
            <span className="done"><i>✓</i>{t.name}</span><hr className="done" />
            <span className="cur"><i>2</i>照片</span><hr />
            <span><i>3</i>生成</span>
          </div>
        </div>
        <h2>放一张你的照片</h2>
        <div className="me-photo">
          {photo ? <div className="p" style={{ width: 140 }}><img src={photo.url} alt="已选照片" /></div> : null}
          <ul className="oks"><li>正脸、不戴墨镜</li><li>光线均匀</li><li>{t.multiPerson ? '每个人都露脸' : '只有你一个人'}</li></ul>
        </div>
        <div className="recent">
          <UploadButton label="" opener={opener} multiple={false} consent={photos.consent} acceptConsent={photos.acceptConsent} onFiles={async (f) => { const a = await photos.upload(f); if (a[0]) setPid(a[0].id) }} />
          {photos.uploading > 0 && <span className="upl-ing" role="status">上传中…</span>}
          {photos.assets.slice(0, 8).map((a) => <button key={a.id} className={pid === a.id ? 'on' : ''} onClick={() => setPid(a.id)} aria-label="用这张照片"><img src={a.url} alt="" /></button>)}
        </div>
        {t.needsName && (
          <div className="form">
            <div className="fld"><label htmlFor="cn">中文名</label><input id="cn" value={cn} maxLength={12} aria-invalid={nameErr} aria-describedby="name-help" onChange={(e) => { setCn(e.target.value); setNameErr(false) }} /></div>
            <div className="fld"><label htmlFor="en">英文名</label><input id="en" value={en} maxLength={40} aria-describedby="name-help" onChange={(e) => { setEn(e.target.value); setNameErr(false) }} /></div>
            <span id="name-help" className={`fld-help w ${nameErr ? 'err' : ''}`} role={nameErr ? 'alert' : undefined}>{nameErr ? '至少填一个名字，它会印在照片上' : '名字会印在照片上，填一个就行'}</span>
          </div>
        )}
        <div className="tip">侧脸、太暗{t.multiPerson ? '' : '或多人合照'}，出图会不像你</div>
        <div className="cta">
          <button className="btn pri lg" disabled={busy || photos.uploading > 0} onClick={go}>{busy ? '正在提交…' : photos.uploading > 0 ? '照片上传中…' : pid ? `生成 ${n} 张` : '先放一张你的照片'}</button>
          <span className="fine">照片只用于这次生成，7 天后自动删除</span>
        </div>
      </div>
    </div>
  )
}
