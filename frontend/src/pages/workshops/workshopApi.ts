const API_BASE_URL = (
  import.meta.env.VITE_API_URL ||
  import.meta.env.VITE_API_BASE_URL ||
  'http://localhost:5000/api'
).replace(/\/+$/, '')

/* --------------------------------- Types --------------------------------- */

export type WorkshopStatus = 'scheduled' | 'ongoing' | 'completed' | 'cancelled'
export type WorkshopRegistrationStatus =
  | 'pending_payment'
  | 'expired'
  | 'confirmed'
  | 'cancelled'
  | 'refund_pending'
  | 'refunded'
  | 'attended'
export type WorkshopRefundReason =
  | 'workshop_cancelled'
  | 'late_payment_unavailable'
  | 'payment_after_cancellation'
  | 'duplicate_payment'
export type WorkshopRefundStatus = 'awaiting_info' | 'ready' | 'refunded'

export interface PublicWorkshop {
  id: string
  title: string
  description: string | null
  category: string | null
  thumbnailUrl: string | null
  speakerName: string
  speakerTitle: string | null
  startTime: string
  endTime: string
  price: number
  maxParticipants: number | null
  seatsTaken: number
  seatsLeft: number | null
  status: WorkshopStatus
  registrationOpen: boolean
  canRegister: boolean
  createdAt: string
}

export interface AdminWorkshop {
  id: string
  title: string
  description: string | null
  category: string | null
  thumbnailUrl: string | null
  speakerName: string
  speakerTitle: string | null
  startTime: string
  endTime: string
  price: number
  maxParticipants: number | null
  zoomUrl: string | null
  zoomPasscode: string | null
  status: WorkshopStatus
  registrationOpen: boolean
  cancelledAt: string | null
  cancellationReason: string | null
  createdAt: string
  updatedAt: string
  seatsTaken: number
  confirmedCount: number
  pendingPaymentCount: number
  refundPendingCount: number
}

export interface WorkshopFormValues {
  title: string
  description: string | null
  category: string | null
  thumbnailUrl: string | null
  speakerName: string
  speakerTitle: string | null
  startTime: string
  endTime: string
  price: number
  maxParticipants: number | null
  zoomUrl: string | null
  zoomPasscode: string | null
  registrationOpen: boolean
}

export interface BankTransferInformation {
  bankName: string
  accountNumber: string
  accountName: string
  qrCodeUrl: string
  amount: number
  transferContent: string
  expiresAt: string
}

export interface WorkshopRegistrationResult {
  registrationId: string
  status: WorkshopRegistrationStatus
  amount: number
  statusToken: string
  payment: BankTransferInformation | null
  workshop: Pick<PublicWorkshop, 'id' | 'title' | 'startTime' | 'endTime' | 'price'>
}

export interface WorkshopRegistrationStatusView {
  registrationId: string
  status: WorkshopRegistrationStatus
  amount: number
  expiresAt: string | null
  paidAt: string | null
  workshopTitle: string
  payment: BankTransferInformation | null
}

export interface MyWorkshopRegistration {
  registrationId: string
  status: WorkshopRegistrationStatus
  amount: number
  registeredAt: string
  expiresAt: string | null
  statusToken: string
  workshop: PublicWorkshop
}

export interface AdminRegistration {
  id: string
  workshopId: string
  studentId: string | null
  fullName: string
  email: string
  phoneNumber: string | null
  amount: number
  status: WorkshopRegistrationStatus
  transferContent: string | null
  expiresAt: string | null
  paidAt: string | null
  providerTransactionId: string | null
  registeredAt: string
}

export interface AdminRefund {
  id: string
  registrationId: string
  workshopId: string
  workshopTitle: string | null
  fullName: string
  email: string
  amount: number
  reason: WorkshopRefundReason
  providerTransactionId: string | null
  status: WorkshopRefundStatus
  bankCode: string | null
  bankName: string | null
  accountNumber: string | null
  accountName: string | null
  infoSubmittedAt: string | null
  refundedAt: string | null
  refundReference: string | null
  adminNote: string | null
  createdAt: string
  refundQrUrl: string | null
}

export interface RefundBank {
  code: string
  bin: string
  name: string
}

export interface RefundForm {
  refund: {
    id: string
    workshopTitle: string | null
    fullName: string
    amount: number
    reason: WorkshopRefundReason
    status: WorkshopRefundStatus
    bankCode: string | null
    accountNumberMasked: string | null
    accountName: string | null
    refundedAt: string | null
  }
  banks: RefundBank[]
}

export interface BankInfoInput {
  bankCode: string
  accountNumber: string
  accountName: string
}

/* ------------------------------- Formatting ------------------------------ */

