// 沙箱：风格写真（自选姿势）用某张照片跑一组，结果只存到 sandbox/，不写任务、不写作品、不扣额度。
// 用法：IMAGE_PROVIDER=zenmux [ZENMUX_MODEL=…] npx tsx --env-file=.env scripts/sandbox-style.ts <风格 key> <照片 assetId> <姿势序号，逗号分隔>
import fs from 'node:fs'
import path from 'node:path'
import sharp from 'sharp'
import { db } from '../src/lib/db'
import { storage } from '../src/lib/storage'
import { imageModel } from '../src/lib/providers/image-model'
import { stylePlan, styleByKey } from '../src/lib/poses'

async function main() {
  const [key, assetId, picksArg] = process.argv.slice(2)
  const st = styleByKey(key)
  if (!st || !assetId || !picksArg) throw new Error('用法：sandbox-style.ts <风格 key> <assetId> <0,1,2>')
  const picks = picksArg.split(',').map(Number)
  const plan = stylePlan(key, picks)
  const photo = await storage.get((await db.asset.findUniqueOrThrow({ where: { id: assetId } })).storageKey)
  const model = imageModel()
  const tag = (process.env.ZENMUX_MODEL ?? model.name).split('/').pop()
  const out = path.join(process.cwd(), 'sandbox', `${key}-${tag}-${new Date().toISOString().slice(0, 16).replace(/[:T]/g, '')}`)
  fs.mkdirSync(out, { recursive: true })
  const res: (Buffer | null)[] = Array(plan.length).fill(null)
  const log: string[] = []
  let next = 0
  const t0 = Date.now()
  const worker = async () => {
    while (next < plan.length) {
      const i = next++
      const t = Date.now()
      let msg = ''
      try {
        // 和正式任务一样：照片是 image 1，姿势白模是 image 2
        const [img] = await model.generate({ prompt: plan[i].prompt, reference: photo, extraRefs: [plan[i].mq], count: 1, width: 1080, height: 1440, seed: i, hints: { variant: i } })
        res[i] = img
        await sharp(img).jpeg({ quality: 92 }).toFile(path.join(out, `${String(i + 1).padStart(2, '0')}-${plan[i].name}.jpg`))
        msg = `${Math.round((Date.now() - t) / 1000)}s`
      } catch (e) { msg = `失败 ${(e as Error).message.slice(0, 160)}` }
      log.push(`${i + 1} ${plan[i].name}: ${msg}`)
      console.log(`${i + 1}/${plan.length} ${plan[i].name}: ${msg}`)
    }
  }
  await Promise.all([worker(), worker()])
  console.log(`总耗时 ${Math.round((Date.now() - t0) / 1000)}s`)
  fs.writeFileSync(path.join(out, 'times.txt'), log.join('\n'))
  console.log('OUT', out)
}
main().finally(() => db.$disconnect())
