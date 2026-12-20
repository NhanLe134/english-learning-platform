import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { EbookRequestError } from './ebooks.errors.js'
import type { EbooksRepository } from './ebooks.repository.js'
import { EbooksService } from './ebooks.service.js'
import type { EbookRecord } from './ebooks.types.js'

const EBOOK_FREE_ID = '11111111-1111-4111-8111-111111111111'
const EBOOK_PAID_ID = '22222222-2222-4222-8222-222222222222'
const STUDENT_ID = '33333333-3333-4333-8333-333333333333'
const ORDER_ID = '44444444-4444-4444-8444-444444444444'

function makeEbook(overrides: Partial<EbookRecord> = {}): EbookRecord {
  return {
    id: EBOOK_FREE_ID,
    title: 'IELTS Vocabulary Starter',
    description: 'Essential words',
    cover_url: 'https://res.cloudinary.com/demo/image/upload/v1/cover.png',
    file_url: 'https://drive.google.com/file/d/secret/view',
    price: 0,
    status: 'published',
    created_at: '2026-12-19T00:00:00Z',
    updated_at: '2026-12-19T00:00:00Z',
    ...overrides,
  }
}

describe('EbooksService', () => {
  it('hides file_url from public ebook catalog', async () => {
    const fakeRepo = {
      listPublished: async () => [makeEbook()],
    } as unknown as EbooksRepository

    const service = new EbooksService(fakeRepo, async () => false)
    const list = await service.listPublicEbooks()
    assert.equal(list.length, 1)
    assert.equal('file_url' in list[0]!, false)
  })

  it('requires email verification OTP and full_name/email/phone before claiming free ebook', async () => {
    const sentEmails: Array<{ to: string; text: string }> = []
    const fakeRepo = {
      findById: async () => makeEbook({ price: 0 }),
      updateStudentContact: async () => {},
      findPaidOrder: async () => null,
      createOrder: async (_s: string, _e: string, amount: number, status: string) => ({
        id: ORDER_ID,
        student_id: STUDENT_ID,
        ebook_id: EBOOK_FREE_ID,
        amount,
        status: status as 'paid',
        created_at: '2026-12-19T00:00:00Z',
      }),
    } as unknown as EbooksRepository

    const service = new EbooksService(fakeRepo, async (mail) => {
      sentEmails.push({ to: mail.to, text: mail.text })
      return true
    })

    await assert.rejects(
      () =>
        service.requestEmailVerification(EBOOK_FREE_ID, {
          full_name: 'Hoa',
          email: '',
          phone: '0901234567',
        }),
      (err: unknown) => err instanceof EbookRequestError && err.status === 400
    )

    // Guests cannot bypass OTP step
    await assert.rejects(
      () =>
        service.claimOrOrderEbook(EBOOK_FREE_ID, null, {
          full_name: 'Hoa',
          email: 'hoa@test.com',
          phone: '0901234567',
        }),
      (err: unknown) => err instanceof EbookRequestError && err.status === 403
    )

    // Logged-in student can skip OTP directly
    const loggedInClaim = await service.claimOrOrderEbook(EBOOK_FREE_ID, STUDENT_ID, {
      full_name: 'Hoa',
      email: 'hoa@test.com',
      phone: '0901234567',
    })
    assert.equal(loggedInClaim.requires_payment, false)
    assert.ok(loggedInClaim.reader_url?.includes('/ebooks/read?token='))

    const challenge = await service.requestEmailVerification(EBOOK_FREE_ID, {
      full_name: 'Hoa',
      email: 'hoa@test.com',
      phone: '0901234567',
    })
    assert.equal(challenge.email_sent, true)
    const otpMatch = /\b(\d{6})\b/.exec(sentEmails[1]!.text)
    assert.ok(otpMatch?.[1])

    // Wrong OTP rejected
    assert.throws(
      () =>
        service.verifyEmailCode(EBOOK_FREE_ID, {
          challenge_id: challenge.challenge_id,
          email: 'hoa@test.com',
          code: '000000' === otpMatch[1] ? '111111' : '000000',
        }),
      (err: unknown) => err instanceof EbookRequestError && err.status === 400
    )

    const verified = service.verifyEmailCode(EBOOK_FREE_ID, {
      challenge_id: challenge.challenge_id,
      email: 'hoa@test.com',
      code: otpMatch[1],
    })

    // Token cannot be reused for a different email
    await assert.rejects(
      () =>
        service.claimOrOrderEbook(EBOOK_FREE_ID, null, {
          full_name: 'Hoa',
          email: 'other@test.com',
          phone: '0901234567',
          verification_token: verified.verification_token,
        }),
      (err: unknown) => err instanceof EbookRequestError && err.status === 403
    )

    const result = await service.claimOrOrderEbook(EBOOK_FREE_ID, null, {
      full_name: 'Hoa',
      email: 'hoa@test.com',
      phone: '0901234567',
      verification_token: verified.verification_token,
    })
    assert.equal(result.requires_payment, false)
    assert.equal(result.file_url, null)
    assert.equal(result.email_sent, true)
    assert.equal(sentEmails[2]?.to, 'hoa@test.com')
  })

  it('creates pending order without exposing file_url for paid ebooks until confirmed', async () => {
    let orderStatus = 'pending'
    const sentEmails: Array<{ to: string; text: string }> = []
    const fakeRepo = {
      findById: async () => makeEbook({ id: EBOOK_PAID_ID, price: 199000 }),
      updateStudentContact: async () => {},
      findPaidOrder: async () => null,
      createOrder: async (_s: string, _e: string, amount: number, status: string) => ({
        id: ORDER_ID,
        student_id: STUDENT_ID,
        ebook_id: EBOOK_PAID_ID,
        amount,
        status: status as 'pending',
        created_at: '2026-12-19T00:00:00Z',
      }),
      findOrderById: async () => ({
        id: ORDER_ID,
        student_id: STUDENT_ID,
        ebook_id: EBOOK_PAID_ID,
        amount: 199000,
        status: orderStatus as 'pending',
        created_at: '2026-12-19T00:00:00Z',
      }),
      updateOrderStatus: async (_id: string, status: string) => {
        orderStatus = status
        return {
          id: ORDER_ID,
          student_id: STUDENT_ID,
          ebook_id: EBOOK_PAID_ID,
          amount: 199000,
          status: status as 'paid',
          created_at: '2026-12-19T00:00:00Z',
        }
      },
      findStudentEmail: async () => ({ email: 'student@test.com', full_name: 'Student' }),
    } as unknown as EbooksRepository

    const service = new EbooksService(fakeRepo, async (mail) => {
      sentEmails.push({ to: mail.to, text: mail.text })
      return true
    })

    const challenge = await service.requestEmailVerification(EBOOK_PAID_ID, {
      full_name: 'Student',
      email: 'student@test.com',
      phone: '0901234567',
    })
    const otpCode = /\b(\d{6})\b/.exec(sentEmails[0]!.text)![1]!
    const verified = service.verifyEmailCode(EBOOK_PAID_ID, {
      challenge_id: challenge.challenge_id,
      email: 'student@test.com',
      code: otpCode,
    })

    const created = await service.claimOrOrderEbook(EBOOK_PAID_ID, STUDENT_ID, {
      full_name: 'Student',
      email: 'student@test.com',
      phone: '0901234567',
      verification_token: verified.verification_token,
    })
    assert.equal(created.requires_payment, true)
    assert.equal(created.file_url, null)
    assert.ok(created.status_token)

    // Invalid status token rejected
    await assert.rejects(
      () => service.getOrderStatus(ORDER_ID, 'bad.token'),
      (err: unknown) => err instanceof EbookRequestError && err.status === 401
    )

    // Pending status hides reader_url
    const pendingStatus = await service.getOrderStatus(ORDER_ID, created.status_token)
    assert.equal(pendingStatus.status, 'pending')
    assert.equal(pendingStatus.reader_url, null)

    const confirmed = await service.confirmOrder(ORDER_ID)
    assert.equal(confirmed.order.status, 'paid')
    assert.equal(confirmed.file_url, 'https://drive.google.com/file/d/secret/view')
    assert.equal(confirmed.email_sent, true)
    assert.equal(sentEmails.length, 2)

    // Paid status returns signed reader_url
    const paidStatus = await service.getOrderStatus(ORDER_ID, created.status_token)
    assert.equal(paidStatus.status, 'paid')
    assert.ok(paidStatus.reader_url?.includes('/ebooks/read?token='))
  })

  it('confirms pending ebook order from bank transfer code, rejects underpayment, and skips duplicate email', async () => {
    let orderStatus: 'pending' | 'paid' = 'pending'
    let emailCount = 0
    const fakeRepo = {
      findById: async () => makeEbook({ id: EBOOK_PAID_ID, price: 199000 }),
      findOrderByShortCode: async (code: string) =>
        code.toUpperCase() === '44444444'
          ? {
              id: ORDER_ID,
              student_id: STUDENT_ID,
              ebook_id: EBOOK_PAID_ID,
              amount: 199000,
              status: orderStatus,
              created_at: '2026-12-19T00:00:00Z',
            }
          : null,
      findOrderById: async () => ({
        id: ORDER_ID,
        student_id: STUDENT_ID,
        ebook_id: EBOOK_PAID_ID,
        amount: 199000,
        status: orderStatus,
        created_at: '2026-12-19T00:00:00Z',
      }),
      updateOrderStatus: async (_id: string, status: 'paid') => {
        orderStatus = status
        return {
          id: ORDER_ID,
          student_id: STUDENT_ID,
          ebook_id: EBOOK_PAID_ID,
          amount: 199000,
          status,
          created_at: '2026-12-19T00:00:00Z',
        }
      },
      findStudentEmail: async () => ({ email: 'student@test.com', full_name: 'Student' }),
    } as unknown as EbooksRepository

    const service = new EbooksService(fakeRepo, async () => {
      emailCount += 1
      return true
    })

    const noMatch = await service.confirmOrderFromBankTransfer('DH12345678', 199000)
    assert.equal(noMatch.matched, false)

    await assert.rejects(
      () => service.confirmOrderFromBankTransfer('CK EBOOK44444444', 100000),
      (err: unknown) => err instanceof EbookRequestError && err.status === 422
    )
    assert.equal(orderStatus, 'pending')

    const paid = await service.confirmOrderFromBankTransfer('CK EBOOK44444444', 199000)
    assert.equal(paid.matched, true)
    assert.equal(paid.orderId, ORDER_ID)
    assert.equal(paid.amount, 199000)
    assert.equal(paid.transferContent, 'EBOOK44444444')
    assert.equal(paid.isNewlyPaid, true)
    assert.equal(paid.emailSent, true)
    assert.equal(emailCount, 1)

    const duplicate = await service.confirmOrderFromBankTransfer('CK ebook44444444', 199000)
    assert.equal(duplicate.matched, true)
    assert.equal(duplicate.isNewlyPaid, false)
    assert.equal(duplicate.emailSent, false)
    assert.equal(emailCount, 1)
  })

  it('persists guest paid ebook order with null student_id and supports status polling', async () => {
    let createdStudentId: string | null = 'unset'
    let orderStatus: 'pending' | 'paid' = 'pending'
    const sentEmails: Array<{ to: string; text: string }> = []
    const fakeRepo = {
      findById: async () => makeEbook({ id: EBOOK_PAID_ID, price: 149000 }),
      createOrder: async (
        studentId: string | null,
        ebookId: string,
        amount: number,
        status: 'pending' | 'paid',
        buyer?: { email: string; name: string }
      ) => {
        createdStudentId = studentId
        return {
          id: ORDER_ID,
          student_id: studentId,
          ebook_id: ebookId,
          amount,
          status,
          buyer_email: buyer?.email ?? null,
          buyer_name: buyer?.name ?? null,
          created_at: '2026-12-20T00:00:00Z',
        }
      },
      findOrderById: async () => ({
        id: ORDER_ID,
        student_id: null,
        ebook_id: EBOOK_PAID_ID,
        amount: 149000,
        status: orderStatus,
        buyer_email: 'guest@test.com',
        buyer_name: 'Khach Mua Ebook',
        created_at: '2026-12-20T00:00:00Z',
      }),
      findOrderByShortCode: async () => ({
        id: ORDER_ID,
        student_id: null,
        ebook_id: EBOOK_PAID_ID,
        amount: 149000,
        status: orderStatus,
        buyer_email: 'guest@test.com',
        buyer_name: 'Khach Mua Ebook',
        created_at: '2026-12-20T00:00:00Z',
      }),
      updateOrderStatus: async (_id: string, status: 'paid') => {
        orderStatus = status
        return {
          id: ORDER_ID,
          student_id: null,
          ebook_id: EBOOK_PAID_ID,
          amount: 149000,
          status,
          buyer_email: 'guest@test.com',
          buyer_name: 'Khach Mua Ebook',
          created_at: '2026-12-20T00:00:00Z',
        }
      },
    } as unknown as EbooksRepository

    const service = new EbooksService(fakeRepo, async (mail) => {
      sentEmails.push({ to: mail.to, text: mail.text })
      return true
    })

    const challenge = await service.requestEmailVerification(EBOOK_PAID_ID, {
      full_name: 'Khach Mua Ebook',
      email: 'guest@test.com',
      phone: '0901234567',
    })
    const code = /\b(\d{6})\b/.exec(sentEmails[0]!.text)![1]!
    const verified = service.verifyEmailCode(EBOOK_PAID_ID, {
      challenge_id: challenge.challenge_id,
      email: 'guest@test.com',
      code,
    })

    const created = await service.claimOrOrderEbook(EBOOK_PAID_ID, null, {
      full_name: 'Khach Mua Ebook',
      email: 'guest@test.com',
      phone: '0901234567',
      verification_token: verified.verification_token,
    })
    assert.equal(createdStudentId, null)
    assert.equal(created.order?.id, ORDER_ID)
    assert.equal(created.order_reference, 'EBOOK44444444')
    assert.ok(created.status_token)

    await service.confirmOrderFromBankTransfer('CK EBOOK44444444', 149000)
    const status = await service.getOrderStatus(ORDER_ID, created.status_token)
    assert.equal(status.status, 'paid')
    assert.ok(status.reader_url?.includes('/ebooks/read?token='))
    assert.equal(sentEmails[1]?.to, 'guest@test.com')
  })
})
