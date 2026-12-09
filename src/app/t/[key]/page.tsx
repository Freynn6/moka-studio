import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { TemplatePage } from '@/components/feed'
import { catalog } from '@/lib/catalog'
import { swapInfo } from '@/lib/poses'

export async function generateMetadata({ params }: { params: Promise<{ key: string }> }): Promise<Metadata> {
  const { key } = await params
  const t = catalog().find((x) => x.key === key)
  return t ? { title: t.name, description: t.blurb } : { title: '找不到这个模板' }
}

export default async function TemplateRoute({ params }: { params: Promise<{ key: string }> }) {
  const { key } = await params
  const all = catalog()
  const t = all.find((x) => x.key === key)
  if (!t) notFound()
  // 同类优先、有示例图优先
  const more = all.filter((x) => x.key !== key).sort((a, b) => Number(b.cat.some((c) => t.cat.includes(c))) - Number(a.cat.some((c) => t.cat.includes(c)))).slice(0, 4)
  return <TemplatePage t={t} more={more} swap={t.swappable ? swapInfo(key) : null} />
}
