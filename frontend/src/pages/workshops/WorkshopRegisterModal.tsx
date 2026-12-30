import { useContext, useEffect, useRef, useState } from 'react'
import { AlertCircle, CheckCircle2, Clipboard, Loader2, Mail, X } from 'lucide-react'
import { AuthContext } from '../auth/auth-context'
import {
  formatWorkshopDate,
  formatWorkshopPrice,
  formatWorkshopTimeRange,
  workshopApi,
  type PublicWorkshop,
  type WorkshopRegistrationResult,
  type WorkshopRegistrationStatusView,
} from './workshopApi'

interface WorkshopRegisterModalProps {
  workshop: PublicWorkshop
  onClose: () => void
  onRegistered?: () => void
}

type Step = 'form' | 'otp' | 'result'

const inputClass =
  'mt-1.5 w-full rounded-xl border border-gray-200 px-4 py-2.5 text-sm outline-none focus:ring-2 focus:ring-brand-200 disabled:bg-gray-50 disabled:text-ink-500'

function Countdown({ expiresAt, onExpired }: { expiresAt: string; onExpired: () => void }) {
  const [seconds, setSeconds] = useState(() => Math.max(0, Math.ceil((Date.parse(expiresAt) - Date.now()) / 1000)))
  const expiredRef = useRef(false)
  useEffect(() => {
    const timer = window.setInterval(() => {
      const next = Math.max(0, Math.ceil((Date.parse(expiresAt) - Date.now()) / 1000))
      setSeconds(next)
      if (next === 0 && !expiredRef.current) {
        expiredRef.current = true
        onExpired()
      }
    }, 1000)
    return () => window.clearInterval(timer)
  }, [expiresAt, onExpired])
  const mm = String(Math.floor(seconds / 60)).padStart(2, '0')
  const ss = String(seconds % 60).padStart(2, '0')
  return (
    <span className={`font-mono font-bold ${seconds <= 60 ? 'text-brand-600' : 'text-ink-900'}`}>
      {mm}:{ss}
    </span>
  )
}

