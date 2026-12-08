import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  AlertCircle,
  Ban,
  CheckCircle2,
  ImageIcon,
  Pencil,
  Plus,
  Presentation,
  RefreshCw,
  Search,
  Trash2,
  Users,
} from 'lucide-react'
import { Sidebar } from '../quan_ly_nguoi_dung/components/Sidebar'
import { TopHeader } from '../quan_ly_nguoi_dung/components/TopHeader'
import { useAuth } from '../auth/auth-context'
import {
  createAdminWorkshopApi,
  formatWorkshopDate,
  formatWorkshopPrice,
  formatWorkshopTimeRange,
  type AdminWorkshop,
} from '../workshops/workshopApi'
import { WorkshopFormModal } from './components/WorkshopFormModal'
import { WorkshopRefundsPanel } from './components/WorkshopRefundsPanel'
import { WorkshopRegistrationsModal } from './components/WorkshopRegistrationsModal'
import { btnDanger, btnIcon, btnPrimary, btnSecondary, btnWarning, chip, modalCard, modalOverlay, textareaClass } from './ui'
import '../quan_ly_nguoi_dung/quan_ly_nguoi_dung.css'

type Tab = 'workshops' | 'refunds'
type TimeFilter = 'upcoming' | 'past' | 'cancelled' | 'all'

function statusBadge(workshop: AdminWorkshop): { label: string; className: string; dot: string } {
  if (workshop.status === 'cancelled') {
    return { label: 'Đã hủy', className: 'border-slate-200 bg-slate-50 text-slate-500', dot: 'bg-slate-400' }
  }
  const now = Date.now()
  if (Date.parse(workshop.endTime) <= now) {
    return { label: 'Đã kết thúc', className: 'border-slate-200 bg-slate-50 text-slate-600', dot: 'bg-slate-400' }
  }
  if (Date.parse(workshop.startTime) <= now) {
    return { label: 'Đang diễn ra', className: 'border-sky-200 bg-sky-50 text-sky-700', dot: 'bg-sky-500' }
  }
  return { label: 'Sắp diễn ra', className: 'border-emerald-200 bg-emerald-50 text-emerald-700', dot: 'bg-emerald-500' }
}

