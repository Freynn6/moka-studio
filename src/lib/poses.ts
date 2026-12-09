// Promicat 姿势库（CC BY 4.0）的服务端逻辑：
// - 风格写真：20 种风格 × 10 个姿势，用户自选，白模作为第二张参考图锁定动作
// - 配方换姿势：判断某个姿势能不能放进某个配方的场景，并按组件重新拼出这张的提示词
// 数据由 scripts/import-promicat-poses.ts 生成。
import fs from 'node:fs'
import path from 'node:path'
import data from './promicat-poses.json'
import { personFromPhoto } from './person'

type Kind = 'lie' | 'kneel' | 'sit' | 'crouch' | 'walk' | 'stand'
type Pose = { id: string; zh: string; text: string; mq: string | null; kind: Kind; floor?: boolean; upper?: boolean; needs: string[]; hands: number }
type Shot = { pose: string; action: string | null; expression: string; shot_size: string; angle: string; placement: string | null; foreground: string | null; camera: string }
type Set = { look: string; skin: string; light: string; light_mod: string[]; scene: string; outfit: string; hair: string; makeup: string; motion?: string; props: string[]; negative: string[] }
type RecipeData = { key: string; set: Set; scene: { lie: boolean; ground: boolean; has: string[] }; shots: Shot[] }
export type StylePose = { id: string; name: string; group: string; framing: string; prompt: string; photo: string; mq: string; kind: Kind }
export type Style = { key: string; id: string; name: string; en: string; blurb: string; poses: StylePose[] }

const POSES = data.poses as Pose[]
const LIB = data.lib as Record<string, Record<string, { zh: string; text: string; hands?: number; held?: boolean }>>
const RECIPES = data.recipes as RecipeData[]
export const STYLES = data.styles as Style[]

const poseById = (id: string) => POSES.find((p) => p.id === id)
export const styleByKey = (k: string) => STYLES.find((s) => s.key === k)
export const hasSwap = (recipeKey: string) => RECIPES.some((r) => r.key === recipeKey)

const CLOSE = ['medium-close', 'close-up', 'face-close-up', 'tight-face-crop', 'macro-detail', 'detail-hands']
const WIDE = ['extreme-wide', 'wide', 'full-body', 'three-quarter']
const t = (slot: string, id?: string | null) => (id ? LIB[slot]?.[id]?.text ?? '' : '')
const zh = (slot: string, id?: string | null) => (id ? LIB[slot]?.[id]?.zh ?? '' : '')

/** 换成某个姿势后，这张的景别要不要跟着改 */
function framingFor(p: Pose, size: string) {
  // 手部/微距特写拍的是原来的手部动作，换了姿势就没有意义
  if (size === 'detail-hands' || size === 'macro-detail') return p.upper ? 'medium-close' : 'full-body'
  if (p.upper && WIDE.includes(size)) return 'medium'
  if (!p.upper && CLOSE.includes(size)) return 'full-body'
  return size
}

export type SwapOption = { id: string; name: string; size: string; mq: string | null; note: string; warn: boolean; current: boolean; original: boolean }

// 没写坐在哪的坐姿，场景里有椅子也能坐椅子上拍
const CHAIR_OK = new Set(['chin-on-hand-thinking', 'seated-one-arm-raised', 'knee-up-hand-to-hair'])

/** 换成某个姿势后，这一张原来的动作和手里的道具还留不留 */
function fit(p: Pose, s: Shot, set: Set) {
  const actionHands = s.action ? LIB.action[s.action]?.hands ?? 1 : 0
  const keepAction = !!s.action && p.hands + actionHands <= 2
  const held = set.props.filter((x) => LIB.props[x]?.held)
  const dropHeld = p.hands >= 2 ? held : []
  return { keepAction, dropHeld, props: set.props.filter((x) => !dropHeld.includes(x)) }
}
export type SwapInfo = { shots: { pose: string; name: string; size: string }[]; options: SwapOption[][]; blocked: { name: string; reason: string }[][] }

