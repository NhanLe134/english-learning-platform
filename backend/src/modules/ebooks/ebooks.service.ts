import { createHash, createHmac, randomInt, randomUUID, timingSafeEqual } from 'node:crypto'
import { env } from '../../config/env.js'
import { createResendClient, isResendConfigured } from '../../config/resend.js'
import { emailButton, escapeEmailHtml, renderEmailShell } from '../../config/email-template.js'
import { createSupabaseClient } from '../../config/supabase.js'
import { verifyGoogleAuthInput } from '../auth/google.verifier.js'
import { EbookRequestError } from './ebooks.errors.js'
import { EbooksRepository, ebooksRepository } from './ebooks.repository.js'
import type {
  AdminEbookOrderDetail,
  ClaimEbookInput,
  ClaimEbookResult,
  EbookInput,
  EbookRecord,
  EbookStatus,
  OwnedEbookItem,
  PublicEbookItem,
} from './ebooks.types.js'

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
const VN_PHONE_PATTERN = /^(0|\+84)[35789]\d{8}$/
const VALID_STATUSES: EbookStatus[] = ['draft', 'published', 'hidden']
export const EBOOK_STORAGE_BUCKET = 'ebooks'
export const MAX_EBOOK_PDF_BYTES = 50 * 1024 * 1024 // 50MB
const SUPABASE_FILE_PREFIX = `supabase://${EBOOK_STORAGE_BUCKET}/`
const OTP_TTL_MS = 10 * 60 * 1000
const OTP_MAX_ATTEMPTS = 5
const VERIFICATION_TOKEN_TTL_MS = 30 * 60 * 1000
const READER_SESSION_TTL_MS = 60 * 60 * 1000

interface EbookOtpChallenge {
  ebookId: string
  email: string
  codeHash: string
  expiresAt: number
  attempts: number
}

const otpChallenges = new Map<string, EbookOtpChallenge>()
const processingOrderIds = new Set<string>()

function hashOtpCode(code: string): string {
  return createHash('sha256').update(code).digest('hex')
}

function maskEmail(email: string): string {
  const [local, domain] = email.split('@')
  if (!local || !domain) return '***'
  const visible = local.length <= 2 ? local[0] ?? '*' : local.slice(0, 2)
  return `${visible}***@${domain}`
}

function cleanupExpiredChallenges(now = Date.now()): void {
  for (const [id, entry] of otpChallenges) {
    if (entry.expiresAt <= now) {
      otpChallenges.delete(id)
    }
  }
}

function buildVerificationToken(ebookId: string, email: string): string {
  const payload = Buffer.from(
    JSON.stringify({
      eid: ebookId,
      em: email.trim().toLowerCase(),
      exp: Date.now() + VERIFICATION_TOKEN_TTL_MS,
      typ: 'ebook_verify',
    }),
    'utf8'
  ).toString('base64url')
  const sig = createHmac('sha256', getTokenSecret()).update(payload).digest('base64url')
  return `${payload}.${sig}`
}

function verifyVerificationToken(
  token: string | undefined,
  expectedEbookId: string,
  expectedEmail: string
): void {
  if (!token) {
    throw new EbookRequestError('Vui lòng xác thực email trước khi tiếp tục.', 403)
  }
  const parts = token.split('.')
  if (parts.length !== 2 || !parts[0] || !parts[1]) {
    throw new EbookRequestError('Mã xác thực email không hợp lệ. Vui lòng xác thực lại.', 403)
  }
  const [payloadB64, sigB64] = parts
  const expectedSig = createHmac('sha256', getTokenSecret()).update(payloadB64).digest('base64url')
  const a = Buffer.from(sigB64)
  const b = Buffer.from(expectedSig)
  if (a.length !== b.length || !timingSafeEqual(a, b)) {
    throw new EbookRequestError('Mã xác thực email không hợp lệ. Vui lòng xác thực lại.', 403)
  }
  let parsed: { eid?: string; em?: string; exp?: number; typ?: string }
  try {
    parsed = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf8'))
  } catch {
    throw new EbookRequestError('Mã xác thực email không hợp lệ. Vui lòng xác thực lại.', 403)
  }
  if (
    parsed.typ !== 'ebook_verify' ||
    typeof parsed.exp !== 'number' ||
    parsed.exp <= Date.now() ||
    parsed.eid !== expectedEbookId ||
    parsed.em !== expectedEmail.trim().toLowerCase()
  ) {
    throw new EbookRequestError('Phiên xác thực email đã hết hạn hoặc không khớp. Vui lòng xác thực lại.', 403)
  }
}

