import { useCallback, useEffect, useMemo, useState } from 'react'
import { CalendarDays, Clock, Mail } from 'lucide-react'
import { StudentHeader } from '../courses/components/StudentHeader'
import { useAuth } from '../auth/auth-context'
import { WorkshopCard } from './WorkshopCard'
import { WorkshopRegisterModal } from './WorkshopRegisterModal'
import {
  REGISTRATION_STATUS_LABEL,
  formatWorkshopDate,
  formatWorkshopPrice,
  formatWorkshopTimeRange,
  workshopApi,
  type MyWorkshopRegistration,
  type PublicWorkshop,
  type WorkshopRegistrationStatus,
} from './workshopApi'
import '../courses/student-courses.css'

const STATUS_STYLE: Record<WorkshopRegistrationStatus, string> = {
  pending_payment: 'bg-amber-50 text-amber-700',
  expired: 'bg-gray-100 text-ink-500',
  confirmed: 'bg-emerald-50 text-emerald-700',
  attended: 'bg-emerald-50 text-emerald-700',
  cancelled: 'bg-gray-100 text-ink-500',
  refund_pending: 'bg-amber-50 text-amber-700',
  refunded: 'bg-blue-50 text-blue-700',
}

function registrationHint(registration: MyWorkshopRegistration): string | null {
  switch (registration.status) {
    case 'confirmed':
    case 'attended':
      return 'Link tham gia workshop đã được gửi qua email của bạn.'
    case 'pending_payment':
      return 'Đang giữ chỗ — hoàn tất chuyển khoản trước khi hết hạn.'
    case 'refund_pending':
      return 'Workshop bị hủy hoặc thanh toán không hợp lệ — kiểm tra email để nhận hoàn tiền.'
    case 'refunded':
      return 'Đã hoàn tiền.'
    case 'cancelled':
      return 'Workshop đã bị hủy.'
    default:
      return null
  }
}

export function StudentWorkshopPage() {
  const { accessToken, refreshSession } = useAuth()
  const [workshops, setWorkshops] = useState<PublicWorkshop[]>([])
  const [registrations, setRegistrations] = useState<MyWorkshopRegistration[]>([])
  const [isLoading, setIsLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [registerTarget, setRegisterTarget] = useState<PublicWorkshop | null>(null)

  const load = useCallback(async () => {
    try {
      setError(null)
      const [upcoming, mine] = await Promise.all([
        workshopApi.listPublic(50),
        workshopApi.listMyRegistrations(accessToken, async () => (await refreshSession()).accessToken),
      ])
      setWorkshops(upcoming)
      setRegistrations(mine)
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : 'Không tải được dữ liệu workshop.')
    } finally {
      setIsLoading(false)
    }
  }, [accessToken, refreshSession])

  useEffect(() => {
    void load()
  }, [load])

  const registeredByWorkshop = useMemo(() => {
    const map = new Map<string, MyWorkshopRegistration>()
    for (const registration of registrations) {
      if (['confirmed', 'attended', 'pending_payment'].includes(registration.status)) {
        map.set(registration.workshop.id, registration)
      }
    }
    return map
  }, [registrations])

  return (
    <div className="student-portal-page">
      <StudentHeader activePage="workshop" />
      <main className="student-portal-content">
        <h1 className="text-2xl font-bold text-ink-900">Workshop</h1>

        {error && (
          <p className="mt-4 rounded-xl bg-red-50 p-4 text-sm text-red-700">{error}</p>
        )}

        <section className="mt-6">
          <h2 className="text-lg font-bold text-ink-900">Workshop của tôi</h2>
          {isLoading ? (
            <div className="mt-4 h-24 animate-pulse rounded-2xl bg-gray-100" aria-hidden="true" />
          ) : registrations.length === 0 ? (
            <p className="mt-3 rounded-2xl bg-gray-50 p-6 text-sm text-ink-500">
              Bạn chưa đăng ký workshop nào.
            </p>
          ) : (
            <ul className="mt-4 space-y-3">
              {registrations.map((registration) => (
                <li
                  key={registration.registrationId}
                  className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-gray-100 bg-white p-5 shadow-sm"
                >
                  <div className="min-w-0">
                    <p className="font-bold text-ink-900">{registration.workshop.title}</p>
                    <p className="mt-1 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-ink-500">
                      <span className="flex items-center gap-1 capitalize">
                        <CalendarDays className="size-3.5" />
                        {formatWorkshopDate(registration.workshop.startTime)}
                      </span>
                      <span className="flex items-center gap-1">
                        <Clock className="size-3.5" />
                        {formatWorkshopTimeRange(registration.workshop.startTime, registration.workshop.endTime)}
                      </span>
                      <span>{formatWorkshopPrice(registration.amount)}</span>
                    </p>
                    {registrationHint(registration) && (
                      <p className="mt-2 flex items-center gap-1.5 text-xs text-ink-700">
                        <Mail className="size-3.5 text-brand-600" />
                        {registrationHint(registration)}
                      </p>
                    )}
                  </div>
                  <div className="flex items-center gap-3">
                    <span className={`rounded-full px-3 py-1 text-xs font-bold ${STATUS_STYLE[registration.status]}`}>
                      {REGISTRATION_STATUS_LABEL[registration.status]}
                    </span>
                    {registration.status === 'pending_payment' && (
                      <button
                        type="button"
                        onClick={() => setRegisterTarget(registration.workshop)}
                        className="rounded-xl bg-brand-600 px-4 py-2 text-xs font-bold text-white hover:bg-brand-700"
                      >
                        Tiếp tục thanh toán
                      </button>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="mt-10">
          <h2 className="text-lg font-bold text-ink-900">Workshop sắp diễn ra</h2>
          {isLoading ? (
            <div className="mt-4 h-72 animate-pulse rounded-2xl bg-gray-100" aria-hidden="true" />
          ) : workshops.length === 0 ? (
            <p className="mt-3 rounded-2xl bg-gray-50 p-6 text-sm text-ink-500">
              Hiện chưa có workshop nào sắp diễn ra.
            </p>
          ) : (
            <div className="mt-4 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
              {workshops.map((workshop) => {
                const registration = registeredByWorkshop.get(workshop.id)
                const label = registration && registration.status !== 'pending_payment'
                  ? 'Bạn đã đăng ký — kiểm tra email để lấy link tham gia'
                  : null
                return (
                  <WorkshopCard
                    key={workshop.id}
                    workshop={workshop}
                    onRegister={setRegisterTarget}
                    registeredLabel={label}
                  />
                )
              })}
            </div>
          )}
        </section>
      </main>

      {registerTarget && (
        <WorkshopRegisterModal
          workshop={registerTarget}
          onClose={() => {
            setRegisterTarget(null)
            void load()
          }}
          onRegistered={() => void load()}
        />
      )}
    </div>
  )
}

export default StudentWorkshopPage
