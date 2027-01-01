import { useEffect, useRef, useState } from 'react'
import { AlertCircle, BookOpen, LoaderCircle, Lock, ZoomIn, ZoomOut } from 'lucide-react'
import type { PDFDocumentLoadingTask, PDFDocumentProxy, RenderTask } from 'pdfjs-dist'
import pdfWorkerUrl from 'pdfjs-dist/legacy/build/pdf.worker.min.mjs?url'
import { ebookApi, ReaderSessionExpiredError } from './ebookApi'

export function EbookReaderPage() {
  const token = new URLSearchParams(window.location.search).get('token') ?? ''
  const sessionKey = `ebook_reader_google_session:${token}`
  const [meta, setMeta] = useState<{
    title: string
    viewer_email: string
    google_client_id: string
  } | null>(null)
  const [sessionToken, setSessionToken] = useState<string>(() => {
    try {
      return window.sessionStorage.getItem(sessionKey) ?? ''
    } catch {
      return ''
    }
  })
  const [loading, setLoading] = useState(true)
  const [rendering, setRendering] = useState(false)
  const [verifyingGoogle, setVerifyingGoogle] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [doc, setDoc] = useState<PDFDocumentProxy | null>(null)
  const numPages = doc?.numPages ?? 0
  const [scale, setScale] = useState(1.25)
  const containerRef = useRef<HTMLDivElement | null>(null)
  const googleBtnRef = useRef<HTMLDivElement | null>(null)

  useEffect(() => {
    if (!token) {
      setError('Thiếu mã truy cập ebook trong đường dẫn.')
      setLoading(false)
      return
    }
    let cancelled = false
    let task: PDFDocumentLoadingTask | undefined
    setLoading(true)
    setDoc(null)
    setError(null)

    ebookApi
      .getReaderMeta(token)
      .then(async (metaData) => {
        if (cancelled) return
        setMeta(metaData)
        if (!sessionToken) return
        const [buffer, pdfjs] = await Promise.all([
          ebookApi.fetchReaderPdfBuffer(token, sessionToken),
          import('pdfjs-dist/legacy/build/pdf.mjs'),
        ])
        if (cancelled) return
        pdfjs.GlobalWorkerOptions.workerSrc = pdfWorkerUrl
        task = pdfjs.getDocument({ data: buffer })
        const pdf = await task.promise
        if (!cancelled) setDoc(pdf)
      })
      .catch((err) => {
        if (!cancelled) {
          if (err instanceof ReaderSessionExpiredError) {
            setSessionToken('')
            try {
              window.sessionStorage.removeItem(sessionKey)
            } catch {
              // Storage may be disabled.
            }
          }
          setError(err instanceof Error && err.name === 'InvalidPDFException'
            ? 'Tệp Ebook không phải PDF hợp lệ. Vui lòng liên hệ quản trị viên để kiểm tra tệp.'
            : err instanceof Error ? err.message : 'Không thể mở Ebook.')
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })

    return () => {
      cancelled = true
      if (task) void task.destroy()
    }
  }, [token, sessionToken, sessionKey])

  useEffect(() => {
    if (loading || sessionToken || !meta?.google_client_id || !googleBtnRef.current) return
    let cancelled = false

    const initGoogleButton = () => {
      const gsi = window.google?.accounts?.id
      const target = googleBtnRef.current
      if (!target || cancelled) return
      if (!gsi) {
        setError('Không thể khởi tạo xác thực Google. Vui lòng tải lại trang.')
        return
      }
      target.innerHTML = ''
      gsi.initialize({
        client_id: meta.google_client_id,
        callback: async (response) => {
          if (!response.credential) return
          setVerifyingGoogle(true)
          setError(null)
          try {
            const res = await ebookApi.verifyReaderGoogle(token, response.credential)
            try {
              window.sessionStorage.setItem(sessionKey, res.reader_session_token)
            } catch {
              // Ignore storage errors
            }
            setSessionToken(res.reader_session_token)
          } catch (err) {
            setError(
              err instanceof Error
                ? err.message
                : 'Tài khoản Google không khớp với email đã mua Ebook.'
            )
          } finally {
            setVerifyingGoogle(false)
          }
        },
      })
      gsi.renderButton(target, {
        theme: 'outline',
        size: 'large',
        text: 'continue_with',
        shape: 'pill',
        width: target.clientWidth,
      })
    }

    if (window.google?.accounts?.id) {
      initGoogleButton()
      return
    }
    const script = document.createElement('script')
    script.src = 'https://accounts.google.com/gsi/client'
    script.async = true
    script.defer = true
    script.onload = initGoogleButton
    script.onerror = () => {
      if (!cancelled) setError('Không tải được nút xác thực Google. Vui lòng kiểm tra kết nối.')
    }
    document.head.appendChild(script)
    return () => {
      cancelled = true
    }
  }, [loading, sessionToken, meta, token, sessionKey])

  useEffect(() => {
    const container = containerRef.current
    if (loading || !doc || !container) return

    let cancelled = false
    let activeRender: RenderTask | undefined
    setRendering(true)
    container.innerHTML = ''

    const renderPages = async () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2)
      for (let pageNum = 1; pageNum <= numPages; pageNum += 1) {
        if (cancelled) return
        const page = await doc.getPage(pageNum)
        if (cancelled) return
        const viewport = page.getViewport({ scale })

        const wrapper = document.createElement('div')
        wrapper.className =
          'relative mx-auto overflow-hidden rounded-lg bg-white shadow-2xl'
        wrapper.style.width = `${Math.floor(viewport.width)}px`
        wrapper.style.height = `${Math.floor(viewport.height)}px`

        const canvas = document.createElement('canvas')
        canvas.width = Math.floor(viewport.width * dpr)
        canvas.height = Math.floor(viewport.height * dpr)
        canvas.style.width = `${Math.floor(viewport.width)}px`
        canvas.style.height = `${Math.floor(viewport.height)}px`
        canvas.className = 'block pointer-events-none select-none'

        activeRender = page.render({ canvas, viewport, transform: [dpr, 0, 0, dpr, 0, 0] })
        await activeRender.promise
        activeRender = undefined
        if (cancelled) return
        wrapper.appendChild(canvas)
        container.appendChild(wrapper)
      }
    }

    void renderPages().catch(() => {
      if (!cancelled) setError('Không thể hiển thị trang sách. Vui lòng thử lại.')
    }).finally(() => {
      if (!cancelled) setRendering(false)
    })

    return () => {
      cancelled = true
      activeRender?.cancel()
    }
  }, [doc, loading, numPages, scale])

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && ['s', 'p', 'c', 'u', 'a'].includes(e.key.toLowerCase())) {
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
      onDragStart={(e) => e.preventDefault()}
    >
      <header className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-b border-slate-700 bg-slate-950 px-5 py-3">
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

        <div className="flex items-center gap-2">
          {numPages > 0 && (
            <div className="flex items-center gap-1 rounded-full bg-slate-800 px-2 py-1 text-xs text-slate-200">
              <button
                type="button"
                onClick={() => setScale((s) => Math.max(0.75, Number((s - 0.15).toFixed(2))))}
                aria-label="Thu nhỏ"
                className="cursor-pointer rounded-full p-1 hover:bg-slate-700"
              >
                <ZoomOut className="size-3.5" />
              </button>
              <span className="min-w-[46px] text-center font-semibold">
                {Math.round(scale * 100)}%
              </span>
              <button
                type="button"
                onClick={() => setScale((s) => Math.min(2.2, Number((s + 0.15).toFixed(2))))}
                aria-label="Phóng to"
                className="cursor-pointer rounded-full p-1 hover:bg-slate-700"
              >
                <ZoomIn className="size-3.5" />
              </button>
              <span className="mx-1 text-slate-600">|</span>
              <span className="pr-1.5 text-[11px] text-slate-300">{numPages} trang</span>
            </div>
          )}

          <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-slate-800 px-3 py-1 text-[11px] font-semibold text-slate-300">
            <Lock className="size-3" /> Chỉ đọc trên web
          </span>
        </div>
      </header>

      <main className="relative flex-1 overflow-y-auto bg-slate-800 px-4 py-6">
        {loading || (sessionToken && !doc && !error) ? (
          <div className="flex h-full items-center justify-center gap-2 text-sm text-slate-300">
            <LoaderCircle className="size-5 animate-spin" />
            Đang mở ebook...
          </div>
        ) : !sessionToken ? (
          <div className="flex h-full items-center justify-center p-6">
            <div className="flex max-w-md flex-col items-center gap-4 rounded-2xl border border-slate-700 bg-slate-900 p-6 text-center text-sm text-slate-200 shadow-2xl">
              <Lock className="size-8 text-[#C8102E]" />
              <div>
                <h2 className="text-base font-bold text-white">Xác nhận tài khoản Google</h2>
                <p className="mt-1 text-xs text-slate-400">
                  Vui lòng chọn đúng tài khoản Google đã đăng ký mua Ebook để mở đọc.
                </p>
              </div>
              {error && (
                <div className="flex w-full items-center gap-2 rounded-xl border border-rose-500/40 bg-rose-950/60 p-3 text-left text-xs text-rose-200">
                  <AlertCircle className="size-4 shrink-0 text-rose-400" />
                  <span>{error}</span>
                </div>
              )}
              {verifyingGoogle && (
                <div className="flex items-center gap-2 text-xs text-slate-300">
                  <LoaderCircle className="size-4 animate-spin" />
                  Đang kiểm tra email Google...
                </div>
              )}
              <div
                ref={googleBtnRef}
                hidden={verifyingGoogle}
                className="w-full max-w-[320px] overflow-hidden rounded-full [&_iframe]:max-w-none"
              />
              {error && <button type="button" className="underline" onClick={() => window.location.reload()}>Thử lại</button>}
            </div>
          </div>
        ) : error ? (
          <div className="flex h-full items-center justify-center p-6">
            <div role="alert" className="flex max-w-md flex-col items-center gap-4 rounded-2xl border border-rose-500/40 bg-rose-950/60 p-6 text-center text-sm text-rose-100">
              <AlertCircle className="size-6 shrink-0 text-rose-400" />
              <span>{error}</span>
              <button type="button" className="underline" onClick={() => window.location.reload()}>Thử lại</button>
            </div>
          </div>
        ) : (
          <>
            {rendering && (
              <div className="mb-4 flex items-center justify-center gap-2 text-xs text-slate-300">
                <LoaderCircle className="size-4 animate-spin" />
                Đang hiển thị các trang sách...
              </div>
            )}
            <div ref={containerRef} className="space-y-5 pb-8" />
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