function getTokenSecret(): string {
  return env.authJwtSecret || env.supabaseServiceRoleKey || 'ebook-reader-dev-secret'
}

function buildReadToken(ebookId: string, email: string): string {
  const payload = Buffer.from(JSON.stringify({ eid: ebookId, em: email }), 'utf8').toString('base64url')
  const sig = createHmac('sha256', getTokenSecret()).update(payload).digest('base64url')
  return `${payload}.${sig}`
}

function verifyReadToken(token: string): { ebookId: string; email: string } {
  const parts = token.split('.')
  if (parts.length !== 2 || !parts[0] || !parts[1]) {
    throw new EbookRequestError('Liên kết đọc ebook không hợp lệ.', 401)
  }
  const [payloadB64, sigB64] = parts
  const expectedSig = createHmac('sha256', getTokenSecret()).update(payloadB64).digest('base64url')
  const a = Buffer.from(sigB64)
  const b = Buffer.from(expectedSig)
  if (a.length !== b.length || !timingSafeEqual(a, b)) {
    throw new EbookRequestError('Liên kết đọc ebook không hợp lệ hoặc đã bị thay đổi.', 401)
  }
  try {
    const parsed = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf8')) as {
      eid?: string
      em?: string
    }
    if (!parsed.eid || !UUID_PATTERN.test(parsed.eid)) {
      throw new Error('bad eid')
    }
    return { ebookId: parsed.eid, email: typeof parsed.em === 'string' ? parsed.em : '' }
  } catch {
    throw new EbookRequestError('Liên kết đọc ebook không hợp lệ.', 401)
  }
}

function buildReaderSessionToken(ebookId: string, email: string): string {
  const payload = Buffer.from(
    JSON.stringify({ eid: ebookId, em: email.trim().toLowerCase(), exp: Date.now() + READER_SESSION_TTL_MS }),
    'utf8'
  ).toString('base64url')
  const sig = createHmac('sha256', getTokenSecret()).update(payload).digest('base64url')
  return `${payload}.${sig}`
}

function verifyReaderSessionToken(token: string, ebookId: string, email: string): void {
  const parts = token.split('.')
  if (parts.length !== 2 || !parts[0] || !parts[1]) {
    throw new EbookRequestError('Phiên đọc Ebook không hợp lệ hoặc đã hết hạn.', 401)
  }
  const [payloadB64, sigB64] = parts
  const expectedSig = createHmac('sha256', getTokenSecret()).update(payloadB64).digest('base64url')
  const provided = Buffer.from(sigB64)
  const expected = Buffer.from(expectedSig)
  if (provided.length !== expected.length || !timingSafeEqual(provided, expected)) {
    throw new EbookRequestError('Phiên đọc Ebook không hợp lệ hoặc đã hết hạn.', 401)
  }
  try {
    const payload = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf8')) as {
      eid?: unknown
      em?: unknown
      exp?: unknown
    }
    if (
      payload.eid !== ebookId ||
      payload.em !== email.trim().toLowerCase() ||
      typeof payload.exp !== 'number' ||
      payload.exp <= Date.now()
    ) {
      throw new Error('Invalid reader session')
    }
  } catch {
    throw new EbookRequestError('Phiên đọc Ebook không hợp lệ hoặc đã hết hạn.', 401)
  }
}

function buildReaderUrl(ebookId: string, email: string): string {
  const token = buildReadToken(ebookId, email)
  const base = env.frontendUrl.replace(/\/+$/, '')
  return `${base}/ebooks/read?token=${encodeURIComponent(token)}`
}

function buildOrderStatusToken(orderId: string, email: string): string {
  const payload = Buffer.from(
    JSON.stringify({ oid: orderId, em: email.trim().toLowerCase(), typ: 'ebook_order_status' }),
    'utf8'
  ).toString('base64url')
  const sig = createHmac('sha256', getTokenSecret()).update(payload).digest('base64url')
  return `${payload}.${sig}`
}

function verifyOrderStatusToken(
  token: string,
  expectedOrderId: string
): { orderId: string; email: string } {
  const parts = token.split('.')
  if (parts.length !== 2 || !parts[0] || !parts[1]) {
    throw new EbookRequestError('Token kiểm tra trạng thái đơn hàng không hợp lệ.', 401)
  }
  const [payloadB64, sigB64] = parts
  const expectedSig = createHmac('sha256', getTokenSecret()).update(payloadB64).digest('base64url')
  const a = Buffer.from(sigB64)
  const b = Buffer.from(expectedSig)
  if (a.length !== b.length || !timingSafeEqual(a, b)) {
    throw new EbookRequestError('Token kiểm tra trạng thái đơn hàng không hợp lệ.', 401)
  }
  let parsed: { oid?: string; em?: string; typ?: string }
  try {
    parsed = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf8'))
  } catch {
    throw new EbookRequestError('Token kiểm tra trạng thái đơn hàng không hợp lệ.', 401)
  }
  if (parsed.typ !== 'ebook_order_status' || parsed.oid !== expectedOrderId) {
    throw new EbookRequestError('Token kiểm tra trạng thái đơn hàng không khớp.', 401)
  }
  return { orderId: parsed.oid, email: typeof parsed.em === 'string' ? parsed.em : '' }
}

