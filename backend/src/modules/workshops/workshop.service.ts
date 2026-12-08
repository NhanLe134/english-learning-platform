import { randomUUID } from 'node:crypto'
import { env } from '../../config/env.js'
import { createResendClient } from '../../config/resend.js'
import { buildSePayVietQrImageUrl } from '../../config/sepay.js'
import { uploadImageBufferToCloudinary } from '../../config/cloudinary.js'
import {
  generateRegistrationOtp,
  hashRegistrationOtp,
  REGISTRATION_OTP_EXPIRY_MS,
  REGISTRATION_OTP_MAX_ATTEMPTS,
  REGISTRATION_OTP_RESEND_COOLDOWN_MS,
  registrationOtpMatches,
} from '../auth/registration-otp.js'
import { WorkshopRequestError } from './workshop.errors.js'
import { workshopEmailService, type WorkshopEmailService } from './workshop-email.service.js'
import {
  REFUND_BANKS,
  WORKSHOP_ORDER_HOLD_MINUTES,
  buildRefundQrUrl,
  escapeHtml,
  extractWorkshopTransferCodes,
  findRefundBank,
  generateWorkshopTransferContent,
  guestOtpSubject,
  signWorkshopToken,
  verifyWorkshopToken,
} from './workshop.helpers.js'
import { workshopRepository, type RegistrationCounts, type WorkshopRepository } from './workshop.repository.js'
import type {
  AdminWorkshopItem,
  BankTransferInformation,
  MyWorkshopRegistration,
  RefundBank,
  WorkshopInput,
  WorkshopListItem,
  WorkshopRecord,
  WorkshopRefundRecord,
  WorkshopRefundStatus,
  WorkshopRegistrationRecord,
  WorkshopRegistrationResult,
  WorkshopRegistrationStatusView,
} from './workshop.types.js'

export { WorkshopRequestError } from './workshop.errors.js'

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
const PHONE_PATTERN = /^\+?[0-9 .-]{8,20}$/
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const MAX_PRICE = 100_000_000
const MIN_PAID_PRICE = 1_000
const ALLOWED_IMAGE_MIME_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/gif'])
const MAX_UPLOAD_IMAGE_BYTES = 8 * 1024 * 1024

type Body = Record<string, unknown>

export interface WorkshopActor {
  id: string
  email: string
  full_name: string
  phone_number?: string | null
}

export interface WorkshopBankTransferEvent {
  id: number
  transferType: string
  accountNumber: string
  transferAmount: number
  code?: string | null
  content: string
  description?: string | null
}

type OtpSender = (to: string, subject: string, html: string) => Promise<void>

async function sendOtpWithResend(to: string, subject: string, html: string): Promise<void> {
  if (!env.resendApiKey || !env.emailFrom) throw new Error('RESEND_API_KEY or EMAIL_FROM is missing.')
  const { error } = await createResendClient().emails.send({ from: env.emailFrom, to, subject, html })
  if (error) throw new Error(`Resend rejected the email (${error.name}): ${error.message}`)
}

export function renderGuestOtpEmail(fullName: string, workshopTitle: string, otp: string): string {
  return `<!doctype html>
<html lang="vi">
  <body style="margin:0;background:#f7f7f7;font-family:Arial,sans-serif;color:#1a1c1d">
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="padding:32px 12px">
      <tr><td align="center">
        <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:520px;background:#fff;border-radius:12px;padding:32px">
          <tr><td>
            <p style="margin:0 0 8px;color:#bc0002;font-weight:bold">YOUR ENGLISH VOICE · WORKSHOP</p>
            <h1 style="margin:0 0 20px;font-size:22px">Xác minh email đăng ký workshop</h1>
            <p>Xin chào ${escapeHtml(fullName)},</p>
            <p>Bạn đang đăng ký workshop <strong>${escapeHtml(workshopTitle)}</strong>. Nhập mã sau để xác nhận email:</p>
            <p style="margin:28px 0;text-align:center;font-size:32px;font-weight:bold;letter-spacing:10px;color:#bc0002">${otp}</p>
            <p>Mã có hiệu lực trong 10 phút. Không chia sẻ mã này với bất kỳ ai.</p>
            <p>Nếu bạn không yêu cầu, hãy bỏ qua email này.</p>
          </td></tr>
        </table>
      </td></tr>
    </table>
  </body>
</html>`
}

/* ------------------------------ Validation ------------------------------ */

function optionalText(body: Body, key: string, max: number, label: string): string | null {
  const value = body[key]
  if (value === undefined || value === null) return null
  if (typeof value !== 'string') throw new WorkshopRequestError(`${label} không hợp lệ.`, 400)
  const trimmed = value.trim()
  if (trimmed.length > max) throw new WorkshopRequestError(`${label} tối đa ${max} ký tự.`, 400)
  return trimmed || null
}

