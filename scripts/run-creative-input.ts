// 开发用：用完整 input 直接跑创意任务（不走接口和额度），用法：
// IMAGE_PROVIDER=mock npx tsx --env-file=.env scripts/run-creative-input.ts '<input json>'
import { db } from '../src/lib/db'
import { runOne } from '../src/lib/jobs/queue'

async function main() {
  const input = JSON.parse(process.argv[2])
  // 必须明确指定测试账号的照片，避免误用真实用户的照片
  if (!input.assetId) throw new Error('input 里要带 assetId（测试账号的照片）')
  const asset = await db.asset.findUniqueOrThrow({ where: { id: input.assetId } })
  const job = await db.job.create({ data: { userId: asset.userId, type: 'creative', units: 0, input: JSON.stringify(input) } })
  await runOne(job.id)
  const done = await db.job.findUniqueOrThrow({ where: { id: job.id } })
  const calls = await db.modelCall.findMany({ where: { jobId: job.id }, select: { ok: true, error: true } })
  console.log(process.env.IMAGE_PROVIDER, done.status, done.error ?? '', done.output ?? '')
  console.log('calls', calls.length, calls.filter((c) => !c.ok).map((c) => c.error?.slice(0, 120)))
}
main().finally(() => db.$disconnect())