function sanitizePdfFilename(rawName?: string): string {
  const base = (rawName || 'ebook.pdf').replace(/\.pdf$/i, '')
  const safe = base
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/gi, 'd')
    .replace(/[^a-zA-Z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60)
  return `${Date.now()}-${safe || 'ebook'}.pdf`
}

export type EbookEmailSender = (payload: {
  to: string
  subject: string
  text: string
  html?: string
}) => Promise<boolean>

async function defaultEmailSender(payload: {
  to: string
  subject: string
  text: string
  html?: string
}): Promise<boolean> {
  if (!isResendConfigured(payload.to) || !env.emailFrom || !payload.to) return false
  try {
    await createResendClient(payload.to).emails.send({
      from: env.emailFrom,
      to: payload.to,
      subject: payload.subject,
      text: payload.text,
      html: payload.html,
    })
    return true
  } catch (err) {
    console.warn('[Ebooks] Failed to send email:', err)
    return false
  }
}

function renderEbookDeliveryEmail(input: {
  fullName: string
  email: string
  phone: string
  title: string
  readUrl: string
  paid: boolean
  amount?: number
  orderCode?: string
}): string {
  const rows = `<tr><td style="padding:9px 0;color:#6b7076;font-size:13px;border-bottom:1px solid #e5e7eb">Tên Ebook</td><td align="right" style="padding:9px 0;color:#17181c;font-size:13px;font-weight:700;border-bottom:1px solid #e5e7eb">${escapeEmailHtml(input.title)}</td></tr><tr><td style="padding:9px 0;color:#6b7076;font-size:13px;border-bottom:1px solid #e5e7eb">Email đăng ký</td><td align="right" style="padding:9px 0;color:#17181c;font-size:13px;border-bottom:1px solid #e5e7eb;word-break:break-word">${escapeEmailHtml(input.email)}</td></tr><tr><td style="padding:9px 0;color:#6b7076;font-size:13px">Số điện thoại đăng ký</td><td align="right" style="padding:9px 0;color:#17181c;font-size:13px">${escapeEmailHtml(input.phone || 'Chưa cập nhật')}</td></tr>${input.paid ? `<tr><td style="padding:9px 0;color:#6b7076;font-size:13px;border-top:1px solid #e5e7eb">Mã đơn hàng</td><td align="right" style="padding:9px 0;color:#17181c;font-size:13px;font-weight:700;border-top:1px solid #e5e7eb">${escapeEmailHtml(input.orderCode ?? '')}</td></tr><tr><td style="padding:9px 0;color:#6b7076;font-size:13px">Trạng thái</td><td align="right" style="padding:9px 0;color:#065f46;font-size:13px;font-weight:700">Đã thanh toán${input.amount !== undefined ? ` · ${input.amount.toLocaleString('vi-VN')} đ` : ''}</td></tr>` : ''}`
  return renderEmailShell({
    subtitle: 'Tài liệu học tập & Ebook chính thức', badge: input.paid ? 'ĐÃ KÍCH HOẠT' : 'EBOOK MIỄN PHÍ', badgeTone: input.paid ? 'success' : 'brand',
content: `
  <h1 style="margin:0 0 12px;font-size:22px">Xin chào ${escapeEmailHtml(input.fullName)},</h1>
  <p style="margin:0 0 20px;color:#3d4046;font-size:15px;line-height:1.65">
    Cảm ơn bạn đã đăng ký nhận Ebook <strong>“${escapeEmailHtml(input.title)}”</strong> từ Your English Voice. Bạn có thể mở đọc trực tuyến ngay bằng nút bên dưới.
  </p>
  <div style="margin:0 0 24px">${emailButton('Đọc Ebook ngay', input.readUrl)}</div>
  <div style="padding:16px 20px;background:#f9fafb;border:1px solid #e5e7eb;border-radius:12px">
    <div style="margin-bottom:8px;color:#6b7076;font-size:11px;font-weight:700;letter-spacing:.5px">THÔNG TIN TÀI LIỆU</div>
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0">${rows}</table>
  </div>
  <div style="margin-top:14px;padding:14px 16px;background:#fef1f2;border:1px solid #fbb5bc;border-radius:10px;color:#3d4046;font-size:13px;line-height:1.55">
    <strong style="color:#c8102e">Lưu ý:</strong> Ebook chỉ được xem trực tuyến qua liên kết gửi về email này.
  </div>
`,  })
}

