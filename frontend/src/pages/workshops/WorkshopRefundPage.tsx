import { useEffect, useState } from 'react'
import { AlertCircle, CheckCircle2, Loader2 } from 'lucide-react'
import { SiteHeader } from '../../components/layout/SiteHeader'
import { SiteFooter } from '../../components/layout/SiteFooter'
import {
  REFUND_REASON_LABEL,
  formatWorkshopPrice,
  workshopApi,
  type RefundForm,
} from './workshopApi'

const inputClass =
  'mt-1.5 w-full rounded-xl border border-gray-200 px-4 py-2.5 text-sm outline-none focus:ring-2 focus:ring-brand-200'

export function WorkshopRefundPage({ search }: { search: string }) {
  const params = new URLSearchParams(search)
  const refundId = params.get('id') ?? ''
  const token = params.get('token') ?? ''

  const [form, setForm] = useState<RefundForm | null>(null)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [bankCode, setBankCode] = useState('')
  const [accountNumber, setAccountNumber] = useState('')
  const [accountName, setAccountName] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [submitError, setSubmitError] = useState<string | null>(null)
  const [submitted, setSubmitted] = useState(false)

  useEffect(() => {
    if (!refundId || !token) {
      setLoadError('Link hoàn tiền không hợp lệ.')
      return
    }
    workshopApi
      .getRefundForm(refundId, token)
      .then((data) => {
        setForm(data)
        setBankCode(data.refund.bankCode ?? '')
        setAccountName(data.refund.accountName ?? data.refund.fullName.toUpperCase())
      })
      .catch((error: unknown) => setLoadError(error instanceof Error ? error.message : 'Link hoàn tiền không hợp lệ.'))
  }, [refundId, token])

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault()
    setSubmitError(null)
    setSubmitting(true)
    try {
      await workshopApi.submitRefundBankInfo(refundId, token, {
        bankCode,
        accountNumber: accountNumber.trim(),
        accountName: accountName.trim(),
      })
      setSubmitted(true)
    } catch (error) {
      setSubmitError(error instanceof Error ? error.message : 'Không lưu được thông tin.')
    } finally {
      setSubmitting(false)
    }
  }

  const refund = form?.refund

  return (
    <div className="min-h-screen bg-white">
      <SiteHeader activeTab="workshop" />
      <main className="mx-auto max-w-xl px-4 py-12 sm:py-16">
        <h1 className="text-2xl font-black text-ink-900">Nhận hoàn tiền workshop</h1>

        {loadError && (
          <p className="mt-6 flex items-start gap-2 rounded-xl bg-red-50 p-4 text-sm text-red-700">
            <AlertCircle className="mt-0.5 size-4 shrink-0" />
            {loadError}
          </p>
        )}

        {!loadError && !refund && (
          <p className="mt-6 flex items-center gap-2 text-sm text-ink-500">
            <Loader2 className="size-4 animate-spin" /> Đang tải…
          </p>
        )}

        {refund && (
          <div className="mt-6 rounded-2xl border border-gray-100 bg-gray-50 p-5 text-sm text-ink-700">
            <p><span className="text-ink-500">Workshop:</span> <strong className="text-ink-900">{refund.workshopTitle}</strong></p>
            <p className="mt-1"><span className="text-ink-500">Người đăng ký:</span> {refund.fullName}</p>
            <p className="mt-1"><span className="text-ink-500">Lý do:</span> {REFUND_REASON_LABEL[refund.reason]}</p>
            <p className="mt-1"><span className="text-ink-500">Số tiền hoàn:</span> <strong className="text-brand-600">{formatWorkshopPrice(refund.amount)}</strong></p>
          </div>
        )}

        {refund?.status === 'refunded' && (
          <p className="mt-6 flex items-start gap-2 rounded-xl bg-emerald-50 p-4 text-sm font-semibold text-emerald-800">
            <CheckCircle2 className="mt-0.5 size-4 shrink-0" />
            Khoản này đã được hoàn tiền. Cảm ơn bạn!
          </p>
        )}

        {submitted && (
          <p className="mt-6 flex items-start gap-2 rounded-xl bg-emerald-50 p-4 text-sm font-semibold text-emerald-800">
            <CheckCircle2 className="mt-0.5 size-4 shrink-0" />
            Đã lưu thông tin. Chúng tôi sẽ chuyển khoản hoàn tiền và gửi email xác nhận cho bạn.
          </p>
        )}

        {refund && refund.status !== 'refunded' && !submitted && form && (
          <form onSubmit={handleSubmit} className="mt-6 space-y-4">
            {refund.status === 'ready' && refund.accountNumberMasked && (
              <p className="rounded-xl bg-blue-50 p-3 text-xs text-blue-800">
                Bạn đã gửi tài khoản {refund.accountNumberMasked}. Gửi lại biểu mẫu nếu cần sửa thông tin.
              </p>
            )}
            <div>
              <label className="block text-xs font-semibold text-ink-700" htmlFor="refund-bank">Ngân hàng</label>
              <select
                id="refund-bank"
                required
                value={bankCode}
                onChange={(e) => setBankCode(e.target.value)}
                className={inputClass}
              >
                <option value="">— Chọn ngân hàng —</option>
                {form.banks.map((bank) => (
                  <option key={bank.code} value={bank.code}>{bank.name}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-ink-700" htmlFor="refund-account">Số tài khoản</label>
              <input
                id="refund-account"
                required
                inputMode="numeric"
                maxLength={30}
                value={accountNumber}
                onChange={(e) => setAccountNumber(e.target.value)}
                className={inputClass}
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-ink-700" htmlFor="refund-name">Tên chủ tài khoản (không dấu)</label>
              <input
                id="refund-name"
                required
                maxLength={100}
                value={accountName}
                onChange={(e) => setAccountName(e.target.value.toUpperCase())}
                className={inputClass}
              />
            </div>
            {submitError && (
              <p className="flex items-start gap-2 rounded-xl bg-red-50 p-3 text-xs font-semibold text-red-700">
                <AlertCircle className="mt-0.5 size-4 shrink-0" />
                {submitError}
              </p>
            )}
            <button
              type="submit"
              disabled={submitting}
              className="flex w-full items-center justify-center gap-2 rounded-xl bg-brand-600 py-3 text-sm font-bold text-white hover:bg-brand-700 disabled:opacity-60"
            >
              {submitting && <Loader2 className="size-4 animate-spin" />}
              Gửi thông tin nhận hoàn tiền
            </button>
          </form>
        )}
      </main>
      <SiteFooter />
    </div>
  )
}

export default WorkshopRefundPage
