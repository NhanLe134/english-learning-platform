import assert from 'node:assert/strict'
import { before, describe, it } from 'node:test'
import { env } from '../../config/env.js'
import { hashRegistrationOtp } from '../auth/registration-otp.js'
import { WorkshopRequestError } from './workshop.errors.js'
import {
  extractWorkshopTransferCodes,
  generateWorkshopTransferContent,
  guestOtpSubject,
  signWorkshopToken,
  verifyWorkshopToken,
} from './workshop.helpers.js'
import type { GuestOtpRecord, RegistrationCounts, WorkshopRepository } from './workshop.repository.js'
import { WorkshopService, parseWorkshopInput } from './workshop.service.js'
import type {
  ConfirmWorkshopPaymentResult,
  WorkshopRecord,
  WorkshopRegistrationRecord,
} from './workshop.types.js'

const WORKSHOP_ID = '0f7f1c55-8a3e-4b8e-9d55-0d3d8f0b6a11'
const REGISTRATION_ID = '8a4c2f6e-1d3b-4f5a-9c7e-2b1d0e9f8a77'

before(() => {
  Object.assign(env, {
    supabaseUrl: 'https://example.supabase.co',
    supabaseServiceRoleKey: 'test-service-role-key',
    authJwtSecret: 'test-secret-that-is-at-least-32-bytes-long!!',
    sepayBankCode: 'MB',
    sepayBankName: 'MB Bank',
    sepayAccountNumber: '0123456789',
    sepayAccountName: 'YOUR VOICE ENGLISH',
    authExposeRegistrationOtp: false,
  })
})

function hoursFromNow(hours: number): string {
  return new Date(Date.now() + hours * 3600_000).toISOString()
}

function workshop(overrides: Partial<WorkshopRecord> = {}): WorkshopRecord {
  return {
    id: WORKSHOP_ID,
    title: 'IELTS Speaking',
    description: null,
    category: null,
    thumbnailUrl: null,
    speakerName: 'Cô Trang',
    speakerTitle: null,
    startTime: hoursFromNow(48),
    endTime: hoursFromNow(50),
    price: 0,
    maxParticipants: null,
    zoomUrl: 'https://zoom.us/j/111',
    zoomPasscode: null,
    status: 'scheduled',
    registrationOpen: true,
    cancelledAt: null,
    cancellationReason: null,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    ...overrides,
  }
}

function registration(overrides: Partial<WorkshopRegistrationRecord> = {}): WorkshopRegistrationRecord {
  return {
    id: REGISTRATION_ID,
    workshopId: WORKSHOP_ID,
    studentId: null,
    fullName: 'Nguyen Van A',
    email: 'a@example.com',
    phoneNumber: null,
    amount: 0,
    currency: 'VND',
    status: 'confirmed',
    transferContent: null,
    expiresAt: null,
    paidAt: null,
    providerTransactionId: null,
    confirmedAt: new Date().toISOString(),
    cancelledAt: null,
    registeredAt: new Date().toISOString(),
    ...overrides,
  }
}

interface FakeState {
  workshop: WorkshopRecord
  counts: RegistrationCounts
  otp: GuestOtpRecord | null
  createdRegistration: WorkshopRegistrationRecord
  registrationsByCode: WorkshopRegistrationRecord[]
  confirmResult: ConfirmWorkshopPaymentResult | null
  calls: string[]
  createInputs: Array<Record<string, unknown>>
  releasable: boolean
}

