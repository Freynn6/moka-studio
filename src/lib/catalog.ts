// 给前端用的模板目录：只有名字、分镜名、选项和展示素材，不含提示词（提示词是核心资产，只留在服务端）。
import fs from 'node:fs'
import path from 'node:path'
import { RECIPES } from './recipes'
import { STYLES, hasSwap } from './poses'
import promicat from './promicat.json'

export type Category = '写真' | '九宫格' | '风格写真' | '职业照' | '节日' | '合照'

type Spec = { scene: string; light: string; outfit: string; tone: string }
type Look = { cat: Category[]; blurb: string; en: string; tint: string; ink: string; desc: string; tags: string[]; spec: Spec; keep: string; tweak?: string; samples?: string[]; credit?: typeof promicat.credit }

/** 展示层：分类、一句话、描述、参数表、没有示例图时的色块。文字按各自配方写，改配方时一起改 */
const LOOK: Record<string, Look> = {
  flower9: { cat: ['九宫格', '写真'], blurb: '午后花丛里逆光拍的一组胶片写真', en: 'golden hour', tint: '#F7E6E0', ink: '#9A5A4A',
    desc: '镜头前有虚化的花，像隔着花丛偷拍；发丝和纱裙边缘透着金光，暖桃色的胶片质感。',
    tags: ['花丛', '逆光', '浅色纱裙', '暖桃胶片'], spec: { scene: '花丛、草坡，远处是虚化的树影', light: '午后低角度逆光，金色轮廓光', outfit: '浅色纱裙（会替你换上）', tone: '暖桃高光、青绿暗部，胶片颗粒' },
    keep: '五官、脸型、发色和发长（头发会自然被风吹动）', tweak: '花的颜色、午后或日落前' },
  mag: { cat: ['写真'], blurb: '棚拍时装封面，你的名字印在刊头', en: 'cover story', tint: '#E6E9EF', ink: '#5B6478',
    desc: '干净的纯色背景和柔和棚拍光，上方留出刊名，下方印你的名字，像一本真杂志的封面。',
    tags: ['影棚', '柔光', '纯色背景', '印名字'], spec: { scene: '影棚纯色背景', light: '大柔光箱侧前方主光', outfit: '一件纯色设计感单品', tone: '干净、杂志印刷质感' },
    keep: '五官、脸型、发型和妆容', tweak: '背景色（暖灰、雾蓝、奶油、砖红）' },
  career: { cat: ['职业照'], blurb: '自拍变棚拍头像，简历、领英、团队页用', en: 'career', tint: '#E4EADF', ink: '#5F6E58',
    desc: '标准的企业形象照：头肩构图、均匀柔光、背景干净，看起来可信又亲切。',
    tags: ['影棚', '西装或衬衫', '浅色背景'], spec: { scene: '影棚无缝背景', light: '均匀柔和的正面光', outfit: '西装、白衬衫或浅色针织（可选）', tone: '自然、干净' },
    keep: '五官、脸型、发型和妆容', tweak: '服装、背景色' },
  cine: { cat: ['写真'], blurb: '旧楼梯间里穿长裙，像电影里的一帧', en: 'film still', tint: '#F6EDD5', ink: '#8A7340',
    desc: '老式旋转楼梯、高窗斜射进来的暖光，35mm 胶片的克制调色。',
    tags: ['老楼梯间', '暖色侧光', '长裙', '电影感'], spec: { scene: '欧式老公寓的旋转楼梯', light: '高窗照入的暖色硬侧光', outfit: '及地长裙（酒红、墨绿或黑色）', tone: '琥珀高光、橄榄暗部' },
    keep: '五官、脸型、发型和妆容', tweak: '裙子颜色' },
  breakout: { cat: ['写真'], blurb: '人从相框里探出身来的立体创意图', en: 'step out', tint: '#E6E9EF', ink: '#5B6478',
    desc: '画面中间立着一个画框，你半个身子从框里探出来，框外有真实的投影。',
    tags: ['3D 出框', '拍立得/老电视/杂志页', '趣味'], spec: { scene: '干净的浅色背景 + 一个画框', light: '柔和顶光，真实接触阴影', outfit: '浅色日常装', tone: '明亮干净' },
    keep: '五官、脸型、发型和妆容', tweak: '画框样式' },
  toon3d: { cat: ['合照', '节日'], blurb: '全家福或情侣照，变成 3D 动画电影风', en: 'family', tint: '#F6EDD5', ink: '#8A7340',
    desc: '照片里有几个人就画几个人，保留每个人的发型、年龄和站位，像动画电影里的一家。',
    tags: ['多人合照', '3D 动画', '节日氛围'], spec: { scene: '客厅、春节家门口或户外野餐', light: '温暖的室内灯光', outfit: '保留照片里的衣服', tone: '温暖、动画电影质感' },
    keep: '每个人的脸型、发型、年龄和相对位置', tweak: '场景' },
  film: { cat: ['写真'], blurb: '傍晚街头的胶片抓拍，右下角日期戳', en: 'on film', tint: '#F6EDD5', ink: '#8A7340',
    desc: '暖黄色的消费级胶片质感，斜阳拉长影子，像多年后翻出来的一卷底片。',
    tags: ['城市街头', '傍晚斜阳', '胶片颗粒', '日期戳'], spec: { scene: '安静的老街、店面和单车', light: '傍晚低角度斜阳', outfit: '轻松的日常街头穿搭', tone: '暖黄偏色、颗粒' },
    keep: '五官、脸型、发型和妆容' },
  xzs: { cat: ['写真', '节日'], blurb: '红墙圆月的新中式写真，竖排名字和印章', en: 'moonlit red', tint: '#F7E6E0', ink: '#9A5A4A',
    desc: '朱红宫墙、一轮大月亮、素雅的中式上衣，构图对称安静，留白放竖排名字。',
    tags: ['红墙', '圆月', '中式上衣', '印名字'], spec: { scene: '朱红宫墙前的一轮圆月', light: '冷月光 + 暖色低侧光', outfit: '象牙或青瓷色丝质中式上衣', tone: '典雅、低饱和' },
    keep: '五官、脸型、发型和妆容' },
  bday: { cat: ['节日'], blurb: '奶油色背景和气球的生日写真', en: 'happy day', tint: '#F7E6E0', ink: '#9A5A4A',
    desc: '明亮柔和的棚拍，粉彩气球和小蛋糕，上方写 Happy Birthday。',
    tags: ['生日', '气球', '奶油色', '明亮'], spec: { scene: '奶油色背景、粉彩气球、小蛋糕', light: '大面积柔和正面光', outfit: '粉彩色系', tone: '明亮、甜美' },
    keep: '五官、脸型、发型和妆容' },
  bw: { cat: ['写真'], blurb: '高反差黑白肖像，画廊作品感', en: 'noir', tint: '#E6E9EF', ink: '#5B6478',
    desc: '深色背景、伦勃朗光，深黑和亮白之间的强对比，像挂在画廊墙上的银盐照片。',
    tags: ['黑白', '伦勃朗光', '深色背景'], spec: { scene: '深炭灰背景', light: '单灯伦勃朗光，无补光', outfit: '纯色深色上衣', tone: '黑白高反差' },
    keep: '五官、脸型、发型和妆容' },
  fashion9: { cat: ['九宫格'], blurb: '同一身造型在户外日光下的 9 个姿势', en: 'street', tint: '#E6E9EF', ink: '#5B6478',
    desc: '晴天的城市广场，同一套衣服拍站、走、坐、回头等 9 个动作，适合发一组九宫格。',
    tags: ['户外日光', '同一身造型', '9 个姿势'], spec: { scene: '浅色水泥广场和蓝天', light: '晴天侧光，清晰阴影', outfit: '卫衣短裤、衬衫牛仔或针织长裙（可选）', tone: '清爽、自然饱和' },
    keep: '五官、脸型、发型和妆容', tweak: '造型' },
  morning9: { cat: ['九宫格', '写真'], blurb: '白色卧室里的晨光，像一部生活纪录片', en: 'slow morning', tint: '#E4EADF', ink: '#5F6E58',
    desc: '拉窗帘、喝咖啡、煎蛋、看书，硬朗的斜射晨光和窗格影子，全程抓拍感。',
    tags: ['卧室居家', '晨光窗影', '家居服', '胶片颗粒'], spec: { scene: '白色和米色的极简公寓', light: '低角度晨光，窗格投影', outfit: '白色或燕麦色棉质家居服', tone: '温柔、轻颗粒' },
    keep: '五官、脸型、发型和妆容', tweak: '窗光从左还是从右' },
  summer9: { cat: ['九宫格'], blurb: '山坡高草和白衬衫，日系青春电影截图', en: 'summer', tint: '#E4EADF', ink: '#5F6E58',
    desc: '蓝天白云、绿色山坡和高草，宽画幅电影构图，清透的日系夏天。',
    tags: ['山坡草地', '夏日晴空', '白衬衫', '16:9 宽画幅'], spec: { scene: '绿色山坡、高草、乡间小路', light: '明亮夏日阳光，轻微过曝', outfit: '白色短袖衬衫', tone: '青绿和天蓝，清透' },
    keep: '五官、脸型、发色和发长（头发会被风吹动）' },
}

