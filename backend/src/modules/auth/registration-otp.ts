import { createHmac, randomInt, timingSafeEqual } from 'node:crypto'
import { env } from '../../config/env.js'
import { escapeEmailHtml, renderEmailShell } from '../../config/email-template.js'

export const REGISTRATION_OTP_LENGTH = 6
export const REGISTRATION_OTP_EXPIRY_MS = 10 * 60 * 1000
export const REGISTRATION_OTP_RESEND_COOLDOWN_MS = 60 * 1000
export const REGISTRATION_OTP_MAX_ATTEMPTS = 5

export function generateRegistrationOtp(): string {
  return randomInt(0, 1_000_000).toString().padStart(REGISTRATION_OTP_LENGTH, '0')
}

export function hashRegistrationOtp(userId: string, otp: string): string {
  if (Buffer.byteLength(env.authJwtSecret, 'utf8') < 32) {
    throw new Error('AUTH_JWT_SECRET must contain at least 32 bytes')
  }
  return createHmac('sha256', env.authJwtSecret)
    .update(`${userId}:${otp}`)
    .digest('hex')
}

export function registrationOtpMatches(userId: string, otp: string, storedHash: string): boolean {
  const expectedHash = Buffer.from(hashRegistrationOtp(userId, otp), 'hex')
  const actualHash = Buffer.from(storedHash, 'hex')
  return actualHash.length === expectedHash.length && timingSafeEqual(actualHash, expectedHash)
}

export function renderRegistrationVerificationEmail(fullName: string, otp: string): string {
  return renderEmailShell({
    subtitle: 'Đưa tiếng nói của người Việt ra thế giới',
    badge: 'XÁC THỰC OTP',
content: `<h1 style="margin:0 0 14px;font-size:22px;line-height:1.35">Mã xác thực của bạn</h1><p style="margin:0 0 12px;color:#3d4046;font-size:15px;line-height:1.65">Xin chào <strong>${escapeEmailHtml(fullName)}</strong>,</p><p style="margin:0;color:#3d4046;font-size:15px;line-height:1.65">Mã xác thực để hoàn tất đăng ký tài khoản Your English Voice của bạn là:</p><div style="margin:22px 0 24px;padding:24px 16px;text-align:center;background:#fef1f2;border-radius:12px"><div style="color:#c8102e;font-size:34px;font-weight:700;letter-spacing:8px">${escapeEmailHtml(otp)}</div></div><p style="margin:0;color:#3d4046;font-size:15px;line-height:1.65">Mã có hiệu lực trong 10 phút. Không chia sẻ mã này với bất kỳ ai.</p><p style="margin:12px 0 0;color:#3d4046;font-size:15px;line-height:1.65">Nếu bạn không yêu cầu, hãy bỏ qua email này.</p>`,
  })
}
