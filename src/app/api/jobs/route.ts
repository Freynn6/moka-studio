import { z } from 'zod'
import { db } from '@/lib/db'
import { HttpError, ok, requireUser, route } from '@/lib/http'
import { assertQuota } from '@/lib/quota'
import { enqueue } from '@/lib/jobs/queue'
import { BACKDROPS, CREATIVE_STYLES, ID_BACKGROUNDS, ID_SPECS, styleByKey } from '@/lib/config'
import { STYLES, canSwap, hasSwap, swapName, styleByKey as poseStyle } from '@/lib/poses'

/** 换姿势只能换成这个场景允许的；风格写真至少选 1 个、最多 6 个，且序号要在这个风格里 */
function checkPoses(i: { style: string; poses?: Record<string, string>; pick?: number[] }) {
  const st = poseStyle(i.style)
  if (st) {
    const pick = [...new Set(i.pick ?? [])]
    if (!pick.length) throw new HttpError(400, '先选至少 1 个姿势')
    if (pick.some((x) => x >= st.poses.length)) throw new HttpError(400, '姿势不存在')
    i.pick = pick
    return
  }
  delete i.pick
  if (!i.poses) return
  if (!hasSwap(i.style)) throw new HttpError(400, '这个模板不支持换姿势')
  for (const [k, v] of Object.entries(i.poses)) if (!canSwap(i.style, Number(k), v)) throw new HttpError(400, '这个姿势在这个场景里拍不了')
}

type CreativeInput = { style: string; poses?: Record<string, string>; pick?: number[] }
/** 排队时就写好张数和每张的名字，生成页不用等开拍才知道拍什么 */
function queuedOutput(i: CreativeInput) {
  const st = poseStyle(i.style)
  const names = st ? (i.pick ?? []).map((k) => st.poses[k].name)
    : (styleByKey(i.style)?.shots ?? []).map((sh, k) => (i.poses?.[k] && swapName(i.style, k, i.poses[k])) || sh.name)
  return JSON.stringify({ shots: names.map(() => null), total: names.length, names })
}

const Body = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('idphoto'),
    assetId: z.string(),
    spec: z.enum(ID_SPECS.map((s) => s.key) as [string, ...string[]]),
    bg: z.enum(Object.keys(ID_BACKGROUNDS) as [string, ...string[]]),
    beauty: z.boolean().default(true),
  }),
  z.object({
    type: z.literal('retouch'),
    assetIds: z.array(z.string()).min(1).max(9),
    backdrop: z.enum(Object.keys(BACKDROPS) as [string, ...string[]]),
    level: z.enum(['natural', 'light']).default('natural'),
  }),
  z.object({
    type: z.literal('creative'),
    assetId: z.string(),
    style: z.enum([...CREATIVE_STYLES.map((s) => s.key), ...STYLES.map((s) => s.key)] as [string, ...string[]]),
    /** 配方换姿势：第几张 → 姿势 id */
    poses: z.record(z.string().regex(/^\d$/), z.string().max(60)).optional(),
    /** 风格写真：选中的姿势序号 */
    pick: z.array(z.number().int().min(0).max(19)).min(1).max(6).optional(),
    options: z.record(z.string().max(20), z.string().max(20)).optional(),
    name: z.object({ en: z.string().max(40), cn: z.string().max(12) }).optional(),
  }),
])

export const POST = route(async (req: Request) => {
  const user = await requireUser()
  const parsed = Body.safeParse(await req.json())
  if (!parsed.success) throw new HttpError(400, '参数不对')
  const { type, ...input } = parsed.data
  if (type === 'creative') checkPoses(input as { style: string; poses?: Record<string, string>; pick?: number[] })
  // 照片必须是自己的、还在的，否则提交前就拦下（不用等到排队后才失败）
  const ids = 'assetIds' in input ? input.assetIds : [(input as { assetId: string }).assetId]
  const mine = await db.asset.count({ where: { id: { in: ids }, userId: user.id } })
  if (mine !== new Set(ids).size) throw new HttpError(400, '找不到这张照片，可能已过期，请重新上传')
  const units =
    type === 'retouch' ? (input as { assetIds: string[] }).assetIds.length
    // 风格写真：选 4 张以内算 1 份，5–6 张算 2 份（和前端一致）
    : type === 'creative' ? (poseStyle((input as { style: string }).style) ? ((input as { pick: number[] }).pick.length <= 4 ? 1 : 2) : styleByKey((input as { style: string }).style)?.units ?? 2)
    : 1
  await assertQuota(user.id, type, units)
  const job = await db.job.create({ data: { userId: user.id, type, units, input: JSON.stringify(input), output: type === 'creative' ? queuedOutput(input as CreativeInput) : undefined } })
  await enqueue(job.id)
  return ok({ job: { id: job.id, status: job.status } }, { status: 201 })
})

/** 进行中的创意任务，「我的」里显示“正在拍” */
export const GET = route(async () => {
  const user = await requireUser()
  const list = await db.job.findMany({ where: { userId: user.id, type: 'creative', status: { in: ['queued', 'running'] } }, orderBy: { createdAt: 'desc' }, take: 10 })
  return ok({ jobs: list.map((j) => ({ id: j.id, style: (JSON.parse(j.input) as { style: string }).style, output: j.output ? JSON.parse(j.output) : null })) })
})
