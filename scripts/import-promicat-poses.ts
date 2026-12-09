// 导入 Promicat 开源姿势库（https://github.com/leisure-cat/ai-photo-poses，CC BY 4.0）：
// 1. 20 种风格写真 × 10 个姿势：示例写真 + 木偶白模，生成时白模作为第二张参考图锁定姿势
// 2. 配方组件库（姿势、动作、景别…）：用于给 24 套配方的每一张「换姿势」后重新拼提示词
// 3. 给姿势标「是什么动作、要什么支撑、占几只手」，给场景标「有什么可以坐靠、能不能躺」，用来判断哪些姿势能放进哪个场景
//
// 用法：npx tsx scripts/import-promicat-poses.ts <仓库目录（含 data/）>
// 重复运行安全：已下载的图会跳过。
import fs from 'node:fs'
import path from 'node:path'
import sharp from 'sharp'

const repo = process.argv[2]
if (!repo) throw new Error('用法：npx tsx scripts/import-promicat-poses.ts <仓库目录>')
const RAW = 'https://raw.githubusercontent.com/leisure-cat/ai-photo-poses/main/'
const read = (f: string) => JSON.parse(fs.readFileSync(path.join(repo, 'data', f), 'utf8'))
const photoPoses: any[] = read('photo-poses.json')
const comps: Record<string, any[]> = read('components.json')
const recipes: any[] = read('portrait-recipes.json')
const PUB = path.join(process.cwd(), 'public')

// 20 种风格的中文简介（我们写的）
const STYLE_ZH: Record<string, string> = {
  street: '欧洲街头的午后斜阳，85mm 浅景深和杂志调色',
  cafe: '咖啡馆窗边的柔光，木桌、杯子和慢下来的午后',
  beach: '海边度假的明亮阳光，海风、沙滩和清爽的蓝',
  flower: '森系花田的朦胧逆光，前景虚化的花和粉彩色调',
  jfilm: '日系清新的通透胶片，空气感和淡淡的青绿',
  hkretro: '港风复古的霓虹与暖绿，90 年代电影质感',
  home: '居家慵懒的晨光，床、沙发和松弛的家居服',
  campus: '校园青春的阳光和操场，白衬衫和书包',
  mood: '情绪棚拍的单灯和阴影，安静克制的人像',
  chinese: '新中式的素雅和留白，丝质上衣和东方意境',
  gothic: '暗黑哥特的烛光与丝绒，深色浪漫',
  darkacad: '学院风的木质书房和旧书，秋冬的深棕与墨绿',
  oldmoney: '老钱风的网球场和庄园，低调的米白与藏青',
  western: '西部牛仔的旷野和夕阳，牛仔帽与皮靴',
  boho: '波西米亚的流苏和花草，自由的大地色',
  y2k: 'Y2K 千禧辣妹的亮色和闪光，复古数码感',
  punk: '街头朋克的涂鸦墙和皮夹克，硬朗不羁',
  cyber: '赛博霓虹的蓝紫夜色，雨水反光和未来感',
  hollywood: '好莱坞复古的柔焦和大波浪，经典红唇与礼服',
  nordic: '北欧极简的白墙和自然光，干净克制',
}