function buildVietQrUrl(amount: number, transferContent: string): string | null {
  if (!env.sepayBankCode || !env.sepayAccountNumber) return null
  const params = new URLSearchParams({
    acc: env.sepayAccountNumber,
    bank: env.sepayBankCode,
    amount: String(Math.round(amount)),
    des: transferContent,
  })
  return `https://qr.sepay.vn/img?${params.toString()}`
}

export class EbooksService {
  constructor(
    private readonly repo: EbooksRepository = ebooksRepository,
    private readonly sendEmail: EbookEmailSender = defaultEmailSender
  ) {}

  async listPublicEbooks(): Promise<PublicEbookItem[]> {
    const rows = await this.repo.listPublished()
    return rows.map(({ file_url: _hidden, ...pub }) => pub)
  }

  async listAdminEbooks(): Promise<EbookRecord[]> {
    return this.repo.listAll()
  }

  async getMyContact(
    studentId: string
  ): Promise<{ full_name: string; email: string; phone: string }> {
    return this.repo.findStudentEmail(studentId)
  }

  async listMyEbooks(studentId: string): Promise<OwnedEbookItem[]> {
    const student = await this.repo.findStudentEmail(studentId)
    const items = await this.repo.findOwnedEbooks(studentId, student.email)
    if (items.length === 0) return []
    return items.map((item) => ({
      ...item,
      reader_url: item.file_url ? buildReaderUrl(item.id, student.email) : null,
    }))
  }

  async listAdminOrders(): Promise<AdminEbookOrderDetail[]> {
    return this.repo.listAllOrders()
  }

  validateEbookInput(raw: unknown): EbookInput {
    if (!raw || typeof raw !== 'object') {
      throw new EbookRequestError('Dữ liệu Ebook không hợp lệ.', 400)
    }
    const obj = raw as Record<string, unknown>
    const title = typeof obj.title === 'string' ? obj.title.trim() : ''
    if (!title || title.length > 200) {
      throw new EbookRequestError('Tên Ebook là bắt buộc và tối đa 200 ký tự.', 400)
    }
    const price = Number(obj.price ?? 0)
    if (!Number.isFinite(price) || price < 0) {
      throw new EbookRequestError('Giá Ebook phải là số không âm.', 400)
    }
    const status = String(obj.status ?? 'draft') as EbookStatus
    if (!VALID_STATUSES.includes(status)) {
      throw new EbookRequestError('Trạng thái Ebook không hợp lệ.', 400)
    }
    const description =
      typeof obj.description === 'string' && obj.description.trim()
        ? obj.description.trim()
        : null
    const coverUrl =
      typeof obj.cover_url === 'string' && obj.cover_url.trim()
        ? obj.cover_url.trim()
        : null
    const fileUrl =
      typeof obj.file_url === 'string' && obj.file_url.trim()
        ? obj.file_url.trim()
        : null

    return {
      title,
      description,
      cover_url: coverUrl,
      file_url: fileUrl,
      price: Math.round(price),
      status,
    }
  }

  async createEbook(raw: unknown): Promise<EbookRecord> {
    return this.repo.create(this.validateEbookInput(raw))
  }

  async updateEbook(ebookId: string, raw: unknown): Promise<EbookRecord> {
    if (!UUID_PATTERN.test(ebookId)) {
      throw new EbookRequestError('Mã Ebook không hợp lệ.', 400)
    }
    const updated = await this.repo.update(ebookId, this.validateEbookInput(raw))
    if (!updated) {
      throw new EbookRequestError('Không tìm thấy Ebook.', 404)
    }
    return updated
  }

  async deleteEbook(ebookId: string): Promise<void> {
    if (!UUID_PATTERN.test(ebookId)) {
      throw new EbookRequestError('Mã Ebook không hợp lệ.', 400)
    }
    const deleted = await this.repo.delete(ebookId)
    if (!deleted) {
      throw new EbookRequestError('Không tìm thấy Ebook để xóa.', 404)
    }
  }

