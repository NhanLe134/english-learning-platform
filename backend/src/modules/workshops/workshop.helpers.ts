import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto'
import { env } from '../../config/env.js'
import type { RefundBank } from './workshop.types.js'

/** Minutes an unpaid registration holds a seat — same as course orders. */
export const WORKSHOP_ORDER_HOLD_MINUTES = 15

/** Transfer content: "WS" + 16 uppercase hex chars, e.g. WS3F9A0C1B2D4E5F60. */
export const WORKSHOP_TRANSFER_CODE_PATTERN = /(?<![A-Za-z0-9])(WS[0-9A-F]{16})(?![A-Za-z0-9])/gi

export function generateWorkshopTransferContent(): string {
  return `WS${randomBytes(8).toString('hex').toUpperCase()}`
}

/** Every WS code found in the bank transfer's code/content/description fields. */
export function extractWorkshopTransferCodes(fields: Array<string | null | undefined>): string[] {
  const codes = new Set<string>()
  for (const field of fields) {
    if (typeof field !== 'string' || !field) continue
    for (const match of field.matchAll(WORKSHOP_TRANSFER_CODE_PATTERN)) {
      if (match[1]) codes.add(match[1].toUpperCase())
    }
  }
  return [...codes]
}

function signingSecret(): string {
  if (Buffer.byteLength(env.authJwtSecret, 'utf8') < 32) {
    throw new Error('AUTH_JWT_SECRET must contain at least 32 bytes')
  }
  return env.authJwtSecret
}

/** Deterministic capability token (no plaintext token is stored). */
export function signWorkshopToken(purpose: 'registration' | 'refund', id: string): string {
  return createHmac('sha256', signingSecret())
    .update(`workshop-${purpose}:${id}`)
    .digest('base64url')
}

export function verifyWorkshopToken(purpose: 'registration' | 'refund', id: string, token: unknown): boolean {
  if (typeof token !== 'string' || !token || token.length > 128) return false
  const expected = Buffer.from(signWorkshopToken(purpose, id))
  const received = Buffer.from(token)
  return expected.length === received.length && timingSafeEqual(expected, received)
}

export function guestOtpSubject(email: string): string {
  return `workshop-guest:${email}`
}

/** Banks a customer can choose to receive a refund. `bin` is the NAPAS/VietQR BIN. */
export const REFUND_BANKS: RefundBank[] = [
  { code: 'VCB', bin: '970436', name: 'Vietcombank' },
  { code: 'ICB', bin: '970415', name: 'VietinBank' },
  { code: 'BIDV', bin: '970418', name: 'BIDV' },
  { code: 'VBA', bin: '970405', name: 'Agribank' },
  { code: 'MB', bin: '970422', name: 'MB Bank' },
  { code: 'TCB', bin: '970407', name: 'Techcombank' },
  { code: 'ACB', bin: '970416', name: 'ACB' },
  { code: 'VPB', bin: '970432', name: 'VPBank' },
  { code: 'TPB', bin: '970423', name: 'TPBank' },
  { code: 'STB', bin: '970403', name: 'Sacombank' },
  { code: 'HDB', bin: '970437', name: 'HDBank' },
  { code: 'VIB', bin: '970441', name: 'VIB' },
  { code: 'SHB', bin: '970443', name: 'SHB' },
  { code: 'EIB', bin: '970431', name: 'Eximbank' },
  { code: 'MSB', bin: '970426', name: 'MSB' },
  { code: 'OCB', bin: '970448', name: 'OCB' },
  { code: 'SEAB', bin: '970440', name: 'SeABank' },
  { code: 'LPB', bin: '970449', name: 'LPBank' },
  { code: 'NAB', bin: '970428', name: 'Nam A Bank' },
  { code: 'BAB', bin: '970409', name: 'Bac A Bank' },
  { code: 'ABB', bin: '970425', name: 'ABBANK' },
  { code: 'VCCB', bin: '970454', name: 'Bản Việt (BVBank)' },
  { code: 'PGB', bin: '970430', name: 'PG Bank' },
  { code: 'NCB', bin: '970419', name: 'NCB' },
  { code: 'KLB', bin: '970452', name: 'KienlongBank' },
]

export function findRefundBank(code: string): RefundBank | null {
  return REFUND_BANKS.find((bank) => bank.code === code) ?? null
}

/** VietQR image the admin scans to pay a refund back to the customer. */
export function buildRefundQrUrl(input: {
  bankBin: string
  accountNumber: string
  accountName: string
  amount: number
  description: string
}): string {
  const url = new URL(
    `https://img.vietqr.io/image/${encodeURIComponent(input.bankBin)}-${encodeURIComponent(input.accountNumber)}-compact2.png`
  )
  url.searchParams.set('amount', String(input.amount))
  url.searchParams.set('addInfo', input.description)
  url.searchParams.set('accountName', input.accountName)
  return url.toString()
}

export function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (character) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;',
  })[character] ?? character)
}
