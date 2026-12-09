// 三类任务的处理逻辑。只在 Worker 里运行。
import { db } from '../db'
import { storage } from '../storage'
import { saveAsset } from '../assets'
import { matting } from '../providers/matting'
import { imageModel, ModerationError, ServiceDownError } from '../providers/image-model'
import { canSwap, stylePlan, styleByKey as poseStyle, swappedShot } from '../poses'
import { applyOverlay, backdropSvg, composeGrid, composeIdPhoto, composeSheet, markAigc, placeOnBackground } from '../imaging'
import { BACKDROPS, ID_BACKGROUNDS, ID_SPECS, buildPrompt, styleByKey, type Backdrop, type IdBackground } from '../config'

type Job = { id: string; userId: string; type: string; input: string }

/** 一份创意任务里同时向模型发出的请求数（Sumone 单张约 60–110 秒） */
const SHOT_CONCURRENCY = Number(process.env.SHOT_CONCURRENCY || 2)

/** 用户能看懂的错误 */
export class UserFacingError extends Error {}

async function source(userId: string, assetId: string) {
  const a = await db.asset.findFirst({ where: { id: assetId, userId } })
  if (!a) throw new UserFacingError('找不到这张照片，可能已过期，请重新上传')
  return storage.get(a.storageKey)
}

/** 记录每次模型调用，算成本和稳定性 */
async function logged<T>(jobId: string, provider: string, op: string, images: number, fn: () => Promise<T>) {
  const t0 = Date.now()
  try {
    const r = await fn().catch((e) => {
      if (e instanceof ModerationError) throw new UserFacingError('这张照片或风格没通过模型的内容审核，请换一张照片再试')
      if (e instanceof ServiceDownError) throw new UserFacingError('出图服务暂时不可用，这次不计入额度，请稍后再试')
      throw e
    })
    await db.modelCall.create({ data: { jobId, provider, op, images, ok: true, latencyMs: Date.now() - t0 } })
    return r
  } catch (e) {
    await db.modelCall.create({ data: { jobId, provider, op, images, ok: false, latencyMs: Date.now() - t0, error: String((e as Error).message).slice(0, 500) } })
    throw e
  }
}

export async function runIdPhoto(job: Job) {
  const input = JSON.parse(job.input) as { assetId: string; spec: string; bg: IdBackground; beauty: boolean }
  const spec = ID_SPECS.find((s) => s.key === input.spec)
  if (!spec) throw new UserFacingError('不支持的规格')
  const img = await source(job.userId, input.assetId)
  const m = matting()
  const cutout = await logged(job.id, m.name, 'matting', 1, () => m.removeBackground(img))
  const face = await m.detectFace(img, cutout).catch((e) => { if (/多张脸/.test((e as Error).message)) throw new UserFacingError((e as Error).message); throw e })
  if (!face) throw new UserFacingError('没有识别到人脸，请换一张正脸、光线均匀的照片')
  const photo = await composeIdPhoto(cutout, face, spec, ID_BACKGROUNDS[input.bg].hex, input.beauty)
  const sheet = await composeSheet(photo, spec)
  const pa = await saveAsset(job.userId, photo, 'idphoto', { meta: { spec: spec.key, bg: input.bg } })
  const sa = await saveAsset(job.userId, sheet, 'sheet', { meta: { spec: spec.key, bg: input.bg } })
  await db.work.create({
    data: { userId: job.userId, kind: 'idphoto', title: `${spec.name}${ID_BACKGROUNDS[input.bg].name}证件照`, coverAssetId: pa.id, data: JSON.stringify({ photo: pa.id, sheet: sa.id, spec: spec.key, bg: input.bg }) },
  })
  return { photoAssetId: pa.id, sheetAssetId: sa.id, bytes: photo.length }
}

export async function runRetouch(job: Job) {
  const input = JSON.parse(job.input) as { assetIds: string[]; backdrop: Backdrop; level: 'natural' | 'light' }
  const bd = BACKDROPS[input.backdrop] ?? BACKDROPS.grey
  const m = matting(), model = imageModel()
  const prompt =
    '统一光线和色调，像同一场棚拍；去除杂物；' +
    (input.level === 'light' ? '轻度修饰皮肤瑕疵；' : '保留痣、雀斑等个人特征；') +
    '不得改变五官、脸型、身材比例和发型。'
  const results: { source: string; assetId: string }[] = []
  for (const id of input.assetIds) {
    const img = await source(job.userId, id)
    const cutout = await logged(job.id, m.name, 'matting', 1, () => m.removeBackground(img))
    const placed = input.backdrop ? await placeOnBackground(cutout, (w, h) => backdropSvg(w, h, bd.top, bd.mid)) : img
    const edited = await logged(job.id, model.name, 'edit', 1, () => model.edit({ image: placed, prompt }))
    const a = await saveAsset(job.userId, await markAigc(edited, job.id), 'retouched', { aigc: true, meta: { source: id, backdrop: input.backdrop } })
    results.push({ source: id, assetId: a.id })
  }
  return { results }
}

