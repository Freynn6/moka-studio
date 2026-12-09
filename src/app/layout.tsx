import type { Metadata } from 'next'
import { Archivo, Fraunces, Inter } from 'next/font/google'
import { AppProvider } from '@/components/app'
import './globals.css'

const archivo = Archivo({ subsets: ['latin'], axes: ['wdth'], variable: '--font-archivo', display: 'swap' })
const fraunces = Fraunces({ subsets: ['latin'], style: ['italic'], weight: ['400', '500'], variable: '--font-fraunces', display: 'swap' })
const inter = Inter({ subsets: ['latin'], variable: '--font-inter', display: 'swap' })

export const metadata: Metadata = {
  title: { default: 'MOKA 模卡工坊 · 一张照片拍写真、做模卡和证件照', template: '%s · MOKA 模卡工坊' },
  description: '一张人像照，做证件照、专业模卡和创意大片。',
}

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="zh-CN" className={`${archivo.variable} ${inter.variable} ${fraunces.variable}`}>
      <body>
        <AppProvider>{children}</AppProvider>
      </body>
    </html>
  )
}