  async requestEmailVerification(
    ebookId: string,
    input: { full_name: string; email: string; phone: string }
  ): Promise<{
    challenge_id: string
    masked_email: string
    expires_in_seconds: number
    email_sent: boolean
  }> {
    if (!UUID_PATTERN.test(ebookId)) {
      throw new EbookRequestError('Mã Ebook không hợp lệ.', 400)
    }
    const fullName = input.full_name.trim()
    const email = input.email.trim().toLowerCase()
    const phone = input.phone.trim()
    if (!fullName || !email || !phone) {
      throw new EbookRequestError('Vui lòng nhập đầy đủ họ tên, email và số điện thoại.', 400)
    }
    if (!EMAIL_PATTERN.test(email)) {
      throw new EbookRequestError('Địa chỉ email không hợp lệ.', 400)
    }
    if (!VN_PHONE_PATTERN.test(phone.replace(/[\s.-]/g, ''))) {
      throw new EbookRequestError('Số điện thoại không hợp lệ (VD: 0912345678).', 400)
    }
    const ebook = await this.repo.findById(ebookId)
    if (!ebook || ebook.status !== 'published') {
      throw new EbookRequestError('Không tìm thấy Ebook này.', 404)
    }

    cleanupExpiredChallenges()
    const code = String(randomInt(100000, 1000000))
    const challengeId = randomUUID()
    otpChallenges.set(challengeId, {
      ebookId,
      email,
      codeHash: hashOtpCode(code),
      expiresAt: Date.now() + OTP_TTL_MS,
      attempts: 0,
    })

    const emailSent = await this.sendEmail({
      to: email,
      subject: `[Your English Voice] Mã xác thực nhận Ebook: ${ebook.title}`,
      text: [
        `Xin chào ${fullName},`,
        '',
        `Mã xác thực 6 chữ số để tiếp tục nhận Ebook "${ebook.title}" của bạn là:`,
        '',
        `    ${code}`,
        '',
        'Mã có hiệu lực trong 10 phút. Không chia sẻ mã này với bất kỳ ai.',
        '',
        'Nếu bạn không yêu cầu, hãy bỏ qua email này.',
      ].join('\n'),
      html: renderEmailShell({
        subtitle: 'Đưa tiếng nói của người Việt ra thế giới', badge: 'XÁC THỰC OTP',
        content: `<h1 style="margin:0 0 14px;font-size:22px;line-height:1.35">Mã xác thực của bạn</h1><p style="margin:0 0 12px;color:#3d4046;font-size:15px;line-height:1.65">Xin chào <strong>${escapeEmailHtml(fullName)}</strong>,</p><p style="margin:0;color:#3d4046;font-size:15px;line-height:1.65">Mã xác thực 6 chữ số để tiếp tục nhận Ebook <strong>“${escapeEmailHtml(ebook.title)}”</strong> của bạn là:</p><div style="margin:22px 0 24px;padding:24px 16px;text-align:center;background:#fef1f2;border-radius:12px"><div style="color:#c8102e;font-size:34px;font-weight:700;letter-spacing:8px">${code}</div></div><p style="margin:0;color:#3d4046;font-size:15px;line-height:1.65">Mã có hiệu lực trong 10 phút. Không chia sẻ mã này với bất kỳ ai.</p><p style="margin:12px 0 0;color:#3d4046;font-size:15px;line-height:1.65">Nếu bạn không yêu cầu, hãy bỏ qua email này.</p>`,
      }),
    })

    if (!emailSent) {
      otpChallenges.delete(challengeId)
      throw new EbookRequestError('Không thể gửi email xác thực lúc này. Vui lòng thử lại sau.', 502)
    }

    return {
      challenge_id: challengeId,
      masked_email: maskEmail(email),
      expires_in_seconds: Math.floor(OTP_TTL_MS / 1000),
      email_sent: true,
    }
  }

  verifyEmailCode(
    ebookId: string,
    input: { challenge_id: string; email: string; code: string }
  ): { verification_token: string } {
    if (!UUID_PATTERN.test(ebookId)) {
      throw new EbookRequestError('Mã Ebook không hợp lệ.', 400)
    }
    const challengeId = input.challenge_id.trim()
    const email = input.email.trim().toLowerCase()
    const code = input.code.trim()
    if (!challengeId || !email || !/^\d{6}$/.test(code)) {
      throw new EbookRequestError('Vui lòng nhập đầy đủ mã xác thực gồm 6 chữ số.', 400)
    }

    cleanupExpiredChallenges()
    const challenge = otpChallenges.get(challengeId)
    if (!challenge || challenge.ebookId !== ebookId || challenge.email !== email) {
      throw new EbookRequestError('Mã xác thực không tồn tại hoặc đã hết hạn. Vui lòng gửi lại mã.', 400)
    }

    if (challenge.attempts >= OTP_MAX_ATTEMPTS) {
      otpChallenges.delete(challengeId)
      throw new EbookRequestError('Bạn đã nhập sai quá số lần cho phép. Vui lòng gửi lại mã mới.', 429)
    }

    const expected = Buffer.from(challenge.codeHash, 'hex')
    const actual = Buffer.from(hashOtpCode(code), 'hex')
    if (expected.length !== actual.length || !timingSafeEqual(expected, actual)) {
      challenge.attempts += 1
      throw new EbookRequestError('Mã xác thực không đúng. Vui lòng kiểm tra lại.', 400)
    }

    otpChallenges.delete(challengeId)
    return {
      verification_token: buildVerificationToken(ebookId, email),
    }
  }