function createService(state: Partial<FakeState> = {}) {
  const s: FakeState = {
    workshop: workshop(),
    counts: { seatsTaken: 0, confirmed: 0, pendingPayment: 0, refundPending: 0 },
    otp: null,
    createdRegistration: registration(),
    registrationsByCode: [],
    confirmResult: null,
    calls: [],
    createInputs: [],
    releasable: true,
    ...state,
  }
  const repository = {
    async findWorkshopById(id: string) { return id === s.workshop.id ? s.workshop : null },
    async countRegistrations(ids: string[]) { return new Map(ids.map((id) => [id, s.counts])) },
    async findUpcomingWorkshops() { return [s.workshop] },
    async createRegistration(input: Record<string, unknown>) {
      s.createInputs.push(input)
      return { registration: s.createdRegistration, reused: false }
    },
    async updateWorkshop(_id: string, input: Record<string, unknown>) {
      s.calls.push('updateWorkshop')
      s.workshop = { ...s.workshop, ...input } as WorkshopRecord
      return s.workshop
    },
    async queueWorkshopUpdateEmails() { s.calls.push('queueWorkshopUpdateEmails'); return s.counts.confirmed },
    async findGuestOtp() { return s.otp },
    async saveGuestOtp(email: string, otpHash: string, expiresAt: string) {
      s.otp = { email, otpHash, expiresAt, attemptCount: 0, lastSentAt: new Date().toISOString(), consumedAt: null }
    },
    async deleteGuestOtp() { s.otp = null },
    async incrementGuestOtpAttempt() {
      if (s.otp) s.otp = { ...s.otp, attemptCount: s.otp.attemptCount + 1 }
      return true
    },
    async consumeGuestOtp() { s.calls.push('consumeGuestOtp'); return true },
    async releasePendingRegistration(id: string) { s.calls.push(`release:${id}`); return s.releasable },
    async findRegistrationsByTransferContent() { return s.registrationsByCode },
    async confirmPayment(id: string, tx: string, amount: number) {
      s.calls.push(`confirmPayment:${id}:${tx}:${amount}`)
      if (!s.confirmResult) throw new Error('no confirm result configured')
      return s.confirmResult
    },
  } as unknown as WorkshopRepository

  const sentEmails: string[][] = []
  const emails = {
    async sendPendingForRegistrations(ids: string[]) { sentEmails.push(ids) },
    async sendPendingForWorkshop(id: string) { sentEmails.push([`workshop:${id}`]) },
  }
  const otpMails: Array<{ to: string; html: string }> = []
  const service = new WorkshopService(repository, emails, async (to, _subject, html) => {
    otpMails.push({ to, html })
  })
  return { service, state: s, sentEmails, otpMails }
}

const validInput = {
  title: 'IELTS Speaking 7.0+',
  speakerName: 'Thầy David',
  startTime: hoursFromNow(24),
  endTime: hoursFromNow(26),
  price: 0,
}

describe('parseWorkshopInput', () => {
  it('treats an empty seat limit as unlimited and keeps registration open by default', () => {
    const input = parseWorkshopInput({ ...validInput, maxParticipants: '' })
    assert.equal(input.maxParticipants, null)
    assert.equal(input.registrationOpen, true)
  })

  it('accepts a positive seat limit', () => {
    assert.equal(parseWorkshopInput({ ...validInput, maxParticipants: 30 }).maxParticipants, 30)
  })

  it('rejects end time before start time', () => {
    assert.throws(
      () => parseWorkshopInput({ ...validInput, endTime: hoursFromNow(23) }),
      WorkshopRequestError,
    )
  })

  it('rejects a paid price below the bank-transfer minimum and non-https Zoom links', () => {
    assert.throws(() => parseWorkshopInput({ ...validInput, price: 500 }), WorkshopRequestError)
    assert.throws(() => parseWorkshopInput({ ...validInput, zoomUrl: 'http://zoom.us/j/1' }), WorkshopRequestError)
  })

  it('rejects zero or negative seat limits', () => {
    assert.throws(() => parseWorkshopInput({ ...validInput, maxParticipants: 0 }), WorkshopRequestError)
  })
})

describe('workshop helpers', () => {
  it('generates WS transfer codes that the webhook parser recognises', () => {
    const code = generateWorkshopTransferContent()
    assert.match(code, /^WS[0-9A-F]{16}$/)
    assert.deepEqual(extractWorkshopTransferCodes([`MBVCB.123 ${code.toLowerCase()} chuyen tien`]), [code])
    assert.deepEqual(extractWorkshopTransferCodes([`DH${'a'.repeat(32)}`]), [])
  })

  it('signs and verifies capability tokens per purpose', () => {
    const token = signWorkshopToken('refund', REGISTRATION_ID)
    assert.equal(verifyWorkshopToken('refund', REGISTRATION_ID, token), true)
    assert.equal(verifyWorkshopToken('registration', REGISTRATION_ID, token), false)
    assert.equal(verifyWorkshopToken('refund', REGISTRATION_ID, 'forged'), false)
  })
})

describe('WorkshopService public listing', () => {
  it('reports unlimited seats as seatsLeft=null and still allows registration', async () => {
    const { service } = createService({ counts: { seatsTaken: 500, confirmed: 500, pendingPayment: 0, refundPending: 0 } })
    const [item] = await service.listPublicWorkshops({ limit: '5' })
    assert.equal(item?.seatsLeft, null)
    assert.equal(item?.canRegister, true)
  })

  it('blocks registration when the admin stopped accepting registrations', async () => {
    const { service } = createService({ workshop: workshop({ registrationOpen: false }) })
    const [item] = await service.listPublicWorkshops({})
    assert.equal(item?.canRegister, false)
  })

  it('blocks registration when a limited workshop is full', async () => {
    const { service } = createService({
      workshop: workshop({ maxParticipants: 2 }),
      counts: { seatsTaken: 2, confirmed: 1, pendingPayment: 1, refundPending: 0 },
    })
    const [item] = await service.listPublicWorkshops({})
    assert.equal(item?.seatsLeft, 0)
    assert.equal(item?.canRegister, false)
  })

  it('never exposes the Zoom link publicly', async () => {
    const { service } = createService()
    const item = await service.getPublicWorkshop(WORKSHOP_ID)
    assert.equal('zoomUrl' in item, false)
  })
})

