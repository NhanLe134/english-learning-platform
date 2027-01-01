import { Send } from 'lucide-react'

export function GiftCtaSection() {
  return (
    <section className="bg-gray-50/80 pb-16 lg:pb-20">
      <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
        <div className="relative overflow-hidden rounded-3xl bg-gradient-to-br from-brand-500 via-brand-600 to-brand-800 px-6 py-14 text-center shadow-xl sm:px-12">
          {/* Vòng tròn trang trí */}
          <div
            aria-hidden
            className="pointer-events-none absolute -left-20 -top-20 size-64 rounded-full bg-white/10"
          />
          <div
            aria-hidden
            className="pointer-events-none absolute -bottom-24 -right-16 size-72 rounded-full bg-white/10"
          />

          <div className="relative">
            <span className="inline-block rounded-full bg-white/15 px-4 py-1.5 text-xs font-bold text-white ring-1 ring-white/25">
              Quà tặng cho bạn
            </span>
            <h2 className="mx-auto mt-4 max-w-2xl text-2xl font-extrabold leading-snug tracking-tight text-white sm:text-3xl">
              Bắt đầu Hành trình tìm thấy chất giọng tiếng Anh của bạn ngay
              hôm nay!
            </h2>
            <a
              href="/ebooks"
              className="mt-7 inline-flex items-center justify-center gap-2 rounded-xl bg-brand-800 px-6 py-3 text-sm font-bold text-white transition-colors hover:bg-brand-900"
            >
              Nhận Ebook miễn phí ngay
              <Send className="size-4" />
            </a>
          </div>
        </div>
      </div>
    </section>
  )
}