// ---------- 动作与场景的可用性标注 ----------
function poseKind(t: string): 'lie' | 'kneel' | 'sit' | 'crouch' | 'walk' | 'stand' {
  if (/^(standing|upper body|a standing)/i.test(t.trim())) return 'stand'
  if (/\b(lying|reclin|lie down|lies)\b/i.test(t)) return 'lie'
  if (/\bkneel/i.test(t)) return 'kneel'
  if (/\b(sitting|seated|sits|sit |cross-legged|perched)\b/i.test(t)) return 'sit'
  if (/\b(crouch|squat)/i.test(t)) return 'crouch'
  if (/\b(walk|mid-step|stride|strolling|stepping)\b/i.test(t)) return 'walk'
  return 'stand'
}
const PROPS: [string, RegExp][] = [
  ['椅子', /\b(chairs?|stools?|armchairs?)\b/i], ['床', /\bbeds?\b/i], ['台阶', /\b(steps|stairs|staircases?)\b/i], ['窗台', /\b(windowsills?|window ledges?|window seats?|sills?)\b/i],
  ['车', /\b(cars?|convertibles?)\b/i], ['栏杆', /\b(railings?|banisters?)\b/i], ['桌子', /\b(tables?|desks?|counters?)\b/i], ['墙', /\b(walls?|façades?|facades?|brick|storefronts?)\b/i],
]
// 「膝盖或桌子」这类二选一的说法不算硬性需要
const needsOf = (t: string) => { const x = t.replace(/\b[\w-]+ or (a |an |the )?[\w-]+/gi, ''); return PROPS.filter(([, r]) => r.test(x)).map(([n]) => n) }
// 姿势占几只手：复数、「双掌」「抱臂」等都算
const handsOf = (t: string) =>
  /\b(both (hands|palms|arms|forearms|elbows)|two hands|cupped hands|hands (together|clasped|cupped)|arms (\w+ )?(crossed|folded|wrapped|spread|raised|high|up|around|out)|hands|palms|forearms|crossed arms|folded arms|self-embrac\w*|hugging (her|him|them)self|embracing (her|him|them)self)\b/i.test(t) ? 2
  : /\b(hands?|arms?|fingers?|fingertips?|palms?|forearms?|elbows?|wrists?)\b/i.test(t) ? 1 : 0
// 坐/跪在地上（即使需要墙或台阶，也得是能坐地的场景）
const onFloor = (t: string) => /\b(floor|ground|grass|sand)\b/i.test(t)
// 动作占几只手
const actionHands = (t: string) => (/\b(both hands|both arms|cupping both|the other arm)\b/i.test(t) ? 2 : 1)
// 拿在手里的道具（其余是场景里的，换姿势不会丢）
const HELD = new Set(['sheer-scarf', 'old-book', 'white-mug', 'black-umbrella', 'wildflower-bunch', 'film-camera', 'tennis-racket', 'newspaper', 'watering-can', 'straw-hat'])
// 场景：能不能坐地/躺下，有哪些可以靠坐的东西
function sceneInfo(t: string) {
  // 能躺：草地、沙滩、雪地、床毯、影棚这类；能席地坐：能躺的地方 + 木栈道、地板、台阶
  const soft = /\b(grass|meadow|field|sand|beach|dunes?|rugs?|carpets?|beds?|blankets?|moss|snow|lawn|hay|wheat|studio)\b/i.test(t)
  // 室内场景窗外下雨不算湿地面
  const head = t.split(/[,:;]/)[0]
  const indoor = /\bcaf[eé]|\b(diner|library|bookshop|compartment|office|manor|hall|cabin|apartment|room|studio|museum|greenhouse|interior|indoors)\b/i.test(head)
  const wet = !indoor && /\b(rain|rainy|puddles?|asphalt|platform|road|traffic|wet (street|pavement|cobbles?|ground))\b/i.test(t)
  const floor = /\b(floors?|dock|deck|steps|boards)\b/i.test(t)
  const has = PROPS.filter(([, r]) => r.test(t)).map(([n]) => n)
  if (/\b(alley|lane|side street|narrow street)\b/i.test(t)) has.push('墙')
  if (indoor && !/\b(studio|greenhouse)\b/i.test(t)) has.push('椅子', '桌子', '墙')
  if (/\b(booths?|benche?s?|sofas?|seats?)\b/i.test(t)) has.push('椅子')
  return { lie: soft && !wet, ground: (soft || floor) && !wet, has: [...new Set(has)] }
}

async function save(url: string, file: string, w: number, h: number, q = 82) {
  if (fs.existsSync(file)) return true
  const res = await fetch(RAW + url)
  if (!res.ok) { console.log('✗', url, res.status); return false }
  fs.mkdirSync(path.dirname(file), { recursive: true })
  await sharp(Buffer.from(await res.arrayBuffer())).resize(w, h, { fit: 'cover', position: 'top' })
    .jpeg({ quality: q, mozjpeg: true }).withExif({ IFD0: { ImageDescription: 'AI-generated sample by Promicat (promicat.app), CC BY 4.0', Software: 'MOKA' } }).toFile(file)
  return true
}
async function pool<T>(items: T[], n: number, fn: (x: T) => Promise<unknown>) {
  let i = 0
  await Promise.all(Array.from({ length: n }, async () => { while (i < items.length) await fn(items[i++]) }))
}

