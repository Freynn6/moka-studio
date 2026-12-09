import type { Metadata } from 'next'

export const metadata: Metadata = { title: '做模卡', description: '选版式、放照片、填资料，导出可印刷的模卡。' }

export default function Layout({ children }: { children: React.ReactNode }) {
  return children
}
