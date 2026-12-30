import { useCallback, useEffect, useMemo, useState } from 'react'
import { Mic2, Sparkles, UserCheck, Video } from 'lucide-react'
import { SiteHeader } from '../../components/layout/SiteHeader'
import { SiteFooter } from '../../components/layout/SiteFooter'
import { WorkshopCard } from './WorkshopCard'
import { WorkshopRegisterModal } from './WorkshopRegisterModal'
import { workshopApi, type PublicWorkshop } from './workshopApi'

const ALL_CATEGORIES = 'Tất cả workshop'

export function WorkshopsPage() {
  const [workshops, setWorkshops] = useState<PublicWorkshop[]>([])
  const [isLoading, setIsLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [selectedCat, setSelectedCat] = useState(ALL_CATEGORIES)
  const [registerTarget, setRegisterTarget] = useState<PublicWorkshop | null>(null)

  const loadWorkshops = useCallback(async (signal?: AbortSignal) => {
    try {
      setError(null)
      setWorkshops(await workshopApi.listPublic(50, signal))
    } catch (loadError) {
      if ((loadError as Error).name === 'AbortError') return
      setError(loadError instanceof Error ? loadError.message : 'Không tải được danh sách workshop.')
    } finally {
      setIsLoading(false)
    }
  }, [])

  useEffect(() => {
    const controller = new AbortController()
    void loadWorkshops(controller.signal)
    return () => controller.abort()
  }, [loadWorkshops])

  const categories = useMemo(() => {
    const unique = new Set(workshops.map((w) => w.category).filter((c): c is string => Boolean(c)))
    return [ALL_CATEGORIES, ...unique]
  }, [workshops])

  const filteredWorkshops = workshops.filter(
    (w) => selectedCat === ALL_CATEGORIES || w.category === selectedCat
  )
  const openCount = filteredWorkshops.filter((w) => w.canRegister).length

  return (
    <div className="min-h-screen bg-white">
      <SiteHeader activeTab="workshop" />

      <main>
        {/* Hero Section */}
        <section className="bg-gradient-to-b from-brand-50 via-[#fdf5f6] to-white">
          <div className="mx-auto max-w-7xl px-4 pb-12 pt-14 text-center sm:px-6 lg:px-8 lg:pb-16 lg:pt-20">
            <span className="inline-flex items-center gap-1.5 rounded-full bg-brand-50 px-3.5 py-1 text-xs font-bold text-brand-600 ring-1 ring-brand-200">
              <Sparkles className="size-3.5" />
              Đào Tạo Trực Tuyến &amp; Tương Tác 1-1
            </span>
            <h1 className="mt-4 text-3xl font-black leading-tight tracking-tight text-ink-900 sm:text-4xl lg:text-5xl">
              Workshop Tiếng Anh <span className="text-brand-600">Chuyên Sâu</span>
            </h1>
            <p className="mx-auto mt-4 max-w-2xl text-base leading-relaxed text-ink-700 sm:text-lg">
              Tham gia các buổi workshop định kỳ cùng giảng viên bản xứ và chuyên gia 8.5+ IELTS.
              Giải quyết triệt để rào cản phản xạ, chỉnh khẩu hình và luyện tập trực tiếp qua phòng học trực tuyến.
            </p>

            {/* Thống kê nhanh */}
            <div className="mx-auto mt-8 grid max-w-2xl grid-cols-3 gap-4 border-t border-brand-100 pt-6">
              <div>
                <p className="text-2xl font-black text-brand-600 sm:text-3xl">120+</p>
                <p className="mt-1 text-xs font-semibold text-ink-500">Buổi workshop tổ chức</p>
              </div>
              <div>
                <p className="text-2xl font-black text-brand-600 sm:text-3xl">15.000+</p>
                <p className="mt-1 text-xs font-semibold text-ink-500">Lượt học viên tham gia</p>
              </div>
              <div>
                <p className="text-2xl font-black text-brand-600 sm:text-3xl">98%</p>
                <p className="mt-1 text-xs font-semibold text-ink-500">Đánh giá xuất sắc</p>
              </div>
            </div>
          </div>
        </section>

        {/* Filter Bar */}
        <section className="border-y border-gray-100 bg-gray-50/70 py-6">
          <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div className="flex flex-wrap items-center gap-2">
                {categories.map((cat) => (
                  <button
                    key={cat}
                    type="button"
                    onClick={() => setSelectedCat(cat)}
                    className={`rounded-full px-4 py-2 text-xs font-semibold transition-colors ${
                      selectedCat === cat
                        ? 'bg-brand-600 text-white shadow-sm'
                        : 'bg-white text-ink-700 border border-gray-200 hover:border-brand-600 hover:text-brand-600'
                    }`}
                  >
                    {cat}
                  </button>
                ))}
              </div>

              <span className="text-xs font-bold text-ink-500">
                Có {openCount} workshop đang mở đăng ký
              </span>
            </div>
          </div>
        </section>

        {/* Danh sách Workshop */}
        <section className="mx-auto max-w-7xl px-4 py-12 sm:px-6 lg:px-8 lg:py-16">
          {isLoading ? (
            <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
              {[0, 1, 2].map((key) => (
                <div key={key} className="h-[27rem] animate-pulse rounded-2xl bg-gray-100" aria-hidden="true" />
              ))}
            </div>
          ) : error ? (
            <div className="rounded-2xl bg-red-50 py-12 text-center text-sm text-red-700">
              <p>{error}</p>
              <button
                type="button"
                onClick={() => { setIsLoading(true); void loadWorkshops() }}
                className="mt-4 rounded-xl bg-brand-600 px-5 py-2 text-xs font-bold text-white hover:bg-brand-700"
              >
                Thử lại
              </button>
            </div>
          ) : filteredWorkshops.length === 0 ? (
            <p className="rounded-2xl bg-gray-50 py-12 text-center text-sm text-ink-500">
              Hiện chưa có workshop nào sắp diễn ra. Quay lại sau nhé!
            </p>
          ) : (
            <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
              {filteredWorkshops.map((workshop) => (
                <WorkshopCard key={workshop.id} workshop={workshop} onRegister={setRegisterTarget} />
              ))}
            </div>
          )}
        </section>

        {/* Lợi ích khi tham gia workshop */}
        <section className="bg-gray-50/70 border-t border-gray-100 py-16">
          <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
            <div className="mx-auto max-w-2xl text-center">
              <span className="text-xs font-bold uppercase tracking-widest text-brand-600">
                Tại sao bạn nên tham gia?
              </span>
              <h2 className="mt-2 text-2xl font-extrabold text-ink-900 sm:text-3xl">
                Trải Nghiệm Lớp Học Trực Tuyến Độc Quyền
              </h2>
            </div>

            <div className="mt-10 grid gap-6 sm:grid-cols-3">
              <div className="rounded-2xl bg-white p-6 shadow-sm border border-gray-100">
                <span className="flex size-12 items-center justify-center rounded-xl bg-brand-50 text-brand-600">
                  <Mic2 className="size-6" />
                </span>
                <h3 className="mt-4 text-base font-bold text-ink-900">Sửa lỗi trực tiếp 1-1</h3>
                <p className="mt-2 text-sm text-ink-500 leading-relaxed">
                  Không phải buổi thuyết giảng một chiều. Bạn được bật mic thực hành và được giáo viên chỉnh khẩu hình ngay tại chỗ.
                </p>
              </div>

              <div className="rounded-2xl bg-white p-6 shadow-sm border border-gray-100">
                <span className="flex size-12 items-center justify-center rounded-xl bg-brand-50 text-brand-600">
                  <UserCheck className="size-6" />
                </span>
                <h3 className="mt-4 text-base font-bold text-ink-900">Tương tác trực tiếp</h3>
                <p className="mt-2 text-sm text-ink-500 leading-relaxed">
                  Các buổi workshop được thiết kế để học viên đặt câu hỏi và thực hành cùng diễn giả ngay trong phòng học trực tuyến.
                </p>
              </div>

              <div className="rounded-2xl bg-white p-6 shadow-sm border border-gray-100">
                <span className="flex size-12 items-center justify-center rounded-xl bg-brand-50 text-brand-600">
                  <Video className="size-6" />
                </span>
                <h3 className="mt-4 text-base font-bold text-ink-900">Tặng kèm Video Record & Slide</h3>
                <p className="mt-2 text-sm text-ink-500 leading-relaxed">
                  Toàn bộ tài liệu, slide tóm tắt và video xem lại sau buổi học sẽ được gửi qua email cho học viên đăng ký.
                </p>
              </div>
            </div>
          </div>
        </section>

        {registerTarget && (
          <WorkshopRegisterModal
            workshop={registerTarget}
            onClose={() => setRegisterTarget(null)}
            onRegistered={() => void loadWorkshops()}
          />
        )}
      </main>

      <SiteFooter />
    </div>
  )
}