async function main() {
  // 1) 风格写真
  const byStyle = new Map<string, any[]>()
  for (const p of photoPoses) byStyle.set(p.style, [...(byStyle.get(p.style) ?? []), p])
  const styles = [...byStyle.entries()].map(([id, ps]) => ({
    key: `ps-${id}`, id, name: ps[0].style_name.zh, en: ps[0].style_name.en, blurb: STYLE_ZH[id] ?? ps[0].style_name.zh,
    poses: ps.map((p, i) => ({ id: p.id, name: p.name.zh, group: p.group_name.zh, framing: p.framing, prompt: p.prompt_with_your_photo, photo: `/covers/ps-${id}/${i + 1}.jpg`, mq: `/covers/ps-${id}/mq-${i + 1}.jpg`, kind: poseKind(p.pose_text) })),
  }))
  const dl: [string, string, number, number][] = []
  for (const s of styles) byStyle.get(s.id)!.forEach((p, i) => {
    dl.push([p.photo, path.join(PUB, 'covers', s.key, `${i + 1}.jpg`), 720, 960])
    dl.push([p.pose, path.join(PUB, 'covers', s.key, `mq-${i + 1}.jpg`), 360, 480])
  })

  // 2) 姿势组件 + 标注
  const poses = comps.pose.map((p) => ({
    id: p.id, zh: p.zh, text: p.text, mq: p.pose_ref ? `/poses/${p.id}.jpg` : null,
    kind: poseKind(p.text), floor: onFloor(p.text), upper: /^upper body/i.test(p.text.trim()), needs: needsOf(p.text).filter((n) => n !== '墙' || /\b(lean\w*|against)\b/i.test(p.text)), hands: handsOf(p.text),
  }))
  for (const p of comps.pose) if (p.pose_ref) dl.push([p.image, path.join(PUB, 'poses', `${p.id}.jpg`), 360, 480])

  // 3) 配方：每张的组件 id（换姿势时按组件重新拼提示词）
  const pick = (slot: string, ids: string[]) => Object.fromEntries(comps[slot].filter((c) => ids.includes(c.id)).map((c) => [c.id, { zh: c.zh, text: c.text }]))
  const used = (slot: string) => [...new Set(recipes.flatMap((r) => [r.set[slot], ...(Array.isArray(r.set[slot]) ? r.set[slot] : []), ...r.shots.map((s: any) => s[slot])]).flat().filter(Boolean))] as string[]
  const lib: Record<string, Record<string, { zh: string; text: string }>> = {}
  for (const slot of ['look', 'skin', 'light', 'light_mod', 'scene', 'outfit', 'hair', 'makeup', 'action', 'motion', 'expression', 'shot_size', 'angle', 'placement', 'foreground', 'camera', 'props', 'negative']) lib[slot] = pick(slot, slot === 'shot_size' ? comps.shot_size.map((c) => c.id) : used(slot))
  for (const [id, a] of Object.entries(lib.action)) (a as any).hands = actionHands(a.text)
  for (const [id, a] of Object.entries(lib.props)) (a as any).held = HELD.has(id)
  const rec = recipes.map((r) => ({
    key: `pc-${r.id}`, set: r.set, scene: sceneInfo(lib.scene[r.set.scene]?.text ?? ''),
    shots: r.shots.map((s: any) => ({ pose: s.pose, action: s.action ?? null, expression: s.expression, shot_size: s.shot_size, angle: s.angle, placement: s.placement ?? null, foreground: s.foreground ?? null, camera: s.camera })),
  }))

  fs.writeFileSync(path.join(process.cwd(), 'src/lib/promicat-poses.json'), JSON.stringify({ styles, poses, lib, recipes: rec }))
  console.log(`风格 ${styles.length} 种 / 姿势 ${styles.reduce((a, s) => a + s.poses.length, 0)} 个；组件姿势 ${poses.length} 个（带白模 ${poses.filter((p) => p.mq).length}）；下载 ${dl.length} 张图…`)
  let n = 0
  await pool(dl, 8, async ([u, f, w, h]) => { await save(u, f, w, h); if (++n % 50 === 0) console.log(`  ${n}/${dl.length}`) })
  console.log('完成')
}
main()
