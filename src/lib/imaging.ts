// 所有 sharp 处理集中在这里：规范化、背景、叠字、证件照裁切与排版、AI 标识。
import sharp from 'sharp'
import type { FaceBox } from './providers/matting'
import type { IdSpec } from './config'

const CJK = `'PingFang SC','Hiragino Sans GB','Noto Sans CJK SC','Microsoft YaHei',sans-serif`
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`)

/** 按 EXIF 摆正、长边不超过 maxSide、转 JPG */
export async function normalizeUpload(input: Buffer, maxSide = 2400) {
  const img = sharp(input, { failOn: 'error' }).rotate()
  const meta = await img.metadata()
  if (!meta.width || !meta.height) throw new Error('无法识别的图片')
  const buf = await img
    .resize(maxSide, maxSide, { fit: 'inside', withoutEnlargement: true })
    .flatten({ background: '#ffffff' })
    .jpeg({ quality: 92, mozjpeg: true })
    .toBuffer({ resolveWithObject: true })
  return { buf: buf.data, width: buf.info.width, height: buf.info.height }
}

export function gradientSvg(w: number, h: number, a: string, b: string) {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}"><defs><linearGradient id="g" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${a}"/><stop offset="1" stop-color="${b}"/></linearGradient></defs><rect width="100%" height="100%" fill="url(#g)"/></svg>`
}

/** 无缝背景纸：上深、中亮、地面回暗，加一圈柔光 */
export function backdropSvg(w: number, h: number, top: string, mid: string) {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}"><defs>
<linearGradient id="g" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${top}"/><stop offset=".55" stop-color="${mid}"/><stop offset="1" stop-color="${top}"/></linearGradient>
<radialGradient id="r" cx=".5" cy=".42" r=".6"><stop offset="0" stop-color="#fff" stop-opacity=".32"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></radialGradient></defs>
<rect width="100%" height="100%" fill="url(#g)"/><rect width="100%" height="100%" fill="url(#r)"/></svg>`
}

/** 把抠好的人像放到指定背景上，保持原图尺寸 */
export async function placeOnBackground(cutout: Buffer, bgSvg: (w: number, h: number) => string) {
  const m = await sharp(cutout).metadata()
  return sharp(Buffer.from(bgSvg(m.width!, m.height!)))
    .composite([{ input: cutout }])
    .jpeg({ quality: 92 })
    .toBuffer()
}

/** 写入 AI 生成内容的隐式标识（EXIF ImageDescription / Software） */
export async function markAigc(img: Buffer, contentId: string) {
  return sharp(img)
    .withExif({
      IFD0: {
        ImageDescription: `AIGC; producer=MOKA; contentId=${contentId}`,
        Software: 'MOKA Studio',
      },
    })
    .jpeg({ quality: 92 })
    .toBuffer()
}

// ---------- 创意出图叠字 ----------
export async function applyOverlay(img: Buffer, kind: string | undefined, v: number, name: { en: string; cn: string }) {
  if (!kind) return img
  const m = await sharp(img).metadata()
  const W = m.width!, H = m.height!
  const u = W / 100
  let svg = ''
  if (kind === 'masthead') {
    const lines = ['秋季造型特辑', '新面孔专访', '城市漫游', '本期封面人物']
    svg = `<text x="${W / 2}" y="${u * 23}" text-anchor="middle" font-family="Archivo,Helvetica Neue,Arial,sans-serif" font-weight="900" font-size="${u * 25}" fill="#fff" letter-spacing="-${u * 0.4}">MOKA</text>
<text x="${u * 6}" y="${H - u * 13}" font-family="Helvetica Neue,Arial,${CJK}" font-weight="800" font-size="${u * 7.5}" fill="#fff">${esc(name.en.toUpperCase())}</text>
<text x="${u * 6}" y="${H - u * 7}" font-family="${CJK}" font-size="${u * 3.8}" fill="#fff" letter-spacing="${u * 0.3}">${esc(lines[v % 4])}</text>`
  } else if (kind === 'datestamp') {
    const d = new Date()
    const s = `'${String(d.getFullYear()).slice(2)} ${String(d.getMonth() + 1).padStart(2, '0')} ${String(d.getDate()).padStart(2, '0')}`
    svg = `<text x="${W - u * 6}" y="${H - u * 5}" text-anchor="end" font-family="Menlo,Courier New,monospace" font-weight="700" font-size="${u * 5}" fill="#ff8a2a">${s}</text>`
  } else if (kind === 'vertical-name') {
    const chars = [...(name.cn || '你好')].slice(0, 6)
    svg = chars.map((c, i) => `<text x="${u * 11}" y="${u * 16 + i * u * 11}" text-anchor="middle" font-family="Songti SC,STSong,Noto Serif CJK SC,serif" font-weight="700" font-size="${u * 9}" fill="#f3e3b5" stroke="rgba(70,14,14,.55)" stroke-width="${u * 0.7}" paint-order="stroke">${esc(c)}</text>`).join('')
  } else if (kind === 'birthday') {
    svg = `<text x="${W / 2}" y="${u * 14}" text-anchor="middle" font-family="Georgia,serif" font-style="italic" font-weight="700" font-size="${u * 9}" fill="#c4574f">Happy Birthday</text>`
  } else if (kind === 'frame') {
    const x = u * 10, y = u * 14, w = W - u * 20, h = H * 0.62
    svg = `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${u}" fill="none" stroke="#ffffff" stroke-width="${u * 3}"/><rect x="${x - u * 1.5}" y="${y - u * 1.5}" width="${w + u * 3}" height="${h + u * 3}" rx="${u * 1.5}" fill="none" stroke="rgba(0,0,0,.12)" stroke-width="${u * 0.4}"/>`
  } else if (kind === 'caption') {
    svg = `<text x="${u * 6}" y="${H - u * 5}" font-family="Helvetica Neue,Arial,sans-serif" font-weight="600" font-size="${u * 3}" fill="#fff" letter-spacing="${u}">PORTRAIT · NO.${v + 1}</text>`
  }
  const overlay = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}">${svg}</svg>`)
  return sharp(img).composite([{ input: overlay }]).jpeg({ quality: 92 }).toBuffer()
}