describe('WorkshopService registration', () => {
  it('sends the Zoom email immediately for a free registration', async () => {
    const { service, sentEmails } = createService()
    const result = await service.registerAuthenticated(
      { id: 'user-1', email: 'Student@Example.com', full_name: 'Student' },
      WORKSHOP_ID,
      {},
    )
    assert.equal(result.status, 'confirmed')
    assert.equal(result.payment, null)
    assert.deepEqual(sentEmails, [[REGISTRATION_ID]])
  })

  it('returns VietQR payment details for a paid registration and does not email yet', async () => {
    const pending = registration({
      status: 'pending_payment',
      amount: 99000,
      transferContent: 'WS0123456789ABCDEF',
      expiresAt: new Date(Date.now() + 15 * 60_000).toISOString(),
      confirmedAt: null,
    })
    const { service, sentEmails, state } = createService({
      workshop: workshop({ price: 99000 }),
      createdRegistration: pending,
    })
    const result = await service.registerAuthenticated(
      { id: 'user-1', email: 'student@example.com', full_name: 'Student' },
      WORKSHOP_ID,
      {},
    )
    assert.equal(result.status, 'pending_payment')
    assert.equal(result.payment?.amount, 99000)
    assert.equal(result.payment?.transferContent, 'WS0123456789ABCDEF')
    assert.deepEqual(sentEmails, [])
    const expiresAt = Date.parse(String(state.createInputs[0]?.expiresAt))
    assert.ok(expiresAt - Date.now() > 14 * 60_000 && expiresAt - Date.now() <= 15 * 60_000)
  })

  it('requires a valid OTP before registering a guest', async () => {
    const { service, otpMails, state } = createService()
    const contact = { fullName: 'Guest User', email: 'guest@example.com', phoneNumber: '0901234567' }
    await service.requestGuestOtp(WORKSHOP_ID, contact)
    assert.equal(otpMails.length, 1)
    const otp = /letter-spacing:10px;color:#bc0002">(\d{6})</.exec(otpMails[0]?.html ?? '')?.[1]
    assert.ok(otp)

    await assert.rejects(
      service.registerGuest(WORKSHOP_ID, { ...contact, otp: otp === '000000' ? '111111' : '000000' }),
      /không đúng/,
    )
    const result = await service.registerGuest(WORKSHOP_ID, { ...contact, otp })
    assert.equal(result.registrationId, REGISTRATION_ID)
    assert.ok(state.calls.includes('consumeGuestOtp'))
    assert.equal(state.createInputs[0]?.studentId, null)
  })

  it('rejects an expired guest OTP', async () => {
    const email = 'guest@example.com'
    const { service } = createService({
      otp: {
        email,
        otpHash: hashRegistrationOtp(guestOtpSubject(email), '123456'),
        expiresAt: new Date(Date.now() - 1000).toISOString(),
        attemptCount: 0,
        lastSentAt: new Date(Date.now() - 20 * 60_000).toISOString(),
        consumedAt: null,
      },
    })
    await assert.rejects(
      service.registerGuest(WORKSHOP_ID, { fullName: 'Guest', email, otp: '123456' }),
      /hết hạn/,
    )
  })

  it('refuses to send an OTP when registration is closed', async () => {
    const { service, otpMails } = createService({ workshop: workshop({ registrationOpen: false }) })
    await assert.rejects(
      service.requestGuestOtp(WORKSHOP_ID, { fullName: 'Guest', email: 'guest@example.com' }),
      /không nhận đăng ký/,
    )
    assert.equal(otpMails.length, 0)
  })
})

describe('WorkshopService seat release', () => {
  it('releases an unpaid hold when the status token is valid', async () => {
    const { service, state } = createService()
    const result = await service.releaseRegistration(REGISTRATION_ID, signWorkshopToken('registration', REGISTRATION_ID))
    assert.deepEqual(result, { released: true })
    assert.deepEqual(state.calls, [`release:${REGISTRATION_ID}`])
  })

  it('reports released=false when the registration is no longer pending', async () => {
    const { service } = createService({ releasable: false })
    const result = await service.releaseRegistration(REGISTRATION_ID, signWorkshopToken('registration', REGISTRATION_ID))
    assert.deepEqual(result, { released: false })
  })

  it('rejects a wrong token without touching the registration', async () => {
    const { service, state } = createService()
    await assert.rejects(
      service.releaseRegistration(REGISTRATION_ID, signWorkshopToken('refund', REGISTRATION_ID)),
      (error: unknown) => error instanceof WorkshopRequestError && error.statusCode === 404,
    )
    assert.deepEqual(state.calls, [])
  })
})

