import { db } from '@/lib/db'
import { HttpError, ok, requireUser, route } from '@/lib/http'
import { normalizeUpload } from '@/lib/imaging'
import { publicAsset, saveAsset } from '@/lib/assets'
import { UPLOAD_MAX_BYTES } from '@/lib/config'

/** 上传一张照片。需要用户已勾选人脸信息处理同意（前端带 consent=1）。 */
export const POST = route(async (req: Request) => {
  const user = await requireUser()
  const form = await req.formData()
  if (form.get('consent') !== '1') throw new HttpError(400, '请先同意人脸信息处理说明')
  const file = form.get('file')
  if (!(file instanceof File)) throw new HttpError(400, '没有收到文件')
  if (file.size > UPLOAD_MAX_BYTES) throw new HttpError(400, '图片不能超过 20MB')
  let norm
  try {
    norm = await normalizeUpload(Buffer.from(await file.arrayBuffer()))
  } catch {
    throw new HttpError(400, '这张图片打不开，请换 JPG 或 PNG')
  }
  // TODO 生产：这里调用内容安全接口审核图片
  const a = await saveAsset(user.id, norm.buf, 'upload', { meta: { name: file.name.slice(0, 60) } })
  return ok({ asset: publicAsset(a) })
})

/** 列出我的图片，可按 kind 过滤（逗号分隔） */
export const GET = route(async (req: Request) => {
  const user = await requireUser()
  const kinds = new URL(req.url).searchParams.get('kind')?.split(',').filter(Boolean)
  const list = await db.asset.findMany({
    where: { userId: user.id, ...(kinds?.length ? { kind: { in: kinds } } : {}), OR: [{ expiresAt: null }, { expiresAt: { gt: new Date() } }] },
    orderBy: { createdAt: 'desc' },
    take: 200,
  })
  return ok({ assets: list.map(publicAsset) })
})