// Promicat 配方的展示信息从导入数据生成（中文标签来自其组件库）
const TINTS: [string, string][] = [['#F7E6E0', '#9A5A4A'], ['#E4EADF', '#5F6E58'], ['#F6EDD5', '#8A7340'], ['#E6E9EF', '#5B6478']]
for (const [i, p] of promicat.recipes.entries()) {
  const [first, ...rest] = p.summary.split('，')
  LOOK[p.key] = {
    cat: ['九宫格', '写真'], // 先不区分男女
    blurb: first, en: p.en.toLowerCase(), tint: TINTS[i % 4][0], ink: TINTS[i % 4][1],
    desc: rest.join('，') || p.summary,
    tags: p.tags, spec: p.spec as Spec, keep: '五官、脸型、发型和妆容', credit: promicat.credit,
  }
}

export type CatalogItem = {
  key: string
  name: string
  group: 'single' | 'set'
  aspect: [number, number]
  units: number
  shots: string[]
  options: { key: string; label: string; choices: string[] }[]
  needsName: boolean
  notFor?: string
  multiPerson: boolean
  hot: boolean
  /** recipe = 九宫格配方；style = 风格写真（自选姿势）；single = 单张 */
  kind: 'recipe' | 'style' | 'single'
  /** 配方的每一张能不能换姿势 */
  swappable: boolean
  /** 风格写真的姿势：示例照片 + 白模 */
  poses?: { name: string; group: string; photo: string; mq: string }[]
} & Look

