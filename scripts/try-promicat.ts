// 试用 Promicat 开源配方/姿势（CC BY 4.0）：用指定人像跑几条它们的 prompt_with_your_photo，看在我们的管线里效果如何
// 用法：npx tsx --env-file=.env scripts/try-promicat.ts <人像图> <输出目录> <repo数据目录>
import fs from 'node:fs'
import path from 'node:path'
import { imageModel } from '../src/lib/providers/image-model'

const [photo, outDir, repo] = process.argv.slice(2)
const recipes = JSON.parse(fs.readFileSync(path.join(repo, 'data/portrait-recipes.json'), 'utf8'))
const poses = JSON.parse(fs.readFileSync(path.join(repo, 'data/photo-poses.json'), 'utf8'))
const RAW = 'https://raw.githubusercontent.com/leisure-cat/ai-photo-poses/main/'
const jobs = [
  { name: 'tokyo-rain-night-5', prompt: recipes.find((r: { id: string }) => r.id === 'tokyo-rain-night').shots[4].prompt_with_your_photo },
  { name: 'wheat-field-backlight-5', prompt: recipes.find((r: { id: string }) => r.id === 'wheat-field-backlight').shots[4].prompt_with_your_photo },
  { name: 'pose-sp001', prompt: poses[0].prompt_with_your_photo, mannequin: poses[0].pose },
]
async function main() {
  fs.mkdirSync(outDir, { recursive: true })
  const ref = fs.readFileSync(photo)
  const model = imageModel()
  await Promise.all(jobs.map(async (j) => {
    const t0 = Date.now()
    try {
      const extra = j.mannequin ? [Buffer.from(await (await fetch(RAW + j.mannequin)).arrayBuffer())] : []
      const [img] = await model.generate({ prompt: j.prompt, reference: ref, extraRefs: extra, count: 1, width: 1024, height: 1365 })
      fs.writeFileSync(path.join(outDir, j.name + '.jpg'), img)
      console.log('✓', j.name, Math.round((Date.now() - t0) / 1000) + 's')
    } catch (e) { console.log('✗', j.name, String((e as Error).message).slice(0, 200)) }
  }))
}
main()
