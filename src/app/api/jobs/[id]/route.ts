import { db } from '@/lib/db'
import { HttpError, ok, requireUser, route } from '@/lib/http'
import { positionOf, resume } from '@/lib/jobs/queue'

export const GET = route(async (_req: Request, ctx: { params: Promise<{ id: string }> }) => {
  const user = await requireUser()
  await resume()
  const { id } = await ctx.params
  const j = await db.job.findFirst({ where: { id, userId: user.id } })
  if (!j) throw new HttpError(404, '任务不存在')
  return ok({
    job: {
      id: j.id,
      type: j.type,
      status: j.status,
      position: j.status === 'queued' ? positionOf(j.id) : 0,
      input: j.type === 'creative' ? (({ style, options, pick, poses }) => ({ style, options, pick, poses }))(JSON.parse(j.input)) : null,
      output: j.output ? JSON.parse(j.output) : null,
      createdAt: j.createdAt,
      error: j.error,
    },
  })
})
