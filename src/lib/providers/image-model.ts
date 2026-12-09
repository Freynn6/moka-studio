// 模型网关：业务只认 ImageModelProvider，具体厂商由 IMAGE_PROVIDER 决定。
import sharp from 'sharp'
import { matting } from './matting'
import { gradientSvg } from '../imaging'

export interface GenerateRequest {
  prompt: string
  /** 人像参考图：要求模型保留此人身份 */
  reference: Buffer
  /** 额外参考图，按顺序作为 image 2、3…（比如姿势白模） */
  extraRefs?: Buffer[]
  count: number
  width: number
  height: number
  seed?: number
  /** 仅 mock 使用的渲染提示，真实厂商忽略 */
  hints?: { bg?: [string, string][]; mono?: boolean; warm?: boolean; variant?: number }
}

export interface EditRequest {
  image: Buffer
  prompt: string
}

export interface ImageModelProvider {
  name: string
  generate(req: GenerateRequest): Promise<Buffer[]>
  edit(req: EditRequest): Promise<Buffer>
  /** 纯文字出图（不带参考图），用来生成虚拟模特等 */
  textToImage(prompt: string, width: number, height: number): Promise<Buffer>
}

// ---------- mock：不花钱，用抠图 + 合成模拟出图，用来把流程走通 ----------
class MockProvider implements ImageModelProvider {
  name = 'mock'
  async generate(req: GenerateRequest) {
    await new Promise((r) => setTimeout(r, Number(process.env.MOCK_DELAY_MS || 1200)))
    // 测试用：MOCK_FAIL="1,3" 让第 2、4 张固定失败，用来看「部分没拍成」「整组失败」的界面
    if ((process.env.MOCK_FAIL ?? '').split(',').filter(Boolean).map(Number).includes(req.hints?.variant ?? 0)) throw new Error('mock：这一张按设定失败')
    const cut = await matting().removeBackground(req.reference)
    const meta = await sharp(cut).metadata()
    const out: Buffer[] = []
    for (let i = 0; i < req.count; i++) {
      const v = (req.hints?.variant ?? 0) + i
      const [a, b] = req.hints?.bg?.[v % (req.hints.bg.length || 1)] ?? ['#e5e5e5', '#999999']
      const comp = /\[6 Composition\]([^\n]*)/.exec(req.prompt)?.[1] ?? req.prompt
      const close = /close-up|macro|head-and-shoulders|chest-up/i.test(comp) || (!/full body|wide/i.test(comp) && v % 2 === 0)
      const targetH = Math.round(req.height * (close ? 1.25 : 0.92))
      const scaled = await sharp(cut).resize({ height: targetH }).png().toBuffer()
      const sw = Math.round((meta.width! / meta.height!) * targetH)
      const left = Math.round((req.width - sw) / 2)
      const topY = close ? Math.round(req.height * 0.1) : req.height - targetH
      // 超出画布的部分先裁掉，避免 sharp 合成报错
      const crop = await cropToCanvas(scaled, left, topY, req.width, req.height)
      let img = sharp(Buffer.from(gradientSvg(req.width, req.height, a, b))).composite(crop ? [crop] : [])
      let buf = await img.png().toBuffer()
      img = sharp(buf)
      if (req.hints?.mono) img = img.grayscale().linear(1.25, -28)
      if (req.hints?.warm) img = img.modulate({ saturation: 1.15 }).tint({ r: 255, g: 226, b: 190 })
      buf = await img.jpeg({ quality: 90 }).toBuffer()
      out.push(buf)
    }
    return out
  }
  async textToImage(_prompt: string, width: number, height: number) {
    await new Promise((r) => setTimeout(r, 500))
    // mock：浅色背景 + 一个简笔人像轮廓，够给后续步骤当参考图
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"><rect width="100%" height="100%" fill="#d9d6d0"/><ellipse cx="${width / 2}" cy="${height * 0.38}" rx="${width * 0.13}" ry="${height * 0.12}" fill="#d8b49b"/><path d="M${width * 0.25} ${height} Q${width / 2} ${height * 0.5} ${width * 0.75} ${height}Z" fill="#7a6658"/></svg>`
    return sharp(Buffer.from(svg)).jpeg().toBuffer()
  }
  async edit(req: EditRequest) {
    await new Promise((r) => setTimeout(r, 500))
    return sharp(req.image).modulate({ brightness: 1.03, saturation: 1.04 }).linear(1.04, -4).jpeg({ quality: 92 }).toBuffer()
  }
}

async function cropToCanvas(png: Buffer, left: number, top: number, W: number, H: number) {
  const m = await sharp(png).metadata()
  const x0 = Math.max(0, -left), y0 = Math.max(0, -top)
  const x1 = Math.min(m.width!, W - left), y1 = Math.min(m.height!, H - top)
  if (x1 <= x0 || y1 <= y0) return null
  const input = await sharp(png).extract({ left: x0, top: y0, width: x1 - x0, height: y1 - y0 }).png().toBuffer()
  return { input, left: Math.max(0, left), top: Math.max(0, top) }
}

// ---------- Sumone（OpenAI 兼容网关） ----------
// 文字生图：POST /v1/images/generations（JSON）
// 带参考图：POST /v1/images/edits（multipart，image[] 放参考图）；gpt-image 系列靠参考图保持人物身份
// 画幅只能取 1024x1024 / 1024x1536 / 1536x1024，按请求的宽高比就近选
// ZenMux 等同样提供 OpenAI 兼容 /v1/images/edits 的中转站也走这个类
class SumoneProvider implements ImageModelProvider {
  constructor(private base: string, private key: string, private model: string, private quality?: string, public name = 'sumone') {}

