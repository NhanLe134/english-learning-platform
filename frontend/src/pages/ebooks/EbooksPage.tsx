import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  AlertCircle,
  ArrowRight,
  BookOpen,
  CheckCircle2,
  ChevronRight,
  Clipboard,
  Download,
  ExternalLink,
  LoaderCircle,
  Search,
  Sparkles,
  X,
} from 'lucide-react'
import { SiteHeader } from '../../components/layout/SiteHeader'
import { SiteFooter } from '../../components/layout/SiteFooter'
import { useAuth } from '../auth/auth-context'
import {
  ebookApi,
  ebookReaderPath,
  type ClaimEbookResult,
  type PublicEbookItem,
} from './ebookApi'

const formatPrice = (value: number) => `${value.toLocaleString('vi-VN')}đ`

function EbookCard({
  ebook,
  onAction,
}: {
  ebook: PublicEbookItem
  onAction: (ebook: PublicEbookItem) => void
}) {
  return (
    <article className="group flex overflow-hidden rounded-2xl border border-gray-100 bg-white shadow-sm transition-shadow hover:shadow-lg">
      <div className="relative flex w-40 shrink-0 items-center justify-center overflow-hidden border-r border-gray-100 bg-white sm:w-52">
        {ebook.cover_url ? (
          <img
            src={ebook.cover_url}
            alt={ebook.title}
            className="h-full w-full object-contain p-2 transition-transform duration-300 group-hover:scale-[1.03]"
          />
        ) : (
          <span className="flex size-20 items-center justify-center rounded-2xl bg-brand-50 text-brand-600">
            <BookOpen className="size-10" />
          </span>
        )}
      </div>

      <div className="flex flex-1 flex-col p-4 sm:p-5">
        <h3 className="text-base font-bold leading-snug text-ink-900 transition-colors group-hover:text-brand-600 sm:text-lg">
          {ebook.title}
        </h3>

        <p className="mt-2 line-clamp-3 text-sm leading-relaxed text-ink-500">
          {ebook.description || 'Tài liệu học tiếng Anh độc quyền từ Your English Voice.'}
        </p>

        <div className="mt-auto flex items-end justify-between gap-3 pt-4">
          <div>
            {ebook.price === 0 ? (
              <p className="text-lg font-extrabold text-brand-600 sm:text-xl">Miễn phí</p>
            ) : (
              <p className="text-lg font-extrabold text-brand-600 sm:text-xl">
                {formatPrice(ebook.price)}
              </p>
            )}
          </div>
          <button
            type="button"
            onClick={() => onAction(ebook)}
            className={`flex cursor-pointer items-center gap-1.5 rounded-lg px-3 py-2 text-xs font-medium text-white transition-colors ${
              ebook.price === 0
                ? 'bg-ink-900 hover:bg-ink-700'
                : 'bg-brand-600 hover:bg-brand-700'
            }`}
          >
            {ebook.price === 0 ? (
              <>
                Nhận eBook
                <Download className="size-3.5" />
              </>
            ) : (
              <>
                Mua ebook
                <ChevronRight className="size-3.5" />
              </>
            )}
          </button>
        </div>
      </div>
    </article>
  )
}

