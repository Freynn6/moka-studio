// 本地开发用的进程内队列：任务状态全部落库，重启后会接着跑 queued 的任务。
// 生产换 BullMQ：enqueue 改成 queue.add，runOne 原样放进 BullMQ Worker 的处理函数。
import { db } from '../db'
import { HANDLERS, UserFacingError } from './handlers'

const CONCURRENCY = Number(process.env.JOB_CONCURRENCY || 2)

type State = { running: number; pending: string[]; booted: boolean }
const g = globalThis as unknown as { __mokaQueue?: State }
const st: State = (g.__mokaQueue ??= { running: 0, pending: [], booted: false })

async function boot() {
  if (st.booted) return
  st.booted = true
  // 上次进程退出时没跑完的任务：running 的标记失败（可能已部分调用模型），queued 的继续
  await db.job.updateMany({ where: { status: 'running' }, data: { status: 'failed', error: '服务重启，任务中断，请重试', finishedAt: new Date() } })
  const left = await db.job.findMany({ where: { status: 'queued' }, orderBy: { createdAt: 'asc' }, select: { id: true } })
  st.pending.push(...left.map((j) => j.id))
}

/** 服务重启后，第一次有人查进度或提交任务时恢复 queued 的任务 */
export async function resume() {
  await boot()
  pump()
}

export async function enqueue(jobId: string) {
  await boot() // 启动时会把库里 queued 的任务（可能包括这一个）放进队列
  if (!st.pending.includes(jobId)) st.pending.push(jobId)
  pump()
}

/** 排在这个任务前面的数量，前端显示排队位置 */
export function positionOf(jobId: string) {
  const i = st.pending.indexOf(jobId)
  return i < 0 ? 0 : i // 前面还有几个，不算自己
}

function pump() {
  while (st.running < CONCURRENCY && st.pending.length) {
    const id = st.pending.shift()!
    st.running++
    runOne(id).finally(() => {
      st.running--
      pump()
    })
  }
}

export async function runOne(id: string) {
  // 原子地认领：只有把 queued 改成 running 的那一次才继续，避免同一任务被跑两遍（重复调用模型、重复扣费）
  const claimed = await db.job.updateMany({ where: { id, status: 'queued' }, data: { status: 'running', startedAt: new Date() } })
  if (claimed.count !== 1) return
  const job = await db.job.findUnique({ where: { id } })
  if (!job) return
  try {
    const handler = HANDLERS[job.type]
    if (!handler) throw new Error(`unknown job type ${job.type}`)
    const output = await handler(job)
    await db.job.update({ where: { id }, data: { status: 'succeeded', output: JSON.stringify(output), finishedAt: new Date() } })
  } catch (e) {
    console.error(`[job ${id}]`, e)
    const msg = e instanceof UserFacingError ? e.message : '处理失败了，这次不计入额度，请稍后重试'
    await db.job.update({ where: { id }, data: { status: 'failed', error: msg, finishedAt: new Date() } })
  }
}