function requiredText(body: Body, key: string, min: number, max: number, label: string): string {
  const value = optionalText(body, key, max, label)
  if (!value || value.length < min) throw new WorkshopRequestError(`Vui lòng nhập ${label.toLowerCase()}.`, 400)
  return value
}

function optionalHttpsUrl(body: Body, key: string, label: string): string | null {
  const value = optionalText(body, key, 2000, label)
  if (!value) return null
  let url: URL
  try {
    url = new URL(value)
  } catch {
    throw new WorkshopRequestError(`${label} không phải là đường dẫn hợp lệ.`, 400)
  }
  if (url.protocol !== 'https:') throw new WorkshopRequestError(`${label} phải bắt đầu bằng https://`, 400)
  return url.toString()
}

function requiredIsoTime(body: Body, key: string, label: string): string {
  const value = body[key]
  if (typeof value !== 'string' || !value.trim()) throw new WorkshopRequestError(`Vui lòng nhập ${label.toLowerCase()}.`, 400)
  const time = Date.parse(value)
  if (!Number.isFinite(time)) throw new WorkshopRequestError(`${label} không hợp lệ.`, 400)
  return new Date(time).toISOString()
}

export function parseWorkshopInput(body: unknown): WorkshopInput {
  if (!body || typeof body !== 'object') throw new WorkshopRequestError('Dữ liệu workshop không hợp lệ.', 400)
  const input = body as Body

  const startTime = requiredIsoTime(input, 'startTime', 'Thời gian bắt đầu')
  const endTime = requiredIsoTime(input, 'endTime', 'Thời gian kết thúc')
  if (Date.parse(endTime) <= Date.parse(startTime)) {
    throw new WorkshopRequestError('Thời gian kết thúc phải sau thời gian bắt đầu.', 400)
  }

  const price = Number(input.price ?? 0)
  if (!Number.isSafeInteger(price) || price < 0 || price > MAX_PRICE) {
    throw new WorkshopRequestError('Giá workshop phải là số nguyên VNĐ từ 0 trở lên.', 400)
  }
  if (price > 0 && price < MIN_PAID_PRICE) {
    throw new WorkshopRequestError(`Workshop có phí phải từ ${MIN_PAID_PRICE.toLocaleString('vi-VN')}đ trở lên.`, 400)
  }

  let maxParticipants: number | null = null
  if (input.maxParticipants !== undefined && input.maxParticipants !== null && input.maxParticipants !== '') {
    const parsed = Number(input.maxParticipants)
    if (!Number.isSafeInteger(parsed) || parsed < 1 || parsed > 100_000) {
      throw new WorkshopRequestError('Số chỗ tối đa phải là số nguyên dương (để trống nếu không giới hạn).', 400)
    }
    maxParticipants = parsed
  }

  if (input.registrationOpen !== undefined && typeof input.registrationOpen !== 'boolean') {
    throw new WorkshopRequestError('Trạng thái nhận đăng ký không hợp lệ.', 400)
  }

  return {
    title: requiredText(input, 'title', 3, 200, 'Tên workshop'),
    description: optionalText(input, 'description', 5000, 'Mô tả'),
    category: optionalText(input, 'category', 100, 'Chủ đề'),
    thumbnailUrl: optionalHttpsUrl(input, 'thumbnailUrl', 'Ảnh bìa'),
    speakerName: requiredText(input, 'speakerName', 1, 150, 'Tên diễn giả'),
    speakerTitle: optionalText(input, 'speakerTitle', 200, 'Giới thiệu diễn giả'),
    startTime,
    endTime,
    price,
    maxParticipants,
    zoomUrl: optionalHttpsUrl(input, 'zoomUrl', 'Link Zoom'),
    zoomPasscode: optionalText(input, 'zoomPasscode', 50, 'Mật khẩu Zoom'),
    registrationOpen: input.registrationOpen === undefined ? true : input.registrationOpen === true,
  }
}

function parseContact(body: unknown): { fullName: string; email: string; phoneNumber: string | null } {
  if (!body || typeof body !== 'object') throw new WorkshopRequestError('Dữ liệu đăng ký không hợp lệ.', 400)
  const input = body as Body
  const fullName = requiredText(input, 'fullName', 2, 120, 'Họ tên')
  const email = requiredText(input, 'email', 3, 254, 'Email').toLowerCase()
  if (!EMAIL_PATTERN.test(email)) throw new WorkshopRequestError('Email không hợp lệ.', 400)
  const phoneNumber = optionalText(input, 'phoneNumber', 20, 'Số điện thoại')
  if (phoneNumber && !PHONE_PATTERN.test(phoneNumber)) {
    throw new WorkshopRequestError('Số điện thoại không hợp lệ.', 400)
  }
  return { fullName, email, phoneNumber }
}

