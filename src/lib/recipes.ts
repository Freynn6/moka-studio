// 创意模板 = 配方。
// 一个配方由「固定段落」（媒材锚点、造型、相机、质感、避免项）和「分镜」（场景、动作、表情、构图、光线）组成，
// 出图时逐个分镜拼成 11 段提示词；人物那一段永远换成「参考图里的这个人」，所以用户只需要上传照片、选模板。
// 段落结构借鉴了公开的人像配方库，所有文字均为自写。
import promicat from './promicat.json'
import { HAIR_FROM_PHOTO, personFromPhoto } from './person'

export type Slot = 'styling' | 'scene' | 'lighting'

export interface RecipeOption {
  key: string
  label: string
  /** 选中的文字追加到哪一段 */
  slot: Slot
  choices: { label: string; prompt: string }[]
}

export interface Shot {
  /** 页面上展示的分镜名 */
  name: string
  action: string
  expression: string
  composition: string
  /** 不写就用配方的默认场景 / 光线 */
  scene?: string
  lighting?: string
}

export interface Recipe {
  key: string
  name: string
  desc: string
  /** single = 一次出 4 张（4 个分镜）；set = 9 个分镜 + 九宫格拼图 */
  group: 'single' | 'set'
  hot?: boolean
  /** 画幅（宽:高） */
  aspect: [number, number]
  /** 计入每日创意出图额度的份数 */
  units: number
  /** [0] 媒材与锚点：整组图共用的画面基调 */
  anchor: string
  /** [2] 造型：服装、妆容、配饰。不写发型，发型跟随用户照片 */
  styling: string
  /** [3] 默认场景 */
  scene: string
  /** [7] 相机 */
  camera: string
  /** [8] 默认光线 */
  lighting: string
  /** [9] 质感 */
  texture: string
  /** [10] 本配方特有的避免项，会和通用避免项合并 */
  avoid: string
  shots: Shot[]
  /** 外部配方（如 Promicat）每个分镜的完整提示词；有它就不再用 11 段拼接 */
  prompts?: string[]
  /** 外部来源，用于署名 */
  credit?: 'promicat'
  options?: RecipeOption[]
  /** 发型：keep = 保持用户发型（默认）；loose = 保持发色和长度，但可以自然散开被风吹动 */
  hair?: 'keep' | 'loose'
  notFor?: string
  multiPerson?: boolean
  /** mock 模式下的背景色变体，也用作模板卡片的色块 */
  mockBg: [string, string][]
  /** 后处理叠字或装饰（由 sharp 完成，不让模型写字） */
  overlay?: 'masthead' | 'datestamp' | 'vertical-name' | 'birthday' | 'caption' | 'frame'
  mono?: boolean
  warm?: boolean
}

// ---------- 人物身份段：换人像的关键 ----------
const IDENTITY =
  'The person in the reference photo (image 1) is the subject. Reproduce this exact person: same face, facial features, face shape, eye shape, nose, lips, hairline, skin tone, apparent age and body type, so friends would recognize them instantly. Do not beautify, slim, or change ethnicity. If the reference has glasses, keep the same glasses.'
const IDENTITY_MULTI =
  'Everyone in the reference photo (image 1) appears in the picture, the same number of people in the same relative positions. Each person keeps their own face, hairstyle, age and body type and stays recognizable.'
// 发型、妆容一律跟随照片（见 person.ts），模板里不再写
const HAIR = { keep: HAIR_FROM_PHOTO, loose: HAIR_FROM_PHOTO }
/** 造型段里去掉妆容相关的分句：妆容跟随照片 */
const noMakeup = (t: string) => t.split(/;\s*/).map((part) => part.split(/,\s*/).filter((c) => !/\b(makeup|make-up|lips?|lipstick|brows|bare face|blush|mascara|eyeliner)\b/i.test(c)).join(', ')).filter(Boolean).join('; ')
const COMMON_AVOID =
  'a different person or face swap, distorted or asymmetrical features, extra or malformed fingers, plastic airbrushed skin, heavy beauty filter, any text, letters, watermark, signature or logo in the image'

const ratioText = ([w, h]: [number, number]) => (w === h ? 'Square 1:1 frame.' : w > h ? `Horizontal ${w}:${h} frame.` : `Vertical ${w}:${h} frame.`)

