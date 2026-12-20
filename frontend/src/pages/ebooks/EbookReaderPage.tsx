import { useEffect, useState } from 'react'
import { AlertCircle, BookOpen, LoaderCircle, Lock } from 'lucide-react'
import { ebookApi } from './ebookApi'

export function EbookReaderPage() {
  const token = new URLSearchParams(window.location.search).get('token') ?? ''
  const [meta, setMeta] = useState<{ title: string; viewer_email: string } | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (!token) {
      setError('Thiếu mã truy cập ebook trong đường dẫn.')
      setLoading(false)
      return
    }
    ebookApi
      .getReaderMeta(token)
      .then((data) => setMeta(data))
      .catch((err) =>
        setError(err instanceof Error ? err.message : 'Liên kết đọc ebook không hợp lệ.')
      )
      .finally(() => setLoading(false))
  }, [token])

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && ['s', 'p', 'c', 'u'].includes(e.key.toLowerCase())) {
        e.preventDefault()
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [])

  return (
    <div
      className="flex h-screen flex-col bg-slate-900 text-white select-none"
      onContextMenu={(e) => e.preventDefault()}
      onCopy={(e) => e.preventDefault()}
      onCut={(e) => e.preventDefault()}
    >
      <header className="flex shrink-0 items-center justify-between border-b border-slate-700 bg-slate-950 px-5 py-3">
        <div className="flex min-w-0 items-center gap-2.5">
          <BookOpen className="size-5 shrink-0 text-[#C8102E]" />
          <div className="min-w-0">
            <h1 className="truncate text-sm font-bold">
              {meta?.title || 'Trình đọc ebook trực tuyến'}
            </h1>
            {meta?.viewer_email && (
              <p className="truncate text-[11px] text-slate-400">
                Bản đọc riêng cho: {meta.viewer_email}
              </p>
            )}
          </div>
        </div>
        <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-slate-800 px-3 py-1 text-[11px] font-semibold text-slate-300">
          <Lock className="size-3" /> Chỉ đọc trên web
        </span>
      </header>

      <main className="relative flex-1 overflow-hidden">
        {loading ? (
          <div className="flex h-full items-center justify-center gap-2 text-sm text-slate-300">
            <LoaderCircle className="size-5 animate-spin" />
            Đang mở ebook...
          </div>
        ) : error ? (
          <div className="flex h-full items-center justify-center p-6">
            <div className="flex max-w-md items-center gap-3 rounded-2xl border border-rose-500/40 bg-rose-950/60 p-5 text-sm text-rose-100">
              <AlertCircle className="size-5 shrink-0" />
              <span>{error}</span>
            </div>
          </div>
        ) : (
          <>
            <iframe
              title={meta?.title || 'Ebook Reader'}
              src={ebookApi.getReaderStreamUrl(token)}
              className="h-full w-full border-0 bg-slate-800"
            />
            {meta?.viewer_email && (
              <div className="pointer-events-none fixed inset-0 flex items-center justify-center overflow-hidden opacity-10">
                <p className="-rotate-24 text-2xl font-black tracking-widest text-white sm:text-4xl">
                  {meta.viewer_email}
                </p>
              </div>
            )}
          </>
        )}
      </main>
    </div>
  )
}