export function assertUuid(value: unknown, label = 'Mã'): string {
  if (typeof value !== 'string' || !UUID_PATTERN.test(value)) {
    throw new WorkshopRequestError(`${label} không hợp lệ.`, 400)
  }
  return value
}

/* -------------------------------- Service ------------------------------- */

export class WorkshopService {
  constructor(
    private readonly repository: WorkshopRepository = workshopRepository,
    private readonly emails: Pick<WorkshopEmailService, 'sendPendingForRegistrations' | 'sendPendingForWorkshop'> = workshopEmailService,
    private readonly otpSender: OtpSender = sendOtpWithResend,
  ) {}

  private assertConfigured(): void {
    if (!env.supabaseUrl || !env.supabaseServiceRoleKey) {
      throw new WorkshopRequestError('Workshops are not configured.', 503)
    }
  }

  private toListItem(workshop: WorkshopRecord, counts: RegistrationCounts | undefined): WorkshopListItem {
    const seatsTaken = counts?.seatsTaken ?? 0
    const seatsLeft = workshop.maxParticipants === null ? null : Math.max(workshop.maxParticipants - seatsTaken, 0)
    const canRegister =
      workshop.status === 'scheduled' &&
      workshop.registrationOpen &&
      Date.parse(workshop.startTime) > Date.now() &&
      (seatsLeft === null || seatsLeft > 0)
    return {
      id: workshop.id,
      title: workshop.title,
      description: workshop.description,
      category: workshop.category,
      thumbnailUrl: workshop.thumbnailUrl,
      speakerName: workshop.speakerName,
      speakerTitle: workshop.speakerTitle,
      startTime: workshop.startTime,
      endTime: workshop.endTime,
      price: workshop.price,
      maxParticipants: workshop.maxParticipants,
      seatsTaken,
      seatsLeft,
      status: workshop.status,
      registrationOpen: workshop.registrationOpen,
      canRegister,
      createdAt: workshop.createdAt,
    }
  }

  private toAdminItem(workshop: WorkshopRecord, counts: RegistrationCounts | undefined): AdminWorkshopItem {
    return {
      ...workshop,
      seatsTaken: counts?.seatsTaken ?? 0,
      confirmedCount: counts?.confirmed ?? 0,
      pendingPaymentCount: counts?.pendingPayment ?? 0,
      refundPendingCount: counts?.refundPending ?? 0,
    }
  }

  private paymentInformation(registration: WorkshopRegistrationRecord): BankTransferInformation | null {
    if (registration.status !== 'pending_payment' || !registration.transferContent) return null
    if (registration.expiresAt && Date.parse(registration.expiresAt) <= Date.now()) return null
    return {
      bankName: env.sepayBankName || env.sepayBankCode,
      accountNumber: env.sepayAccountNumber,
      accountName: env.sepayAccountName,
      qrCodeUrl: buildSePayVietQrImageUrl({
        bankCode: env.sepayBankCode,
        accountNumber: env.sepayAccountNumber,
        amount: registration.amount,
        transferContent: registration.transferContent,
        accountName: env.sepayAccountName,
      }),
      amount: registration.amount,
      transferContent: registration.transferContent,
      expiresAt: registration.expiresAt ?? '',
    }
  }

  private async loadWorkshopOrThrow(id: string): Promise<WorkshopRecord> {
    const workshop = await this.repository.findWorkshopById(assertUuid(id, 'Mã workshop'))
    if (!workshop) throw new WorkshopRequestError('Không tìm thấy workshop.', 404)
    return workshop
  }

  /* ------------------------------- Public ------------------------------- */

  async listPublicWorkshops(query: Record<string, unknown>): Promise<WorkshopListItem[]> {
    this.assertConfigured()
    const limit = Number(query.limit ?? '2')
    if (!Number.isInteger(limit) || limit < 1 || limit > 50) {
      throw new WorkshopRequestError('limit must be an integer between 1 and 50.', 400)
    }
    const workshops = await this.repository.findUpcomingWorkshops(limit)
    const counts = await this.repository.countRegistrations(workshops.map((w) => w.id))
    return workshops.map((workshop) => this.toListItem(workshop, counts.get(workshop.id)))
  }

  async getPublicWorkshop(id: string): Promise<WorkshopListItem> {
    this.assertConfigured()
    const workshop = await this.loadWorkshopOrThrow(id)
    const counts = await this.repository.countRegistrations([workshop.id])
    return this.toListItem(workshop, counts.get(workshop.id))
  }

