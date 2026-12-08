import { useEffect, useState } from 'react'
import { Loader2, Mail, X } from 'lucide-react'
import {
  REGISTRATION_STATUS_LABEL,
  formatWorkshopPrice,
  type AdminRegistration,
  type AdminWorkshop,
  type AdminWorkshopApi,
} from '../../workshops/workshopApi'
import { btnIcon, btnSecondary, modalOverlay } from '../ui'

interface WorkshopRegistrationsModalProps {
  api: AdminWorkshopApi
  workshop: AdminWorkshop
  onClose: () => void
  onToast: (type: 'success' | 'error', message: string) => void
}

function formatDateTime(value: string | null): string {
  if (!value) return '—'
  return new Intl.DateTimeFormat('vi-VN', { dateStyle: 'short', timeStyle: 'short' }).format(new Date(value))
}

export function WorkshopRegistrationsModal({ api, workshop, onClose, onToast }: WorkshopRegistrationsModalProps) {
  const [items, setItems] = useState<AdminRegistration[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [showInactive, setShowInactive] = useState(false)
  const [resending, setResending] = useState<string | null>(null)

  useEffect(() => {
    api.registrations(workshop.id)
      .then(setItems)
      .catch((loadError: unknown) => setError(loadError instanceof Error ? loadError.message : 'Không tải được danh sách.'))
  }, [api, workshop.id])

  async function resend(registration: AdminRegistration) {
    setResending(registration.id)
    try {
      await api.resendZoomEmail(registration.id)
      onToast('success', `Đã gửi lại email link Zoom tới ${registration.email}.`)
    } catch (resendError) {
      onToast('error', resendError instanceof Error ? resendError.message : 'Không gửi lại được email.')
    } finally {
      setResending(null)
    }
  }

  const visible = (items ?? []).filter(
    (item) => showInactive || item.status !== 'cancelled',
  )

  function exportCsv() {
    const header = ['Họ tên', 'Email', 'Số điện thoại', 'Trạng thái', 'Số tiền', 'Đăng ký lúc', 'Thanh toán lúc']
    const rows = visible.map((r) => [
      r.fullName, r.email, r.phoneNumber ?? '', REGISTRATION_STATUS_LABEL[r.status],
      String(r.amount), formatDateTime(r.registeredAt), formatDateTime(r.paidAt),
    ])
    const csv = [header, ...rows]
      .map((row) => row.map((cell) => `"${cell.replace(/"/g, '""')}"`).join(','))
      .join('\n')
    const url = URL.createObjectURL(new Blob(['﻿' + csv], { type: 'text/csv;charset=utf-8' }))
    const link = document.createElement('a')
    link.href = url
    link.download = `workshop-${workshop.id.slice(0, 8)}-dang-ky.csv`
    link.click()
    URL.revokeObjectURL(url)
  }

  return (
    <div className={modalOverlay} role="dialog" aria-modal="true" aria-labelledby="ws-reg-title">
      <div className="flex max-h-[90vh] w-full max-w-5xl flex-col rounded-xl border border-slate-200 bg-white shadow-2xl">
        <header className="flex items-start justify-between gap-4 border-b border-slate-200 px-6 py-4">
          <div>
            <h2 id="ws-reg-title" className="text-lg font-bold text-ink-900">Người đăng ký</h2>
            <p className="text-sm text-ink-500">{workshop.title}</p>
          </div>
          <button type="button" onClick={onClose} className={btnIcon} aria-label="Đóng">
            <X size={15} />
          </button>
        </header>

        <div className="flex flex-wrap items-center justify-between gap-3 px-6 py-3 text-sm">
          <label className="flex items-center gap-2 text-ink-700">
            <input type="checkbox" className="accent-brand-600" checked={showInactive} onChange={(e) => setShowInactive(e.target.checked)} />
            Hiện cả đăng ký đã hủy
          </label>
          <button type="button" onClick={exportCsv} disabled={visible.length === 0} className={btnSecondary}>
            Xuất CSV
          </button>
        </div>

        <div className="flex-1 overflow-auto px-6 pb-6">
          {error ? (
            <p className="rounded-lg bg-red-50 p-4 text-sm text-red-700">{error}</p>
          ) : items === null ? (
            <p className="flex items-center gap-2 py-8 text-sm text-ink-500"><Loader2 className="size-4 animate-spin" /> Đang tải…</p>
          ) : visible.length === 0 ? (
            <p className="py-8 text-center text-sm text-ink-500">Chưa có người đăng ký.</p>
          ) : (
            <table className="w-full overflow-hidden rounded-lg border border-slate-200 text-left text-sm">
              <thead className="border-b border-slate-200 bg-slate-50/80 text-[11px] font-semibold uppercase tracking-wide text-ink-500">
                <tr>
                  <th className="px-3 py-2.5">Họ tên</th>
                  <th className="px-3 py-2.5">Liên hệ</th>
                  <th className="px-3 py-2.5">Trạng thái</th>
                  <th className="px-3 py-2.5">Số tiền</th>
                  <th className="px-3 py-2.5">Đăng ký lúc</th>
                  <th className="px-3 py-2.5" />
                </tr>
              </thead>
              <tbody>
                {visible.map((registration) => (
                  <tr key={registration.id} className="border-b border-slate-100 last:border-0 hover:bg-slate-50/60">
                    <td className="px-3 py-2.5 font-semibold text-ink-900">
                      {registration.fullName}
                      {!registration.studentId && <span className="ml-2 rounded bg-gray-100 px-1.5 py-0.5 text-[10px] font-bold text-ink-500">KHÁCH</span>}
                    </td>
                    <td className="px-3 py-2.5 text-ink-700">
                      <div>{registration.email}</div>
                      {registration.phoneNumber && <div className="text-xs text-ink-500">{registration.phoneNumber}</div>}
                    </td>
                    <td className="px-3 py-2.5">{REGISTRATION_STATUS_LABEL[registration.status]}</td>
                    <td className="px-3 py-2.5">{formatWorkshopPrice(registration.amount)}</td>
                    <td className="px-3 py-2.5 text-xs text-ink-500">{formatDateTime(registration.registeredAt)}</td>
                    <td className="px-3 py-2.5 text-right">
                      {(registration.status === 'confirmed' || registration.status === 'attended') && (
                        <button
                          type="button"
                          disabled={resending === registration.id}
                          onClick={() => void resend(registration)}
                          className={btnSecondary}
                        >
                          <Mail size={13} /> Gửi lại link
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </div>
    </div>
  )
}
