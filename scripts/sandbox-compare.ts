// 沙箱对比：用某个已完成任务的同一张照片、同一套提示词，换一个出图通道重跑，
// 结果只存到 sandbox/ 目录，不写任务、不写作品、不扣额度。
// 用法：IMAGE_PROVIDER=zenmux npx tsx --env-file=.env scripts/sandbox-compare.ts <jobId>
import fs from 'node:fs'
import path from 'node:path'
import sharp from 'sharp'
import { db } from '../src/lib/db'
import { storage } from '../src/lib/storage'
import { imageModel } from '../src/lib/providers/image-model'
import { buildPrompt, styleByKey } from '../src/lib/config'
import { composeGrid } from '../src/lib/imaging'

async function main() {
  const jobId = process.argv[2]
  const job = await db.job.findUniqueOrThrow({ where: { id: jobId } })
  const input = JSON.parse(job.input) as { assetId: string; style: string; options?: Record<string, string> }
  const style = styleByKey(input.style)
  if (!style || input.style.startsWith('ps-') || (input as { poses?: unknown }).poses) throw new Error('目前只支持未换姿势的配方任务')
  const src = await db.asset.findUniqueOrThrow({ where: { id: input.assetId } })
  const photo = await storage.get(src.storageKey)
  const model = imageModel()
  const out = path.join(process.cwd(), 'sandbox', `${input.style}-${model.name}-${new Date().toISOString().slice(0, 16).replace(/[:T]/g, '')}`)
  fs.mkdirSync(out, { recursive: true })

  // 和正式任务一样：3:4 竖图，同时跑 2 张
  const [aw, ah] = style.aspect
  const width = aw >= ah ? 1440 : Math.round((1440 * aw) / ah)
  const height = aw >= ah ? Math.round((1440 * ah) / aw) : 1440
  const n = style.shots.length
  const res: (Buffer | null)[] = Array(n).fill(null)
  const times: string[] = Array(n).fill('')
  let next = 0
  const t0 = Date.now()
  const worker = async () => {
    while (next < n) {
      const i = next++
      const t = Date.now()
      try {
        const prompt = buildPrompt(style as Parameters<typeof buildPrompt>[0], input.options, (style as Parameters<typeof buildPrompt>[0]).shots[i])
        const [img] = await model.generate({ prompt, reference: photo, count: 1, width, height, seed: i, hints: { variant: i } })
        res[i] = img
        await sharp(img).jpeg({ quality: 90 }).toFile(path.join(out, `${String(i + 1).padStart(2, '0')}.jpg`))
        times[i] = `${Math.round((Date.now() - t) / 1000)}s`
      } catch (e) { times[i] = `失败 ${(e as Error).message.slice(0, 160)}` }
      console.log(`${i + 1}/${n} ${style.shots[i].name}: ${times[i]}`)
    }
  }
  await Promise.all([worker(), worker()])
  console.log(`总耗时 ${Math.round((Date.now() - t0) / 1000)}s`)

  // 两边的九宫格拼图并排：左 = 原任务（Sumone），右 = 这次
  const before = JSON.parse(job.output ?? '{}') as { shots?: (string | null)[] }
  const old = await Promise.all((before.shots ?? []).map(async (id) => {
    if (!id) return null
    const a = await db.asset.findUnique({ where: { id } })
    return a ? storage.get(a.storageKey) : null
  }))
  if (res.every(Boolean) && old.length === n && old.every(Boolean)) {
    const cell = 360, ch = Math.round((cell * height) / width)
    const [L, R] = await Promise.all([composeGrid(old as Buffer[], cell, ch), composeGrid(res as Buffer[], cell, ch)])
    const m = await sharp(L).metadata()
    await sharp({ create: { width: m.width! * 2 + 40, height: m.height! + 70, channels: 3, background: '#faf6f1' } })
      .composite([
        { input: Buffer.from(`<svg width="${m.width! * 2 + 40}" height="60"><text x="${m.width! / 2}" y="42" font-size="28" text-anchor="middle" font-family="PingFang SC, sans-serif" fill="#3a2e28">Sumone · gpt-image-2</text><text x="${m.width! * 1.5 + 40}" y="42" font-size="28" text-anchor="middle" font-family="PingFang SC, sans-serif" fill="#3a2e28">ZenMux · ${process.env.ZENMUX_MODEL ?? ''}</text></svg>`), top: 0, left: 0 },
        { input: L, top: 70, left: 0 }, { input: R, top: 70, left: m.width! + 40 },
      ]).jpeg({ quality: 88 }).toFile(path.join(out, 'compare.jpg'))
  }
  fs.writeFileSync(path.join(out, 'times.txt'), times.map((t, i) => `${i + 1} ${style.shots[i].name}: ${t}`).join('\n'))
  console.log('OUT', out)
}
main().finally(() => db.$disconnect())
