import { useCallback, useEffect, useState } from 'react'
import { Loader2, Mail, RefreshCw } from 'lucide-react'
import {
  REFUND_REASON_LABEL,
  REFUND_STATUS_LABEL,
  formatWorkshopPrice,
  workshopApi,
  type AdminRefund,
  type AdminWorkshopApi,
  type RefundBank,
} from '../../workshops/workshopApi'
import { btnPrimary, btnSecondary, chip, inputClass, modalCard, modalOverlay, textareaClass } from '../ui'

interface WorkshopRefundsPanelProps {
  api: AdminWorkshopApi
  onToast: (type: 'success' | 'error', message: string) => void
  onChanged: () => void
}

const FILTERS = [
  { value: 'open', label: 'Cần xử lý' },
  { value: 'awaiting_info', label: 'Chờ khách nhập TK' },
  { value: 'ready', label: 'Sẵn sàng hoàn' },
  { value: 'refunded', label: 'Đã hoàn' },
  { value: 'all', label: 'Tất cả' },
]

const STATUS_STYLE: Record<AdminRefund['status'], string> = {
  awaiting_info: 'bg-amber-50 text-amber-700',
  ready: 'bg-blue-50 text-blue-700',
  refunded: 'bg-emerald-50 text-emerald-700',
}

function formatDateTime(value: string | null): string {
  if (!value) return '—'
  return new Intl.DateTimeFormat('vi-VN', { dateStyle: 'short', timeStyle: 'short' }).format(new Date(value))
}