export async function runCreative(job: Job) {
  const input = JSON.parse(job.input) as { assetId: string; style: string; options?: Record<string, string>; name?: { en: string; cn: string }; poses?: Record<string, string>; pick?: number[] }
  const ps = poseStyle(input.style)
  // 风格写真没有自己的配方对象：借一个最小的套系外壳，分镜由选中的姿势决定
  const style = ps
    ? { key: ps.key, name: ps.name, group: 'set' as const, aspect: [3, 4] as [number, number], units: 2, shots: (input.pick ?? []).map((i) => ({ name: ps.poses[i].name })), mockBg: [['#e9e4db', '#a39b8e']] as [string, string][], mono: false, warm: false, overlay: undefined }
    : styleByKey(input.style)
  if (!style) throw new UserFacingError('不支持的风格')
  // 每一张的提示词和额外参考图（姿势白模，作为 image 2）
  const plan: { name: string; prompt: string; refs: Buffer[] }[] = ps
    ? stylePlan(ps.key, input.pick ?? []).map((p) => ({ name: p.name, prompt: p.prompt, refs: [p.mq] }))
    : style.shots.map((sh, i) => {
        const pid = input.poses?.[String(i)]
        if (pid && canSwap(style.key, i, pid)) { const s = swappedShot(style.key, i, pid); return { name: s.name, prompt: s.prompt, refs: s.mq ? [s.mq] : [] } }
        return { name: sh.name, prompt: buildPrompt(style as Parameters<typeof buildPrompt>[0], input.options, (style as Parameters<typeof buildPrompt>[0]).shots[i]), refs: [] }
      })
  const img = await source(job.userId, input.assetId)
  const model = imageModel()
  const long = 1440
  const [aw, ah] = style.aspect
  const width = aw >= ah ? long : Math.round((long * aw) / ah)
  const height = aw >= ah ? Math.round((long * ah) / aw) : long
  const hints = { bg: style.mockBg, mono: style.mono, warm: style.warm }
  const name = input.name ?? { en: 'Your Name', cn: '你的名字' }

  // 配方的每个分镜出 1 张：单张风格 4 个分镜，套系 9 个。同时跑 SHOT_CONCURRENCY 个。
  // 每出一张立刻保存并写进任务进度，前端可以一张张显示；
  // 单个分镜失败不拖垮整组：先跑完其余分镜，失败的最后按顺序补跑一次。
  const n = plan.length
  if (!n) throw new UserFacingError('先选至少 1 个姿势')
  const raw: (Buffer | null)[] = new Array(n).fill(null)
  const shots: (string | null)[] = new Array(n).fill(null)
  let lastErr: unknown
  let stopped = false
  let saving = Promise.resolve()
  const report = () => (saving = saving.then(async () => {
    await db.job.update({ where: { id: job.id }, data: { output: JSON.stringify({ shots, total: n, names: plan.map((p) => p.name) }) } })
  }))
  const shoot = async (i: number) => {
    try {
      const { prompt, refs } = plan[i]
      const r = await logged(job.id, model.name, 'generate', 1, () =>
        model.generate({ prompt, reference: img, extraRefs: refs, count: 1, width, height, seed: i, hints: { ...hints, variant: i } }),
      )
      raw[i] = r[0]
      const withText = await applyOverlay(r[0], style.overlay, i, name)
      const a = await saveAsset(job.userId, await markAigc(withText, `${job.id}-${i}`), 'generated', { aigc: true, meta: { style: style.key, variant: i, shot: plan[i].name, source: input.assetId } })
      shots[i] = a.id
      await report()
    } catch (e) {
      lastErr = e
      if (e instanceof UserFacingError) stopped = true // 审核不过或服务不可用：补跑没用，剩下的不再拍（已开始的那张跑完）
    }
  }
  await report()
  let next = 0
  const worker = async () => { while (next < n && !stopped) await shoot(next++) }
  // 等所有在跑的分镜都结束，避免任务已判失败后还有分镜在调模型、写进度
  await Promise.all(Array.from({ length: Math.min(SHOT_CONCURRENCY, n) }, worker))
  if (!stopped) for (let i = 0; i < n; i++) if (!shots[i]) await shoot(i)
  await saving
  const ids = shots.filter((x): x is string => !!x)
  const missing = shots.flatMap((x, i) => (x ? [] : [plan[i].name]))
  if (!ids.length) throw lastErr ?? new Error('没有生成成功的图')

  let gridId: string | undefined
  if (style.group === 'set' && !missing.length && n === 9) {
    const cell = 480
    const grid = await composeGrid(raw as Buffer[], cell, Math.round((cell * height) / width))
    gridId = (await saveAsset(job.userId, await markAigc(grid, `${job.id}-grid`), 'generated', { aigc: true, meta: { style: style.key, grid: true } })).id
  }
  await db.work.create({
    data: { userId: job.userId, kind: 'creative', title: style.name, coverAssetId: gridId ?? ids[0], data: JSON.stringify({ style: style.key, assets: ids, grid: gridId, missing, options: input.options, poses: input.poses, pick: input.pick, source: input.assetId, jobId: job.id }) },
  })
  // 有没拍成的：按比例退额度（四舍五入），坏了一半以上才会退到整份
  let refunded = 0
  if (missing.length) {
    const { units } = await db.job.findUniqueOrThrow({ where: { id: job.id }, select: { units: true } })
    refunded = Math.min(units, Math.round((units * missing.length) / n))
    if (refunded) await db.job.update({ where: { id: job.id }, data: { units: units - refunded } })
  }
  return { assetIds: ids, shots, total: n, names: plan.map((p) => p.name), gridId, missing, refunded }
}

export const HANDLERS: Record<string, (j: Job) => Promise<unknown>> = {
  idphoto: runIdPhoto,
  retouch: runRetouch,
  creative: runCreative,
}
