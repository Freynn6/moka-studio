// 生成模板示例图（发现页卡片封面 + 详情里每个分镜的示例）。
// 用一位 AI 生成的虚拟模特当参考人像，所有模板同一个人：不涉及真人肖像授权，也让用户一眼看出"换的是场景，人不变"。
//
// 用法：
//   npx tsx --env-file=.env scripts/make-covers.ts                 # 所有缺示例图的模板
//   npx tsx --env-file=.env scripts/make-covers.ts career film       # 只做指定模板
//   npx tsx --env-file=.env scripts/make-covers.ts --redo flower9    # 已有也重做
//   IMAGE_PROVIDER=mock npx tsx --env-file=.env scripts/make-covers.ts   # 不花钱的演练
// 中断后再跑会接着做：已存在的图会跳过。
import fs from 'node:fs'
import path from 'node:path'
import sharp from 'sharp'
import { RECIPES, buildPrompt, type Recipe } from '../src/lib/recipes'
import { imageModel } from '../src/lib/providers/image-model'
import { applyOverlay, markAigc } from '../src/lib/imaging'

const args = process.argv.slice(2)
const redo = args.includes('--redo')
const keys = args.filter((a) => !a.startsWith('--'))
const mock = (process.env.IMAGE_PROVIDER || 'mock') === 'mock'
const ROOT = path.join(process.cwd(), 'public', mock ? 'covers-mock' : 'covers')
const MODEL_DIR = path.join(ROOT, '_model')
const NAME = { en: 'Lin Xia', cn: '林夏' } // 示例图上的名字，同样是虚构的
const CONCURRENCY = Number(process.env.SHOT_CONCURRENCY || 2)

const PERSON =
  'A studio reference portrait photograph of a fictional young East Asian woman in her early twenties (not a real person, not a celebrity): natural friendly face, soft features, long soft dark-brown hair with light see-through bangs, light natural makeup, plain white crew-neck t-shirt. Facing the camera, chest-up, relaxed neutral expression with a slight smile. Soft even studio light, plain light grey seamless background. Realistic skin texture with visible pores, no retouching, no text, no watermark.'
const FAMILY =
  'A studio photograph of a fictional East Asian family of four (not real people): father and mother in their thirties, a girl about eight and a boy about five, standing close together facing the camera, everyone clearly showing their face, casual light-colored clothes, warm natural smiles. Soft even studio light, plain light background, realistic, no text, no watermark.'

const model = imageModel()

async function reference(file: string, prompt: string, w: number, h: number) {
  const p = path.join(MODEL_DIR, file)
  if (fs.existsSync(p)) return fs.readFileSync(p)
  fs.mkdirSync(MODEL_DIR, { recursive: true })
  console.log(`· 生成虚拟参考人像 ${file}`)
  const buf = await sharp(await model.textToImage(prompt, w, h)).jpeg({ quality: 90 }).toBuffer()
  fs.writeFileSync(p, buf)
  return buf
}

function outSize(r: Recipe) {
  const [aw, ah] = r.aspect, long = 960
  return aw >= ah ? [long, Math.round((long * ah) / aw)] : [Math.round((long * aw) / ah), long]
}

async function cover(r: Recipe, ref: Buffer) {
  const dir = path.join(ROOT, r.key)
  fs.mkdirSync(dir, { recursive: true })
  const [w, h] = outSize(r)
  const todo = r.shots.map((_, i) => i).filter((i) => redo || !fs.existsSync(path.join(dir, `${i + 1}.jpg`)))
  if (!todo.length) { console.log(`✓ ${r.name} 已齐`); return { ok: 0, fail: 0 } }
  console.log(`▶ ${r.name}：${todo.length} 张`)
  let ok = 0, fail = 0, next = 0
  const worker = async () => {
    while (next < todo.length) {
      const i = todo[next++]
      const t0 = Date.now()
      try {
        const [out] = await model.generate({ prompt: buildPrompt(r, {}, r.shots[i]), reference: ref, count: 1, width: w * 1.5, height: h * 1.5, seed: i, hints: { bg: r.mockBg, mono: r.mono, warm: r.warm, variant: i } })
        // 先裁成模板画幅再叠字，避免名字、日期戳被裁掉
        const framed = await sharp(out).resize(w, h, { fit: 'cover', position: 'top' }).png().toBuffer()
        const withText = await applyOverlay(framed, r.overlay, i, NAME)
        const img = await sharp(await markAigc(withText, `cover-${r.key}-${i}`)).jpeg({ quality: 82, mozjpeg: true }).withExif({ IFD0: { ImageDescription: 'AI-generated sample (AIGC)', Software: 'MOKA' } }).toBuffer()
        fs.writeFileSync(path.join(dir, `${i + 1}.jpg`), img)
        ok++
        console.log(`  ✓ ${r.shots[i].name}（${Math.round((Date.now() - t0) / 1000)}s）`)
      } catch (e) {
        fail++
        console.log(`  ✗ ${r.shots[i].name}：${String((e as Error).message).slice(0, 160)}`)
      }
    }
  }
  await Promise.all(Array.from({ length: Math.min(CONCURRENCY, todo.length) }, worker))
  return { ok, fail }
}

async function main() {
  const list = keys.length ? RECIPES.filter((r) => keys.includes(r.key)) : RECIPES
  if (keys.length && list.length !== keys.length) throw new Error(`没有这些模板：${keys.filter((k) => !RECIPES.some((r) => r.key === k)).join(', ')}`)
  console.log(`${mock ? '【mock 演练，输出到 public/covers-mock】' : '【Sumone 真实出图】'} ${list.length} 个模板`)
  const woman = await reference('woman.jpg', PERSON, 1024, 1536)
  const family = list.some((r) => r.multiPerson) ? await reference('family.jpg', FAMILY, 1536, 1024) : null
  let ok = 0, fail = 0
  const t0 = Date.now()
  for (const r of list) {
    const s = await cover(r, r.multiPerson ? family! : woman)
    ok += s.ok; fail += s.fail
  }
  console.log(`完成：成功 ${ok} 张，失败 ${fail} 张，用时 ${Math.round((Date.now() - t0) / 60000)} 分钟。失败的再跑一次会补上。`)
}
main()
