import { redirect } from 'next/navigation'
import { Feed } from '@/components/feed'
import { catalog } from '@/lib/catalog'

export default async function Home({ searchParams }: { searchParams: Promise<{ t?: string }> }) {
  const { t } = await searchParams
  if (t) redirect(`/t/${encodeURIComponent(t)}`) // 旧链接 /?t=xxx
  return <Feed items={catalog()} />
}