const TIME_ZONE = 'Asia/Ho_Chi_Minh'

export function formatWorkshopDate(value: string): string {
  return new Intl.DateTimeFormat('vi-VN', {
    timeZone: TIME_ZONE,
    weekday: 'long',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  }).format(new Date(value))
}

export function formatWorkshopTimeRange(startTime: string, endTime: string): string {
  const format = (value: string) =>
    new Intl.DateTimeFormat('vi-VN', {
      timeZone: TIME_ZONE,
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }).format(new Date(value))
  return `${format(startTime)} – ${format(endTime)}`
}

export function formatWorkshopPrice(price: number): string {
  return price === 0 ? 'Miễn phí' : `${price.toLocaleString('vi-VN')}đ`
}

export function formatSeats(workshop: Pick<PublicWorkshop, 'maxParticipants' | 'seatsLeft'>): string {
  if (workshop.maxParticipants === null) return 'Không giới hạn chỗ'
  if ((workshop.seatsLeft ?? 0) <= 0) return 'Đã hết chỗ'
  return `Còn ${workshop.seatsLeft}/${workshop.maxParticipants} chỗ`
}

export function registrationBlockedReason(workshop: PublicWorkshop): string | null {
  if (workshop.canRegister) return null
  if (workshop.status === 'cancelled') return 'Workshop đã bị hủy'
  if (Date.parse(workshop.startTime) <= Date.now()) return 'Đã hết thời gian đăng ký'
  if (!workshop.registrationOpen) return 'Tạm ngừng nhận đăng ký'
  if (workshop.seatsLeft !== null && workshop.seatsLeft <= 0) return 'Đã hết chỗ'
  return 'Chưa mở đăng ký'
}

export const REGISTRATION_STATUS_LABEL: Record<WorkshopRegistrationStatus, string> = {
  pending_payment: 'Chờ thanh toán',
  expired: 'Hết hạn thanh toán',
  confirmed: 'Đã xác nhận',
  cancelled: 'Đã hủy',
  refund_pending: 'Chờ hoàn tiền',
  refunded: 'Đã hoàn tiền',
  attended: 'Đã tham gia',
}

export const REFUND_REASON_LABEL: Record<WorkshopRefundReason, string> = {
  workshop_cancelled: 'Workshop bị hủy',
  late_payment_unavailable: 'Chuyển khoản trễ, hết chỗ/đóng đăng ký',
  payment_after_cancellation: 'Chuyển khoản sau khi đã hủy',
  duplicate_payment: 'Chuyển khoản trùng',
}

export const REFUND_STATUS_LABEL: Record<WorkshopRefundStatus, string> = {
  awaiting_info: 'Chờ khách nhập tài khoản',
  ready: 'Sẵn sàng hoàn tiền',
  refunded: 'Đã hoàn tiền',
}

/* -------------------------------- Requests ------------------------------- */

interface ApiResponse<T> {
  success: boolean
  message?: string
  data?: T
}

async function parse<T>(response: Response): Promise<T> {
  if (response.status === 204) return undefined as T
  let payload: ApiResponse<T> | { message?: string }
  try {
    payload = (await response.json()) as ApiResponse<T>
  } catch {
    throw new Error(`Máy chủ trả về dữ liệu không hợp lệ (HTTP ${response.status}).`)
  }
  if (!response.ok || !('success' in payload) || !payload.success) {
    throw new Error(payload.message || `Yêu cầu thất bại (HTTP ${response.status}).`)
  }
  return payload.data as T
}

async function publicRequest<T>(path: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers)
  if (init.body && !headers.has('Content-Type')) headers.set('Content-Type', 'application/json')
  const response = await fetch(`${API_BASE_URL}/workshops${path}`, { ...init, headers })
  return parse<T>(response)
}

export type RefreshAccessToken = () => Promise<string>

async function authRequest<T>(
  path: string,
  init: RequestInit,
  accessToken: string | null,
  refreshAccessToken: RefreshAccessToken,
): Promise<T> {
  if (!accessToken) throw new Error('Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.')
  const send = (token: string) => {
    const headers = new Headers(init.headers)
    headers.set('Authorization', `Bearer ${token}`)
    if (init.body && typeof init.body === 'string' && !headers.has('Content-Type')) {
      headers.set('Content-Type', 'application/json')
    }
    return fetch(`${API_BASE_URL}/workshops${path}`, { ...init, headers, credentials: 'include' })
  }
  let response = await send(accessToken)
  if (response.status === 401) response = await send(await refreshAccessToken())
  return parse<T>(response)
}

