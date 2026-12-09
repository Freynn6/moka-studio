import { db } from '@/lib/db'
import { HttpError, ok, requireUser, route } from '@/lib/http'

const out = (w: { id: string; kind: string; title: string; data: string; coverAssetId: string | null; updatedAt: Date }) => ({
  id: w.id, kind: w.kind, title: w.title, data: JSON.parse(w.data), cover: w.coverAssetId ? `/api/assets/${w.coverAssetId}/file` : null, updatedAt: w.updatedAt,
})

export const GET = route(async () => {
  const user = await requireUser()
  const list = await db.work.findMany({ where: { userId: user.id }, orderBy: { updatedAt: 'desc' }, take: 100 })
  return ok({ works: list.map(out) })
})

export const POST = route(async (req: Request) => {
  const user = await requireUser()
  const b = (await req.json()) as { kind?: string; title?: string; data?: unknown; coverAssetId?: string }
  if (b.kind !== 'card') throw new HttpError(400, '只能手动新建模卡作品')
  const w = await db.work.create({ data: { userId: user.id, kind: 'card', title: (b.title || '未命名模卡').slice(0, 60), data: JSON.stringify(b.data ?? {}), coverAssetId: b.coverAssetId } })
  return ok({ work: out(w) }, { status: 201 })
})
