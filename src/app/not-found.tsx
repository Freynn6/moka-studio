import Link from 'next/link'

export const metadata = { title: '页面不存在' }

export default function NotFound() {
  return (
    <main className="make gut">
      <div className="empty">这个页面不存在，可能链接写错了，或者内容已经删除<Link className="btn pri" href="/">回到发现</Link></div>
    </main>
  )
}