/** 某个配方每一张能换哪些姿势、哪些拍不了、为什么 */
export function swapInfo(recipeKey: string): SwapInfo | null {
  const r = RECIPES.find((x) => x.key === recipeKey)
  if (!r) return null
  const shots = r.shots.map((s) => ({ pose: s.pose, name: poseById(s.pose)?.zh ?? s.pose, size: zh('shot_size', s.shot_size) }))
  const options: SwapOption[][] = []
  const blocked: { name: string; reason: string }[][] = []
  r.shots.forEach((s) => {
    const ok: SwapOption[] = [], no: { name: string; reason: string }[] = []
    for (const p of POSES) {
      const original = p.id === s.pose
      let reason = ''
      if (!original) {
        const miss = p.needs.find((n) => !r.scene.has.includes(n))
        if (miss) reason = `需要${miss}，这个场景没有`
        else if (p.kind === 'lie' && !r.scene.lie) reason = '这个场景不适合躺'
        else if ((p.kind === 'sit' || p.kind === 'kneel') && (!p.needs.length || (p.floor && p.needs.every((n) => n === '墙'))) && !r.scene.ground && !(CHAIR_OK.has(p.id) && r.scene.has.includes('椅子'))) reason = `这里不适合${p.kind === 'sit' ? '坐' : '跪'}在地上`
      }
      if (reason) { no.push({ name: p.zh, reason }); continue }
      const size = framingFor(p, s.shot_size)
      const f = fit(p, s, r.set)
      let note = '', warn = false
      if (original) note = '原本的姿势'
      else if (f.dropHeld.length) { note = `双手占用，会放下${zh('props', f.dropHeld[0])}`; warn = true }
      else if (s.action && !f.keepAction) { note = `不再${zh('action', s.action)}`; warn = true }
      else if (size !== s.shot_size) { note = `景别改成${zh('shot_size', size)}`; warn = true }
      else note = '其余不变'
      ok.push({ id: p.id, name: p.zh, size: zh('shot_size', original ? s.shot_size : size), mq: p.mq, note, warn, current: original, original })
    }
    // 原姿势排第一，带白模的排前面
    ok.sort((a, b) => Number(b.original) - Number(a.original) || Number(!!b.mq) - Number(!!a.mq))
    options.push(ok); blocked.push(no)
  })
  return { shots, options, blocked }
}

/** 判断一次换姿势是否合法（防止前端传来场景不允许的姿势） */
export function canSwap(recipeKey: string, shot: number, poseId: string) {
  const info = swapInfo(recipeKey)
  return !!info?.options[shot]?.some((o) => o.id === poseId)
}

const IDENTITY = 'the person in image 1 (keep their exact face, facial features, skin tone and hairstyle; do not beautify or swap the face)'

/** 按组件拼出换姿势后这一张的提示词，以及要附带的白模（作为 image 2） */
export function swappedShot(recipeKey: string, shot: number, poseId: string): { prompt: string; mq: Buffer | null; name: string } {
  const r = RECIPES.find((x) => x.key === recipeKey)!
  const s = r.shots[shot], set = r.set, p = poseById(poseId)!
  const size = framingFor(p, s.shot_size)
  const { keepAction, props } = fit(p, s, set)
  const mq = p.mq ? fs.readFileSync(path.join(process.cwd(), 'public', p.mq)) : null
  const lines = [`A real photograph: ${t('look', set.look)}. ${t('skin', set.skin)}.`]
  lines.push(`Subject: ${IDENTITY}. Wearing ${t('outfit', set.outfit)}. Hair: ${t('hair', set.hair)}. Makeup: ${t('makeup', set.makeup)}.`)
  lines.push(`Scene: ${t('scene', set.scene)}.`)
  let body = `Pose: ${p.text}.`
  if (mq) body += ' Image 2 is a faceless grey mannequin that shows only this body pose: copy it exactly (head, torso, arms, hands, legs, feet, which hand does what), but do not copy the mannequin itself: no grey skin, no bald head, no joints.'
  if (keepAction) body += ` Action: ${t('action', s.action)}.`
  else if (s.action) body += ' The pose replaces any other hand action; keep the hands exactly as described.'
  if (set.motion) body += ` ${t('motion', set.motion)}.`
  if (props.length) body += ' Props: ' + props.map((x) => t('props', x)).join('; ') + '.'
  lines.push(body)
  lines.push(`Expression: ${t('expression', s.expression)}.`)
  const comp = [t('shot_size', size), t('angle', s.angle)]
  if (s.placement) comp.push(t('placement', s.placement))
  if (s.foreground && size === s.shot_size) comp.push(t('foreground', s.foreground))
  lines.push(`Composition: ${comp.filter(Boolean).join('; ')}. Camera: ${t('camera', s.camera)}.`)
  let light = `Lighting: ${t('light', set.light)}.`
  if (set.light_mod.length) light += ' Light details: ' + set.light_mod.map((m) => t('light_mod', m)).join('; ') + '.'
  lines.push(light)
  lines.push('Avoid: ' + set.negative.map((x) => t('negative', x)).join('; ') + '. Portrait 3:4.')
  return { prompt: personFromPhoto(lines.join('\n')), mq, name: `${zh('shot_size', size)} · ${p.zh}` }
}

/** 只算名字（不读白模文件），用于任务排队时先显示每张拍什么 */
export function swapName(recipeKey: string, shot: number, poseId: string) {
  const r = RECIPES.find((x) => x.key === recipeKey), p = poseById(poseId)
  if (!r?.shots[shot] || !p) return null
  return `${zh('shot_size', framingFor(p, r.shots[shot].shot_size))} · ${p.zh}`
}

/** 风格写真：选中的姿势 → 提示词 + 白模 */
export function stylePlan(styleKey: string, picks: number[]) {
  const s = styleByKey(styleKey)!
  return picks.filter((i) => s.poses[i]).map((i) => {
    const p = s.poses[i]
    return { name: p.name, prompt: personFromPhoto(p.prompt), mq: fs.readFileSync(path.join(process.cwd(), 'public', p.mq)) }
  })
}