export function WorkshopRegisterModal({ workshop, onClose, onRegistered }: WorkshopRegisterModalProps) {
  const auth = useContext(AuthContext)
  const user = auth?.user ?? null
  const isSignedIn = Boolean(user && auth?.accessToken)

  const [step, setStep] = useState<Step>('form')
  const [fullName, setFullName] = useState(user?.fullName ?? '')
  const [email, setEmail] = useState(user?.email ?? '')
  const [phone, setPhone] = useState(user?.phoneNumber ?? '')
  const [otp, setOtp] = useState('')
  const [resendAt, setResendAt] = useState(0)
  const [now, setNow] = useState(() => Date.now())
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [info, setInfo] = useState<string | null>(null)
  const [result, setResult] = useState<WorkshopRegistrationResult | null>(null)
  const [status, setStatus] = useState<WorkshopRegistrationStatusView | null>(null)
  const [copied, setCopied] = useState<string | null>(null)
  const [confirmLeave, setConfirmLeave] = useState(false)
  const onRegisteredRef = useRef(onRegistered)
  useEffect(() => {
    onRegisteredRef.current = onRegistered
  }, [onRegistered])

  // Tick for the OTP resend cooldown.
  useEffect(() => {
    if (step !== 'otp') return
    const timer = window.setInterval(() => setNow(Date.now()), 1000)
    return () => window.clearInterval(timer)
  }, [step])

  // Poll the payment status while waiting for the bank transfer.
  const currentStatus = status?.status ?? result?.status
  useEffect(() => {
    if (!result || currentStatus !== 'pending_payment') return
    let cancelled = false
    const poll = async () => {
      try {
        const next = await workshopApi.getRegistrationStatus(result.registrationId, result.statusToken)
        if (!cancelled) {
          setStatus(next)
          if (next.status === 'confirmed') onRegisteredRef.current?.()
        }
      } catch {
        // Keep polling; a transient error should not break the payment screen.
      }
    }
    const timer = window.setInterval(() => void poll(), 4000)
    return () => {
      cancelled = true
      window.clearInterval(timer)
    }
  }, [result, currentStatus])

  // While a seat is held but unpaid, leaving the page (closing the tab, navigating away,
  // unmounting the modal) releases the hold so other people can take the seat.
  const awaitingPayment = step === 'result' && result !== null && currentStatus === 'pending_payment'
  const heldRef = useRef<{ id: string; token: string } | null>(null)
  useEffect(() => {
    heldRef.current = awaitingPayment && result ? { id: result.registrationId, token: result.statusToken } : null
  }, [awaitingPayment, result])
  useEffect(() => {
    const releaseOnLeave = () => {
      const held = heldRef.current
      if (!held) return
      heldRef.current = null
      void workshopApi.releaseRegistration(held.id, held.token, { keepalive: true }).catch(() => undefined)
    }
    window.addEventListener('pagehide', releaseOnLeave)
    return () => {
      window.removeEventListener('pagehide', releaseOnLeave)
      releaseOnLeave()
    }
  }, [])

  function requestClose() {
    if (awaitingPayment) {
      setConfirmLeave(true)
      return
    }
    onClose()
  }

  async function releaseAndClose() {
    if (!result) return
    heldRef.current = null
    setBusy(true)
    setError(null)
    try {
      const { released } = await workshopApi.releaseRegistration(result.registrationId, result.statusToken)
      if (!released) {
        // The hold was no longer pending: the payment may have just arrived.
        const latest = await workshopApi.getRegistrationStatus(result.registrationId, result.statusToken)
        if (latest.status !== 'expired') {
          setStatus(latest)
          setConfirmLeave(false)
          if (latest.status === 'confirmed') onRegisteredRef.current?.()
          return
        }
      }
      onRegisteredRef.current?.()
      onClose()
    } catch (releaseError) {
      setError(releaseError instanceof Error ? releaseError.message : 'Không hủy được giữ chỗ. Vui lòng thử lại.')
    } finally {
      setBusy(false)
    }
  }

  function finish(registration: WorkshopRegistrationResult) {
    setResult(registration)
    setStatus(null)
    setStep('result')
    if (registration.status === 'confirmed') onRegisteredRef.current?.()
  }

  async function handleSubmitForm(event: React.FormEvent) {
    event.preventDefault()
    setError(null)
    setInfo(null)
    setBusy(true)
    try {
      if (isSignedIn && auth) {
        const registration = await workshopApi.registerAuthenticated(
          workshop.id,
          { phoneNumber: phone.trim() || null },
          auth.accessToken,
          async () => (await auth.refreshSession()).accessToken,
        )
        finish(registration)
      } else {
        const response = await workshopApi.requestGuestOtp(workshop.id, {
          fullName: fullName.trim(),
          email: email.trim(),
          phoneNumber: phone.trim() || null,
        })
        setResendAt(Date.now() + 60_000)
        setNow(Date.now())
        setStep('otp')
        setInfo(
          response.developmentOtp
            ? `Môi trường phát triển — mã OTP: ${response.developmentOtp}`
            : `Mã xác minh 6 số đã được gửi tới ${email.trim()}.`,
        )
      }
    } catch (submitError) {
      setError(submitError instanceof Error ? submitError.message : 'Không thể đăng ký. Vui lòng thử lại.')
    } finally {
      setBusy(false)
    }
  }

  async function handleResendOtp() {
    setError(null)
    setBusy(true)
    try {
      const response = await workshopApi.requestGuestOtp(workshop.id, {
        fullName: fullName.trim(),
        email: email.trim(),
        phoneNumber: phone.trim() || null,
      })
      setResendAt(Date.now() + 60_000)
      setNow(Date.now())
      setInfo(response.developmentOtp ? `Mã OTP: ${response.developmentOtp}` : 'Đã gửi lại mã xác minh.')
    } catch (resendError) {
      setError(resendError instanceof Error ? resendError.message : 'Không gửi lại được mã.')
    } finally {
      setBusy(false)
    }
  }

  async function handleVerifyOtp(event: React.FormEvent) {
    event.preventDefault()
    setError(null)
    setBusy(true)
    try {
      const registration = await workshopApi.registerGuest(workshop.id, {
        fullName: fullName.trim(),
        email: email.trim(),
        phoneNumber: phone.trim() || null,
        otp: otp.trim(),
      })
      finish(registration)
    } catch (verifyError) {
      setError(verifyError instanceof Error ? verifyError.message : 'Xác minh thất bại.')
    } finally {
      setBusy(false)
    }
  }

  async function copy(value: string, key: string) {
    try {
      await navigator.clipboard.writeText(value)
      setCopied(key)
      window.setTimeout(() => setCopied(null), 2000)
    } catch {
      setCopied(null)
    }
  }

  const payment = status ? status.payment : result?.payment ?? null
  const registeredEmail = isSignedIn ? user?.email : email.trim()

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-black/50 p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-labelledby="workshop-register-title"
    >
      <div
        className={`relative max-h-[calc(100dvh-2rem)] w-full overflow-y-auto rounded-2xl bg-white p-6 shadow-2xl transition-[max-width] sm:p-8 ${
          awaitingPayment ? 'max-w-lg sm:max-w-2xl' : 'max-w-lg'
        }`}
      >
        <button
          type="button"
          onClick={requestClose}
          className="absolute right-4 top-4 rounded-full p-1.5 text-ink-500 hover:bg-gray-100"
          aria-label="Đóng"
        >
          <X className="size-5" />
        </button>

        <h3 id="workshop-register-title" className="pr-8 text-xl font-bold text-ink-900">
          Đăng ký workshop
        </h3>
        <p className="mt-1 text-sm font-semibold text-brand-600">{workshop.title}</p>
        <p className="mt-1 text-xs text-ink-500">
          {formatWorkshopDate(workshop.startTime)} · {formatWorkshopTimeRange(workshop.startTime, workshop.endTime)} ·{' '}
          <strong className="text-ink-900">{formatWorkshopPrice(workshop.price)}</strong>
        </p>

        {error && (
          <p className="mt-4 flex items-start gap-2 rounded-xl bg-red-50 p-3 text-xs font-semibold text-red-700">
            <AlertCircle className="mt-0.5 size-4 shrink-0" />
            {error}
          </p>
        )}
        {info && step === 'otp' && (
          <p className="mt-4 flex items-start gap-2 rounded-xl bg-blue-50 p-3 text-xs font-semibold text-blue-700">
            <Mail className="mt-0.5 size-4 shrink-0" />
            {info}
          </p>
        )}

        {step === 'form' && (
          <form onSubmit={handleSubmitForm} className="mt-6 space-y-4">
            <div>
              <label className="block text-xs font-semibold text-ink-700" htmlFor="ws-name">Họ và tên</label>
              <input
                id="ws-name"
                type="text"
                required
                minLength={2}
                maxLength={120}
                value={fullName}
                disabled={isSignedIn}
                onChange={(e) => setFullName(e.target.value)}
                placeholder="Ví dụ: Nguyễn Văn A"
                className={inputClass}
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-ink-700" htmlFor="ws-email">
                Email (link tham gia workshop sẽ được gửi tới đây)
              </label>
              <input
                id="ws-email"
                type="email"
                required
                value={email}
                disabled={isSignedIn}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="email@example.com"
                className={inputClass}
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-ink-700" htmlFor="ws-phone">Số điện thoại (không bắt buộc)</label>
              <input
                id="ws-phone"
                type="tel"
                value={phone}
                maxLength={20}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="Ví dụ: 0912 345 678"
                className={inputClass}
              />
            </div>
            {!isSignedIn && (
              <p className="text-xs text-ink-500">
                Chúng tôi sẽ gửi mã xác minh 6 số tới email để xác nhận email của bạn là thật.
              </p>
            )}
            <div className="flex gap-3 pt-2">
              <button
                type="button"
                onClick={onClose}
                className="flex-1 rounded-xl border border-gray-200 py-2.5 text-sm font-bold text-ink-700 hover:bg-gray-50"
              >
                Hủy bỏ
              </button>
              <button
                type="submit"
                disabled={busy}
                className="flex flex-1 items-center justify-center gap-2 rounded-xl bg-brand-600 py-2.5 text-sm font-bold text-white hover:bg-brand-700 disabled:opacity-60"
              >
                {busy && <Loader2 className="size-4 animate-spin" />}
                {isSignedIn
                  ? workshop.price > 0 ? 'Tiếp tục thanh toán' : 'Xác nhận đăng ký'
                  : 'Gửi mã xác minh'}
              </button>
            </div>
          </form>
        )}

        {step === 'otp' && (
          <form onSubmit={handleVerifyOtp} className="mt-6 space-y-4">
            <div>
              <label className="block text-xs font-semibold text-ink-700" htmlFor="ws-otp">Mã xác minh</label>
              <input
                id="ws-otp"
                inputMode="numeric"
                autoComplete="one-time-code"
                required
                pattern="\d{6}"
                maxLength={6}
                value={otp}
                onChange={(e) => setOtp(e.target.value.replace(/\D/g, ''))}
                placeholder="______"
                className={`${inputClass} text-center font-mono text-2xl tracking-[0.5em]`}
              />
            </div>
            <div className="flex items-center justify-between text-xs">
              <button
                type="button"
                onClick={() => { setStep('form'); setOtp(''); setError(null) }}
                className="font-semibold text-ink-500 hover:text-ink-900"
              >
                ← Sửa thông tin
              </button>
              <button
                type="button"
                disabled={busy || now < resendAt}
                onClick={() => void handleResendOtp()}
                className="font-semibold text-brand-600 hover:text-brand-700 disabled:text-ink-500"
              >
                {now < resendAt ? `Gửi lại mã sau ${Math.ceil((resendAt - now) / 1000)}s` : 'Gửi lại mã'}
              </button>
            </div>
            <button
              type="submit"
              disabled={busy || otp.length !== 6}
              className="flex w-full items-center justify-center gap-2 rounded-xl bg-brand-600 py-3 text-sm font-bold text-white hover:bg-brand-700 disabled:opacity-60"
            >
              {busy && <Loader2 className="size-4 animate-spin" />}
              Xác minh &amp; đăng ký
            </button>
          </form>
        )}

        {step === 'result' && result && (
          <div className="mt-6">
            {currentStatus === 'confirmed' && (
              <div className="rounded-xl bg-emerald-50 p-5 text-center">
                <CheckCircle2 className="mx-auto size-10 text-emerald-600" />
                <p className="mt-2 text-base font-bold text-emerald-800">Đăng ký thành công!</p>
                <p className="mt-1 text-sm text-emerald-700">
                  Link tham gia workshop đã được gửi tới <strong>{registeredEmail}</strong>. Nếu không thấy, hãy kiểm tra thư mục Spam/Quảng cáo.
                </p>
              </div>
            )}

            {currentStatus === 'pending_payment' && payment && (
              <div>
                <p className="rounded-xl bg-amber-50 p-3 text-xs font-semibold text-amber-800">
                  Chỗ của bạn được giữ trong 15 phút. Vui lòng quét mã chuyển khoản hoặc chuyển khoản với{' '}
                  <strong>đúng số tiền và nội dung</strong> bên dưới.
                  Thời gian còn lại:{' '}
                  <Countdown
                    expiresAt={payment.expiresAt}
                    onExpired={() => setStatus((prev) => (prev ? { ...prev, status: 'expired', payment: null } : {
                      registrationId: result.registrationId,
                      status: 'expired',
                      amount: result.amount,
                      expiresAt: payment.expiresAt,
                      paidAt: null,
                      workshopTitle: workshop.title,
                      payment: null,
                    }))}
                  />
                </p>
                {/* QR beside the details on wider screens; sized to the viewport so the popup fits */}
                <div className="mt-4 flex flex-col items-center gap-4 sm:flex-row sm:items-stretch">
                  <img
                    src={payment.qrCodeUrl}
                    alt="Mã QR chuyển khoản"
                    className="aspect-square w-[min(260px,40dvh)] shrink-0 rounded-2xl border border-gray-100 bg-white object-contain p-2 shadow-sm sm:w-[min(290px,50dvh)]"
                  />
                  <dl className="flex w-full min-w-0 flex-col justify-center gap-3 rounded-xl bg-gray-50 p-4 text-sm">
                    <div>
                      <dt className="text-xs text-ink-500">Ngân hàng</dt>
                      <dd className="font-semibold text-ink-900">{payment.bankName}</dd>
                    </div>
                    <div>
                      <dt className="text-xs text-ink-500">Số tài khoản</dt>
                      <dd className="flex items-center gap-2 font-semibold text-ink-900">
                        {payment.accountNumber}
                        <button type="button" onClick={() => void copy(payment.accountNumber, 'acc')} className="text-brand-600" aria-label="Sao chép số tài khoản">
                          {copied === 'acc' ? <CheckCircle2 className="size-4" /> : <Clipboard className="size-4" />}
                        </button>
                      </dd>
                    </div>
                    <div>
                      <dt className="text-xs text-ink-500">Chủ tài khoản</dt>
                      <dd className="font-semibold text-ink-900">{payment.accountName}</dd>
                    </div>
                    <div>
                      <dt className="text-xs text-ink-500">Số tiền</dt>
                      <dd className="font-bold text-brand-600">{formatWorkshopPrice(payment.amount)}</dd>
                    </div>
                    <div>
                      <dt className="text-xs text-ink-500">Nội dung chuyển khoản</dt>
                      <dd className="flex items-center gap-2 font-mono font-bold text-ink-900">
                        {payment.transferContent}
                        <button type="button" onClick={() => void copy(payment.transferContent, 'content')} className="text-brand-600" aria-label="Sao chép nội dung">
                          {copied === 'content' ? <CheckCircle2 className="size-4" /> : <Clipboard className="size-4" />}
                        </button>
                      </dd>
                    </div>
                  </dl>
                </div>
                <p className="mt-4 flex items-center justify-center gap-2 text-xs text-ink-500">
                  <Loader2 className="size-3.5 animate-spin" />
                  Đang chờ xác nhận thanh toán… Trang sẽ tự cập nhật.
                </p>
                {confirmLeave && (
                  <div className="mt-4 rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
                    <p className="font-bold">Bạn chưa thanh toán, hủy giữ chỗ?</p>
                    <p className="mt-1 text-xs">
                      Chỗ đang giữ sẽ được nhả ngay cho người khác đăng ký. Nếu bạn đã chuyển khoản, hệ thống vẫn ghi nhận:
                      còn chỗ thì bạn được xác nhận, hết chỗ thì bạn sẽ nhận email hướng dẫn hoàn tiền.
                    </p>
                    <div className="mt-3 flex gap-3">
                      <button
                        type="button"
                        onClick={() => setConfirmLeave(false)}
                        className="flex-1 rounded-xl border border-gray-200 bg-white py-2 text-xs font-bold text-ink-700 hover:bg-gray-50"
                      >
                        Tiếp tục thanh toán
                      </button>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void releaseAndClose()}
                        className="flex flex-1 items-center justify-center gap-2 rounded-xl bg-brand-600 py-2 text-xs font-bold text-white hover:bg-brand-700 disabled:opacity-60"
                      >
                        {busy && <Loader2 className="size-3.5 animate-spin" />}
                        Hủy giữ chỗ &amp; đóng
                      </button>
                    </div>
                  </div>
                )}
              </div>
            )}

            {currentStatus === 'expired' && (
              <div className="rounded-xl bg-gray-50 p-5 text-center text-sm text-ink-700">
                <p className="font-bold text-ink-900">Đã hết thời gian giữ chỗ</p>
                <p className="mt-1">
                  Nếu bạn đã chuyển khoản, hệ thống vẫn sẽ ghi nhận: còn chỗ thì bạn được xác nhận và nhận link tham gia qua email,
                  hết chỗ thì bạn sẽ nhận email hướng dẫn hoàn tiền. Nếu chưa chuyển khoản, bạn có thể đăng ký lại.
                </p>
              </div>
            )}

            {(currentStatus === 'refund_pending' || currentStatus === 'refunded') && (
              <div className="rounded-xl bg-amber-50 p-5 text-center text-sm text-amber-800">
                <p className="font-bold">Không thể xác nhận chỗ cho khoản thanh toán này</p>
                <p className="mt-1">Chúng tôi đã gửi email hướng dẫn hoàn tiền tới {registeredEmail}.</p>
              </div>
            )}

            {!(awaitingPayment && confirmLeave) && (
            <button
              type="button"
              onClick={requestClose}
              className="mt-6 w-full rounded-xl border border-gray-200 py-2.5 text-sm font-bold text-ink-700 hover:bg-gray-50"
            >
              {awaitingPayment ? 'Hủy đăng ký' : 'Đóng'}
            </button>
            )}
          </div>
        )}
      </div>
    </div>
  )
}

export default WorkshopRegisterModal