export function EbooksPage() {
  const { user, accessToken, refreshSession } = useAuth()
  const [ebooks, setEbooks] = useState<PublicEbookItem[]>([])
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [searchInput, setSearchInput] = useState('')
  const [activeQuery, setActiveQuery] = useState('')

  const [selectedEbook, setSelectedEbook] = useState<PublicEbookItem | null>(null)
  const [fullName, setFullName] = useState('')
  const [emailInput, setEmailInput] = useState('')
  const [phoneInput, setPhoneInput] = useState('')
  const [modalStep, setModalStep] = useState<'info' | 'otp'>('info')
  const [challengeId, setChallengeId] = useState<string | null>(null)
  const [maskedEmail, setMaskedEmail] = useState('')
  const [otpCode, setOtpCode] = useState('')
  const [resendCooldown, setResendCooldown] = useState(0)
  const [submitting, setSubmitting] = useState(false)
  const [modalError, setModalError] = useState<string | null>(null)
  const [claimResult, setClaimResult] = useState<ClaimEbookResult | null>(null)
  const [paidConfirmedUrl, setPaidConfirmedUrl] = useState<string | null>(null)
  const [isPaidConfirmed, setIsPaidConfirmed] = useState(false)
  const [isPaymentProcessing, setIsPaymentProcessing] = useState(false)
  const [copiedKey, setCopiedKey] = useState<string | null>(null)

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
  }, [claimResult, isPaidConfirmed, isPaymentProcessing])

  async function copyText(value: string, key: string) {
    try {
      await navigator.clipboard.writeText(value)
      setCopiedKey(key)
      window.setTimeout(() => setCopiedKey(null), 2000)
    } catch {
      setCopiedKey(null)
    }
  }

  const refreshToken = useCallback(async () => (await refreshSession()).accessToken, [refreshSession])

  useEffect(() => {
    let active = true
    setLoading(true)
    setLoadError(null)
    ebookApi
      .listPublic()
      .then((rows) => {
        if (active) setEbooks(rows)
      })
      .catch((err) => {
        if (active) {
          setLoadError(err instanceof Error ? err.message : 'Không tải được danh sách ebook.')
        }
      })
      .finally(() => {
        if (active) setLoading(false)
      })
    return () => {
      active = false
    }
  }, [])

  const ebookList = useMemo(() => {
    const query = activeQuery.trim().toLowerCase()
    if (!query) return ebooks
    return ebooks.filter(
      (item) =>
        item.title.toLowerCase().includes(query) ||
        (item.description ?? '').toLowerCase().includes(query)
    )
  }, [ebooks, activeQuery])

  function handleOpenAction(ebook: PublicEbookItem) {
    setSelectedEbook(ebook)
    setFullName(user?.fullName ?? '')
    setEmailInput(user?.email ?? '')
    setPhoneInput('')
    setModalStep('info')
    setChallengeId(null)
    setMaskedEmail('')
    setOtpCode('')
    setModalError(null)
    setClaimResult(null)
    setIsPaidConfirmed(false)
    setIsPaymentProcessing(false)
    setPaidConfirmedUrl(null)
    if (user && accessToken) {
      void ebookApi
        .getMyContact(accessToken, refreshToken)
        .then((contact) => {
          if (contact.full_name) setFullName(contact.full_name)
          if (contact.email) setEmailInput(contact.email)
          if (contact.phone) setPhoneInput(contact.phone)
        })
        .catch(() => undefined)
    }
  }

  async function handleRequestVerification(e?: React.FormEvent) {
    e?.preventDefault()
    if (!selectedEbook) return
    const cleanedPhone = phoneInput.replace(/[\s.-]/g, '')
    if (!/^(0|\+84)[35789]\d{8}$/.test(cleanedPhone)) {
      setModalError('Số điện thoại không hợp lệ (VD: 0912345678).')
      return
    }
    setSubmitting(true)
    setModalError(null)
    try {
      // Logged-in users skip email OTP verification
      if (user && accessToken) {
        const result = await ebookApi.claimOrOrder(
          selectedEbook.id,
          {
            full_name: fullName.trim(),
            email: emailInput.trim(),
            phone: phoneInput.trim(),
          },
          accessToken,
          refreshToken
        )
        setClaimResult(result)
        return
      }
      const res = await ebookApi.requestVerification(selectedEbook.id, {
        full_name: fullName.trim(),
        email: emailInput.trim(),
        phone: phoneInput.trim(),
      })
      setChallengeId(res.challenge_id)
      setMaskedEmail(res.masked_email)
      setOtpCode('')
      setResendCooldown(60)
      setModalStep('otp')
    } catch (err) {
      setModalError(err instanceof Error ? err.message : 'Không thể xử lý yêu cầu ebook.')
    } finally {
      setSubmitting(false)
    }
  }

  async function handleVerifyAndProceed(e: React.FormEvent) {
    e.preventDefault()
    if (!selectedEbook || !challengeId) return
    setSubmitting(true)
    setModalError(null)
    try {
      const verified = await ebookApi.verifyEmail(selectedEbook.id, {
        challenge_id: challengeId,
        email: emailInput.trim(),
        code: otpCode.trim(),
      })
      const result = await ebookApi.claimOrOrder(
        selectedEbook.id,
        {
          full_name: fullName.trim(),
          email: emailInput.trim(),
          phone: phoneInput.trim(),
          verification_token: verified.verification_token,
        },
        accessToken,
        refreshToken
      )
      setClaimResult(result)
    } catch (err) {
      setModalError(err instanceof Error ? err.message : 'Không thể xác thực mã OTP.')
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <div className="min-h-screen bg-white">
      <SiteHeader activeTab="ebook" />

      <main>
        <section className="bg-gradient-to-b from-brand-50 via-[#fdf5f6] to-white">
          <div className="mx-auto max-w-7xl px-4 pb-12 pt-14 sm:px-6 lg:px-8 lg:pb-16 lg:pt-20">
            <div className="mx-auto max-w-3xl text-center">
              <span className="inline-flex items-center gap-1.5 rounded-full bg-brand-50 px-3.5 py-1 text-xs font-bold text-brand-600 ring-1 ring-brand-200">
                <Sparkles className="size-3.5" />
                Kho tài liệu độc quyền miễn phí
              </span>

              <h1 className="mt-4 text-3xl font-black leading-tight tracking-tight text-ink-900 sm:text-4xl lg:text-5xl">
                Tủ sách ebook <span className="text-brand-600">Your English Voice</span>
              </h1>

              <p className="mt-4 text-base leading-relaxed text-ink-700 sm:text-lg">
                Hệ thống tài liệu ôn thi độc quyền được biên soạn bởi đội ngũ giảng viên của trung
                tâm — cô đọng, thực chiến và cập nhật theo đề thi mới nhất.
              </p>

              <div className="mx-auto mt-6 max-w-xl">
                <form
                  className="flex items-center gap-3 rounded-2xl bg-white p-2.5 shadow-[0_8px_30px_rgba(200,16,46,0.08)] ring-1 ring-gray-100"
                  onSubmit={(event) => {
                    event.preventDefault()
                    setActiveQuery(searchInput)
                  }}
                >
                  <Search className="ml-2 size-5 shrink-0 text-ink-500" />
                  <input
                    type="search"
                    value={searchInput}
                    onChange={(event) => {
                      setSearchInput(event.target.value)
                      if (!event.target.value) setActiveQuery('')
                    }}
                    placeholder="Tìm ebook theo tên, nội dung..."
                    className="w-full min-w-0 flex-1 bg-transparent py-2 text-sm text-ink-900 outline-none placeholder:text-ink-500"
                  />
                  <button
                    type="submit"
                    className="flex shrink-0 cursor-pointer items-center justify-center gap-2 rounded-xl bg-brand-600 px-5 py-2.5 text-sm font-bold text-white transition-colors hover:bg-brand-700"
                  >
                    Tìm kiếm
                    <ArrowRight className="size-4" />
                  </button>
                </form>
              </div>
            </div>
          </div>
        </section>

        <section className="mx-auto max-w-7xl px-4 pb-16 pt-10 sm:px-6 lg:px-8">
          <div className="flex items-center justify-end">
            <span className="rounded-full bg-brand-50 px-3 py-1 text-xs font-bold text-brand-600">
              Tìm thấy {ebookList.length} ebook
            </span>
          </div>

          {loading ? (
            <div className="mt-12 flex items-center justify-center gap-2 py-12 text-sm text-ink-500">
              <LoaderCircle className="size-5 animate-spin" />
              Đang tải danh sách ebook...
            </div>
          ) : loadError ? (
            <div className="mt-10 flex items-center justify-center gap-2 rounded-2xl border border-rose-200 bg-rose-50 px-4 py-8 text-sm font-medium text-rose-700">
              <AlertCircle className="size-5" />
              {loadError}
            </div>
          ) : ebookList.length === 0 ? (
            <div className="mt-10 rounded-2xl border border-dashed border-gray-200 bg-gray-50 py-16 text-center">
              <BookOpen className="mx-auto size-12 text-ink-400" />
              <h3 className="mt-4 text-base font-bold text-ink-900">
                Hiện chưa có ebook nào được phát hành
              </h3>
              <p className="mt-1 text-sm text-ink-500">
                Vui lòng quay lại sau hoặc thử từ khóa khác nhé!
              </p>
            </div>
          ) : (
            <div className="mt-8 grid gap-6 md:grid-cols-2">
              {ebookList.map((ebook) => (
                <EbookCard key={ebook.id} ebook={ebook} onAction={handleOpenAction} />
              ))}
            </div>
          )}
        </section>

        {selectedEbook && (
          <div
            className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-black/50 p-4 backdrop-blur-xs"
            role="dialog"
            aria-modal="true"
          >
            <div
              className={`relative max-h-[calc(100dvh-2rem)] w-full space-y-4 overflow-y-auto rounded-2xl bg-white p-6 shadow-2xl transition-[max-width] sm:p-8 ${
                claimResult?.requires_payment && !isPaidConfirmed && !isPaymentProcessing
                  ? 'max-w-lg sm:max-w-2xl'
                  : 'max-w-lg'
              }`}
            >
              <div className="flex items-start justify-between gap-2">
                <div>
                  <h3 className="text-lg font-bold text-ink-900">
                    {selectedEbook.price === 0 ? 'Tải tài liệu miễn phí' : 'Đăng ký nhận ebook'}
                  </h3>
                  <p className="mt-1 text-xs font-semibold text-brand-600">{selectedEbook.title}</p>
                </div>
                <button
                  type="button"
                  onClick={() => setSelectedEbook(null)}
                  className="cursor-pointer rounded p-1 text-ink-500 hover:bg-gray-100"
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
                            Cảm ơn bạn đã mua ebook <strong>{selectedEbook.title}</strong>. Link đọc
                            trực tuyến đã được gửi tới <strong>{emailInput}</strong>. Nếu không thấy,
                            hãy kiểm tra thư mục Spam/Quảng cáo.
                          </p>
                        </div>
                        {paidConfirmedUrl && (
                          <a
                            href={ebookReaderPath(paidConfirmedUrl)}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="flex w-full items-center justify-center gap-2 rounded-xl bg-brand-600 py-3 text-sm font-bold text-white transition-colors hover:bg-brand-700"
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
                            Hệ thống đã nhận phản hồi từ ngân hàng cho ebook{' '}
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
                      className="w-full cursor-pointer rounded-xl border border-gray-200 py-2.5 text-sm font-bold text-ink-700 hover:bg-gray-50"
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
                        <div className="flex aspect-square w-[min(240px,38dvh)] shrink-0 items-center justify-center rounded-2xl border border-dashed border-gray-200 bg-gray-50 p-4 text-center text-xs text-ink-500">
                          Chưa cấu hình thông tin QR ngân hàng.
                        </div>
                      )}
                      <dl className="flex w-full min-w-0 flex-col justify-center gap-3 rounded-xl bg-gray-50 p-4 text-sm">
                        <div>
                          <dt className="text-xs text-ink-500">Ngân hàng</dt>
                          <dd className="font-semibold text-ink-900">
                            {claimResult.bank_info?.bank_name || '—'}
                          </dd>
                        </div>
                        <div>
                          <dt className="text-xs text-ink-500">Số tài khoản</dt>
                          <dd className="flex items-center gap-2 font-semibold text-ink-900">
                            {claimResult.bank_info?.account_number || '—'}
                            {claimResult.bank_info?.account_number && (
                              <button
                                type="button"
                                onClick={() =>
                                  void copyText(claimResult.bank_info!.account_number, 'acc')
                                }
                                className="cursor-pointer text-brand-600"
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
                          <dt className="text-xs text-ink-500">Chủ tài khoản</dt>
                          <dd className="font-semibold text-ink-900">
                            {claimResult.bank_info?.account_name || '—'}
                          </dd>
                        </div>
                        <div>
                          <dt className="text-xs text-ink-500">Số tiền</dt>
                          <dd className="font-bold text-brand-600">
                            {formatPrice(selectedEbook.price)}
                          </dd>
                        </div>
                        <div>
                          <dt className="text-xs text-ink-500">Nội dung chuyển khoản</dt>
                          <dd className="flex items-center gap-2 font-mono font-bold text-ink-900">
                            {claimResult.bank_info?.transfer_content}
                            {claimResult.bank_info?.transfer_content && (
                              <button
                                type="button"
                                onClick={() =>
                                  void copyText(claimResult.bank_info!.transfer_content, 'content')
                                }
                                className="cursor-pointer text-brand-600"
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
                    <p className="mt-4 flex items-center justify-center gap-2 text-xs text-ink-500">
                      <LoaderCircle className="size-3.5 animate-spin" />
                      Đang chờ xác nhận thanh toán… Link đọc ebook sẽ được gửi về email ngay sau khi
                      giao dịch thành công.
                    </p>
                    <button
                      type="button"
                      onClick={() => setSelectedEbook(null)}
                      className="mt-5 w-full cursor-pointer rounded-xl border border-gray-200 py-2.5 text-sm font-bold text-ink-700 hover:bg-gray-50"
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
                        className="flex w-full items-center justify-center gap-2 rounded-xl bg-brand-600 py-3 text-sm font-bold text-white transition-colors hover:bg-brand-700"
                      >
                        <ExternalLink className="size-4" />
                        Mở đọc Ebook ngay
                      </a>
                    )}
                    <button
                      type="button"
                      onClick={() => setSelectedEbook(null)}
                      className="w-full cursor-pointer rounded-xl border border-gray-200 py-2.5 text-sm font-bold text-ink-700 hover:bg-gray-50"
                    >
                      Đóng
                    </button>
                  </div>
                )
              ) : modalStep === 'otp' ? (
                <form onSubmit={(e) => void handleVerifyAndProceed(e)} className="space-y-3 text-xs">
                  <div className="rounded-xl border border-brand-100 bg-brand-50 px-3 py-2.5 text-ink-700">
                    Mã xác thực 6 chữ số đã được gửi tới{' '}
                    <strong className="text-ink-900">{maskedEmail || emailInput}</strong>. Vui lòng
                    nhập mã để tiếp tục{' '}
                    {selectedEbook.price === 0 ? 'nhận ebook miễn phí' : 'thanh toán ebook'}.
                  </div>
                  {modalError && (
                    <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 font-medium text-rose-700">
                      {modalError}
                    </div>
                  )}
                  <input
                    type="text"
                    inputMode="numeric"
                    maxLength={6}
                    required
                    value={otpCode}
                    onChange={(e) => setOtpCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                    placeholder="Nhập mã 6 chữ số..."
                    className="w-full rounded-xl border border-gray-200 px-4 py-2.5 text-center font-mono text-base font-bold tracking-[0.35em] text-ink-900 outline-none focus:ring-2 focus:ring-brand-200"
                  />
                  <div className="flex items-center justify-between text-[11px] font-semibold">
                    <button
                      type="button"
                      onClick={() => {
                        setModalStep('info')
                        setModalError(null)
                      }}
                      className="cursor-pointer text-ink-500 hover:text-ink-900"
                    >
                      Đổi thông tin
                    </button>
                    <button
                      type="button"
                      disabled={submitting || resendCooldown > 0}
                      onClick={() => void handleRequestVerification()}
                      className="cursor-pointer text-brand-600 hover:text-brand-700 disabled:cursor-not-allowed disabled:text-ink-400"
                    >
                      {resendCooldown > 0 ? `Gửi lại mã sau ${resendCooldown}s` : 'Gửi lại mã'}
                    </button>
                  </div>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() => setSelectedEbook(null)}
                      className="flex-1 cursor-pointer rounded-xl border border-gray-200 py-2.5 text-xs font-bold text-ink-700 hover:bg-gray-50"
                    >
                      Đóng
                    </button>
                    <button
                      type="submit"
                      disabled={submitting || otpCode.length !== 6}
                      className="flex flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-xl bg-brand-600 py-2.5 text-xs font-bold text-white hover:bg-brand-700 disabled:opacity-50"
                    >
                      {submitting && <LoaderCircle className="size-3.5 animate-spin" />}
                      Xác nhận & tiếp tục
                    </button>
                  </div>
                </form>
              ) : (
                <form
                  onSubmit={(e) => void handleRequestVerification(e)}
                  className="space-y-3 text-xs"
                >
                  {modalError && (
                    <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 font-medium text-rose-700">
                      {modalError}
                    </div>
                  )}
                  <input
                    type="text"
                    required
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    placeholder="Họ và tên..."
                    className="w-full rounded-xl border border-gray-200 px-4 py-2.5 text-sm text-ink-900 outline-none focus:ring-2 focus:ring-brand-200"
                  />
                  <input
                    type="email"
                    required
                    value={emailInput}
                    onChange={(e) => setEmailInput(e.target.value)}
                    placeholder="Địa chỉ email nhận tài liệu..."
                    className="w-full rounded-xl border border-gray-200 px-4 py-2.5 text-sm text-ink-900 outline-none focus:ring-2 focus:ring-brand-200"
                  />
                  <input
                    type="tel"
                    required
                    value={phoneInput}
                    onChange={(e) => setPhoneInput(e.target.value)}
                    placeholder="Số điện thoại..."
                    className="w-full rounded-xl border border-gray-200 px-4 py-2.5 text-sm text-ink-900 outline-none focus:ring-2 focus:ring-brand-200"
                  />
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() => setSelectedEbook(null)}
                      className="flex-1 cursor-pointer rounded-xl border border-gray-200 py-2.5 text-xs font-bold text-ink-700 hover:bg-gray-50"
                    >
                      Đóng
                    </button>
                    <button
                      type="submit"
                      disabled={submitting}
                      className="flex flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-xl bg-brand-600 py-2.5 text-xs font-bold text-white hover:bg-brand-700 disabled:opacity-50"
                    >
                      {submitting && <LoaderCircle className="size-3.5 animate-spin" />}
                      {user && accessToken
                        ? selectedEbook.price === 0
                          ? 'Nhận ebook miễn phí'
                          : 'Tiếp tục thanh toán'
                        : 'Xác thực ngay'}
                    </button>
                  </div>
                </form>
              )}
            </div>
          </div>
        )}
      </main>

      <SiteFooter />
    </div>
  )
}