  async claimOrOrderEbook(
    ebookId: string,
    studentId: string | null,
    input: ClaimEbookInput
  ): Promise<ClaimEbookResult> {
    if (!UUID_PATTERN.test(ebookId)) {
      throw new EbookRequestError('Mã Ebook không hợp lệ.', 400)
    }
    const fullName = input.full_name.trim()
    const email = input.email.trim()
    const phone = input.phone.trim()
    if (!fullName || !email || !phone) {
      throw new EbookRequestError('Vui lòng nhập đầy đủ họ tên, số điện thoại và email.', 400)
    }
    if (!VN_PHONE_PATTERN.test(phone.replace(/[\s.-]/g, ''))) {
      throw new EbookRequestError('Số điện thoại không hợp lệ (VD: 0912345678).', 400)
    }

    // Guests must verify their email via OTP first; logged-in students skip OTP.
    if (!studentId) {
      verifyVerificationToken(input.verification_token, ebookId, email)
    }

    const ebook = await this.repo.findById(ebookId)
    if (!ebook || ebook.status !== 'published') {
      throw new EbookRequestError('Không tìm thấy Ebook này.', 404)
    }

    // Do NOT create any auth/login account for guests. Only update profile contact if already logged in.
    if (studentId) {
      await this.repo.updateStudentContact(studentId, fullName, phone)
      const existingPaid = await this.repo.findPaidOrder(studentId, ebookId)
      if (existingPaid) {
        return {
          order: existingPaid,
          order_reference: `EBK-${existingPaid.id.slice(0, 8).toUpperCase()}`,
          requires_payment: false,
          file_url: null,
          reader_url: buildReaderUrl(ebookId, email),
          email_sent: false,
          notification_message: `Ebook "${ebook.title}" đã được cấp về email ${email}. Vui lòng kiểm tra hộp thư.`,
        }
      }
    }

    if (ebook.price <= 0) {
      const order = await this.repo.createOrder(studentId, ebookId, 0, 'paid', {
        email,
        name: fullName,
      })
      const orderReference = `EBOOK${order.id.slice(0, 8).toUpperCase()}`
      const readerUrl = buildReaderUrl(ebookId, email)
      const emailSent = await this.sendEmail({
        to: email,
        subject: `[Your English Voice] Ebook miễn phí: ${ebook.title}`,
        text: [
          `Xin chào ${fullName},`,
          '',
          `Cảm ơn bạn đã đăng ký nhận Ebook "${ebook.title}".`,
          `Số điện thoại đăng ký: ${phone}`,
          '',
          'Trân trọng,\nYour English Voice',
        ].join('\n'),
        html: renderEbookDeliveryEmail({ fullName, email, phone, title: ebook.title, readUrl: readerUrl, paid: false }),
      })
      return {
        order,
        order_reference: orderReference,
        requires_payment: false,
        file_url: null,
        reader_url: readerUrl,
        email_sent: emailSent,
        notification_message: emailSent
          ? `Đã gửi Ebook "${ebook.title}" về email ${email}. Bạn có thể mở đọc ngay bên dưới hoặc qua đường dẫn trong hộp thư.`
          : `Đã xác thực email ${email} cho Ebook "${ebook.title}". Bạn có thể mở đọc ngay bên dưới.`,
      }
    }

    const order = await this.repo.createOrder(studentId, ebookId, ebook.price, 'pending', {
      email,
      name: fullName,
    })
    const orderReference = `EBOOK${order.id.slice(0, 8).toUpperCase()}`
    const transferContent = orderReference
    return {
      order,
      order_reference: orderReference,
      requires_payment: true,
      file_url: null,
      status_token: buildOrderStatusToken(order.id, email),
      email_sent: false,
      notification_message: `Sau khi thanh toán thành công, Ebook sẽ được gửi về email ${email} kèm thông báo xác nhận.`,
      bank_info: {
        bank_code: env.sepayBankCode,
        bank_name: env.sepayBankName,
        account_number: env.sepayAccountNumber,
        account_name: env.sepayAccountName,
        transfer_content: transferContent,
        qr_url: buildVietQrUrl(ebook.price, transferContent),
      },
    }
  }

