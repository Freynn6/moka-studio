import type { Metadata } from 'next'

export const metadata: Metadata = { title: '证件照', description: '上传一张正面照，换底色、按规格裁好，附 5 寸排版。' }

export default function Layout({ children }: { children: React.ReactNode }) {
  return children
}