// ---------- 证件照 ----------
/** 按规格裁切：头顶到下巴占 headRatio，头顶距上边 topMargin，脸居中 */
export async function composeIdPhoto(cutout: Buffer, face: FaceBox, spec: IdSpec, bgHex: string, beauty: boolean) {
  const m = await sharp(cutout).metadata()
  const [W, H] = spec.px
  const headPx = face.chin - face.top
  const scale = Math.min(8, (H * spec.headRatio) / headPx)
  const sw = Math.round(m.width! * scale), sh = Math.round(m.height! * scale)
  const left = Math.round(W / 2 - face.cx * scale)
  const topY = Math.round(H * spec.topMargin - face.top * scale)

  let person = sharp(cutout).resize(sw, sh)
  if (beauty) person = person.modulate({ brightness: 1.04 }).median(1)
  const personBuf = await person.png().toBuffer()
  // 先放到足够大的透明画布，再按规格裁切，避免越界
  const pad = Math.max(W, H)
  const canvas = await sharp({ create: { width: sw + pad * 2, height: sh + pad * 2, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } })
    .composite([{ input: personBuf, left: pad, top: pad }])
    .png()
    .toBuffer()
  const cropped = await sharp(canvas)
    .extract({ left: pad - left, top: pad - topY, width: W, height: H })
    .png()
    .toBuffer()
  let out = await sharp({ create: { width: W, height: H, channels: 3, background: bgHex } })
    .composite([{ input: cropped }])
    .withMetadata({ density: 300 })
    .jpeg({ quality: 95 })
    .toBuffer()
  if (spec.maxKB) {
    for (let q = 90; out.length > spec.maxKB * 1024 && q >= 40; q -= 10) {
      out = await sharp(out).jpeg({ quality: q }).toBuffer()
    }
  }
  return out
}

/** 5 寸相纸（127 × 89 mm，300dpi）排版 */
export async function composeSheet(photo: Buffer, spec: IdSpec) {
  const SW = 1500, SH = 1051 // 127 × 89 mm @ 300dpi
  const [cols, rows] = spec.sheet
  const gap = 24
  const [pw, ph] = spec.px
  const totalW = cols * pw + (cols - 1) * gap
  const totalH = rows * ph + (rows - 1) * gap
  const x0 = Math.round((SW - totalW) / 2), y0 = Math.round((SH - totalH) / 2)
  const items = []
  for (let r = 0; r < rows; r++)
    for (let c = 0; c < cols; c++) items.push({ input: photo, left: x0 + c * (pw + gap), top: y0 + r * (ph + gap) })
  return sharp({ create: { width: SW, height: SH, channels: 3, background: '#ffffff' } })
    .composite(items)
    .withMetadata({ density: 300 })
    .jpeg({ quality: 95 })
    .toBuffer()
}

/** 套系的九宫格拼图：3 × 3，白色细缝 */
export async function composeGrid(images: Buffer[], cellW: number, cellH: number, gap = 12) {
  const W = cellW * 3 + gap * 4, H = cellH * 3 + gap * 4
  const cells = await Promise.all(images.slice(0, 9).map((b) => sharp(b).resize(cellW, cellH, { fit: 'cover' }).toBuffer()))
  return sharp({ create: { width: W, height: H, channels: 3, background: '#ffffff' } })
    .composite(cells.map((input, i) => ({ input, left: gap + (i % 3) * (cellW + gap), top: gap + Math.floor(i / 3) * (cellH + gap) })))
    .jpeg({ quality: 92 })
    .toBuffer()
}
