'use client'
import Link from 'next/link'

export default function ErrorPage({ reset }: { error: Error; reset: () => void }) {
  return (
    <main className="make gut">
      <div className="empty" role="alert">
        页面出了点问题，你的照片和作品都还在
        <div className="row" style={{ justifyContent: 'center' }}>
          <button className="btn pri" onClick={reset}>再试一次</button>
          <Link className="btn" href="/">回到发现</Link>
        </div>
      </div>
    </main>
  )
}
