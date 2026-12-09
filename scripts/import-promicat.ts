// 导入 Promicat 开源人像配方（https://github.com/leisure-cat/ai-photo-poses，CC BY 4.0）。
// 署名要求：注明「来自 Promicat（https://promicat.app）」并说明是否修改过——见 src/lib/promicat.json 的 credit 字段，模板页会展示。
// 我们的修改：中文分镜名与参数表由其组件库的中文标签拼成；示例图转成 JPG 存在本站；生成时用其「with your photo」提示词。
//
// 用法：npx tsx scripts/import-promicat.ts <仓库数据目录（含 data/portrait-recipes.json 与 data/components.json）>
// 重复运行安全：已下载的示例图会跳过。
import fs from 'node:fs'
import path from 'node:path'
import sharp from 'sharp'

const repo = process.argv[2]
if (!repo) throw new Error('用法：npx tsx scripts/import-promicat.ts <仓库目录>')
const RAW = 'https://raw.githubusercontent.com/leisure-cat/ai-photo-poses/main/'
const recipes = JSON.parse(fs.readFileSync(path.join(repo, 'data/portrait-recipes.json'), 'utf8'))
const comps: Record<string, { id: string; zh: string }[]> = JSON.parse(fs.readFileSync(path.join(repo, 'data/components.json'), 'utf8'))
const zh = (group: string, id?: string | null) => (id ? comps[group]?.find((c) => c.id === id)?.zh ?? '' : '')

type Out = {
  key: string; id: string; name: string; en: string; summary: string; gender: 'f' | 'm'
  spec: { scene: string; light: string; outfit: string; tone: string }
  tags: string[]
  shots: { name: string; prompt: string }[]
}

async function main() {
  const out: Out[] = []
  for (const r of recipes) {
    const key = `pc-${r.id}`
    const subject: string = r.subject ?? ''
    const gender = /\b(man|male|boy|gentleman)\b/i.test(subject) && !/\bwoman\b/i.test(subject) ? 'm' : 'f'
    const s = r.set
    const shots = r.shots.map((x: Record<string, string>) => ({
      name: [zh('shot_size', x.shot_size), zh('pose', x.pose)].filter(Boolean).join(' · ') || `第 ${x.n} 张`,
      prompt: x.prompt_with_your_photo,
    }))
    out.push({
      key, id: r.id, name: r.name.zh.replace('·', ' · '), en: r.name.en, summary: r.summary_zh, gender,
      spec: { scene: zh('scene', s.scene), light: zh('light', s.light), outfit: zh('outfit', s.outfit), tone: zh('look', s.look) },
      tags: [zh('scene', s.scene), zh('light', s.light), zh('outfit', s.outfit), zh('look', s.look)].filter(Boolean).slice(0, 4),
      shots,
    })
    // 示例图：转 JPG 存本站，国内访问不依赖 GitHub
    const dir = path.join(process.cwd(), 'public', 'covers', key)
    fs.mkdirSync(dir, { recursive: true })
    for (const [i, x] of r.shots.entries()) {
      const file = path.join(dir, `${i + 1}.jpg`)
      if (fs.existsSync(file)) continue
      const res = await fetch(RAW + x.image)
      if (!res.ok) { console.log(`✗ ${key} ${i + 1}: ${res.status}`); continue }
      await sharp(Buffer.from(await res.arrayBuffer())).jpeg({ quality: 86, mozjpeg: true }).withExif({ IFD0: { ImageDescription: 'AI-generated sample by Promicat (promicat.app), CC BY 4.0', Software: 'MOKA' } }).toFile(file)
    }
    console.log(`✓ ${r.name.zh}（${gender === 'm' ? '男士' : '女士'}）`)
  }
  const credit = {
    by: 'Promicat',
    url: 'https://promicat.app',
    source: 'https://github.com/leisure-cat/ai-photo-poses',
    license: 'CC BY 4.0',
    licenseUrl: 'https://creativecommons.org/licenses/by/4.0/',
    changes: '中文分镜名与参数表由其组件库中文标签整理；示例图转为 JPG 本站托管；生成时沿用其提示词。',
  }
  fs.writeFileSync(path.join(process.cwd(), 'src/lib/promicat.json'), JSON.stringify({ credit, recipes: out }, null, 1))
  console.log(`完成：${out.length} 套配方`)
}
main()
