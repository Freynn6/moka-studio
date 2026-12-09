// 模卡模板：每个模板 = 若干页，每页一个 CSS Grid；照片位编号跨页连续。
import { forwardRef } from 'react'

export type Kind = 'adult' | 'kids'
export type Info = Record<string, string>
type Page = { label: string; f: 'port' | 'land'; bleed?: boolean; cols: string; rows: string; areas: string[]; slots: number; blocks: ('hero' | 'nm' | 'hd' | 'st' | 'in')[] }
/** 模卡样式：照片色调、纸色（auto = 用版式自带的纸色）、名字字体 */
export type Look = { tone: 'orig' | 'warm' | 'bw'; paper: 'auto' | 'white' | 'cream' | 'black'; font: 'wide' | 'serif' | 'light' }
export const DEFAULT_LOOK: Look = { tone: 'orig', paper: 'auto', font: 'wide' }
export const paperOf = (t: Template) => (t.cls === 'mono' ? '#0c0c0e' : t.cls === 'kids' ? '#fff6ee' : t.cls === 'editorial' ? '#f4f3f0' : '#ffffff')
export type Template = { key: string; name: string; cn: string; group: 'intl' | 'cn' | 'kids'; fmt: string; mm: [number, number]; cls?: string; pages: Page[] }

export const TEMPLATES: Template[] = [
  { key: 'agency', name: 'Agency', cn: '国际经纪卡', group: 'intl', fmt: 'A5 双面 · 148 × 210 mm', mm: [148, 210], pages: [
    { label: '正面', f: 'port', bleed: true, cols: '1fr', rows: '1fr', areas: ['p1'], slots: 1, blocks: ['hero'] },
    { label: '背面', f: 'port', cols: '1fr 1fr', rows: '1fr 1fr auto', areas: ['p1 p2', 'p3 p4', 'st st'], slots: 4, blocks: ['st'] }] },
  { key: 'editorial', name: 'Editorial', cn: '杂志感双面卡', group: 'intl', fmt: 'A5 双面 · 148 × 210 mm', mm: [148, 210], cls: 'editorial', pages: [
    { label: '正面', f: 'port', cols: '1fr', rows: '1fr auto', areas: ['p1', 'nm'], slots: 1, blocks: ['nm'] },
    { label: '背面', f: 'port', cols: '1.25fr 1fr', rows: '1fr 1fr 1fr auto', areas: ['p1 p2', 'p1 p3', 'p4 p3', 'st st'], slots: 4, blocks: ['st'] }] },
  { key: 'mono', name: 'Mono', cn: '黑白单页', group: 'cn', fmt: 'A4 单页 · 297 × 210 mm', mm: [297, 210], cls: 'mono', pages: [
    { label: '单页', f: 'land', cols: '1.35fr 1fr 1fr .95fr', rows: '1fr 1fr', areas: ['p1 p2 p3 in', 'p1 p4 p5 in'], slots: 5, blocks: ['in'] }] },
  { key: 'classic', name: 'Classic', cn: '经典单页', group: 'cn', fmt: 'A4 单页 · 297 × 210 mm', mm: [297, 210], pages: [
    { label: '单页', f: 'land', cols: '1.25fr 1fr 1fr', rows: 'auto 1fr 1fr auto', areas: ['hd hd hd', 'p1 p2 p3', 'p1 p4 p5', 'st st st'], slots: 5, blocks: ['hd', 'st'] }] },
  { key: 'grid6', name: 'Grid', cn: '六宫格单页', group: 'cn', fmt: 'A4 单页 · 297 × 210 mm', mm: [297, 210], pages: [
    { label: '单页', f: 'land', cols: '1fr 1fr 1fr .95fr', rows: '1fr 1fr', areas: ['p1 p2 p3 in', 'p4 p5 p6 in'], slots: 6, blocks: ['in'] }] },
  { key: 'split', name: 'Split', cn: '竖版封面', group: 'cn', fmt: 'A4 竖版 · 210 × 297 mm', mm: [210, 297], pages: [
    { label: '单页', f: 'port', cols: '1.5fr 1fr', rows: 'auto 1fr 1fr auto', areas: ['hd hd', 'p1 p2', 'p1 p3', 'st st'], slots: 3, blocks: ['hd', 'st'] }] },
  { key: 'kids', name: 'Kids', cn: '童模卡', group: 'kids', fmt: 'A4 单页 · 297 × 210 mm', mm: [297, 210], cls: 'kids', pages: [
    { label: '单页', f: 'land', cols: '1fr 1fr 1fr .95fr', rows: '1fr 1fr', areas: ['p1 p1 p2 in', 'p1 p1 p3 in'], slots: 3, blocks: ['in'] }] },
]
export const tplByKey = (k: string) => TEMPLATES.find((t) => t.key === k) ?? TEMPLATES[0]
export const slotCount = (t: Template) => t.pages.reduce((a, p) => a + p.slots, 0)

