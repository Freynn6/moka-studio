import type { Metadata } from 'next'

export const metadata: Metadata = { title: '我的作品', description: '你做过的写真、模卡和证件照。' }

export default function Layout({ children }: { children: React.ReactNode }) {
  return children
}