export const workshopApi = {
  listPublic(limit: number, signal?: AbortSignal) {
    return publicRequest<PublicWorkshop[]>(`?limit=${limit}`, { signal })
  },
  requestGuestOtp(workshopId: string, input: { fullName: string; email: string; phoneNumber: string | null }) {
    return publicRequest<{ sent: true; developmentOtp?: string }>(`/${workshopId}/guest/otp`, {
      method: 'POST',
      body: JSON.stringify(input),
    })
  },
  registerGuest(
    workshopId: string,
    input: { fullName: string; email: string; phoneNumber: string | null; otp: string },
  ) {
    return publicRequest<WorkshopRegistrationResult>(`/${workshopId}/guest/register`, {
      method: 'POST',
      body: JSON.stringify(input),
    })
  },
  registerAuthenticated(
    workshopId: string,
    input: { phoneNumber: string | null },
    accessToken: string | null,
    refresh: RefreshAccessToken,
  ) {
    return authRequest<WorkshopRegistrationResult>(
      `/${workshopId}/register`,
      { method: 'POST', body: JSON.stringify(input) },
      accessToken,
      refresh,
    )
  },
  getRegistrationStatus(registrationId: string, token: string) {
    return publicRequest<WorkshopRegistrationStatusView>(
      `/registrations/${registrationId}/status?token=${encodeURIComponent(token)}`,
      { cache: 'no-store' },
    )
  },
  /** Frees an unpaid seat hold. `keepalive` lets the request finish while the tab is closing. */
  releaseRegistration(registrationId: string, token: string, options: { keepalive?: boolean } = {}) {
    return publicRequest<{ released: boolean }>(`/registrations/${registrationId}/release`, {
      method: 'POST',
      body: JSON.stringify({ token }),
      keepalive: options.keepalive ?? false,
    })
  },
  listMyRegistrations(accessToken: string | null, refresh: RefreshAccessToken) {
    return authRequest<MyWorkshopRegistration[]>('/me/registrations', { method: 'GET' }, accessToken, refresh)
  },
  listRefundBanks() {
    return publicRequest<RefundBank[]>('/refund-banks')
  },
  getRefundForm(refundId: string, token: string) {
    return publicRequest<RefundForm>(`/refunds/${refundId}?token=${encodeURIComponent(token)}`, { cache: 'no-store' })
  },
  submitRefundBankInfo(refundId: string, token: string, input: BankInfoInput) {
    return publicRequest<{ status: WorkshopRefundStatus }>(`/refunds/${refundId}/bank-info`, {
      method: 'POST',
      body: JSON.stringify({ ...input, token }),
    })
  },
}

export function createAdminWorkshopApi(accessToken: string | null, refresh: RefreshAccessToken) {
  const call = <T,>(path: string, init: RequestInit = { method: 'GET' }) =>
    authRequest<T>(`/admin${path}`, init, accessToken, refresh)
  const json = (method: string, body: unknown): RequestInit => ({ method, body: JSON.stringify(body) })

  return {
    list: () => call<AdminWorkshop[]>('/workshops'),
    create: (values: WorkshopFormValues) => call<AdminWorkshop>('/workshops', json('POST', values)),
    update: (id: string, values: WorkshopFormValues) =>
      call<{ workshop: AdminWorkshop; notifiedCount: number }>(`/workshops/${id}`, json('PUT', values)),
    setRegistrationOpen: (id: string, open: boolean) =>
      call<AdminWorkshop>(`/workshops/${id}/registration`, json('PATCH', { open })),
    cancel: (id: string, reason: string) =>
      call<{ refundCount: number; notifiedCount: number }>(`/workshops/${id}/cancel`, json('POST', { reason })),
    remove: (id: string) => call<void>(`/workshops/${id}`, { method: 'DELETE' }),
    registrations: (id: string) => call<AdminRegistration[]>(`/workshops/${id}/registrations`),
    resendZoomEmail: (registrationId: string) =>
      call<{ queued: true }>(`/registrations/${registrationId}/resend-email`, { method: 'POST' }),
    refunds: (status: string) => call<AdminRefund[]>(`/refunds?status=${encodeURIComponent(status)}`),
    updateRefundBankInfo: (id: string, input: BankInfoInput) =>
      call<AdminRefund>(`/refunds/${id}/bank-info`, json('PUT', input)),
    completeRefund: (id: string, input: { reference: string; note: string }) =>
      call<{ refunded: true }>(`/refunds/${id}/complete`, json('POST', input)),
    resendRefundRequest: (id: string) => call<{ queued: true }>(`/refunds/${id}/resend-request`, { method: 'POST' }),
    uploadImage: (file: File) =>
      call<{ url: string }>('/upload-image', {
        method: 'POST',
        body: file,
        headers: { 'Content-Type': file.type },
      }),
  }
}

export type AdminWorkshopApi = ReturnType<typeof createAdminWorkshopApi>
