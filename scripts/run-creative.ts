// 开发用：直接跑一个创意出图任务（不走接口和额度），用法：
// npx tsx --env-file=.env scripts/run-creative.ts <assetId> <styleKey> [options-json]
import { db } from '../src/lib/db'
import { runOne } from '../src/lib/jobs/queue'

async function main() {
  const [assetId, style, opts] = process.argv.slice(2)
  const asset = await db.asset.findUniqueOrThrow({ where: { id: assetId } })
  const input = { assetId, style, options: opts ? JSON.parse(opts) : undefined }
  const job = await db.job.create({ data: { userId: asset.userId, type: 'creative', units: 0, input: JSON.stringify(input) } })
  console.log('job', job.id, new Date().toISOString())
  const t0 = Date.now()
  await runOne(job.id)
  const done = await db.job.findUniqueOrThrow({ where: { id: job.id } })
  const calls = await db.modelCall.findMany({ where: { jobId: job.id }, select: { ok: true, latencyMs: true, error: true } })
  console.log(done.status, done.error ?? '', done.output ?? '')
  console.log('elapsed', Math.round((Date.now() - t0) / 1000), 's; calls', calls.map((c) => `${c.ok ? 'ok' : 'FAIL'}:${Math.round(c.latencyMs / 1000)}s${c.error ? ' ' + c.error.slice(0, 120) : ''}`).join(' | '))
}
main().finally(() => db.$disconnect())