  private async register(
    workshopId: string,
    contact: { fullName: string; email: string; phoneNumber: string | null },
    studentId: string | null,
  ): Promise<WorkshopRegistrationResult> {
    const workshop = await this.loadWorkshopOrThrow(workshopId)
    if (workshop.price > 0 && (!env.sepayBankCode || !env.sepayAccountNumber)) {
      throw new WorkshopRequestError('Thanh toán chuyển khoản chưa được cấu hình. Vui lòng liên hệ ban tổ chức.', 503)
    }

    const { registration } = await this.repository.createRegistration({
      id: randomUUID(),
      workshopId: workshop.id,
      studentId,
      fullName: contact.fullName,
      email: contact.email,
      phoneNumber: contact.phoneNumber,
      transferContent: generateWorkshopTransferContent(),
      expiresAt: new Date(Date.now() + WORKSHOP_ORDER_HOLD_MINUTES * 60 * 1000).toISOString(),
    })

    if (registration.status === 'confirmed') {
      await this.emails.sendPendingForRegistrations([registration.id])
    }

    return {
      registrationId: registration.id,
      status: registration.status,
      amount: registration.amount,
      statusToken: signWorkshopToken('registration', registration.id),
      payment: this.paymentInformation(registration),
      workshop: {
        id: workshop.id,
        title: workshop.title,
        startTime: workshop.startTime,
        endTime: workshop.endTime,
        price: workshop.price,
      },
    }
  }

  async registerAuthenticated(actor: WorkshopActor, workshopId: string, body: unknown): Promise<WorkshopRegistrationResult> {
    this.assertConfigured()
    const input = (body && typeof body === 'object' ? body : {}) as Body
    const contact = parseContact({
      fullName: optionalText(input, 'fullName', 120, 'Họ tên') ?? actor.full_name,
      email: actor.email,
      phoneNumber: optionalText(input, 'phoneNumber', 20, 'Số điện thoại') ?? actor.phone_number ?? null,
    })
    return this.register(workshopId, contact, actor.id)
  }

  async requestGuestOtp(workshopId: string, body: unknown): Promise<{ sent: true; developmentOtp?: string }> {
    this.assertConfigured()
    const contact = parseContact(body)
    const workshop = await this.getPublicWorkshop(workshopId)
    if (!workshop.canRegister) throw new WorkshopRequestError('Workshop này hiện không nhận đăng ký.', 409)

    const existing = await this.repository.findGuestOtp(contact.email)
    if (existing && !existing.consumedAt &&
      Date.now() - Date.parse(existing.lastSentAt) < REGISTRATION_OTP_RESEND_COOLDOWN_MS) {
      throw new WorkshopRequestError('Vui lòng đợi 60 giây trước khi yêu cầu mã mới.', 429)
    }

    const otp = generateRegistrationOtp()
    await this.repository.saveGuestOtp(
      contact.email,
      hashRegistrationOtp(guestOtpSubject(contact.email), otp),
      new Date(Date.now() + REGISTRATION_OTP_EXPIRY_MS).toISOString(),
    )

    try {
      await this.otpSender(
        contact.email,
        'Mã xác minh đăng ký workshop Your English Voice',
        renderGuestOtpEmail(contact.fullName, workshop.title, otp),
      )
    } catch (error) {
      if (env.authExposeRegistrationOtp) {
        console.warn('[Workshop] OTP email unavailable; using development OTP fallback', {
          reason: error instanceof Error ? error.message : String(error),
        })
        return { sent: true, developmentOtp: otp }
      }
      await this.repository.deleteGuestOtp(contact.email)
      console.error('[Workshop] Could not send guest OTP', {
        name: error instanceof Error ? error.name : 'UnknownError',
        reason: error instanceof Error ? error.message : String(error),
      })
      throw new WorkshopRequestError('Không gửi được mã xác minh. Vui lòng thử lại sau.', 502)
    }
    return env.authExposeRegistrationOtp ? { sent: true, developmentOtp: otp } : { sent: true }
  }

  async registerGuest(workshopId: string, body: unknown): Promise<WorkshopRegistrationResult> {
    this.assertConfigured()
    const contact = parseContact(body)
    const otp = (body as Body).otp
    if (typeof otp !== 'string' || !/^\d{6}$/.test(otp.trim())) {
      throw new WorkshopRequestError('Mã xác minh gồm 6 chữ số.', 400)
    }

    const record = await this.repository.findGuestOtp(contact.email)
    if (!record || record.consumedAt || Date.parse(record.expiresAt) <= Date.now()) {
      throw new WorkshopRequestError('Mã xác minh không hợp lệ hoặc đã hết hạn. Vui lòng gửi lại mã.', 400)
    }
    if (record.attemptCount >= REGISTRATION_OTP_MAX_ATTEMPTS) {
      throw new WorkshopRequestError('Bạn đã nhập sai quá nhiều lần. Vui lòng gửi lại mã mới.', 429)
    }
    const counted = await this.repository.incrementGuestOtpAttempt(contact.email, record.attemptCount)
    if (!counted) {
      throw new WorkshopRequestError('Mã xác minh không hợp lệ hoặc đã hết hạn. Vui lòng gửi lại mã.', 400)
    }
    if (!registrationOtpMatches(guestOtpSubject(contact.email), otp.trim(), record.otpHash)) {
      throw new WorkshopRequestError('Mã xác minh không đúng.', 400)
    }

    const result = await this.register(workshopId, contact, null)
    await this.repository.consumeGuestOtp(contact.email)
    return result
  }

