import { useEffect, useState } from 'react'
import { ArrowRight } from 'lucide-react'
import { WorkshopCard } from '../../workshops/WorkshopCard'
import { WorkshopRegisterModal } from '../../workshops/WorkshopRegisterModal'
import { workshopApi, type PublicWorkshop } from '../../workshops/workshopApi'

const HOME_WORKSHOP_LIMIT = 2

export function WorkshopSection() {
  const [workshops, setWorkshops] = useState<PublicWorkshop[]>([])
  const [isLoading, setIsLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [registerTarget, setRegisterTarget] = useState<PublicWorkshop | null>(null)

  useEffect(() => {
    const controller = new AbortController()
    async function loadWorkshops() {
      try {
        setIsLoading(true)
        setError(null)
        setWorkshops(await workshopApi.listPublic(HOME_WORKSHOP_LIMIT, controller.signal))
      } catch (fetchError) {
        if ((fetchError as Error).name === 'AbortError') return
        setError(
          fetchError instanceof Error
            ? fetchError.message
            : 'Không tải được danh sách workshop.'
        )
      } finally {
        setIsLoading(false)
      }
    }
    void loadWorkshops()
    return () => controller.abort()
  }, [])

  return (
    <section id="workshop" className="bg-[#17181c]">
      <div className="mx-auto max-w-7xl px-4 py-16 sm:px-6 lg:px-8 lg:py-20">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <p className="text-xs font-bold uppercase tracking-widest text-brand-500">
              Workshop đặc quyền
            </p>
            <h2 className="mt-2 text-2xl font-extrabold tracking-tight text-white sm:text-3xl">
              Tham Gia Workshop Ngay Cùng Chúng Tôi
            </h2>
          </div>
          <a
            href="/workshops"
            className="flex items-center gap-1.5 text-sm font-semibold text-brand-500 hover:text-brand-200"
          >
            Xem tất cả
            <ArrowRight className="size-4" />
          </a>
        </div>

        {isLoading ? (
          <div className="mt-8 grid gap-4 lg:grid-cols-2">
            {[0, 1].map((key) => (
              <div
                key={key}
                className="h-40 animate-pulse rounded-2xl bg-white/10"
                aria-hidden="true"
              />
            ))}
          </div>
        ) : error ? (
          <p className="mt-8 rounded-2xl bg-white/5 py-12 text-center text-sm text-white/70">
            {error}
          </p>
        ) : workshops.length === 0 ? (
          <p className="mt-8 rounded-2xl bg-white/5 py-12 text-center text-sm text-white/70">
            Hiện chưa có workshop nào mở đăng ký. Quay lại sau nhé!
          </p>
        ) : (
          <div className="mt-8 grid gap-4 lg:grid-cols-2">
            {workshops.map((workshop) => (
              <WorkshopCard key={workshop.id} variant="ticket" workshop={workshop} onRegister={setRegisterTarget} />
            ))}
          </div>
        )}
      </div>
      {registerTarget && (
        <WorkshopRegisterModal workshop={registerTarget} onClose={() => setRegisterTarget(null)} />
      )}
    </section>
  )
}