export function catalog(): CatalogItem[] {
  const list = RECIPES.map((r) => ({
    key: r.key,
    name: r.name,
    group: r.group,
    aspect: r.aspect,
    units: r.units,
    shots: r.shots.map((s) => s.name),
    options: (r.options ?? []).map((o) => ({ key: o.key, label: o.label, choices: o.choices.map((c) => c.label) })),
    needsName: r.overlay === 'masthead' || r.overlay === 'vertical-name',
    notFor: r.notFor,
    multiPerson: !!r.multiPerson,
    hot: !!r.hot,
    kind: (r.group === 'set' ? 'recipe' : 'single') as CatalogItem['kind'],
    swappable: hasSwap(r.key),
    ...LOOK[r.key],
    samples: samplesOf(r.key, r.shots.length),
  }))
  // 风格写真：Promicat 姿势库，每种风格 10 个姿势，用户自选
  const styles: CatalogItem[] = STYLES.map((st, i) => ({
    key: st.key, name: st.name, group: 'set', aspect: [3, 4], units: 2,
    shots: st.poses.map((p) => p.name), options: [], needsName: false, multiPerson: false, hot: false,
    kind: 'style', swappable: false,
    poses: st.poses.map((p) => ({ name: p.name, group: p.group, photo: p.photo, mq: p.mq })),
    cat: ['风格写真'], blurb: st.blurb, en: st.en.toLowerCase(), tint: TINTS[i % 4][0], ink: TINTS[i % 4][1],
    desc: `${st.poses.length} 个姿势随你挑，选几个出几张`,
    tags: [...new Set(st.poses.map((p) => p.group))].slice(0, 4),
    spec: { scene: st.blurb, light: '按风格', outfit: '按风格搭配', tone: '按风格' },
    keep: '五官、脸型、肤色和发型', credit: promicat.credit,
    samples: st.poses.map((p) => p.photo),
  }))
  list.push(...(styles as typeof list))
  // 有示例图的排前面
  return list.sort((a, b) => Number(!!b.samples) - Number(!!a.samples))
}

/** 示例图放在 public/covers/<模板>/1.jpg…n.jpg，由 scripts/make-covers.ts 生成；齐了才展示 */
function samplesOf(key: string, n: number) {
  const dir = path.join(process.cwd(), 'public', 'covers', key)
  const files = Array.from({ length: n }, (_, i) => `${i + 1}.jpg`)
  if (!files.every((f) => fs.existsSync(path.join(dir, f)))) return undefined
  const v = Math.round(fs.statSync(path.join(dir, files[0])).mtimeMs / 1000) // 换图后浏览器不读旧缓存
  return files.map((f) => `/covers/${key}/${f}?v=${v}`)
}