  async getRegistrationStatus(registrationId: string, token: unknown): Promise<WorkshopRegistrationStatusView> {
    this.assertConfigured()
    assertUuid(registrationId, 'Mã đăng ký')
    if (!verifyWorkshopToken('registration', registrationId, token)) {
      throw new WorkshopRequestError('Không tìm thấy đăng ký.', 404)
    }
    let registration = await this.repository.findRegistrationById(registrationId)
    if (!registration) throw new WorkshopRequestError('Không tìm thấy đăng ký.', 404)
    if (registration.status === 'pending_payment' && registration.expiresAt &&
      Date.parse(registration.expiresAt) <= Date.now()) {
      await this.repository.markRegistrationExpired(registration.id)
      registration = { ...registration, status: 'expired' }
    }
    const workshop = await this.repository.findWorkshopById(registration.workshopId)
    return {
      registrationId: registration.id,
      status: registration.status,
      amount: registration.amount,
      expiresAt: registration.expiresAt,
      paidAt: registration.paidAt,
      workshopTitle: workshop?.title ?? '',
      payment: this.paymentInformation(registration),
    }
  }

  /** Customer leaves the payment screen without paying: free the held seat immediately. */
  async releaseRegistration(registrationId: string, token: unknown): Promise<{ released: boolean }> {
    this.assertConfigured()
    assertUuid(registrationId, 'Mã đăng ký')
    if (!verifyWorkshopToken('registration', registrationId, token)) {
      throw new WorkshopRequestError('Không tìm thấy đăng ký.', 404)
    }
    const released = await this.repository.releasePendingRegistration(registrationId)
    return { released }
  }

  async listMyRegistrations(actor: WorkshopActor): Promise<MyWorkshopRegistration[]> {
    this.assertConfigured()
    const registrations = await this.repository.listRegistrationsForUser(actor.id, actor.email)
    const workshopIds = [...new Set(registrations.map((r) => r.workshopId))]
    const [workshops, counts] = await Promise.all([
      this.repository.findWorkshopsByIds(workshopIds),
      this.repository.countRegistrations(workshopIds),
    ])
    const byId = new Map(workshops.map((w) => [w.id, w]))
    const result: MyWorkshopRegistration[] = []
    for (const registration of registrations) {
      const workshop = byId.get(registration.workshopId)
      if (!workshop) continue
      const pendingExpired = registration.status === 'pending_payment' && registration.expiresAt &&
        Date.parse(registration.expiresAt) <= Date.now()
      if (pendingExpired) continue
      result.push({
        registrationId: registration.id,
        status: registration.status,
        amount: registration.amount,
        registeredAt: registration.registeredAt,
        expiresAt: registration.expiresAt,
        statusToken: signWorkshopToken('registration', registration.id),
        workshop: this.toListItem(workshop, counts.get(workshop.id)),
      })
    }
    return result
  }

  /* ---------------------------- Refund (public) --------------------------- */

  private async loadRefundWithToken(refundId: string, token: unknown): Promise<WorkshopRefundRecord> {
    assertUuid(refundId, 'Mã hoàn tiền')
    if (!verifyWorkshopToken('refund', refundId, token)) {
      throw new WorkshopRequestError('Link hoàn tiền không hợp lệ.', 404)
    }
    const refund = await this.repository.findRefundById(refundId)
    if (!refund) throw new WorkshopRequestError('Link hoàn tiền không hợp lệ.', 404)
    return refund
  }

  async getRefundForm(refundId: string, token: unknown): Promise<{
    refund: {
      id: string
      workshopTitle: string | null
      fullName: string
      amount: number
      reason: WorkshopRefundRecord['reason']
      status: WorkshopRefundStatus
      bankCode: string | null
      accountNumberMasked: string | null
      accountName: string | null
      refundedAt: string | null
    }
    banks: RefundBank[]
  }> {
    this.assertConfigured()
    const refund = await this.loadRefundWithToken(refundId, token)
    return {
      refund: {
        id: refund.id,
        workshopTitle: refund.workshopTitle,
        fullName: refund.fullName,
        amount: refund.amount,
        reason: refund.reason,
        status: refund.status,
        bankCode: refund.bankCode,
        accountNumberMasked: refund.accountNumber ? `****${refund.accountNumber.slice(-4)}` : null,
        accountName: refund.accountName,
        refundedAt: refund.refundedAt,
      },
      banks: REFUND_BANKS,
    }
  }