export function QuanLyWorkshopPage() {
  const { accessToken, refreshSession } = useAuth()
  const api = useMemo(
    () => createAdminWorkshopApi(accessToken, async () => (await refreshSession()).accessToken),
    [accessToken, refreshSession],
  )

  const [tab, setTab] = useState<Tab>('workshops')
  const [timeFilter, setTimeFilter] = useState<TimeFilter>('upcoming')
  const [search, setSearch] = useState('')
  const [workshops, setWorkshops] = useState<AdminWorkshop[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [toast, setToast] = useState<{ type: 'success' | 'error'; message: string } | null>(null)
  const [formTarget, setFormTarget] = useState<AdminWorkshop | 'new' | null>(null)
  const [registrationsTarget, setRegistrationsTarget] = useState<AdminWorkshop | null>(null)
  const [cancelTarget, setCancelTarget] = useState<AdminWorkshop | null>(null)
  const [cancelReason, setCancelReason] = useState('')
  const [deleteTarget, setDeleteTarget] = useState<AdminWorkshop | null>(null)
  const [busyId, setBusyId] = useState<string | null>(null)
  const [openRefundCount, setOpenRefundCount] = useState(0)

  const showToast = useCallback((type: 'success' | 'error', message: string) => {
    setToast({ type, message })
    window.setTimeout(() => setToast(null), 4500)
  }, [])

  const load = useCallback(async () => {
    setError(null)
    try {
      const [list, openRefunds] = await Promise.all([
        api.list(),
        api.refunds('open').catch(() => null),
      ])
      setWorkshops(list)
      if (openRefunds) setOpenRefundCount(openRefunds.length)
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : 'Không tải được danh sách workshop.')
    }
  }, [api])

  useEffect(() => {
    void load()
  }, [load])

  const filtered = useMemo(() => {
    const now = Date.now()
    const keyword = search.trim().toLowerCase()
    return (workshops ?? [])
      .filter((w) => {
        if (timeFilter === 'cancelled') return w.status === 'cancelled'
        if (timeFilter === 'upcoming') return w.status !== 'cancelled' && Date.parse(w.endTime) > now
        if (timeFilter === 'past') return w.status !== 'cancelled' && Date.parse(w.endTime) <= now
        return true
      })
      .filter((w) => !keyword || `${w.title} ${w.speakerName} ${w.category ?? ''}`.toLowerCase().includes(keyword))
      .sort((a, b) =>
        timeFilter === 'upcoming'
          ? Date.parse(a.startTime) - Date.parse(b.startTime)
          : Date.parse(b.startTime) - Date.parse(a.startTime),
      )
  }, [workshops, timeFilter, search])

  async function toggleRegistration(workshop: AdminWorkshop) {
    setBusyId(workshop.id)
    try {
      const updated = await api.setRegistrationOpen(workshop.id, !workshop.registrationOpen)
      setWorkshops((prev) => prev?.map((w) => (w.id === updated.id ? updated : w)) ?? null)
      showToast('success', updated.registrationOpen ? 'Đã mở lại nhận đăng ký.' : 'Đã ngừng nhận đăng ký.')
    } catch (toggleError) {
      showToast('error', toggleError instanceof Error ? toggleError.message : 'Không cập nhật được.')
    } finally {
      setBusyId(null)
    }
  }

  async function confirmCancel() {
    if (!cancelTarget) return
    setBusyId(cancelTarget.id)
    try {
      const result = await api.cancel(cancelTarget.id, cancelReason.trim())
      showToast(
        'success',
        `Đã hủy workshop. Gửi email báo hủy: ${result.notifiedCount} người; cần hoàn tiền: ${result.refundCount} người.`,
      )
      setCancelTarget(null)
      setCancelReason('')
      await load()
    } catch (cancelError) {
      showToast('error', cancelError instanceof Error ? cancelError.message : 'Không hủy được workshop.')
    } finally {
      setBusyId(null)
    }
  }

  async function confirmDelete() {
    if (!deleteTarget) return
    setBusyId(deleteTarget.id)
    try {
      await api.remove(deleteTarget.id)
      showToast('success', 'Đã xóa workshop.')
      setDeleteTarget(null)
      await load()
    } catch (deleteError) {
      showToast('error', deleteError instanceof Error ? deleteError.message : 'Không xóa được workshop.')
      setDeleteTarget(null)
    } finally {
      setBusyId(null)
    }
  }

  return (
    <div className="user-management-page-container">
      {toast && (
        <div className="app-toast-container">
          <div className={`app-toast ${toast.type}`}>
            {toast.type === 'success' ? <CheckCircle2 size={18} className="toast-icon-success" /> : <AlertCircle size={18} className="toast-icon-error" />}
            <span>{toast.message}</span>
          </div>
        </div>
      )}

      <Sidebar activeTab="workshop" />

      <div className="user-management-main-wrapper">
        <TopHeader currentPage="Quản lý workshop" />

        <main className="min-h-screen bg-white px-8 py-8">
          {/* Tiêu đề + hành động chính */}
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div>
              <h1 className="text-2xl font-bold text-ink-900">Quản lý Workshop</h1>
          
            </div>
            <div className="flex items-center gap-3">
              <button type="button" onClick={() => void load()} className={btnSecondary}>
                <RefreshCw size={14} />
                Tải lại
              </button>
              <button type="button" onClick={() => setFormTarget('new')} className={btnPrimary}>
                <Plus size={14} />
                Tạo workshop
              </button>
            </div>
          </div>

          {/* Tabs */}
          <div className="mt-6 flex gap-6 border-b border-slate-200">
            {([
              ['workshops', 'Danh sách workshop'],
              ['refunds', 'Hoàn tiền'],
            ] as const).map(([value, label]) => (
              <button
                key={value}
                type="button"
                onClick={() => setTab(value)}
                className={`-mb-px inline-flex items-center gap-2 border-b-2 pb-2.5 text-[13px] font-semibold transition-colors duration-150 cursor-pointer ${
                  tab === value ? 'border-brand-600 text-ink-900' : 'border-transparent text-slate-500 hover:text-slate-900'
                }`}
              >
                {label}
                {value === 'refunds' && openRefundCount > 0 && (
                  <span
                    className="flex size-4 items-center justify-center rounded-full bg-rose-600 text-[11px] font-black leading-none text-white shadow-[0_0_0_3px_rgba(225,29,72,0.15)]"
                    title={`Có ${openRefundCount} yêu cầu hoàn tiền cần xử lý`}
                    aria-label={`Có ${openRefundCount} yêu cầu hoàn tiền cần xử lý`}
                  >
                    !
                  </span>
                )}
              </button>
            ))}
          </div>

          {tab === 'refunds' ? (
            <div className="mt-5">
              <WorkshopRefundsPanel api={api} onToast={showToast} onChanged={() => void load()} />
            </div>
          ) : (
            <>
              {/* Thanh tìm kiếm và bộ lọc */}
              <section aria-label="Tìm kiếm và lọc workshop" className="mt-5 flex flex-wrap items-center justify-between gap-3">
                <label className="flex h-9 w-full max-w-sm items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 focus-within:border-brand-500">
                  <Search size={15} className="shrink-0 text-ink-400" aria-hidden="true" />
                  <input
                    type="search"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder="Tìm theo tên workshop, diễn giả, chủ đề…"
                    className="h-full w-full border-none bg-transparent text-xs text-ink-900 placeholder:text-ink-400 focus:outline-none"
                  />
                </label>
                <div className="flex items-center gap-1">
                  {([
                    ['upcoming', 'Sắp/đang diễn ra'],
                    ['past', 'Đã kết thúc'],
                    ['cancelled', 'Đã hủy'],
                    ['all', 'Tất cả'],
                  ] as const).map(([value, label]) => (
                    <button key={value} type="button" onClick={() => setTimeFilter(value)} className={chip(timeFilter === value)}>
                      {label}
                    </button>
                  ))}
                </div>
              </section>

              {error && (
                <div role="alert" className="mt-5 flex items-center justify-between gap-4 rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-xs text-rose-700">
                  <span className="flex items-center gap-2"><AlertCircle size={15} />{error}</span>
                  <button type="button" onClick={() => void load()} className="font-semibold underline">Thử lại</button>
                </div>
              )}

              {/* Bảng workshop */}
              <div className="mt-4 overflow-x-auto">
                <table className="w-full min-w-[1000px] text-left text-sm">
                  <thead className="border-y border-slate-200 bg-slate-50/70 text-[11px] font-semibold uppercase tracking-wide text-ink-500">
                    <tr>
                      <th className="px-5 py-3">Workshop</th>
                      <th className="whitespace-nowrap px-4 py-3">Lịch diễn ra</th>
                      <th className="whitespace-nowrap px-4 py-3">Học phí</th>
                      <th className="px-4 py-3">Đăng ký</th>
                      <th className="whitespace-nowrap px-4 py-3">Nhận đăng ký</th>
                      <th className="whitespace-nowrap px-4 py-3">Trạng thái</th>
                      <th className="px-5 py-3 text-right">Thao tác</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 border-b border-slate-200">
                    {workshops === null && !error ? (
                      Array.from({ length: 3 }, (_, index) => (
                        <tr key={index}>
                          <td colSpan={7} className="px-5 py-4">
                            <div className="h-12 animate-pulse rounded-lg bg-slate-100" />
                          </td>
                        </tr>
                      ))
                    ) : filtered.length === 0 ? (
                      <tr>
                        <td colSpan={7} className="px-5 py-16">
                          <div className="flex flex-col items-center gap-2 text-center">
                            <Presentation size={30} className="text-ink-400" />
                            <strong className="text-sm font-semibold text-ink-900">Chưa có workshop phù hợp</strong>
                            <span className="text-xs text-ink-500">Thử đổi bộ lọc hoặc tạo workshop mới.</span>
                            <button type="button" onClick={() => setFormTarget('new')} className={`${btnPrimary} mt-2`}>
                              <Plus size={14} /> Tạo workshop
                            </button>
                          </div>
                        </td>
                      </tr>
                    ) : (
                      filtered.map((workshop) => {
                        const badge = statusBadge(workshop)
                        const isCancelled = workshop.status === 'cancelled'
                        const isPast = Date.parse(workshop.endTime) <= Date.now()
                        const fillPercent = workshop.maxParticipants
                          ? Math.min(100, Math.round((workshop.confirmedCount / workshop.maxParticipants) * 100))
                          : null
                        return (
                          <tr key={workshop.id} className="transition-colors hover:bg-slate-50/60">
                            <td className="px-5 py-4">
                              <div className="flex items-center gap-3">
                                <div className="flex h-11 w-16 shrink-0 items-center justify-center overflow-hidden rounded-md bg-slate-100 text-ink-400">
                                  {workshop.thumbnailUrl ? (
                                    <img src={workshop.thumbnailUrl} alt="" className="h-full w-full object-cover" loading="lazy" />
                                  ) : (
                                    <ImageIcon size={16} />
                                  )}
                                </div>
                                <div className="min-w-0">
                                  <p className="max-w-[260px] truncate font-semibold text-ink-900" title={workshop.title}>{workshop.title}</p>
                                  <p className="mt-0.5 max-w-[260px] truncate text-xs text-ink-500">
                                    {workshop.speakerName}
                                    {workshop.category && <span className="text-ink-400"> · {workshop.category}</span>}
                                  </p>
                                  {!workshop.zoomUrl && !isCancelled && !isPast && (
                                    <span className="mt-1 inline-flex items-center gap-1 rounded border border-amber-200 bg-amber-50 px-1.5 py-px text-[10.5px] font-semibold text-amber-700">
                                      Chưa có link Zoom
                                    </span>
                                  )}
                                </div>
                              </div>
                            </td>
                            <td className="whitespace-nowrap px-4 py-4 text-xs text-ink-700">
                              <p className="font-medium capitalize text-ink-900">{formatWorkshopDate(workshop.startTime)}</p>
                              <p className="mt-0.5 text-ink-500">{formatWorkshopTimeRange(workshop.startTime, workshop.endTime)}</p>
                            </td>
                            <td className="whitespace-nowrap px-4 py-4">
                              {workshop.price === 0 ? (
                                <span className="text-[13px] font-semibold text-emerald-600">Miễn phí</span>
                              ) : (
                                <span className="text-[13px] font-bold text-brand-600">{formatWorkshopPrice(workshop.price)}</span>
                              )}
                            </td>
                            <td className="whitespace-nowrap px-4 py-4">
                              <div className="flex items-baseline gap-1" title={workshop.maxParticipants === null ? 'Không giới hạn chỗ' : undefined}>
                                <span className="text-sm font-bold text-ink-900">{workshop.confirmedCount}</span>
                                <span className="text-xs text-ink-400">/ {workshop.maxParticipants ?? '∞'}</span>
                              </div>
                              {fillPercent !== null && (
                                <div className="mt-1.5 h-1.5 w-28 overflow-hidden rounded-full bg-slate-100">
                                  <div className={`h-full rounded-full ${fillPercent >= 100 ? 'bg-amber-500' : 'bg-brand-600'}`} style={{ width: `${fillPercent}%` }} />
                                </div>
                              )}
                              {workshop.refundPendingCount > 0 && (
                                <p className="text-[11px] font-semibold text-amber-600">{workshop.refundPendingCount} chờ hoàn tiền</p>
                              )}
                            </td>
                            <td className="whitespace-nowrap px-4 py-4">
                              <label className={`inline-flex items-center gap-2 ${isCancelled || isPast ? 'opacity-50' : 'cursor-pointer'}`}>
                                <button
                                  type="button"
                                  role="switch"
                                  aria-checked={workshop.registrationOpen}
                                  aria-label={workshop.registrationOpen ? 'Ngừng nhận đăng ký' : 'Mở nhận đăng ký'}
                                  disabled={isCancelled || isPast || busyId === workshop.id}
                                  onClick={() => void toggleRegistration(workshop)}
                                  className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors duration-200 disabled:cursor-not-allowed ${workshop.registrationOpen ? 'bg-emerald-500' : 'bg-slate-300'}`}
                                >
                                  <span className={`inline-block size-4 rounded-full bg-white shadow transition-transform duration-200 ${workshop.registrationOpen ? 'translate-x-[18px]' : 'translate-x-0.5'}`} />
                                </button>
                                <span className={`text-xs font-medium ${workshop.registrationOpen ? 'text-emerald-700' : 'text-slate-500'}`}>
                                  {workshop.registrationOpen ? 'Đang nhận' : 'Tạm ngừng'}
                                </span>
                              </label>
                            </td>
                            <td className="whitespace-nowrap px-4 py-4">
                              <span className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-full border px-2.5 py-1 text-[11px] font-semibold ${badge.className}`}>
                                <i className={`size-1.5 rounded-full ${badge.dot}`} />
                                {badge.label}
                              </span>
                            </td>
                            <td className="whitespace-nowrap px-5 py-4">
                              <div className="flex justify-end gap-2">
                                <button type="button" onClick={() => setRegistrationsTarget(workshop)} className={btnSecondary} title="Xem người đăng ký">
                                  <Users size={13} />
                                  {workshop.confirmedCount}
                                </button>
                                <button type="button" title="Chỉnh sửa" aria-label={`Sửa ${workshop.title}`} disabled={isCancelled} onClick={() => setFormTarget(workshop)} className={btnIcon}>
                                  <Pencil size={13} />
                                </button>
                                <button type="button" title="Hủy workshop" aria-label={`Hủy ${workshop.title}`} disabled={isCancelled} onClick={() => { setCancelTarget(workshop); setCancelReason('') }} className={`${btnIcon} hover:border-amber-200 hover:bg-amber-50 hover:text-amber-600`}>
                                  <Ban size={13} />
                                </button>
                                <button type="button" title="Xóa" aria-label={`Xóa ${workshop.title}`} onClick={() => setDeleteTarget(workshop)} className={`${btnIcon} hover:border-rose-200 hover:bg-rose-50 hover:text-rose-600`}>
                                  <Trash2 size={13} />
                                </button>
                              </div>
                            </td>
                          </tr>
                        )
                      })
                    )}
                  </tbody>
                </table>
                {workshops && filtered.length > 0 && (
                  <footer className="flex items-center justify-between px-1 pt-3 text-xs text-ink-500">
                    <span>
                      Hiển thị <strong className="font-semibold text-ink-900">{filtered.length}</strong> / {workshops.length} workshop
                    </span>
                  </footer>
                )}
              </div>
            </>
          )}
        </main>
      </div>

      {formTarget && (
        <WorkshopFormModal
          api={api}
          workshop={formTarget === 'new' ? null : formTarget}
          onClose={() => setFormTarget(null)}
          onSaved={(message) => {
            setFormTarget(null)
            showToast('success', message)
            void load()
          }}
        />
      )}

      {registrationsTarget && (
        <WorkshopRegistrationsModal api={api} workshop={registrationsTarget} onClose={() => setRegistrationsTarget(null)} onToast={showToast} />
      )}

      {cancelTarget && (
        <div className={modalOverlay} role="dialog" aria-modal="true" aria-labelledby="ws-cancel-title">
          <div className={`${modalCard} space-y-4`}>
            <div className="flex items-start gap-3">
              <span className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-amber-50 text-amber-600"><Ban size={18} /></span>
              <div>
                <h3 id="ws-cancel-title" className="text-base font-bold text-ink-900">Hủy workshop?</h3>
                <p className="mt-0.5 text-sm text-ink-500">{cancelTarget.title}</p>
              </div>
            </div>
            <ul className="space-y-1.5 rounded-lg bg-slate-50 p-3 text-xs leading-relaxed text-ink-700">
              <li>• Người đăng ký miễn phí sẽ nhận email báo hủy.</li>
              <li>• Người đã thanh toán chuyển sang <strong>“Chờ hoàn tiền”</strong> và nhận email để nhập tài khoản ngân hàng.</li>
              <li>• Đơn chưa thanh toán bị hủy; nếu khách vẫn chuyển khoản sau đó, hệ thống tự đưa vào danh sách hoàn tiền.</li>
              <li>• Không thể hoàn tác thao tác này.</li>
            </ul>
            <p className="text-xs text-ink-500">
              Hiện có <strong className="text-ink-900">{cancelTarget.confirmedCount}</strong> người đã xác nhận.
            </p>
            <textarea
              rows={3}
              maxLength={1000}
              value={cancelReason}
              onChange={(e) => setCancelReason(e.target.value)}
              placeholder="Lý do hủy (sẽ gửi kèm trong email)"
              className={textareaClass}
            />
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setCancelTarget(null)} className={btnSecondary}>Đóng</button>
              <button type="button" disabled={busyId === cancelTarget.id} onClick={() => void confirmCancel()} className={btnWarning}>
                <Ban size={13} /> Xác nhận hủy
              </button>
            </div>
          </div>
        </div>
      )}

      {deleteTarget && (
        <div className={modalOverlay} role="dialog" aria-modal="true" aria-labelledby="ws-delete-title">
          <div className={`${modalCard} space-y-4`}>
            <div className="flex items-start gap-3">
              <span className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-rose-50 text-rose-600"><Trash2 size={18} /></span>
              <div>
                <h3 id="ws-delete-title" className="text-base font-bold text-ink-900">Xóa workshop?</h3>
                <p className="mt-0.5 text-sm text-ink-500">{deleteTarget.title}</p>
              </div>
            </div>
            <p className="text-sm leading-relaxed text-ink-700">
              Workshop sẽ bị xóa vĩnh viễn. Chỉ xóa được khi chưa có ai đăng ký hoặc thanh toán — nếu đã có người đăng ký,
              hãy dùng <strong>Hủy workshop</strong>.
            </p>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setDeleteTarget(null)} className={btnSecondary}>Đóng</button>
              <button type="button" disabled={busyId === deleteTarget.id} onClick={() => void confirmDelete()} className={btnDanger}>
                <Trash2 size={13} /> Xóa workshop
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

export default QuanLyWorkshopPage