export const FIELDS: Record<Kind, [string, string, string, string][]> = {
  adult: [['height', '身高', 'Height', 'cm'], ['bust', '胸围', 'Bust', 'cm'], ['waist', '腰围', 'Waist', 'cm'], ['hip', '臀围', 'Hips', 'cm'], ['shoe', '鞋码', 'Shoes', 'EU']],
  kids: [['age', '年龄', 'Age', '岁'], ['height', '身高', 'Height', 'cm'], ['weight', '体重', 'Weight', 'kg'], ['shoe', '鞋码', 'Shoes', 'EU'], ['size', '童装码', 'Size', '']],
}

const lines = (s: string) => (s || 'Your Name').split(/\s+/).map((w, i) => <span key={i}>{i > 0 && <br />}{w}</span>)

function Blocks({ page, d, kind }: { page: Page; d: Info; kind: Kind }) {
  const st = FIELDS[kind].filter(([f]) => d[f])
  return (
    <>
      {page.blocks.map((b) => {
        if (b === 'hero') return <div key={b} className="b-hero"><div className="ag">{d.agency}</div><div><div className="nm-x">{lines(d.name)}</div><div className="sub">{d.cn}{d.height ? ` · ${d.height} cm` : ''}</div></div></div>
        if (b === 'nm') return <div key={b} className="b-nm" style={{ gridArea: 'nm' }}><div className="nm-x">{lines(d.name)}</div><div className="r">{d.cn}<br />{d.tags}<br />{d.agency}</div></div>
        if (b === 'hd') return <div key={b} className="b-hd" style={{ gridArea: 'hd' }}><span className="nm-x">{d.name || 'Your Name'}</span><span className="cn">{d.cn}　{d.tags}</span><span className="ag">{d.agency}</span></div>
        if (b === 'st') return (
          <div key={b} className="b-st" style={{ gridArea: 'st' }}>
            <div className="who2"><span className="nm-x">{d.name || 'Your Name'}</span><span>{d.cn}</span></div>
            <div className="nums">{st.map(([f, , en]) => <div key={f}><small>{en}</small><b>{d[f]}</b></div>)}</div>
            <div className="ct">{d.agency}<br />{d.contact}</div>
          </div>
        )
        return (
          <div key={b} className="b-in" style={{ gridArea: 'in' }}>
            <div><div className="nm-x">{lines(d.name)}</div><div className="cn">{d.cn}</div></div>
            <dl>{st.map(([f, , en, u]) => <FragmentRow key={f} en={en} v={d[f]} u={u} />)}</dl>
            {d.tags && <div className="tg">{d.tags}</div>}
            <div className="ct"><b>{d.agency}</b>{d.contact}</div>
          </div>
        )
      })}
    </>
  )
}
const FragmentRow = ({ en, v, u }: { en: string; v: string; u: string }) => (<><dt>{en}</dt><dd>{v}{u && u !== 'EU' ? <small style={{ fontWeight: 400, opacity: 0.6 }}> {u}</small> : null}</dd></>)

export const CardPage = forwardRef<HTMLDivElement, {
  t: Template; pageIndex: number; width: number; urls: (string | null)[]; info: Info; kind: Kind; look?: Look; live?: boolean; sel?: number | null; onSlot?: (i: number) => void
}>(function CardPage({ t, pageIndex, width, urls, info, kind, look = DEFAULT_LOOK, live, sel, onSlot }, ref) {
  const page = t.pages[pageIndex]
  const offset = t.pages.slice(0, pageIndex).reduce((a, p) => a + p.slots, 0)
  return (
    <div ref={ref} className={`page ${page.f} ${page.bleed ? 'bleed' : ''} ${t.cls ?? ''} tone-${look.tone} paper-${look.paper} font-${look.font} ${live ? 'live' : ''}`} style={{ width }}>
      <div className="pg" style={{ gridTemplateColumns: page.cols, gridTemplateRows: page.rows, gridTemplateAreas: page.areas.map((a) => `'${a}'`).join(' ') }}>
        {Array.from({ length: page.slots }, (_, i) => {
          const gi = offset + i, url = urls[gi]
          return (
            <div key={i} className={`slot ${live && sel === gi ? 'sel' : ''}`} style={{ gridArea: `p${i + 1}` }}
              {...(live ? { role: 'button', tabIndex: 0, 'aria-label': `第 ${gi + 1} 个照片位`, onClick: () => onSlot?.(gi), onKeyDown: (e: React.KeyboardEvent) => e.key === 'Enter' && onSlot?.(gi) } : {})}>
              {url ? <img src={url} alt="" crossOrigin="anonymous" /> : <div className="emp">照片 {gi + 1}</div>}
            </div>
          )
        })}
        <Blocks page={page} d={info} kind={kind} />
      </div>
    </div>
  )
})
