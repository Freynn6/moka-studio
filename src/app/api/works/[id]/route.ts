import { db } from '@/lib/db'
import { HttpError, ok, requireUser, route } from '@/lib/http'
import { storage } from '@/lib/storage'

export const GET = route(async (_req: Request, ctx: { params: Promise<{ id: string }> }) => {
  const user = await requireUser()
  const { id } = await ctx.params
  const w = await db.work.findFirst({ where: { id, userId: user.id } })
  if (!w) throw new HttpError(404, '作品不存在')
  return ok({ work: { id: w.id, kind: w.kind, title: w.title, data: JSON.parse(w.data), coverAssetId: w.coverAssetId } })
})

export const PUT = route(async (req: Request, ctx: { params: Promise<{ id: string }> }) => {
  const user = await requireUser()
  const { id } = await ctx.params
  const w = await db.work.findFirst({ where: { id, userId: user.id } })
  if (!w) throw new HttpError(404, '作品不存在')
  const b = (await req.json()) as { title?: string; data?: unknown; coverAssetId?: string }
  const u = await db.work.update({
    where: { id },
    data: { ...(b.title ? { title: b.title.slice(0, 60) } : {}), ...(b.data ? { data: JSON.stringify(b.data) } : {}), ...(b.coverAssetId ? { coverAssetId: b.coverAssetId } : {}) },
  })
  return ok({ work: { id: u.id, title: u.title } })
})

// 删除作品：写真、证件照连同生成出来的图一起删；模卡只删版面（照片可能还被别的作品用）
export const DELETE = route(async (_req: Request, ctx: { params: Promise<{ id: string }> }) => {
  const user = await requireUser()
  const { id } = await ctx.params
  const w = await db.work.findFirst({ where: { id, userId: user.id } })
  if (!w) throw new HttpError(404, '作品不存在')
  const d = JSON.parse(w.data) as { assets?: string[]; grid?: string; photo?: string; sheet?: string }
  const ids = w.kind === 'card' ? [] : [...(d.assets ?? []), d.grid, d.photo, d.sheet, w.coverAssetId].filter((x): x is string => !!x)
  const assets = ids.length ? await db.asset.findMany({ where: { id: { in: ids }, userId: user.id, kind: { in: ['generated', 'idphoto', 'sheet'] } } }) : []
  await db.work.delete({ where: { id } })
  await db.asset.deleteMany({ where: { id: { in: assets.map((a) => a.id) } } })
  await Promise.all(assets.map((a) => storage.remove(a.storageKey).catch(() => {})))
  return ok({ deleted: true })
})
