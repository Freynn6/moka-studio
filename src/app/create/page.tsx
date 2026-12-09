import { redirect } from 'next/navigation'

// 创意出图并入「发现」：旧链接 /create?style=xxx 跳到对应模板
export default async function CreateRedirect({ searchParams }: { searchParams: Promise<{ style?: string }> }) {
  const { style } = await searchParams
  redirect(style ? `/t/${encodeURIComponent(style)}` : '/')
}