  private parseBankInfo(body: unknown): { bankCode: string; bankName: string; accountNumber: string; accountName: string } {
    if (!body || typeof body !== 'object') throw new WorkshopRequestError('Thông tin ngân hàng không hợp lệ.', 400)
    const input = body as Body
    const bankCode = requiredText(input, 'bankCode', 2, 20, 'Ngân hàng')
    const bank = findRefundBank(bankCode)
    if (!bank) throw new WorkshopRequestError('Vui lòng chọn ngân hàng trong danh sách.', 400)
    const accountNumber = requiredText(input, 'accountNumber', 4, 30, 'Số tài khoản').replace(/\s+/g, '')
    if (!/^[0-9A-Za-z]{4,30}$/.test(accountNumber)) {
      throw new WorkshopRequestError('Số tài khoản chỉ gồm chữ và số.', 400)
    }
    const accountName = requiredText(input, 'accountName', 2, 100, 'Tên chủ tài khoản').toUpperCase()
    return { bankCode: bank.code, bankName: bank.name, accountNumber, accountName }
  }

  listRefundBanks(): RefundBank[] {
    return REFUND_BANKS
  }

  async submitRefundBankInfo(refundId: string, body: unknown): Promise<{ status: WorkshopRefundStatus }> {
    this.assertConfigured()
    const token = (body && typeof body === 'object' ? (body as Body).token : undefined)
    const refund = await this.loadRefundWithToken(refundId, token)
    if (refund.status === 'refunded') throw new WorkshopRequestError('Khoản này đã được hoàn tiền.', 409)
    const updated = await this.repository.updateRefundBankInfo(refund.id, this.parseBankInfo(body))
    if (!updated) throw new WorkshopRequestError('Khoản này đã được hoàn tiền.', 409)
    return { status: updated.status }
  }

  /* -------------------------------- Admin -------------------------------- */

  async adminListWorkshops(): Promise<AdminWorkshopItem[]> {
    this.assertConfigured()
    const workshops = await this.repository.findAllWorkshops()
    const counts = await this.repository.countRegistrations(workshops.map((w) => w.id))
    return workshops.map((workshop) => this.toAdminItem(workshop, counts.get(workshop.id)))
  }

  async adminGetWorkshop(id: string): Promise<AdminWorkshopItem> {
    this.assertConfigured()
    const workshop = await this.loadWorkshopOrThrow(id)
    const counts = await this.repository.countRegistrations([workshop.id])
    return this.toAdminItem(workshop, counts.get(workshop.id))
  }

  async adminCreateWorkshop(body: unknown): Promise<AdminWorkshopItem> {
    this.assertConfigured()
    const input = parseWorkshopInput(body)
    if (Date.parse(input.startTime) <= Date.now()) {
      throw new WorkshopRequestError('Thời gian bắt đầu phải ở tương lai.', 400)
    }
    const workshop = await this.repository.createWorkshop(input)
    return this.toAdminItem(workshop, undefined)
  }

  async adminUpdateWorkshop(id: string, body: unknown): Promise<{ workshop: AdminWorkshopItem; notifiedCount: number }> {
    this.assertConfigured()
    const current = await this.loadWorkshopOrThrow(id)
    if (current.status === 'cancelled') {
      throw new WorkshopRequestError('Workshop đã bị hủy nên không thể chỉnh sửa.', 409)
    }
    const input = parseWorkshopInput(body)
    const counts = (await this.repository.countRegistrations([current.id])).get(current.id)
    if (input.maxParticipants !== null && counts && input.maxParticipants < counts.seatsTaken) {
      throw new WorkshopRequestError(
        `Đã có ${counts.seatsTaken} người giữ chỗ, số chỗ tối đa không được nhỏ hơn con số này.`,
        400,
      )
    }

    const updated = await this.repository.updateWorkshop(current.id, input)
    if (!updated) throw new WorkshopRequestError('Không tìm thấy workshop.', 404)

    const detailsChanged =
      current.zoomUrl !== updated.zoomUrl ||
      current.zoomPasscode !== updated.zoomPasscode ||
      Date.parse(current.startTime) !== Date.parse(updated.startTime) ||
      Date.parse(current.endTime) !== Date.parse(updated.endTime)

    let notifiedCount = 0
    if (detailsChanged && updated.zoomUrl && (counts?.confirmed ?? 0) > 0) {
      notifiedCount = await this.repository.queueWorkshopUpdateEmails(updated.id)
      if (notifiedCount > 0) await this.emails.sendPendingForWorkshop(updated.id)
    }
    return { workshop: this.toAdminItem(updated, counts), notifiedCount }
  }

