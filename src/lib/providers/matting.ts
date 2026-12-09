// 抠图与人脸定位。生产用 http（rembg + MediaPipe 侧车）；本地开发用 mock：
// 从画面四边向内做“背景色泛洪”，适合纯色墙面前的人像，复杂背景效果有限。
import sharp from 'sharp'

export interface FaceBox {
  /** 头顶 y、下巴 y、脸中心 x，单位是原图像素 */
  top: number
  chin: number
  cx: number
}

export interface MattingProvider {
  name: string
  /** 返回与原图同尺寸、带透明通道的 PNG */
  removeBackground(image: Buffer): Promise<Buffer>
  /** 找不到人脸返回 null；多张脸抛错 */
  detectFace(image: Buffer, cutout?: Buffer): Promise<FaceBox | null>
}

const WORK = 512

async function maskFromBorderFlood(image: Buffer) {
  const { data, info } = await sharp(image)
    .resize(WORK, WORK, { fit: 'inside' })
    .removeAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true })
  const { width: w, height: h } = info
  const px = (i: number) => [data[i * 3], data[i * 3 + 1], data[i * 3 + 2]]

  // 边框像素的中位色 = 背景色
  const border: number[] = []
  for (let x = 0; x < w; x++) border.push(x, (h - 1) * w + x)
  for (let y = 0; y < h; y++) border.push(y * w, y * w + w - 1)
  const chan = (c: number) => {
    const v = border.map((i) => px(i)[c]).sort((a, b) => a - b)
    return v[v.length >> 1]
  }
  const bg = [chan(0), chan(1), chan(2)]
  const dist = (i: number) => {
    const p = px(i)
    return Math.hypot(p[0] - bg[0], p[1] - bg[1], p[2] - bg[2])
  }
  const borderDist = border.map(dist).sort((a, b) => a - b)
  const thr = Math.min(70, Math.max(28, borderDist[Math.floor(borderDist.length * 0.8)] * 1.8))

  const isBg = new Uint8Array(w * h)
  const stack: number[] = []
  for (const i of border) if (!isBg[i] && dist(i) < thr) { isBg[i] = 1; stack.push(i) }
  while (stack.length) {
    const i = stack.pop()!
    const x = i % w, y = (i / w) | 0
    const nb = [x > 0 ? i - 1 : -1, x < w - 1 ? i + 1 : -1, y > 0 ? i - w : -1, y < h - 1 ? i + w : -1]
    for (const j of nb) if (j >= 0 && !isBg[j] && dist(j) < thr) { isBg[j] = 1; stack.push(j) }
  }
  const mask = Buffer.alloc(w * h)
  for (let i = 0; i < w * h; i++) mask[i] = isBg[i] ? 0 : 255
  return { mask, w, h }
}

class MockMatting implements MattingProvider {
  name = 'mock'
  async removeBackground(image: Buffer) {
    const meta = await sharp(image).metadata()
    const W = meta.width!, H = meta.height!
    const { mask, w, h } = await maskFromBorderFlood(image)
    const alpha = await sharp(mask, { raw: { width: w, height: h, channels: 1 } })
      .median(3)
      .resize(W, H, { kernel: 'cubic' })
      .blur(1.2)
      .toColourspace('b-w')
      .raw()
      .toBuffer()
    // removeAlpha 必须单独一步：放在同一条管线里，sharp 会在最后把新加的透明通道也去掉
    const rgb = await sharp(image).removeAlpha().toBuffer()
    return sharp(rgb).joinChannel(alpha, { raw: { width: W, height: H, channels: 1 } }).png().toBuffer()
  }
  async detectFace(image: Buffer, cutout?: Buffer) {
    const png = cutout ?? (await this.removeBackground(image))
    const { data, info } = await sharp(png).extractChannel(3).raw().toBuffer({ resolveWithObject: true })
    const { width: w, height: h } = info
    const rowSpan = (y: number) => {
      let a = -1, b = -1
      for (let x = 0; x < w; x++) if (data[y * w + x] > 128) { if (a < 0) a = x; b = x }
      return a < 0 ? null : [a, b] as const
    }
    let top = -1
    for (let y = 0; y < h; y++) {
      const s = rowSpan(y)
      if (s && s[1] - s[0] > w * 0.04) { top = y; break }
    }
    if (top < 0) return null
    // 粗略估计：额头高度处的轮廓宽（含头发）≈ 头宽，头顶到下巴 ≈ 1.15 倍头宽。
    // 只用于本地开发；生产用侧车服务的 MediaPipe 人脸关键点。
    const probe = Math.min(h - 1, top + Math.round(h * 0.05))
    const s = rowSpan(probe)
    if (!s) return null
    const headW = s[1] - s[0]
    if (headW < w * 0.12) return null
    return { top, chin: Math.min(h, top + headW * 1.15), cx: (s[0] + s[1]) / 2 }
  }
}

class HttpMatting implements MattingProvider {
  name = 'http'
  constructor(private base: string) {}
  private async post(path: string, image: Buffer) {
    const r = await fetch(this.base + path, {
      method: 'POST',
      headers: { 'content-type': 'application/octet-stream' },
      body: new Uint8Array(image),
      signal: AbortSignal.timeout(120_000), // birefnet 在 CPU 上一张约 10 秒，排队时要留余量
    })
    if (!r.ok) throw new Error(`抠图服务返回 ${r.status}`)
    return r
  }
  async removeBackground(image: Buffer) {
    return Buffer.from(await (await this.post('/remove-bg', image)).arrayBuffer())
  }
  async detectFace(image: Buffer) {
    const j = (await (await this.post('/face', image)).json()) as { faces: FaceBox[] }
    if (j.faces.length > 1) throw new Error('照片里有多张脸，请换一张只有你自己的照片')
    return j.faces[0] ?? null
  }
}

let inst: MattingProvider | null = null
export function matting(): MattingProvider {
  if (!inst) inst = process.env.MATTING_PROVIDER === 'http' ? new HttpMatting(process.env.MATTING_URL!) : new MockMatting()
  return inst
}