/** 拼出某个分镜交给模型的完整提示词 */
export function buildPrompt(r: Recipe, picks: Record<string, string> = {}, shot: Shot = r.shots[0]) {
  if (r.prompts) return personFromPhoto(r.prompts[Math.max(0, r.shots.indexOf(shot))] ?? r.prompts[0])
  const extra: Record<Slot, string[]> = { styling: [], scene: [], lighting: [] }
  for (const o of r.options ?? []) {
    const c = o.choices.find((x) => x.label === picks[o.key]) ?? o.choices[0]
    extra[o.slot].push(c.prompt)
  }
  const join = (...xs: (string | undefined)[]) => xs.filter(Boolean).join('; ')
  return personFromPhoto([
    `[0 Medium and anchors] ${r.anchor}`,
    `[1 Subject] ${r.multiPerson ? IDENTITY_MULTI : IDENTITY}`,
    `[2 Styling] ${join(noMakeup(r.styling), ...extra.styling.map(noMakeup))}. ${r.multiPerson ? '' : HAIR[r.hair ?? 'keep']}`,
    `[3 Scene] ${join(shot.scene ?? r.scene, ...extra.scene)}.`,
    `[4 Action] ${shot.action}.`,
    `[5 Expression] ${shot.expression}.`,
    `[6 Composition] ${shot.composition}. ${ratioText(r.aspect)}`,
    `[7 Camera] ${r.camera}`,
    `[8 Lighting] ${join(shot.lighting ?? r.lighting, ...extra.lighting)}.`,
    `[9 Texture] ${r.texture}`,
    `[10 Avoid] ${join(r.avoid, COMMON_AVOID)}.`,
  ].join('\n'))
}

// ---------- 通用片段 ----------
const REAL_SKIN = 'Real skin with visible pores and natural unevenness, no airbrushing; fabric shows its weave and drape.'
const FILM_GRAIN = 'Fine even film grain, slightly faded colors, never garish.'