  async adminSetRegistrationOpen(id: string, body: unknown): Promise<AdminWorkshopItem> {
    this.assertConfigured()
    const open = body && typeof body === 'object' ? (body as Body).open : undefined
    if (typeof open !== 'boolean') throw new WorkshopRequestError('Giá trị open phải là true hoặc false.', 400)
    const current = await this.loadWorkshopOrThrow(id)
    if (current.status === 'cancelled' && open) {
      throw new WorkshopRequestError('Workshop đã bị hủy nên không thể mở lại đăng ký.', 409)
    }
    const updated = await this.repository.setRegistrationOpen(current.id, open)
    if (!updated) throw new WorkshopRequestError('Không tìm thấy workshop.', 404)
    const counts = await this.repository.countRegistrations([updated.id])
    return this.toAdminItem(updated, counts.get(updated.id))
  }

  async adminCancelWorkshop(id: string, body: unknown): Promise<{ refundCount: number; notifiedCount: number }> {
    this.assertConfigured()
    const reason = optionalText((body && typeof body === 'object' ? body : {}) as Body, 'reason', 1000, 'Lý do hủy')
    const workshop = await this.loadWorkshopOrThrow(id)
    const result = await this.repository.cancelWorkshop(workshop.id, reason)
    await this.emails.sendPendingForWorkshop(workshop.id)
    return result
  }

  async adminDeleteWorkshop(id: string): Promise<void> {
    this.assertConfigured()
    const deleted = await this.repository.deleteWorkshop(assertUuid(id, 'Mã workshop'))
    if (!deleted) throw new WorkshopRequestError('Không tìm thấy workshop.', 404)
  }

  async adminListRegistrations(id: string): Promise<WorkshopRegistrationRecord[]> {
    this.assertConfigured()
    const workshop = await this.loadWorkshopOrThrow(id)
    return this.repository.listRegistrationsForWorkshop(workshop.id)
  }

  async adminResendZoomEmail(registrationId: string): Promise<void> {
    this.assertConfigured()
    const registration = await this.repository.findRegistrationById(assertUuid(registrationId, 'Mã đăng ký'))
    if (!registration) throw new WorkshopRequestError('Không tìm thấy đăng ký.', 404)
    if (registration.status !== 'confirmed' && registration.status !== 'attended') {
      throw new WorkshopRequestError('Chỉ gửi lại link cho đăng ký đã xác nhận.', 409)
    }
    await this.repository.queueEmail(registration.id, 'registration_confirmed')
    await this.emails.sendPendingForRegistrations([registration.id])
  }

  async adminListRefunds(query: Record<string, unknown>): Promise<Array<WorkshopRefundRecord & { refundQrUrl: string | null }>> {
    this.assertConfigured()
    const raw = typeof query.status === 'string' ? query.status : 'open'
    const allowed = ['open', 'all', 'awaiting_info', 'ready', 'refunded'] as const
    const status = (allowed as readonly string[]).includes(raw) ? raw as typeof allowed[number] : 'open'
    const refunds = await this.repository.listRefunds(status)
    return refunds.map((refund) => ({ ...refund, refundQrUrl: this.refundQrUrl(refund) }))
  }

  private refundQrUrl(refund: WorkshopRefundRecord): string | null {
    if (refund.status === 'refunded' || !refund.bankCode || !refund.accountNumber || !refund.accountName) return null
    const bank = findRefundBank(refund.bankCode)
    if (!bank) return null
    return buildRefundQrUrl({
      bankBin: bank.bin,
      accountNumber: refund.accountNumber,
      accountName: refund.accountName,
      amount: refund.amount,
      description: `HOAN TIEN WORKSHOP ${refund.id.slice(0, 8).toUpperCase()}`,
    })
  }

  async adminUpdateRefundBankInfo(refundId: string, body: unknown): Promise<WorkshopRefundRecord> {
    this.assertConfigured()
    const refund = await this.repository.findRefundById(assertUuid(refundId, 'Mã hoàn tiền'))
    if (!refund) throw new WorkshopRequestError('Không tìm thấy yêu cầu hoàn tiền.', 404)
    if (refund.status === 'refunded') throw new WorkshopRequestError('Yêu cầu này đã được hoàn tiền.', 409)
    const updated = await this.repository.updateRefundBankInfo(refund.id, this.parseBankInfo(body))
    if (!updated) throw new WorkshopRequestError('Yêu cầu này đã được hoàn tiền.', 409)
    return updated
  }

