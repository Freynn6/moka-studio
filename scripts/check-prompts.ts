// 用法：npx tsx scripts/check-prompts.ts（新增或导入模板后跑一遍）
// 扫描所有模板最终交给模型的提示词，确认没有写死性别、发型、妆容
import { RECIPES, buildPrompt } from '../src/lib/recipes'
import { STYLES, swapInfo, swappedShot } from '../src/lib/poses'
import { HAIR_FROM_PHOTO, MAKEUP_FROM_PHOTO, personFromPhoto } from '../src/lib/person'
const all: [string, string][] = []
for (const r of RECIPES) {
  const combos: Record<string, string>[] = [{}]
  for (const o of r.options ?? []) for (const c of o.choices) combos.push({ [o.key]: c.label })
  r.shots.forEach((s, i) => combos.forEach((pk, j) => all.push([`recipe:${r.key}#${i + 1}${j ? '/opt' + j : ''}`, buildPrompt(r, pk, s)])))
  const info = swapInfo(r.key)
  if (info) info.options.forEach((ops, i) => ops.filter((o) => !o.original).forEach((o) => all.push([`swap:${r.key}#${i + 1}:${o.id}`, swappedShot(r.key, i, o.id).prompt])))
}
for (const s of STYLES) s.poses.forEach((p, i) => all.push([`style:${s.key}#${i + 1}`, personFromPhoto(p.prompt)]))
const GENDER = /\b(male|female|men'?s|women'?s|man|woman|men|women|girl|boy|gentleman|lady|masculine|feminine|he|she|his|her|him|himself|herself|stubble|beard|moustache|mustache)\b/i
// 去掉标准的「按照片」两句后，再找具体发型/妆容描述
const HAIRSTYLE = /\b(ponytail|bun|chignon|braids?|bangs|fringe|curly|curls|wavy|waves|updo|bob|pixie|buzz|slicked|combed|crew cut|short hair|long hair|textured hair|finger waves|lipstick|red lips|lip colou?r|smoky eye|blush|mascara|eyeliner|bare-faced|no visible makeup|light makeup|natural makeup)\b/i
const bad: string[] = []
let noHair = 0, noMakeup = 0
for (const [src, p] of all) {
  const rest = p.split(HAIR_FROM_PHOTO).join('').split(MAKEUP_FROM_PHOTO).join('')
  const g = rest.match(GENDER), h = rest.match(HAIRSTYLE)
  if (g || h) bad.push(`${src} | ${(g ?? h)![0]} | ${rest.slice(Math.max(0, rest.search(new RegExp((g ?? h)![0], 'i')) - 60), rest.search(new RegExp((g ?? h)![0], 'i')) + 60).replace(/\n/g, ' ')}`)
  if (!src.startsWith('recipe:toon3d') && !p.includes(HAIR_FROM_PHOTO)) noHair++
  if (!src.startsWith('recipe:toon3d') && !p.includes(MAKEUP_FROM_PHOTO)) noMakeup++
}
console.log('prompts scanned', all.length, '| with fixed gender/hair/makeup', bad.length, '| missing hair line', noHair, '| missing makeup line', noMakeup)
const byTerm = new Map<string, number>(); for (const b of bad) { const t = b.split(' | ')[1].toLowerCase(); byTerm.set(t, (byTerm.get(t) ?? 0) + 1) }
console.log([...byTerm].join(' '))
for (const b of [...new Map(bad.map((b) => [b.split(' | ')[1] + b.split(' | ')[2].slice(40, 90), b])).values()].slice(0, 30)) console.log(b)