export function WorkshopRefundsPanel({ api, onToast, onChanged }: WorkshopRefundsPanelProps) {
  const [filter, setFilter] = useState('open')
  const [items, setItems] = useState<AdminRefund[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [banks, setBanks] = useState<RefundBank[]>([])
  const [editing, setEditing] = useState<AdminRefund | null>(null)
  const [completing, setCompleting] = useState<AdminRefund | null>(null)
  const [busy, setBusy] = useState(false)
  const [bankForm, setBankForm] = useState({ bankCode: '', accountNumber: '', accountName: '' })
  const [completeForm, setCompleteForm] = useState({ reference: '', note: '' })

  const load = useCallback(async () => {
    setError(null)
    try {
      setItems(await api.refunds(filter))
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : 'Không tải được danh sách hoàn tiền.')
    }
  }, [api, filter])

  useEffect(() => {
    setItems(null)
    void load()
  }, [load])

  useEffect(() => {
    workshopApi.listRefundBanks().then(setBanks).catch(() => setBanks([]))
  }, [])

  async function run(action: () => Promise<unknown>, success: string) {
    setBusy(true)
    try {
      await action()
      onToast('success', success)
      setEditing(null)
      setCompleting(null)
      await load()
      onChanged()
    } catch (actionError) {
      onToast('error', actionError instanceof Error ? actionError.message : 'Thao tác thất bại.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <section>
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-200 bg-white p-4">
        <div className="flex flex-wrap items-center gap-1 rounded-lg border border-slate-200 p-1">
          {FILTERS.map((option) => (
            <button key={option.value} type="button" onClick={() => setFilter(option.value)} className={chip(filter === option.value)}>
              {option.label}
            </button>
          ))}
        </div>
        <button type="button" onClick={() => void load()} className={btnSecondary}>
          <RefreshCw size={14} /> Tải lại
        </button>
      </div>

      <p className="mt-4 rounded-lg border border-sky-200 bg-sky-50 px-4 py-3 text-xs leading-relaxed text-sky-800">
        SePay không hỗ trợ chuyển tiền ra, nên admin chuyển khoản hoàn tiền thủ công (quét mã QR bên dưới bằng app ngân hàng),
        sau đó bấm <strong>“Đã hoàn tiền”</strong> để hệ thống ghi nhận và gửi email xác nhận cho khách.
      </p>

      <div className="mt-4">
        {error ? (
          <p className="rounded-lg bg-red-50 p-4 text-sm text-red-700">{error}</p>
        ) : items === null ? (
          <p className="flex items-center gap-2 py-8 text-sm text-ink-500"><Loader2 className="size-4 animate-spin" /> Đang tải…</p>
        ) : items.length === 0 ? (
          <p className="rounded-lg border border-dashed border-slate-300 py-12 text-center text-sm text-ink-500">Không có yêu cầu hoàn tiền nào.</p>
        ) : (
          <ul className="space-y-3">
            {items.map((refund) => (
              <li key={refund.id} className="flex flex-wrap gap-5 rounded-lg border border-slate-200 bg-white p-4 transition-shadow hover:shadow-sm">
                {refund.refundQrUrl ? (
                  <a href={refund.refundQrUrl} target="_blank" rel="noreferrer" title="Mở mã QR">
                    <img src={refund.refundQrUrl} alt="QR hoàn tiền" className="size-32 rounded-lg border border-slate-200 object-contain" />
                  </a>
                ) : (
                  <div className="flex size-32 items-center justify-center rounded-lg border border-dashed border-slate-200 bg-slate-50 p-2 text-center text-[11px] text-ink-400">
                    {refund.status === 'refunded' ? 'Đã hoàn tiền' : 'Chưa có tài khoản nhận'}
                  </div>
                )}
                <div className="min-w-0 flex-1 text-sm">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-bold text-ink-900">{refund.fullName}</span>
                    <span className="text-ink-500">{refund.email}</span>
                    <span className={`rounded-full px-2.5 py-0.5 text-xs font-bold ${STATUS_STYLE[refund.status]}`}>
                      {REFUND_STATUS_LABEL[refund.status]}
                    </span>
                  </div>
                  <p className="mt-1 text-ink-700">
                    <strong className="text-brand-600">{formatWorkshopPrice(refund.amount)}</strong> · {refund.workshopTitle ?? '—'}
                  </p>
                  <p className="mt-1 text-xs text-ink-500">
                    Lý do: {REFUND_REASON_LABEL[refund.reason]} · Tạo lúc {formatDateTime(refund.createdAt)}
                    {refund.providerTransactionId && ` · Mã GD SePay: ${refund.providerTransactionId}`}
                  </p>
                  {refund.bankName && (
                    <p className="mt-2 text-xs text-ink-700">
                      Nhận tại: <strong>{refund.bankName}</strong> · STK <strong>{refund.accountNumber}</strong> · {refund.accountName}
                    </p>
                  )}
                  {refund.status === 'refunded' && (
                    <p className="mt-2 text-xs text-emerald-700">
                      Đã hoàn lúc {formatDateTime(refund.refundedAt)}
                      {refund.refundReference && ` · Mã GD: ${refund.refundReference}`}
                      {refund.adminNote && ` · ${refund.adminNote}`}
                    </p>
                  )}
                  {refund.status !== 'refunded' && (
                    <div className="mt-3 flex flex-wrap gap-2">
                      <button
                        type="button"
                        disabled={busy || refund.status !== 'ready'}
                        onClick={() => { setCompleting(refund); setCompleteForm({ reference: '', note: '' }) }}
                        className={btnPrimary}
                        title={refund.status !== 'ready' ? 'Cần có tài khoản nhận trước' : undefined}
                      >
                        Đã hoàn tiền
                      </button>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => {
                          setEditing(refund)
                          setBankForm({ bankCode: refund.bankCode ?? '', accountNumber: refund.accountNumber ?? '', accountName: refund.accountName ?? '' })
                        }}
                        className={btnSecondary}
                      >
                        Nhập TK thay khách
                      </button>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void run(() => api.resendRefundRequest(refund.id), `Đã gửi lại email tới ${refund.email}.`)}
                        className={btnSecondary}
                      >
                        <Mail size={13} /> Gửi lại email
                      </button>
                    </div>
                  )}
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>

      {editing && (
        <div className={modalOverlay} role="dialog" aria-modal="true">
          <form
            onSubmit={(event) => {
              event.preventDefault()
              void run(() => api.updateRefundBankInfo(editing.id, bankForm), 'Đã lưu tài khoản nhận hoàn tiền.')
            }}
            className={`${modalCard} space-y-4`}
          >
            <h3 className="text-base font-bold text-ink-900">Tài khoản nhận hoàn tiền</h3>
            <p className="text-xs text-ink-500">{editing.fullName} · {formatWorkshopPrice(editing.amount)}</p>
            <select required value={bankForm.bankCode} onChange={(e) => setBankForm({ ...bankForm, bankCode: e.target.value })} className={inputClass} aria-label="Ngân hàng">
              <option value="">— Chọn ngân hàng —</option>
              {banks.map((bank) => <option key={bank.code} value={bank.code}>{bank.name}</option>)}
            </select>
            <input required placeholder="Số tài khoản" value={bankForm.accountNumber} onChange={(e) => setBankForm({ ...bankForm, accountNumber: e.target.value })} className={inputClass} />
            <input required placeholder="Tên chủ tài khoản" value={bankForm.accountName} onChange={(e) => setBankForm({ ...bankForm, accountName: e.target.value.toUpperCase() })} className={inputClass} />
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setEditing(null)} className={btnSecondary}>Hủy</button>
              <button type="submit" disabled={busy} className={btnPrimary}>Lưu</button>
            </div>
          </form>
        </div>
      )}

      {completing && (
        <div className={modalOverlay} role="dialog" aria-modal="true">
          <form
            onSubmit={(event) => {
              event.preventDefault()
              void run(() => api.completeRefund(completing.id, completeForm), `Đã ghi nhận hoàn tiền cho ${completing.fullName}.`)
            }}
            className={`${modalCard} space-y-4`}
          >
            <h3 className="text-base font-bold text-ink-900">Xác nhận đã hoàn tiền</h3>
            <p className="text-sm text-ink-700">
              Bạn đã chuyển <strong>{formatWorkshopPrice(completing.amount)}</strong> tới {completing.bankName} – {completing.accountNumber} ({completing.accountName})?
              Khách sẽ nhận email xác nhận.
            </p>
            <input maxLength={100} placeholder="Mã giao dịch ngân hàng (khuyến nghị)" value={completeForm.reference} onChange={(e) => setCompleteForm({ ...completeForm, reference: e.target.value })} className={inputClass} />
            <textarea maxLength={1000} rows={2} placeholder="Ghi chú nội bộ" value={completeForm.note} onChange={(e) => setCompleteForm({ ...completeForm, note: e.target.value })} className={textareaClass} />
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setCompleting(null)} className={btnSecondary}>Hủy</button>
              <button type="submit" disabled={busy} className={btnPrimary}>Xác nhận đã hoàn</button>
            </div>
          </form>
        </div>
      )}
    </section>
  )
}