  async getOrderStatus(
    orderId: string,
    statusToken: string
  ): Promise<{
    order_id: string
    status: string
    is_processing: boolean
    amount: number
    reader_url: string | null
  }> {
    if (!UUID_PATTERN.test(orderId)) {
      throw new EbookRequestError('Mã đơn Ebook không hợp lệ.', 400)
    }
    const { email } = verifyOrderStatusToken(statusToken, orderId)
    const order = await this.repo.findOrderById(orderId)
    if (!order) {
      throw new EbookRequestError('Không tìm thấy đơn Ebook.', 404)
    }
    return {
      order_id: order.id,
      status: order.status,
      is_processing: order.status !== 'paid' && processingOrderIds.has(order.id),
      amount: order.amount,
      reader_url: order.status === 'paid' ? buildReaderUrl(order.ebook_id, email) : null,
    }
  }

  async confirmOrder(orderId: string, providerTransactionId?: string): Promise<{
    order: NonNullable<Awaited<ReturnType<EbooksRepository['findOrderById']>>>
    file_url: string | null
    email_sent: boolean
  }> {
    if (!UUID_PATTERN.test(orderId)) {
      throw new EbookRequestError('Mã đơn Ebook không hợp lệ.', 400)
    }
    const order = await this.repo.findOrderById(orderId)
    if (!order) {
      throw new EbookRequestError('Không tìm thấy đơn Ebook.', 404)
    }
    const ebook = await this.repo.findById(order.ebook_id)
    if (!ebook) {
      throw new EbookRequestError('Không tìm thấy Ebook của đơn hàng.', 404)
    }

    const updated =
      order.status === 'paid'
        ? order
        : await this.repo.updateOrderStatus(orderId, 'paid', providerTransactionId)
    if (!updated) {
      throw new EbookRequestError('Không thể xác nhận đơn Ebook.', 500)
    }

    const student =
      order.buyer_email && order.buyer_name
        ? { email: order.buyer_email, full_name: order.buyer_name }
        : order.student_id
          ? await this.repo.findStudentEmail(order.student_id)
          : { email: order.buyer_email ?? '', full_name: order.buyer_name ?? 'Khách hàng' }
    const readerUrl = buildReaderUrl(ebook.id, student.email)
    const emailSent = await this.sendEmail({
      to: student.email,
      subject: `[Your English Voice] Thanh toán Ebook thành công: ${ebook.title}`,
      text: [
        `Xin chào ${student.full_name},`,
        '',
        `Đơn hàng mua Ebook "${ebook.title}" (${order.amount.toLocaleString('vi-VN')}đ) đã được xác nhận thành công.`,
        '',
        ,
      ].join('\n'),
      html: renderEbookDeliveryEmail({
        fullName: student.full_name,
        email: student.email,
        phone: '',
        title: ebook.title,
        readUrl: readerUrl,
        paid: true,
        amount: order.amount,
        orderCode: `EBOOK${order.id.slice(0, 8).toUpperCase()}`,
      }),
    })

    return {
      order: updated,
      file_url: ebook.file_url,
      email_sent: emailSent,
    }
  }

  async confirmOrderFromBankTransfer(
    transferContent: string,
    transferAmount: number,
    providerTransactionId?: string
  ): Promise<{
    matched: boolean
    orderId?: string
    amount?: number
    transferContent?: string
    emailSent?: boolean
    isNewlyPaid?: boolean
  }> {
    const match = /EBOOK([0-9A-F]{8})/i.exec(transferContent)
    if (!match?.[1]) {
      return { matched: false }
    }
    const shortCode = match[1].toUpperCase()
    const order = await this.repo.findOrderByShortCode(shortCode)
    if (!order) {
      return { matched: false }
    }
    if (transferAmount < order.amount) {
      throw new EbookRequestError('Số tiền chuyển khoản chưa đủ cho đơn hàng Ebook.', 422)
    }
    const normalizedCode = `EBOOK${shortCode}`
    if (order.status === 'paid') {
      return {
        matched: true,
        orderId: order.id,
        amount: order.amount,
        transferContent: normalizedCode,
        emailSent: false,
        isNewlyPaid: false,
      }
    }
    processingOrderIds.add(order.id)
    try {
      const confirmed = await this.confirmOrder(order.id, providerTransactionId)
      return {
        matched: true,
        orderId: confirmed.order.id,
        amount: confirmed.order.amount,
        transferContent: normalizedCode,
        emailSent: confirmed.email_sent,
        isNewlyPaid: true,
      }
    } finally {
      processingOrderIds.delete(order.id)
    }
  }