export const RECIPES: Recipe[] = [
  // ===================== 单张风格（4 个分镜） =====================
  {
    key: 'mag', name: '杂志封面', desc: '时装杂志封面排版，带刊名和封面标题', group: 'single', hot: true, aspect: [3, 4], units: 1,
    anchor: 'A high-end fashion magazine cover photograph, shot in a professional studio. Clean seamless paper backdrop in one muted color, polished but not retouched to plastic. The upper fifth of the frame is empty backdrop reserved for the masthead.',
    styling: 'a tailored designer look, one strong garment in a solid color, minimal jewelry; clean editorial makeup with defined brows and natural lips',
    scene: 'a seamless studio backdrop in warm stone grey, nothing else in the frame',
    camera: 'Medium lens around 85mm at f/5.6, the whole face and outfit crisp, the backdrop smooth and evenly falling off.',
    lighting: 'a large soft key light from slightly above and to one side, gentle fill from the front, a subtle rim on the hair, soft shadow under the chin',
    texture: REAL_SKIN + ' Rich but restrained color, magazine print quality.',
    avoid: 'busy background, props, cut-off head, harsh flash shadows',
    shots: [
      { name: '正面半身', action: 'standing square to the camera, one hand resting lightly at the collar', expression: 'calm confident gaze straight into the lens, lips relaxed', composition: 'waist-up, subject centered, head in the second fifth of the frame below the empty masthead area' },
      { name: '侧身回眸', action: 'body turned three-quarters away, shoulder toward camera', expression: 'looking back over the shoulder into the lens, a hint of a smile', composition: 'chest-up, subject slightly right of center, empty space at top' },
      { name: '抱臂', action: 'arms loosely crossed, weight on one leg', expression: 'direct gaze, chin slightly lowered, composed', composition: 'three-quarter length from mid-thigh up, centered, empty space at top' },
      { name: '近景托腮', action: 'one hand near the jaw, fingers relaxed, elbow out of frame', expression: 'soft gaze into the lens, faint smile', composition: 'head-and-shoulders close-up, face in the middle third, clean backdrop at top for the title' },
    ],
    options: [
      { key: 'bg', label: '背景色', slot: 'scene', choices: [
        { label: '暖灰', prompt: 'backdrop color warm stone grey' },
        { label: '雾蓝', prompt: 'backdrop color dusty blue' },
        { label: '奶油', prompt: 'backdrop color soft cream' },
        { label: '砖红', prompt: 'backdrop color muted brick red' },
      ] },
    ],
    mockBg: [['#e9e4db', '#a39b8e'], ['#d8dee7', '#8390a4'], ['#ecd9d4', '#ad8780'], ['#dddddd', '#8a8a8a']],
    overlay: 'masthead',
  },
  {
    key: 'career', name: '职业形象照', desc: '一张自拍变棚拍头像，简历、领英、团队页用', group: 'single', aspect: [4, 5], units: 1,
    anchor: 'A professional corporate headshot photographed in a studio, the kind used on a company website or LinkedIn. Clean, approachable, trustworthy; realistic, not glamorous.',
    styling: 'neat business attire, light natural grooming',
    scene: 'a plain seamless studio backdrop, nothing else in the frame',
    camera: '85mm portrait lens at f/4, eyes tack sharp, backdrop softly out of focus.',
    lighting: 'soft even key light from the front-left with a large softbox, white fill from the right, a faint hair light; no harsh shadows',
    texture: REAL_SKIN,
    avoid: 'dramatic lighting, fashion poses, visible studio equipment, busy background',
    shots: [
      { name: '正面微笑', action: 'shoulders turned slightly, face toward the camera', expression: 'a warm natural closed-mouth smile, eyes engaged with the lens', composition: 'head-and-shoulders, eyes on the upper third line, centered' },
      { name: '露齿笑', action: 'shoulders square, posture upright and relaxed', expression: 'a friendly open smile showing a little teeth, eyes looking into the lens', composition: 'head-and-shoulders, centered, a little space above the head' },
      { name: '侧身', action: 'body angled 30 degrees, face turned back to camera', expression: 'confident relaxed expression, slight smile', composition: 'chest-up, subject slightly off center' },
      { name: '抱臂半身', action: 'arms lightly crossed', expression: 'approachable confident smile, looking into the lens', composition: 'waist-up, centered' },
    ],
    options: [
      { key: 'outfit', label: '服装', slot: 'styling', choices: [
        { label: '深色西装', prompt: 'a dark navy suit jacket over an open-collar white shirt' },
        { label: '白衬衫', prompt: 'a crisp pressed white shirt' },
        { label: '浅色针织', prompt: 'an off-white fine-knit sweater' },
      ] },
      { key: 'bg', label: '背景', slot: 'scene', choices: [
        { label: '浅灰', prompt: 'backdrop color light grey' },
        { label: '雾蓝', prompt: 'backdrop color soft blue-grey gradient' },
        { label: '米白', prompt: 'backdrop color warm off-white' },
      ] },
    ],
    notFor: '不能用作身份证、护照、签证等官方证件照，请用「证件照」功能。',
    mockBg: [['#cfd4dc', '#7c8594'], ['#d9dde3', '#959dab'], ['#c7ced8', '#6d7a8f'], ['#e0e0e0', '#9a9a9a']],
  },
  {
    key: 'cine', name: '电影感长裙', desc: '旧楼梯间、暖色侧光，像电影里的一帧', group: 'single', aspect: [3, 4], units: 1,
    anchor: 'A cinematic film still, like a frame from an art-house movie shot on 35mm. Warm amber highlights against deep olive and brown shadows, restrained color grading, soft halation around the window light.',
    styling: 'an elegant floor-length dress, simple drop earrings, understated makeup with a muted lip',
    scene: 'an old European apartment building with a curving wooden staircase, worn plaster walls and a tall arched window',
    camera: '50mm lens at f/2, shallow depth of field, slight anamorphic feel, subject sharp and the stairwell falling off softly.',
    lighting: 'warm late-afternoon sun from the high window, a single hard side light, the rest of the stairwell in soft shadow',
    texture: REAL_SKIN + ' ' + FILM_GRAIN,
    avoid: 'modern interior, bright flat lighting, glossy commercial look',
    shots: [
      { name: '倚扶手', action: 'leaning one hand on the banister, the other holding the skirt', expression: 'looking down the stairs, lost in thought', composition: 'full body from a few steps below, subject on the right third' },
      { name: '回头', action: 'walking up the stairs, pausing mid-step', expression: 'turning back to look toward the lens, unreadable expression', composition: 'three-quarter length, low angle from the steps below' },
      { name: '窗边', action: 'standing by the tall window, fingertips on the sill', expression: 'eyes half closed, face toward the light', composition: 'medium shot, profile, the window filling the left side' },
      { name: '坐台阶', action: 'sitting on a step with the dress pooling around her', expression: 'gaze off frame, a faint sad smile', composition: 'medium-wide, slight high angle from the landing above' },
    ],
    options: [
      { key: 'dress', label: '裙色', slot: 'styling', choices: [
        { label: '酒红', prompt: 'the dress is wine-red velvet' },
        { label: '墨绿', prompt: 'the dress is deep emerald satin' },
        { label: '黑色', prompt: 'the dress is simple black crepe' },
      ] },
    ],
    mockBg: [['#5b3a2e', '#20140f'], ['#6a4434', '#2a1a12'], ['#4e3127', '#1a100c'], ['#704a38', '#2e1d15']],
    warm: true,
  },
  {
    key: 'breakout', name: '出框创意', desc: '人物从相框里探出身来的立体效果', group: 'single', hot: true, aspect: [3, 4], units: 1,
    anchor: 'A playful photorealistic 3D optical illusion: a flat picture frame stands in the middle of the image and the person climbs halfway out of it into the real space in front, casting real shadows outside the frame. Clean product-shot look.',
    styling: 'casual everyday clothes in light colors',
    scene: 'a clean light seamless background with a soft floor shadow; the inside of the frame shows a simple matching scene',
    camera: 'Product photography, 70mm at f/8, everything crisp.',
    lighting: 'soft top light with a gentle key from the left, believable contact shadows where the body crosses the frame edge',
    texture: REAL_SKIN + ' The frame material looks physically real.',
    avoid: 'the whole body inside the frame, flat collage look, floating without shadows',
    shots: [
      { name: '探身挥手', action: 'upper body and one waving arm reaching out of the frame toward the viewer', expression: 'big cheerful smile, looking into the lens', composition: 'frame centered, head and arm well outside the frame border' },
      { name: '托腮趴框', action: 'leaning both forearms on the bottom edge of the frame, chin on one hand', expression: 'curious relaxed smile, looking at the lens', composition: 'frame centered, arms and head outside the frame' },
      { name: '跨出一步', action: 'one leg stepping out over the bottom edge of the frame', expression: 'surprised playful look, mouth slightly open', composition: 'full frame visible, leg and torso breaking out' },
      { name: '推开边框', action: 'both hands pushing the side edges of the frame outward', expression: 'determined grin, looking into the lens', composition: 'frame centered, hands and face outside the border' },
    ],
    options: [
      { key: 'frame', label: '框的样式', slot: 'scene', choices: [
        { label: '拍立得', prompt: 'the frame is a giant white-bordered instant photo print' },
        { label: '老电视', prompt: 'the frame is the screen of a vintage CRT television set' },
        { label: '杂志页', prompt: 'the frame is a single opened fashion magazine page' },
        { label: '手机屏', prompt: 'the frame is the screen of a giant upright smartphone' },
      ] },
    ],
    mockBg: [['#f1efe9', '#d7d3c9'], ['#eef1f4', '#cfd6de'], ['#f4ece6', '#dccbbf'], ['#ececec', '#cfcfcf']],
    // 不再叠后期画框：模型自己会画出相框，再叠一层会重复并挡住头部
  },
  {
    key: 'toon3d', name: '3D 动画全家福', desc: '全家福、情侣照变成 3D 动画电影风格', group: 'single', aspect: [4, 3], units: 1, multiPerson: true,
    anchor: 'A frame from a modern 3D animated feature film: stylized but recognizable characters, soft subsurface skin, expressive big eyes kept proportional to each person, warm cinematic color.',
    styling: 'each person keeps the same clothes and colors as in the reference photo, stylized',
    scene: 'a cozy living room with a sofa and warm lamps',
    camera: 'Animated film camera, 35mm equivalent, gentle depth of field.',
    lighting: 'warm interior practical lights with a soft window fill, festive glow',
    texture: 'Clean 3D render, soft shading, no photographic noise.',
    avoid: 'photorealism, generic cartoon faces that lose likeness, wrong number of people',
    shots: [
      { name: '并排合影', action: 'everyone sitting together close, arms around each other', expression: 'happy smiles toward the camera', composition: 'medium-wide group shot, centered' },
      { name: '欢笑瞬间', action: 'laughing together at a shared joke', expression: 'genuine laughter, eyes squeezed', composition: 'medium shot, slightly lower angle' },
      { name: '举手欢呼', action: 'everyone raising hands in celebration', expression: 'excited open smiles', composition: 'wide shot, the whole group visible' },
      { name: '温馨依偎', action: 'leaning heads together', expression: 'soft content smiles, eyes toward the camera', composition: 'close group shot' },
    ],
    options: [
      { key: 'scene', label: '场景', slot: 'scene', choices: [
        { label: '客厅沙发', prompt: 'in front of a cozy living room sofa' },
        { label: '春节', prompt: 'at a front door decorated with red lanterns and spring couplets' },
        { label: '户外野餐', prompt: 'on a picnic blanket on a sunny lawn' },
      ] },
    ],
    notFor: '照片里每个人都要清楚露脸；请只上传你本人或已获同意的家人照片。',
    mockBg: [['#f3d9b8', '#c8956a'], ['#f1c9c0', '#c47e6e'], ['#d9e8c8', '#93b37a'], ['#f0d4a8', '#c08a52']],
  },
  {
    key: 'film', name: '胶片街拍', desc: '暖色胶片颗粒感，右下角日期戳', group: 'single', aspect: [3, 4], units: 1,
    anchor: 'A candid 35mm street snapshot on warm consumer color film, like a roll found years later: warm yellow-orange cast, slightly lifted blacks, soft focus fall-off, natural imperfect framing.',
    styling: 'relaxed everyday street style, a light jacket or shirt, sneakers, no visible logos',
    scene: 'a quiet city street with old shopfronts, bicycles and trees',
    camera: '35mm compact film camera, f/4, handheld, slightly imperfect focus at the edges.',
    lighting: 'low golden evening sun raking across the street, long soft shadows',
    texture: REAL_SKIN + ' Visible film grain, gentle color shift.',
    avoid: 'digital sharpness, HDR, posed studio feel, readable shop signs',
    shots: [
      { name: '过马路', action: 'walking across a zebra crossing mid-stride', expression: 'looking ahead, a relaxed half smile', composition: 'full body, subject on the left third, street receding' },
      { name: '回头', action: 'walking away then turning back', expression: 'glancing back toward the camera, laughing', composition: 'three-quarter length, slightly off-center' },
      { name: '倚墙', action: 'leaning against a sunlit wall, hands in pockets', expression: 'squinting slightly in the sun, looking off frame', composition: 'medium shot, wall texture filling the background' },
      { name: '街角', action: 'standing at a street corner holding a drink', expression: 'candid smile, looking at something out of frame', composition: 'medium-wide, a little tilted' },
    ],
    mockBg: [['#f2d9ae', '#b07a4c'], ['#efd2a4', '#9c6a44'], ['#f5e0bb', '#c08a58'], ['#ebcd9c', '#8d5f3d']],
    overlay: 'datestamp', warm: true,
  },
  {
    key: 'xzs', name: '新中式', desc: '红墙圆月，竖排名字和印章', group: 'single', aspect: [3, 4], units: 1,
    anchor: 'A refined new-Chinese-style portrait photograph: a deep vermilion palace wall, a large pale full moon, calm symmetrical composition with generous negative space, elegant and quiet.',
    styling: 'a simple modern Chinese garment in ivory or pale celadon silk with a mandarin collar, minimal jade or pearl accessories, clean natural makeup',
    scene: 'in front of a smooth vermilion wall with a large soft full moon behind',
    camera: '85mm at f/2.8, subject crisp, the wall and moon softly rendered.',
    lighting: 'soft cool moonlight from above blended with a warm low side light, gentle contrast',
    texture: REAL_SKIN + ' Silk shows soft sheen.',
    avoid: 'costume-drama heavy makeup, cluttered props, garish red',
    shots: [
      { name: '月下正身', action: 'standing still, hands folded in front', expression: 'serene, eyes toward the lens', composition: 'three-quarter length, centered under the moon, space on the right side for vertical text' },
      { name: '执扇侧身', action: 'holding a round silk fan at chest height', expression: 'looking aside, faint smile', composition: 'medium shot, subject on the left third' },
      { name: '仰望', action: 'turning toward the moon', expression: 'eyes lifted to the moon, calm', composition: 'medium-wide profile, moon on the upper right' },
      { name: '倚墙', action: 'one shoulder against the wall, hand lightly on the wall', expression: 'eyes lowered, gentle', composition: 'medium shot, wall texture filling the frame' },
    ],
    mockBg: [['#a3242a', '#6d161b'], ['#8f1f2a', '#5c1219'], ['#a8322a', '#6e1d18'], ['#7d1c22', '#4f1015']],
    overlay: 'vertical-name',
  },
  {
    key: 'bday', name: '生日写真', desc: '奶油色背景、气球和手写祝福', group: 'single', aspect: [3, 4], units: 1,
    anchor: 'A bright, airy birthday portrait shoot in a studio: creamy pastel backdrop, a cluster of matte balloons, soft cheerful mood, clean commercial photography.',
    styling: 'a soft pastel outfit, small sparkly accessories, fresh light makeup',
    scene: 'a cream seamless backdrop with a cluster of pastel matte balloons and a small cake on a stand',
    camera: '50mm at f/2.8, subject sharp, balloons gently soft.',
    lighting: 'large soft frontal light, bright and even, a gentle glow on the hair',
    texture: REAL_SKIN,
    avoid: 'harsh shadows, cluttered party mess, readable text on balloons',
    shots: [
      { name: '抱气球', action: 'hugging a bunch of balloons', expression: 'bright smile, looking into the lens', composition: 'three-quarter length, centered, space at top' },
      { name: '吹蜡烛', action: 'leaning toward the cake, about to blow out candles', expression: 'eyes closed, making a wish', composition: 'medium close-up from the side' },
      { name: '坐地', action: 'sitting on the floor among balloons', expression: 'laughing, head tilted', composition: 'full body, slight high angle' },
      { name: '特写', action: 'holding one balloon string near the face', expression: 'playful wink or grin toward the lens', composition: 'head-and-shoulders close-up' },
    ],
    mockBg: [['#f7e9dc', '#e8cdb6'], ['#f3e3e7', '#dcbcc6'], ['#e9eef4', '#c4d2e2'], ['#f6efd9', '#e2d3a6']],
    overlay: 'birthday',
  },
  {
    key: 'bw', name: '黑白肖像', desc: '高反差黑白，画廊作品感', group: 'single', aspect: [3, 4], units: 1,
    anchor: 'A fine-art black and white portrait photograph, printed for a gallery wall: deep blacks, luminous highlights, strong sculpted contrast, timeless and serious.',
    styling: 'a simple dark top with no patterns, no jewelry',
    scene: 'a deep charcoal backdrop falling into black',
    camera: '105mm at f/4, sharp on the eyes, medium-format tonality.',
    lighting: 'single Rembrandt-style key light from high on one side, a small triangle of light on the shadow cheek, no fill',
    texture: REAL_SKIN + ' Rich silver-gelatin tonality, fine grain.',
    avoid: 'any color, flat grey contrast, soft beauty lighting',
    shots: [
      { name: '正面凝视', action: 'still, shoulders square', expression: 'intense steady gaze into the lens', composition: 'head-and-shoulders, centered' },
      { name: '侧脸', action: 'profile to the light', expression: 'eyes closed, calm', composition: 'close-up profile, face on the right third' },
      { name: '手部入画', action: 'one hand touching the cheek', expression: 'looking down', composition: 'tight close-up, hand and face filling the frame' },
      { name: '半身', action: 'arms relaxed, body slightly turned', expression: 'looking past the camera', composition: 'waist-up, deep shadow on one side' },
    ],
    mockBg: [['#5a5a5a', '#121212'], ['#6a6a6a', '#1d1d1d'], ['#3f3f3f', '#0a0a0a'], ['#7a7a7a', '#202020']],
    overlay: 'caption', mono: true,
  },

  // ===================== 九宫格套系（9 个分镜 + 拼图） =====================
  {
    key: 'flower9', name: '逆光花影', desc: '午后花丛逆光，柔焦胶片人像九宫格', group: 'set', hot: true, aspect: [3, 4], units: 2, hair: 'loose',
    anchor: 'A real photograph with a soft film look (not illustration, not 3D). Warm low sun shines from behind the subject so the hair and the edges of light fabric glow with a golden rim. Out-of-focus blossoms close to the lens turn into big soft cream and blush-pink blurs along one edge, as if shooting through a flowering bush. Warm peach highlights, cool teal shadows, gentle contrast with slightly lifted blacks and a faint glow around bright areas.',
    styling: 'a light flowing dress in white or pale cream with sheer layers, modest and simple; barely-there makeup with a soft natural lip',
    scene: 'a sunlit garden of blooming shrubs and wild grasses, blossoming branches framing the sides, the distance a soft dark green blur',
    camera: 'Short telephoto around 105mm at a wide aperture, very shallow focus: only the eyes and face are crisp, the rest melts into round creamy bokeh; handheld, candid, framing a little loose.',
    lighting: 'late afternoon sun low behind the subject and just out of frame, soft bounce on the face, flickering leaf shadows, a hazy flare on the sun side',
    texture: REAL_SKIN + ' Sheer fabric shows layered translucency. ' + FILM_GRAIN,
    avoid: 'illustration or CGI look, front flat light or studio light, everything in focus, oversaturated or HDR color, foreground flowers sharper than the face, rainbow arcs, revealing clothing, blown-out face',
    shots: [
      { name: '远景·花坡', action: 'walking slowly through tall flowers away from the camera, one hand trailing over the blossoms', expression: 'face turned slightly aside, eyes lowered, not looking at the camera', composition: 'wide shot from far through out-of-focus flowers, the subject small in the upper third of the frame', scene: 'a gentle slope covered in pale wildflowers at the edge of a dark grove' },
      { name: '转圈', action: 'spinning on the spot so the skirt flares out, hair swinging', expression: 'eyes closed, laughing freely', composition: 'full body from a low angle at knee height inside the flowers, blossoms blurring the bottom of the frame' },
      { name: '低头闻花', action: 'bending a blossoming branch close and smelling the flowers', expression: 'eyes closed, peaceful small smile', composition: 'medium shot from the side, branch crossing the frame' },
      { name: '花遮半脸', action: 'holding a flowering sprig in front of half the face', expression: 'one visible eye looking softly just past the lens', composition: 'close-up, the sprig blurred in the foreground covering part of the face' },
      { name: '逆光侧脸', action: 'standing still, chin slightly raised toward the light', expression: 'eyes half closed, serene', composition: 'profile close-up, a glowing rim of light along the face and hair, dark soft background' },
      { name: '捧花', action: 'holding a loose bunch of freshly picked flowers at the waist', expression: 'looking down at the flowers, gentle smile', composition: 'medium shot, slightly high angle' },
      { name: '指尖花瓣', action: 'fingertips lightly touching a single petal', expression: 'not shown or only the lower face, relaxed', composition: 'macro detail of hand and blossom, the face a soft blur behind' },
      { name: '草地回眸', action: 'sitting in the grass among flowers, turning back over one shoulder', expression: 'a shy glance toward the lens, soft smile', composition: 'medium-wide from behind and slightly above, back and shoulder in the light' },
      { name: '迎光仰头', action: 'tilting the head back and lifting one hand to the sun, light spilling through the fingers', expression: 'eyes closed, smiling into the warmth', composition: 'close-up from slightly below, sun flare at the frame edge' },
    ],
    options: [
      { key: 'flower', label: '花的颜色', slot: 'scene', choices: [
        { label: '奶白粉', prompt: 'the blossoms are cream white and blush pink' },
        { label: '淡紫', prompt: 'the blossoms are pale lilac and lavender' },
        { label: '暖黄', prompt: 'the blossoms are warm yellow and soft apricot' },
      ] },
      { key: 'time', label: '时间', slot: 'lighting', choices: [
        { label: '午后', prompt: 'mid-to-late afternoon light, still bright' },
        { label: '日落前', prompt: 'the last golden minutes before sunset, deeper orange glow' },
      ] },
    ],
    mockBg: [['#f6dcc4', '#d79a6c'], ['#f3d3c8', '#cf8f7b'], ['#f7e3c9', '#d9a774']],
    warm: true,
  },
  {
    key: 'fashion9', name: '时尚九宫格', desc: '同一身造型的 9 个姿势，户外日光', group: 'set', aspect: [3, 4], units: 2,
    anchor: 'A bright outdoor fashion street-style photo series in strong daylight: clean blue sky or pale concrete, crisp shadows, fresh saturated but natural color, the same outfit in every frame.',
    styling: 'one consistent casual outfit across all frames, clean sneakers',
    scene: 'an open urban plaza with pale concrete and a clear blue sky',
    camera: '35mm at f/5.6, sharp subject, the background clean and readable.',
    lighting: 'clear midday-to-afternoon sun from one side, crisp natural shadows',
    texture: REAL_SKIN,
    avoid: 'crowds, readable signs, inconsistent outfits between frames',
    shots: [
      { name: '插兜站', action: 'standing facing the camera, hands in pockets', expression: 'relaxed confident look into the lens', composition: 'full body, centered' },
      { name: '侧走', action: 'walking past sideways mid-stride', expression: 'looking ahead', composition: 'full body profile, moving into the frame space' },
      { name: '路边坐', action: 'sitting on a low ledge hugging the knees', expression: 'soft smile toward the lens', composition: 'medium shot, slight high angle' },
      { name: '歪头笑', action: 'tilting the head', expression: 'big natural smile into the lens', composition: 'close-up' },
      { name: '伸懒腰', action: 'stretching both arms overhead', expression: 'eyes up to the sky, carefree', composition: 'full body from slightly low, lots of sky' },
      { name: '回眸', action: 'walking away then glancing back', expression: 'looking over the shoulder at the lens', composition: 'medium shot from behind' },
      { name: '压帽檐', action: 'one hand at the brim of a cap', expression: 'eyes half closed, cool', composition: 'tight close-up' },
      { name: '背影', action: 'walking away into the distance', expression: 'not visible', composition: 'full body from behind, small in frame, long shadow' },
      { name: '托腮', action: 'both hands under the chin, elbows on a railing', expression: 'dreamy look to the side', composition: 'medium close-up' },
    ],
    options: [
      { key: 'outfit', label: '造型', slot: 'styling', choices: [
        { label: '卫衣短裤', prompt: 'an oatmeal hoodie with shorts and a bucket hat' },
        { label: '衬衫牛仔', prompt: 'an oversized white shirt with straight-leg jeans' },
        { label: '针织长裙', prompt: 'a light knit maxi dress with canvas sneakers' },
      ] },
    ],
    mockBg: [['#cfe3f5', '#8fb6dd'], ['#d8e9f7', '#9cc0e2'], ['#c6dcf0', '#86acd4']],
  },
  {
    key: 'morning9', name: '晨间居家', desc: '白色卧室、斜射晨光，像一部生活纪录片', group: 'set', aspect: [3, 4], units: 2,
    anchor: 'A quiet documentary-style lifestyle series of a slow morning at home: white and beige interiors, hard slanted morning sun with window-frame shadows, fine film grain, candid unposed moments, camera at eye level or slightly above, never from below.',
    styling: 'loose comfortable cotton loungewear in white or oatmeal, bare face or very light makeup',
    scene: 'a minimal sunlit apartment with white bedding, a wooden table, linen curtains and plants',
    camera: '35mm at f/2.8, natural perspective, subject sharp, gentle fall-off.',
    lighting: 'hard low morning sun through the window, crisp window-pane shadows on walls and skin, soft bounce in the shadows',
    texture: REAL_SKIN + ' ' + FILM_GRAIN,
    avoid: 'staged catalog smiles, clutter, artificial lamps, low-angle shots',
    shots: [
      { name: '拉开窗帘', action: 'pulling open a linen curtain', expression: 'looking out of the window, squinting softly', composition: 'full body from across the room' },
      { name: '床边伸懒腰', action: 'sitting on the edge of the bed, stretching', expression: 'eyes closed, yawning smile', composition: 'medium shot' },
      { name: '捧咖啡', action: 'holding a warm mug with both hands', expression: 'looking up at the lens, sleepy smile', composition: 'close-up' },
      { name: '煎蛋', action: 'cooking an egg in a small pan at the stove', expression: 'looking down at the pan', composition: 'side profile, medium shot' },
      { name: '地毯看书', action: 'sitting cross-legged on a rug reading', expression: 'absorbed in the page', composition: 'top-down from above' },
      { name: '整理床单', action: 'hands smoothing a white sheet', expression: 'not visible', composition: 'detail of hands and fabric in a band of sunlight' },
      { name: '照镜扎发', action: 'straightening the collar in front of a mirror', expression: 'looking at the reflection', composition: 'medium shot over the shoulder' },
      { name: '阳台晾衣', action: 'hanging laundry on a balcony line', expression: 'looking at the clothes', composition: 'full body, sky behind' },
      { name: '窗边微笑', action: 'leaning against the window frame', expression: 'soft smile into the lens', composition: 'close-up, sunlight across half the face' },
    ],
    options: [
      { key: 'light', label: '窗光方向', slot: 'lighting', choices: [
        { label: '左侧', prompt: 'the sun comes from a window on the left of the frame' },
        { label: '右侧', prompt: 'the sun comes from a window on the right of the frame' },
      ] },
    ],
    mockBg: [['#f4efe7', '#d8cbb8'], ['#f2ece2', '#d2c3ad'], ['#f6f1ea', '#ddd0bf']],
    warm: true,
  },
  {
    key: 'summer9', name: '日系夏日', desc: '山坡、草地、白衬衫的日系青春电影感', group: 'set', aspect: [16, 9], units: 2, hair: 'loose',
    anchor: 'Stills from a Japanese youth summer film: wide cinematic frames, bright high-key exposure, clear blue sky with white clouds, fresh greens and blues, a soft airy cyan tint, nostalgic and gentle.',
    styling: 'a crisp white short-sleeved shirt with light trousers or a pleated skirt, canvas shoes',
    scene: 'rolling green hills with tall summer grass under a big sky',
    camera: '50mm cinema lens, wide frame, moderate depth of field, slight overexposure.',
    lighting: 'bright summer sun, soft haze, light breeze',
    texture: REAL_SKIN + ' ' + FILM_GRAIN,
    avoid: 'dark moody grading, crowds, city buildings',
    shots: [
      { name: '山坡远望', action: 'standing at the top of a hill', expression: 'looking into the distance', composition: 'extreme wide, the person small against the sky' },
      { name: '躺草地', action: 'lying in the grass, arms spread', expression: 'eyes closed, peaceful', composition: 'top-down full body' },
      { name: '骑单车', action: 'riding a bicycle along a country road', expression: 'looking ahead, smiling', composition: 'medium-wide tracking side view' },
      { name: '风吹发', action: 'standing as wind lifts the hair', expression: 'looking into the lens, slight smile', composition: 'close-up' },
      { name: '坐田埂', action: 'sitting on a field ridge, knees up', expression: 'looking at the sky', composition: 'side profile, medium shot' },
      { name: '奔跑回头', action: 'running through the grass and glancing back', expression: 'laughing toward the lens', composition: 'medium shot from behind' },
      { name: '指尖划草', action: 'fingertips brushing the tops of tall grass', expression: 'not visible', composition: 'detail of hand and grass, sky behind' },
      { name: '铁轨背影', action: 'standing by railway tracks', expression: 'not visible', composition: 'full body from behind, tracks leading away' },
      { name: '夕阳微笑', action: 'turning toward the low sun', expression: 'warm smile into the lens', composition: 'close-up, golden backlight', lighting: 'low golden sunset light from behind' },
    ],
    mockBg: [['#cfe7f2', '#7fb56e'], ['#d6ebf5', '#8bbf78'], ['#c4e0ee', '#74aa62']],
  },
]

// ---------- Promicat 开源配方（CC BY 4.0，署名见 promicat.json 的 credit） ----------
const PROMICAT: Recipe[] = promicat.recipes.map((p) => ({
  key: p.key, name: p.name, desc: p.summary, group: 'set', aspect: [3, 4], units: 2,
  anchor: '', styling: '', scene: '', camera: '', lighting: '', texture: '', avoid: '',
  shots: p.shots.map((x) => ({ name: x.name, action: '', expression: '', composition: '' })),
  prompts: p.shots.map((x) => x.prompt),
  credit: 'promicat',
  mockBg: [['#e7e1d8', '#9c8f80'], ['#dfe3e8', '#8a94a3'], ['#e9ddd6', '#a1857a']],
}))
RECIPES.push(...PROMICAT)

export const recipeByKey = (k: string) => RECIPES.find((r) => r.key === k)
