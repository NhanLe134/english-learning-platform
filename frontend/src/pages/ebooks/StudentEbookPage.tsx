import { useCallback, useEffect, useState, type FormEvent } from 'react'
import {
  AlertCircle,
  BookOpen,
  CheckCircle2,
  Clipboard,
  ExternalLink,
  LoaderCircle,
  X,
} from 'lucide-react'
import { useAuth } from '../auth/auth-context'
import { StudentHeader } from '../courses/components/StudentHeader'
import '../courses/student-courses.css'
import {
  ebookApi,
  ebookReaderPath,
  type ClaimEbookResult,
  type OwnedEbookItem,
  type PublicEbookItem,
} from './ebookApi'

export function StudentEbookPage() {
  const { user, accessToken, refreshSession } = useAuth()
  const [catalog, setCatalog] = useState<PublicEbookItem[]>([])
  const [owned, setOwned] = useState<OwnedEbookItem[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const [selectedEbook, setSelectedEbook] = useState<PublicEbookItem | null>(null)
  const [fullName, setFullName] = useState(user?.fullName ?? '')
  const [email, setEmail] = useState(user?.email ?? '')
  const [phone, setPhone] = useState('')
  const [modalStep, setModalStep] = useState<'info' | 'otp'>('info')
  const [challengeId, setChallengeId] = useState<string | null>(null)
  const [maskedEmail, setMaskedEmail] = useState('')
  const [otpCode, setOtpCode] = useState('')
  const [resendCooldown, setResendCooldown] = useState(0)
  const [submitting, setSubmitting] = useState(false)
  const [claimResult, setClaimResult] = useState<ClaimEbookResult | null>(null)
  const [isPaidConfirmed, setIsPaidConfirmed] = useState(false)
  const [isPaymentProcessing, setIsPaymentProcessing] = useState(false)
  const [paidConfirmedUrl, setPaidConfirmedUrl] = useState<string | null>(null)
  const [copiedKey, setCopiedKey] = useState<string | null>(null)

  const copyText = async (value: string, key: string) => {
    try {
      await navigator.clipboard.writeText(value)
      setCopiedKey(key)
      window.setTimeout(() => setCopiedKey(null), 2000)
    } catch {
      setCopiedKey(null)
    }
  }

  const refreshToken = useCallback(async () => (await refreshSession()).accessToken, [refreshSession])

  const loadData = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const pub = await ebookApi.listPublic()
      setCatalog(pub)
      if (accessToken) {
        const my = await ebookApi.listMy(accessToken, refreshToken)
        setOwned(my)
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Không tải được danh sách Ebook.')
    } finally {
      setLoading(false)
    }
  }, [accessToken, refreshToken])

  useEffect(() => {
    void loadData()
  }, [loadData])

  useEffect(() => {
    if (resendCooldown <= 0) return
    const timer = window.setTimeout(() => setResendCooldown((prev) => Math.max(0, prev - 1)), 1000)
    return () => window.clearTimeout(timer)
  }, [resendCooldown])

  useEffect(() => {
    const orderId = claimResult?.order?.id
    const statusToken = claimResult?.status_token
    if (!claimResult?.requires_payment || !orderId || !statusToken || isPaidConfirmed) return
    let cancelled = false
    const poll = async () => {
      try {
        const next = await ebookApi.getOrderStatus(orderId, statusToken)
        if (cancelled) return
        if (next.status === 'paid') {
          setIsPaymentProcessing(false)
          setIsPaidConfirmed(true)
          setPaidConfirmedUrl(next.reader_url)
          void loadData()
        } else if (next.is_processing) {
          setIsPaymentProcessing(true)
        }
      } catch {
        // Keep polling; a transient error should not break the payment screen.
      }
    }
    void poll()
    const timer = window.setInterval(() => void poll(), isPaymentProcessing ? 1500 : 2500)
    return () => {
      cancelled = true
      window.clearInterval(timer)
    }
  }, [claimResult, isPaidConfirmed, isPaymentProcessing, loadData])

  const ownedIds = new Set(owned.map((item) => item.id))

  const openClaimModal = (item: PublicEbookItem) => {
    setSelectedEbook(item)
    setFullName(user?.fullName ?? '')
    setEmail(user?.email ?? '')
    setPhone('')
    setModalStep('info')
    setChallengeId(null)
    setMaskedEmail('')
    setOtpCode('')
    setClaimResult(null)
    setIsPaidConfirmed(false)
    setIsPaymentProcessing(false)
    setPaidConfirmedUrl(null)
    setError(null)
    if (user && accessToken) {
      void ebookApi
        .getMyContact(accessToken, refreshToken)
        .then((contact) => {
          if (contact.full_name) setFullName(contact.full_name)
          if (contact.email) setEmail(contact.email)
          if (contact.phone) setPhone(contact.phone)
        })
        .catch(() => undefined)
    }
  }

  const handleRequestVerification = async (e?: FormEvent) => {
    e?.preventDefault()
    if (!selectedEbook) return
    const cleanedPhone = phone.replace(/[\s.-]/g, '')
    if (!/^(0|\+84)[35789]\d{8}$/.test(cleanedPhone)) {
      setError('Số điện thoại không hợp lệ (VD: 0912345678).')
      return
    }
    setSubmitting(true)
    setError(null)
    try {
      // Logged-in students skip email OTP verification
      if (user && accessToken) {
        const res = await ebookApi.claimOrOrder(
          selectedEbook.id,
          {
            full_name: fullName.trim(),
            email: email.trim(),
            phone: phone.trim(),
          },
          accessToken,
          refreshToken
        )
        setClaimResult(res)
        if (!res.requires_payment) {
          await loadData()
        }
        return
      }
      const res = await ebookApi.requestVerification(selectedEbook.id, {
        full_name: fullName.trim(),
        email: email.trim(),
        phone: phone.trim(),
      })
      setChallengeId(res.challenge_id)
      setMaskedEmail(res.masked_email)
      setOtpCode('')
      setResendCooldown(60)
      setModalStep('otp')
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Không thể xử lý yêu cầu Ebook.')
    } finally {
      setSubmitting(false)
    }
  }

  const handleVerifyAndProceed = async (e: FormEvent) => {
    e.preventDefault()
    if (!selectedEbook || !challengeId) return
    setSubmitting(true)
    setError(null)
    try {
      const verified = await ebookApi.verifyEmail(selectedEbook.id, {
        challenge_id: challengeId,
        email: email.trim(),
        code: otpCode.trim(),
      })
      const res = await ebookApi.claimOrOrder(
        selectedEbook.id,
        {
          full_name: fullName.trim(),
          email: email.trim(),
          phone: phone.trim(),
          verification_token: verified.verification_token,
        },
        accessToken,
        refreshToken
      )
      setClaimResult(res)
      if (!res.requires_payment) {
        await loadData()
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Không thể xử lý yêu cầu Ebook.')
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <div className="student-portal-page">
      <StudentHeader activePage="ebook" />
      <main className="student-portal-content mx-auto max-w-6xl space-y-8 px-4 py-6">
        <div>
          <h1 className="text-2xl font-extrabold text-ink-900">Thư viện Ebook</h1>
          <p className="text-xs text-slate-500">
            Nhận Ebook miễn phí hoặc mua Ebook với quyền truy cập trực tuyến vĩnh viễn.
          </p>
        </div>

        {error && !selectedEbook && (
          <div className="flex items-center gap-2 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs font-medium text-rose-700">
            <AlertCircle className="size-4" />
            {error}
          </div>
        )}

        {loading ? (
          <div className="flex items-center justify-center gap-2 py-16 text-xs text-slate-500">
            <LoaderCircle className="size-4 animate-spin" /> Đang tải Ebook…
          </div>
        ) : (
          <>
            <section className="space-y-4">
              <div className="flex items-center justify-between">
                <h2 className="text-lg font-extrabold text-slate-900">
                  Ebook của tôi ({owned.length})
                </h2>
              </div>
              {owned.length === 0 ? (
                <div className="rounded-2xl border border-dashed border-slate-200 bg-slate-50 py-10 text-center text-xs text-slate-500">
                  Bạn chưa sở hữu Ebook nào. Hãy chọn một Ebook ở phần bên dưới nhé!
                </div>
              ) : (
                <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                  {owned.map((item) => (
                    <article
                      key={item.id}
                      className="flex gap-4 rounded-2xl border border-emerald-200 bg-white p-4 shadow-2xs"
                    >
                      <div className="flex h-28 w-24 shrink-0 items-center justify-center overflow-hidden rounded-xl border border-slate-100 bg-white">
                        {item.cover_url ? (
                          <img
                            src={item.cover_url}
                            alt={item.title}
                            className="h-full w-full object-contain p-1"
                          />
                        ) : (
                          <BookOpen className="size-7 text-slate-400" />
                        )}
                      </div>
                      <div className="flex min-w-0 flex-1 flex-col justify-between">
                        <div>
                          <h3 className="text-sm font-extrabold text-slate-900">{item.title}</h3>
                          <p className="mt-1 line-clamp-2 text-xs text-slate-500">
                            {item.description || 'Quyền truy cập vĩnh viễn.'}
                          </p>
                        </div>
                        <div className="mt-3 flex items-center justify-between gap-2">
                          <span className="text-[11px] font-semibold text-emerald-700">
                            Đã sở hữu
                          </span>
                          {item.reader_url ? (
                            <a
                              href={ebookReaderPath(item.reader_url)}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-emerald-600 px-3 text-xs font-bold text-white hover:bg-emerald-700"
                            >
                              <ExternalLink className="size-3.5" /> Mở đọc Ebook
                            </a>
                          ) : (
                            <span className="text-xs text-slate-400">Chưa cập nhật tệp PDF</span>
                          )}
                        </div>
                      </div>
                    </article>
                  ))}
                </div>
              )}
            </section>

            <section className="space-y-4">
              <div className="flex items-center justify-between">
                <h2 className="text-lg font-extrabold text-slate-900">
                  Ebook khác ({catalog.filter((item) => !ownedIds.has(item.id)).length})
                </h2>
              </div>
              {catalog.filter((item) => !ownedIds.has(item.id)).length === 0 ? (
                <p className="rounded-2xl border border-dashed border-slate-200 bg-slate-50 py-10 text-center text-xs text-slate-500">
                  Hiện không còn Ebook khác nào chưa sở hữu.
                </p>
              ) : (
                <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                  {catalog
                    .filter((item) => !ownedIds.has(item.id))
                    .map((item) => (
                      <article
                        key={item.id}
                        className="flex gap-4 rounded-2xl border border-slate-200 bg-white p-4 shadow-2xs"
                      >
                        <div className="flex h-32 w-28 shrink-0 items-center justify-center overflow-hidden rounded-xl border border-slate-100 bg-white">
                          {item.cover_url ? (
                            <img
                              src={item.cover_url}
                              alt={item.title}
                              className="h-full w-full object-contain p-1"
                            />
                          ) : (
                            <BookOpen className="size-8 text-slate-400" />
                          )}
                        </div>
                        <div className="flex min-w-0 flex-1 flex-col justify-between">
                          <div>
                            <h3 className="text-base font-extrabold text-slate-900">
                              {item.title}
                            </h3>
                            <p className="mt-1 line-clamp-2 text-xs text-slate-500">
                              {item.description || 'Tài liệu học tiếng Anh độc quyền.'}
                            </p>
                          </div>
                          <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
                            <span className="text-sm font-extrabold text-[#C8102E]">
                              {item.price === 0
                                ? 'Miễn phí'
                                : `${item.price.toLocaleString('vi-VN')}đ`}
                            </span>
                            <button
                              type="button"
                              onClick={() => openClaimModal(item)}
                              className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-lg bg-[#C8102E] px-3 text-xs font-bold text-white hover:bg-[#A60D26]"
                            >
                              {item.price === 0 ? 'Nhận eBook' : 'Mua Ebook'}
                            </button>
                          </div>
                        </div>
                      </article>
                    ))}
                </div>
              )}
            </section>
          </>
        )}
      </main>

      {selectedEbook && (
        <div className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-black/50 p-4 backdrop-blur-xs">
          <div
            className={`max-h-[calc(100dvh-2rem)] w-full space-y-4 overflow-y-auto rounded-2xl bg-white p-6 shadow-2xl transition-[max-width] sm:p-8 ${
              claimResult?.requires_payment && !isPaidConfirmed && !isPaymentProcessing
                ? 'max-w-lg sm:max-w-2xl'
                : 'max-w-lg'
            }`}
          >
            <div className="flex items-start justify-between gap-2">
              <div>
                <h2 className="text-base font-extrabold text-slate-900">{selectedEbook.title}</h2>
                <p className="text-xs font-bold text-[#C8102E]">
                  {selectedEbook.price === 0
                    ? 'Miễn phí'
                    : `${selectedEbook.price.toLocaleString('vi-VN')}đ`}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedEbook(null)}
                className="cursor-pointer rounded p-1 hover:bg-slate-100"
              >
                <X className="size-4" />
              </button>
            </div>

            {claimResult ? (
              claimResult.requires_payment && (isPaidConfirmed || isPaymentProcessing) ? (
                <div className="space-y-4">
                  {isPaidConfirmed ? (
                    <>
                      <div className="rounded-xl bg-emerald-50 p-5 text-center">
                        <CheckCircle2 className="mx-auto size-10 text-emerald-600" />
                        <p className="mt-2 text-base font-bold text-emerald-800">
                          Thanh toán thành công!
                        </p>
                        <p className="mt-1 text-sm text-emerald-700">
                          Cảm ơn bạn đã mua Ebook <strong>{selectedEbook.title}</strong>. Link đọc
                          trực tuyến đã được gửi tới <strong>{email}</strong>. Nếu không thấy, hãy
                          kiểm tra thư mục Spam/Quảng cáo.
                        </p>
                      </div>
                      {paidConfirmedUrl && (
                        <a
                          href={ebookReaderPath(paidConfirmedUrl)}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="flex w-full items-center justify-center gap-2 rounded-xl bg-[#C8102E] py-3 text-sm font-bold text-white hover:bg-[#A60D26]"
                        >
                          <ExternalLink className="size-4" />
                          Mở đọc Ebook ngay
                        </a>
                      )}
                    </>
                  ) : (
                    <>
                      <div className="rounded-xl bg-amber-50 p-5 text-center">
                        <LoaderCircle className="mx-auto size-10 animate-spin text-amber-600" />
                        <p className="mt-2 text-base font-bold text-amber-900">
                          Đang chờ xác nhận thanh toán…
                        </p>
                        <p className="mt-1 text-sm text-amber-800">
                          Hệ thống đã nhận phản hồi từ ngân hàng cho Ebook{' '}
                          <strong>{selectedEbook.title}</strong> và đang hoàn tất ghi nhận đơn
                          hàng. Vui lòng đợi trong giây lát…
                        </p>
                      </div>
                      <button
                        type="button"
                        disabled
                        className="flex w-full items-center justify-center gap-2 rounded-xl bg-amber-500 py-3 text-sm font-bold text-white opacity-90"
                      >
                        <LoaderCircle className="size-4 animate-spin" />
                        Đang xác nhận…
                      </button>
                    </>
                  )}
                  <button
                    type="button"
                    onClick={() => setSelectedEbook(null)}
                    className="w-full cursor-pointer rounded-xl border border-slate-200 py-2.5 text-sm font-bold text-slate-700 hover:bg-slate-50"
                  >
                    Đóng
                  </button>
                </div>
              ) : claimResult.requires_payment ? (
                <div>
                  <p className="rounded-xl bg-amber-50 p-3 text-xs font-semibold text-amber-800">
                    Vui lòng quét mã QR hoặc chuyển khoản với{' '}
                    <strong>đúng số tiền và nội dung</strong> bên dưới.{' '}
                    {claimResult.notification_message}
                  </p>
                  <div className="mt-4 flex flex-col items-center gap-4 sm:flex-row sm:items-stretch">
                    {claimResult.bank_info?.qr_url ? (
                      <img
                        src={claimResult.bank_info.qr_url}
                        alt="Mã QR chuyển khoản"
                        className="aspect-square w-[min(260px,40dvh)] shrink-0 rounded-2xl border border-gray-100 bg-white object-contain p-2 shadow-sm sm:w-[min(290px,50dvh)]"
                      />
                    ) : (
                      <div className="flex aspect-square w-[min(240px,38dvh)] shrink-0 items-center justify-center rounded-2xl border border-dashed border-slate-200 bg-slate-50 p-4 text-center text-xs text-slate-500">
                        Chưa cấu hình thông tin QR ngân hàng.
                      </div>
                    )}
                    <dl className="flex w-full min-w-0 flex-col justify-center gap-3 rounded-xl bg-slate-50 p-4 text-sm">
                      <div>
                        <dt className="text-xs text-slate-500">Ngân hàng</dt>
                        <dd className="font-semibold text-slate-900">
                          {claimResult.bank_info?.bank_name || '—'}
                        </dd>
                      </div>
                      <div>
                        <dt className="text-xs text-slate-500">Số tài khoản</dt>
                        <dd className="flex items-center gap-2 font-semibold text-slate-900">
                          {claimResult.bank_info?.account_number || '—'}
                          {claimResult.bank_info?.account_number && (
                            <button
                              type="button"
                              onClick={() =>
                                void copyText(claimResult.bank_info!.account_number, 'acc')
                              }
                              className="cursor-pointer text-[#C8102E]"
                              aria-label="Sao chép số tài khoản"
                            >
                              {copiedKey === 'acc' ? (
                                <CheckCircle2 className="size-4" />
                              ) : (
                                <Clipboard className="size-4" />
                              )}
                            </button>
                          )}
                        </dd>
                      </div>
                      <div>
                        <dt className="text-xs text-slate-500">Chủ tài khoản</dt>
                        <dd className="font-semibold text-slate-900">
                          {claimResult.bank_info?.account_name || '—'}
                        </dd>
                      </div>
                      <div>
                        <dt className="text-xs text-slate-500">Số tiền</dt>
                        <dd className="font-bold text-[#C8102E]">
                          {selectedEbook.price.toLocaleString('vi-VN')}đ
                        </dd>
                      </div>
                      <div>
                        <dt className="text-xs text-slate-500">Nội dung chuyển khoản</dt>
                        <dd className="flex items-center gap-2 font-mono font-bold text-slate-900">
                          {claimResult.bank_info?.transfer_content}
                          {claimResult.bank_info?.transfer_content && (
                            <button
                              type="button"
                              onClick={() =>
                                void copyText(claimResult.bank_info!.transfer_content, 'content')
                              }
                              className="cursor-pointer text-[#C8102E]"
                              aria-label="Sao chép nội dung"
                            >
                              {copiedKey === 'content' ? (
                                <CheckCircle2 className="size-4" />
                              ) : (
                                <Clipboard className="size-4" />
                              )}
                            </button>
                          )}
                        </dd>
                      </div>
                    </dl>
                  </div>
                  <p className="mt-4 flex items-center justify-center gap-2 text-xs text-slate-500">
                    <LoaderCircle className="size-3.5 animate-spin" />
                    Đang chờ xác nhận thanh toán… Link đọc Ebook sẽ được gửi về email ngay sau khi
                    giao dịch thành công.
                  </p>
                  <button
                    type="button"
                    onClick={() => setSelectedEbook(null)}
                    className="mt-5 w-full cursor-pointer rounded-xl border border-slate-200 py-2.5 text-sm font-bold text-slate-700 hover:bg-slate-50"
                  >
                    Đóng
                  </button>
                </div>
              ) : (
                <div className="space-y-4">
                  <div className="rounded-xl bg-emerald-50 p-5 text-center">
                    <CheckCircle2 className="mx-auto size-10 text-emerald-600" />
                    <p className="mt-2 text-base font-bold text-emerald-800">
                      Xác thực thành công!
                    </p>
                    <p className="mt-1 text-sm text-emerald-700">
                      {claimResult.notification_message}
                    </p>
                  </div>
                  {claimResult.reader_url && (
                    <a
                      href={ebookReaderPath(claimResult.reader_url)}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="flex w-full items-center justify-center gap-2 rounded-xl bg-[#C8102E] py-3 text-sm font-bold text-white hover:bg-[#A60D26]"
                    >
                      <ExternalLink className="size-4" />
                      Mở đọc Ebook ngay
                    </a>
                  )}
                  <button
                    type="button"
                    onClick={() => setSelectedEbook(null)}
                    className="w-full cursor-pointer rounded-xl border border-slate-200 py-2.5 text-sm font-bold text-slate-700 hover:bg-slate-50"
                  >
                    Đóng
                  </button>
                </div>
              )
            ) : modalStep === 'otp' ? (
              <form onSubmit={(e) => void handleVerifyAndProceed(e)} className="space-y-3 text-xs">
                <div className="rounded-xl border border-rose-100 bg-rose-50 px-3 py-2.5 text-slate-700">
                  Mã xác thực 6 chữ số đã được gửi tới{' '}
                  <strong className="text-slate-900">{maskedEmail || email}</strong>. Vui lòng nhập
                  mã để tiếp tục{' '}
                  {selectedEbook.price === 0 ? 'nhận Ebook miễn phí' : 'thanh toán Ebook'}.
                </div>
                {error && <p className="font-medium text-rose-600">{error}</p>}
                <input
                  type="text"
                  inputMode="numeric"
                  maxLength={6}
                  required
                  value={otpCode}
                  onChange={(e) => setOtpCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                  placeholder="Nhập mã 6 chữ số..."
                  className="h-10 w-full rounded-lg border border-slate-300 px-3 text-center font-mono text-base font-bold tracking-[0.35em] outline-none focus:border-[#C8102E]"
                />
                <div className="flex items-center justify-between text-[11px] font-semibold">
                  <button
                    type="button"
                    onClick={() => {
                      setModalStep('info')
                      setError(null)
                    }}
                    className="cursor-pointer text-slate-500 hover:text-slate-900"
                  >
                    Đổi thông tin
                  </button>
                  <button
                    type="button"
                    disabled={submitting || resendCooldown > 0}
                    onClick={() => void handleRequestVerification()}
                    className="cursor-pointer text-[#C8102E] hover:text-[#A60D26] disabled:cursor-not-allowed disabled:text-slate-400"
                  >
                    {resendCooldown > 0 ? `Gửi lại mã sau ${resendCooldown}s` : 'Gửi lại mã'}
                  </button>
                </div>
                <button
                  type="submit"
                  disabled={submitting || otpCode.length !== 6}
                  className="flex h-10 w-full cursor-pointer items-center justify-center gap-2 rounded-xl bg-[#C8102E] font-bold text-white hover:bg-[#A60D26] disabled:opacity-50"
                >
                  {submitting && <LoaderCircle className="size-4 animate-spin" />}
                  Xác nhận & tiếp tục
                </button>
              </form>
            ) : (
              <form
                onSubmit={(e) => void handleRequestVerification(e)}
                className="space-y-3 text-xs"
              >
                <p className="text-slate-600">
                  {user && accessToken
                    ? `Vui lòng kiểm tra thông tin trước khi ${
                        selectedEbook.price === 0 ? 'nhận Ebook miễn phí' : 'thanh toán Ebook'
                      }:`
                    : `Vui lòng nhập đầy đủ thông tin và xác thực email trước khi ${
                        selectedEbook.price === 0 ? 'tải Ebook miễn phí' : 'thanh toán Ebook'
                      }:`}
                </p>
                {error && <p className="font-medium text-rose-600">{error}</p>}
                <div>
                  <label className="mb-1 block font-bold">Họ và tên *</label>
                  <input
                    type="text"
                    required
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    className="h-9 w-full rounded-lg border border-slate-300 px-3 outline-none focus:border-[#C8102E]"
                  />
                </div>
                <div>
                  <label className="mb-1 block font-bold">Email *</label>
                  <input
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    className="h-9 w-full rounded-lg border border-slate-300 px-3 outline-none focus:border-[#C8102E]"
                  />
                </div>
                <div>
                  <label className="mb-1 block font-bold">Số điện thoại *</label>
                  <input
                    type="tel"
                    required
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    placeholder="09xxxxxxxx"
                    className="h-9 w-full rounded-lg border border-slate-300 px-3 outline-none focus:border-[#C8102E]"
                  />
                </div>
                <button
                  type="submit"
                  disabled={submitting}
                  className="flex h-10 w-full cursor-pointer items-center justify-center gap-2 rounded-xl bg-[#C8102E] font-bold text-white hover:bg-[#A60D26] disabled:opacity-50"
                >
                  {submitting && <LoaderCircle className="size-4 animate-spin" />}
                  {user && accessToken
                    ? selectedEbook.price === 0
                      ? 'Nhận Ebook miễn phí'
                      : 'Tiếp tục thanh toán'
                    : 'Xác thực ngay'}
                </button>
              </form>
            )}
          </div>
        </div>
      )}
    </div>
  )
}

export default StudentEbookPage
