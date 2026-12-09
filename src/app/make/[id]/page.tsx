import type { Metadata } from 'next'
import { Making } from '@/components/making'
import { catalog } from '@/lib/catalog'

export const metadata: Metadata = { title: '我的这组照片' }

export default async function MakePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  return <Making id={id} items={catalog()} />
}