describe('WorkshopService admin update', () => {
  it('re-sends the Zoom email to confirmed attendees when the link changes', async () => {
    const { service, state, sentEmails } = createService({
      counts: { seatsTaken: 3, confirmed: 3, pendingPayment: 0, refundPending: 0 },
    })
    const result = await service.adminUpdateWorkshop(WORKSHOP_ID, {
      ...validInput,
      startTime: state.workshop.startTime,
      endTime: state.workshop.endTime,
      zoomUrl: 'https://zoom.us/j/222',
    })
    assert.equal(result.notifiedCount, 3)
    assert.ok(state.calls.includes('queueWorkshopUpdateEmails'))
    assert.deepEqual(sentEmails, [[`workshop:${WORKSHOP_ID}`]])
  })

  it('does not email attendees when nothing relevant changed', async () => {
    const { service, state } = createService({
      counts: { seatsTaken: 3, confirmed: 3, pendingPayment: 0, refundPending: 0 },
    })
    const result = await service.adminUpdateWorkshop(WORKSHOP_ID, {
      ...validInput,
      title: 'New title',
      startTime: state.workshop.startTime,
      endTime: state.workshop.endTime,
      zoomUrl: state.workshop.zoomUrl,
    })
    assert.equal(result.notifiedCount, 0)
    assert.equal(state.calls.includes('queueWorkshopUpdateEmails'), false)
  })

  it('rejects lowering the seat limit below seats already taken', async () => {
    const { service, state } = createService({
      counts: { seatsTaken: 10, confirmed: 10, pendingPayment: 0, refundPending: 0 },
    })
    await assert.rejects(
      service.adminUpdateWorkshop(WORKSHOP_ID, {
        ...validInput,
        startTime: state.workshop.startTime,
        endTime: state.workshop.endTime,
        maxParticipants: 5,
      }),
      WorkshopRequestError,
    )
  })

  it('refuses to edit a cancelled workshop', async () => {
    const { service } = createService({ workshop: workshop({ status: 'cancelled' }) })
    await assert.rejects(service.adminUpdateWorkshop(WORKSHOP_ID, validInput), /đã bị hủy/)
  })
})

describe('WorkshopService bank transfer', () => {
  const baseEvent = {
    id: 987654,
    transferType: 'in',
    accountNumber: '0123456789',
    transferAmount: 99000,
    code: null,
    content: 'WS0123456789ABCDEF chuyen khoan',
    description: null,
  }

  it('recognises workshop transfers and ignores course transfers', () => {
    const { service } = createService()
    assert.equal(service.isWorkshopTransfer(baseEvent), true)
    assert.equal(service.isWorkshopTransfer({ ...baseEvent, content: 'DHe2c195bec72147ebb32399ab24e52d85' }), false)
  })

  it('confirms the matching registration with the SePay transaction id and sends emails', async () => {
    const pending = registration({ status: 'pending_payment', amount: 99000, transferContent: 'WS0123456789ABCDEF' })
    const { service, state, sentEmails } = createService({
      registrationsByCode: [pending],
      confirmResult: {
        outcome: 'confirmed',
        reason: null,
        refundId: null,
        registration: { ...pending, status: 'confirmed' },
      },
    })
    const result = await service.handleBankTransfer(baseEvent)
    assert.equal(result.outcome, 'confirmed')
    assert.ok(state.calls.includes(`confirmPayment:${REGISTRATION_ID}:987654:99000`))
    assert.deepEqual(sentEmails, [[REGISTRATION_ID]])
  })

  it('does not re-send emails for a replayed webhook', async () => {
    const paid = registration({ status: 'confirmed', amount: 99000, transferContent: 'WS0123456789ABCDEF' })
    const { service, sentEmails } = createService({
      registrationsByCode: [paid],
      confirmResult: { outcome: 'duplicate_event', reason: null, refundId: null, registration: paid },
    })
    await service.handleBankTransfer(baseEvent)
    assert.deepEqual(sentEmails, [])
  })

  it('rejects transfers into another account and unknown codes', async () => {
    const { service } = createService()
    await assert.rejects(service.handleBankTransfer({ ...baseEvent, accountNumber: '999' }), WorkshopRequestError)
    await assert.rejects(service.handleBankTransfer(baseEvent), /No workshop registration/)
  })
})