  async adminCompleteRefund(refundId: string, adminId: string, body: unknown): Promise<void> {
    this.assertConfigured()
    const input = (body && typeof body === 'object' ? body : {}) as Body
    const refund = await this.repository.findRefundById(assertUuid(refundId, 'Mã hoàn tiền'))
    if (!refund) throw new WorkshopRequestError('Không tìm thấy yêu cầu hoàn tiền.', 404)
    await this.repository.completeRefund({
      refundId: refund.id,
      adminId,
      reference: optionalText(input, 'reference', 100, 'Mã giao dịch'),
      note: optionalText(input, 'note', 1000, 'Ghi chú'),
    })
    await this.emails.sendPendingForRegistrations([refund.registrationId])
  }

  async adminResendRefundRequest(refundId: string): Promise<void> {
    this.assertConfigured()
    const refund = await this.repository.findRefundById(assertUuid(refundId, 'Mã hoàn tiền'))
    if (!refund) throw new WorkshopRequestError('Không tìm thấy yêu cầu hoàn tiền.', 404)
    if (refund.status === 'refunded') throw new WorkshopRequestError('Yêu cầu này đã được hoàn tiền.', 409)
    await this.repository.queueEmail(refund.registrationId, 'refund_info_request', refund.id)
    await this.emails.sendPendingForRegistrations([refund.registrationId])
  }

  async uploadImage(buffer: unknown, mimeType: string): Promise<{ url: string }> {
    const normalizedType = mimeType.split(';')[0]?.trim().toLowerCase() ?? ''
    if (!ALLOWED_IMAGE_MIME_TYPES.has(normalizedType)) {
      throw new WorkshopRequestError('Chỉ hỗ trợ ảnh JPG, PNG, WEBP hoặc GIF.', 400)
    }
    if (!Buffer.isBuffer(buffer) || buffer.length === 0) {
      throw new WorkshopRequestError('Vui lòng chọn tệp hình ảnh hợp lệ.', 400)
    }
    if (buffer.length > MAX_UPLOAD_IMAGE_BYTES) {
      throw new WorkshopRequestError('Dung lượng hình ảnh tối đa 8MB.', 400)
    }
    const result = await uploadImageBufferToCloudinary(buffer, 'english-learning/workshops')
    return { url: result.url }
  }

  /* ------------------------------- Payment ------------------------------- */

  /** True when a SePay bank transfer carries a workshop transfer code (WS...). */
  isWorkshopTransfer(event: Pick<WorkshopBankTransferEvent, 'code' | 'content' | 'description'>): boolean {
    return extractWorkshopTransferCodes([event.code, event.content, event.description]).length > 0
  }

  /** Applies a signature-verified SePay bank webhook to a workshop registration. */
  async handleBankTransfer(event: WorkshopBankTransferEvent): Promise<{
    registrationId: string
    outcome: 'confirmed' | 'refund' | 'duplicate_event'
    status: string
  }> {
    if (event.transferType !== 'in') {
      throw new WorkshopRequestError('Only incoming bank transfers can pay a workshop registration.', 422)
    }
    if (!event.accountNumber || event.accountNumber !== env.sepayAccountNumber) {
      throw new WorkshopRequestError('Bank account does not match the configured merchant account.', 422)
    }
    if (!Number.isSafeInteger(event.id) || event.id <= 0) {
      throw new WorkshopRequestError('Invalid SePay bank transaction ID.', 400)
    }
    const amount = Number(event.transferAmount)
    if (!Number.isSafeInteger(amount) || amount <= 0) {
      throw new WorkshopRequestError('Invalid bank transfer amount.', 422)
    }

    const codes = extractWorkshopTransferCodes([event.code, event.content, event.description])
    const registrations = await this.repository.findRegistrationsByTransferContent(codes)
    if (registrations.length > 1) {
      throw new WorkshopRequestError('Multiple workshop registrations match the bank transfer.', 409)
    }
    const registration = registrations[0]
    if (!registration) {
      console.warn('[WorkshopPayment] no registration matches transfer', { sepayTransactionId: event.id })
      throw new WorkshopRequestError('No workshop registration matches the bank transfer description.', 404)
    }

    const result = await this.repository.confirmPayment(registration.id, String(event.id), amount)
    console.info('[WorkshopPayment] transfer applied', {
      sepayTransactionId: event.id,
      outcome: result.outcome,
      reason: result.reason,
    })
    if (result.outcome !== 'duplicate_event') {
      await this.emails.sendPendingForRegistrations([registration.id])
    }
    return {
      registrationId: result.registration.id,
      outcome: result.outcome,
      status: result.registration.status,
    }
  }
}

export const workshopService = new WorkshopService()
