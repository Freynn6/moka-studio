import { HttpError, requireUser, route } from '@/lib/http'
import { loadOwnedAsset } from '@/lib/assets'

export const GET = route(async (req: Request, ctx: { params: Promise<{ id: string }> }) => {
  const user = await requireUser()
  const { id } = await ctx.params
  const r = await loadOwnedAsset(user.id, id)
  if (!r) throw new HttpError(404, '图片不存在')
  const dl = new URL(req.url).searchParams.get('download')
  return new Response(new Uint8Array(r.buf), {
    headers: {
      'content-type': r.asset.mime,
      'cache-control': 'private, max-age=86400',
      ...(dl ? { 'content-disposition': `attachment; filename="moka-${id.slice(-8)}.${r.asset.mime === 'image/png' ? 'png' : 'jpg'}"` } : {}),
    },
  })
})