  private size(w: number, h: number) {
    const r = w / h
    return r > 1.15 ? '1536x1024' : r < 0.87 ? '1024x1536' : '1024x1024'
  }

  private async call(path: string, body: FormData | string): Promise<{ data: { b64_json?: string; url?: string }[] }> {
    const delays = [2000, 8000]
    for (let attempt = 0; ; attempt++) {
      try {
        const r = await fetch(this.base.replace(/\/$/, '') + path, {
          method: 'POST',
          headers: { authorization: `Bearer ${this.key}`, ...(typeof body === 'string' ? { 'content-type': 'application/json' } : {}) },
          body,
          signal: AbortSignal.timeout(Number(process.env.SUMONE_TIMEOUT_MS || 360_000)), // 高峰期单张可能要 3–5 分钟
        })
        if (!r.ok) {
          // 模型在网关上没有可用渠道（下架、欠费、分组变更）：重试没用，直接报“服务不可用”
          const peek = await r.clone().text().catch(() => '')
          if (/model_not_found|无可用渠道|no available channel/i.test(peek)) throw new ServiceDownError(`${this.model}：${peek.slice(0, 200)}`)
        }
        if (r.status >= 500 && attempt < delays.length) throw new RetryableError(`sumone ${r.status}`)
        if (!r.ok) {
          const t = (await r.text()).slice(0, 300)
          if (/moderation|safety|content_policy/i.test(t)) throw new ModerationError(t)
          throw new Error(`模型服务拒绝了请求（${r.status}）：${t}`)
        }
        return await r.json()
      } catch (e) {
        // 超时不重试：服务端可能还在出图并计费，重试等于花两份钱
        const retry = e instanceof RetryableError || (e as Error).name === 'TypeError'
        if (!retry || attempt >= delays.length) throw e
        await new Promise((res) => setTimeout(res, delays[attempt]))
      }
    }
  }
  private async toBuffers(res: { data: { b64_json?: string; url?: string }[] }) {
    return Promise.all(
      res.data.map(async (d) =>
        d.b64_json ? Buffer.from(d.b64_json, 'base64') : Buffer.from(await (await fetch(d.url!)).arrayBuffer()),
      ),
    )
  }
  private async editCall(images: Buffer[], prompt: string, n: number, size: string) {
    const fd = new FormData()
    fd.set('model', this.model)
    fd.set('prompt', prompt)
    fd.set('n', String(n))
    fd.set('size', size)
    if (this.quality) fd.set('quality', this.quality)
    for (const [i, b] of images.entries()) {
      const png = await sharp(b).resize(1536, 1536, { fit: 'inside', withoutEnlargement: true }).png().toBuffer()
      fd.append('image[]', new Blob([new Uint8Array(png)], { type: 'image/png' }), `ref${i}.png`)
    }
    return this.toBuffers(await this.call('/v1/images/edits', fd))
  }
  async generate(req: GenerateRequest) {
    const size = this.size(req.width, req.height)
    // 有的通道单次只允许 1 张：逐张请求更稳，失败也只损失一张
    const out: Buffer[] = []
    for (let i = 0; i < req.count; i++) out.push(...(await this.editCall([req.reference, ...(req.extraRefs ?? [])], req.prompt, 1, size)))
    return out
  }
  async textToImage(prompt: string, width: number, height: number) {
    const body = JSON.stringify({ model: this.model, prompt, n: 1, size: this.size(width, height), ...(this.quality ? { quality: this.quality } : {}) })
    return (await this.toBuffers(await this.call('/v1/images/generations', body)))[0]
  }
  async edit(req: EditRequest) {
    const m = await sharp(req.image).metadata()
    return (await this.editCall([req.image], req.prompt, 1, this.size(m.width!, m.height!)))[0]
  }
}
export class ModerationError extends Error {}
/** 出图服务整体不可用（不是某张图的问题），整组任务应立即停止 */
export class ServiceDownError extends Error {}
class RetryableError extends Error {}

let inst: ImageModelProvider | null = null
export function imageModel(): ImageModelProvider {
  if (inst) return inst
  const p = process.env.IMAGE_PROVIDER || 'mock'
  if (p === 'sumone') {
    if (!process.env.SUMONE_BASE_URL || !process.env.SUMONE_API_KEY) throw new Error('缺少 SUMONE_BASE_URL / SUMONE_API_KEY')
    inst = new SumoneProvider(process.env.SUMONE_BASE_URL, process.env.SUMONE_API_KEY, process.env.SUMONE_MODEL || 'gpt-image-2', process.env.SUMONE_QUALITY || undefined)
  } else if (p === 'zenmux') {
    if (!process.env.ZENMUX_API_KEY) throw new Error('缺少 ZENMUX_API_KEY')
    inst = new SumoneProvider(process.env.ZENMUX_BASE_URL || 'https://zenmux.ai/api', process.env.ZENMUX_API_KEY, process.env.ZENMUX_MODEL || 'openai/gpt-image-2', process.env.ZENMUX_QUALITY || undefined, 'zenmux')
  } else inst = new MockProvider()
  return inst
}