  async uploadEbookPdf(file: {
    buffer: Buffer
    mimetype: string
    size: number
    originalname?: string
  } | undefined): Promise<{ file_url: string; storage_path: string; bytes: number }> {
    if (!file || !file.buffer || file.buffer.length === 0) {
      throw new EbookRequestError('Vui lòng chọn tệp PDF để tải lên.', 400)
    }
    const isPdfMime = file.mimetype.toLowerCase() === 'application/pdf'
    const isPdfExt = (file.originalname ?? '').toLowerCase().endsWith('.pdf')
    if (!isPdfMime && !isPdfExt) {
      throw new EbookRequestError('Chỉ hỗ trợ tải lên tệp định dạng PDF.', 400)
    }
    if (file.size > MAX_EBOOK_PDF_BYTES || file.buffer.length > MAX_EBOOK_PDF_BYTES) {
      throw new EbookRequestError('Dung lượng tệp PDF tối đa là 50MB.', 413)
    }

    const storagePath = sanitizePdfFilename(file.originalname)
    const { error } = await createSupabaseClient()
      .storage.from(EBOOK_STORAGE_BUCKET)
      .upload(storagePath, file.buffer, {
        contentType: 'application/pdf',
        upsert: false,
      })

    if (error) {
      throw new EbookRequestError(`Không thể tải tệp PDF lên Supabase Storage: ${error.message}`, 502)
    }

    return {
      file_url: `${SUPABASE_FILE_PREFIX}${storagePath}`,
      storage_path: storagePath,
      bytes: file.buffer.length,
    }
  }

  async getReaderMeta(token: string): Promise<{
    title: string
    viewer_email: string
    google_client_id: string
  }> {
    const { ebookId, email } = verifyReadToken(token)
    if (!env.googleClientId) {
      throw new EbookRequestError('Dịch vụ xác thực Google chưa được cấu hình.', 503)
    }
    const ebook = await this.repo.findById(ebookId)
    if (!ebook) {
      throw new EbookRequestError('Không tìm thấy Ebook.', 404)
    }
    return {
      title: ebook.title,
      viewer_email: email,
      google_client_id: env.googleClientId,
    }
  }

  async verifyReaderGoogle(
    token: string,
    credential: string
  ): Promise<{ reader_session_token: string }> {
    const { ebookId, email } = verifyReadToken(token)
    let googleIdentity: Awaited<ReturnType<typeof verifyGoogleAuthInput>>
    try {
      googleIdentity = await verifyGoogleAuthInput({ credential })
    } catch {
      throw new EbookRequestError('Không thể xác thực tài khoản Google.', 401)
    }
    if (googleIdentity.email.trim().toLowerCase() !== email.trim().toLowerCase()) {
      throw new EbookRequestError('Tài khoản Google không khớp với email đã mua Ebook.', 403)
    }
    return { reader_session_token: buildReaderSessionToken(ebookId, email) }
  }

  async getReaderPdfBuffer(
    token: string,
    readerSessionToken: string
  ): Promise<{ buffer: Buffer; title: string }> {
    const { ebookId, email } = verifyReadToken(token)
    verifyReaderSessionToken(readerSessionToken, ebookId, email)
    const ebook = await this.repo.findById(ebookId)
    if (!ebook || !ebook.file_url) {
      throw new EbookRequestError('Ebook này chưa có tệp PDF để đọc.', 404)
    }

    if (ebook.file_url.startsWith(SUPABASE_FILE_PREFIX)) {
      const storagePath = ebook.file_url.slice(SUPABASE_FILE_PREFIX.length)
      const { data, error } = await createSupabaseClient()
        .storage.from(EBOOK_STORAGE_BUCKET)
        .download(storagePath)
      if (error || !data) {
        throw new EbookRequestError('Không thể đọc tệp PDF từ Supabase Storage.', 502)
      }
      return { buffer: Buffer.from(await data.arrayBuffer()), title: ebook.title }
    }

    if (/^https?:\/\/\S+$/i.test(ebook.file_url)) {
      const upstream = await fetch(ebook.file_url)
      if (!upstream.ok) {
        throw new EbookRequestError('Không thể tải nội dung Ebook từ đường dẫn nguồn.', 502)
      }
      return { buffer: Buffer.from(await upstream.arrayBuffer()), title: ebook.title }
    }

    throw new EbookRequestError('Đường dẫn tệp Ebook không được hỗ trợ.', 400)
  }
}

export const ebooksService = new EbooksService()
