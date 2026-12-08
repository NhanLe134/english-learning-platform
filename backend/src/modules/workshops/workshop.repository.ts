import { createSupabaseClient } from '../../config/supabase.js'
import { mapWorkshopRpcError } from './workshop.errors.js'
import type {
  ConfirmWorkshopPaymentResult,
  WorkshopInput,
  WorkshopRecord,
  WorkshopRefundRecord,
  WorkshopRefundReason,
  WorkshopRefundStatus,
  WorkshopRegistrationRecord,
  WorkshopRegistrationStatus,
  WorkshopStatus,
} from './workshop.types.js'

type Row = Record<string, unknown>

export const WORKSHOP_COLUMNS =
  'id,title,description,category,thumbnail_url,speaker_name,speaker_title,start_time,end_time,' +
  'price,max_participants,zoom_url,zoom_passcode,status,registration_open,cancelled_at,' +
  'cancellation_reason,created_at,updated_at'

export const REGISTRATION_COLUMNS =
  'id,workshop_id,student_id,full_name,email,phone_number,amount,currency,status,transfer_content,' +
  'expires_at,paid_at,provider_transaction_id,confirmed_at,cancelled_at,registered_at'

export const REFUND_COLUMNS =
  'id,registration_id,workshop_id,full_name,email,amount,currency,reason,provider_transaction_id,status,' +
  'bank_code,bank_name,account_number,account_name,info_submitted_at,refunded_at,refund_reference,' +
  'admin_note,created_at,workshop:workshops!workshop_refunds_workshop_id_fkey(title)'

function str(value: unknown): string {
  return typeof value === 'string' ? value : value === null || value === undefined ? '' : String(value)
}

function optStr(value: unknown): string | null {
  return typeof value === 'string' && value !== '' ? value : null
}

function num(value: unknown): number {
  return typeof value === 'number' ? value : Number(value ?? 0)
}

export function mapWorkshop(row: Row): WorkshopRecord {
  return {
    id: str(row.id),
    title: str(row.title),
    description: optStr(row.description),
    category: optStr(row.category),
    thumbnailUrl: optStr(row.thumbnail_url),
    speakerName: str(row.speaker_name),
    speakerTitle: optStr(row.speaker_title),
    startTime: str(row.start_time),
    endTime: str(row.end_time),
    price: num(row.price),
    maxParticipants: row.max_participants === null || row.max_participants === undefined
      ? null
      : num(row.max_participants),
    zoomUrl: optStr(row.zoom_url),
    zoomPasscode: optStr(row.zoom_passcode),
    status: str(row.status) as WorkshopStatus,
    registrationOpen: row.registration_open !== false,
    cancelledAt: optStr(row.cancelled_at),
    cancellationReason: optStr(row.cancellation_reason),
    createdAt: str(row.created_at),
    updatedAt: str(row.updated_at),
  }
}

export function mapRegistration(row: Row): WorkshopRegistrationRecord {
  return {
    id: str(row.id),
    workshopId: str(row.workshop_id),
    studentId: optStr(row.student_id),
    fullName: str(row.full_name),
    email: str(row.email),
    phoneNumber: optStr(row.phone_number),
    amount: num(row.amount),
    currency: str(row.currency || 'VND'),
    status: str(row.status) as WorkshopRegistrationStatus,
    transferContent: optStr(row.transfer_content),
    expiresAt: optStr(row.expires_at),
    paidAt: optStr(row.paid_at),
    providerTransactionId: optStr(row.provider_transaction_id),
    confirmedAt: optStr(row.confirmed_at),
    cancelledAt: optStr(row.cancelled_at),
    registeredAt: str(row.registered_at),
  }
}

export function mapRefund(row: Row): WorkshopRefundRecord {
  const workshop = Array.isArray(row.workshop) ? row.workshop[0] : row.workshop
  return {
    id: str(row.id),
    registrationId: str(row.registration_id),
    workshopId: str(row.workshop_id),
    workshopTitle: workshop && typeof workshop === 'object' ? optStr((workshop as Row).title) : null,
    fullName: str(row.full_name),
    email: str(row.email),
    amount: num(row.amount),
    currency: str(row.currency || 'VND'),
    reason: str(row.reason) as WorkshopRefundReason,
    providerTransactionId: optStr(row.provider_transaction_id),
    status: str(row.status) as WorkshopRefundStatus,
    bankCode: optStr(row.bank_code),
    bankName: optStr(row.bank_name),
    accountNumber: optStr(row.account_number),
    accountName: optStr(row.account_name),
    infoSubmittedAt: optStr(row.info_submitted_at),
    refundedAt: optStr(row.refunded_at),
    refundReference: optStr(row.refund_reference),
    adminNote: optStr(row.admin_note),
    createdAt: str(row.created_at),
  }
}

function toWorkshopRow(input: WorkshopInput): Row {
  return {
    title: input.title,
    description: input.description,
    category: input.category,
    thumbnail_url: input.thumbnailUrl,
    speaker_name: input.speakerName,
    speaker_title: input.speakerTitle,
    start_time: input.startTime,
    end_time: input.endTime,
    price: input.price,
    max_participants: input.maxParticipants,
    zoom_url: input.zoomUrl,
    zoom_passcode: input.zoomPasscode,
    registration_open: input.registrationOpen,
  }
}

function fail(action: string, error: { message: string }): never {
  const mapped = mapWorkshopRpcError(error.message)
  if (mapped) throw mapped
  throw new Error(`${action}: ${error.message}`, { cause: error })
}

export interface RegistrationCounts {
  seatsTaken: number
  confirmed: number
  pendingPayment: number
  refundPending: number
}

export interface GuestOtpRecord {
  email: string
  otpHash: string
  expiresAt: string
  attemptCount: number
  lastSentAt: string
  consumedAt: string | null
}

export class WorkshopRepository {
  constructor(private readonly clientFactory = createSupabaseClient) {}

  /* ------------------------------ Workshops ------------------------------ */

  async findUpcomingWorkshops(limit: number): Promise<WorkshopRecord[]> {
    const { data, error } = await this.clientFactory()
      .from('workshops')
      .select(WORKSHOP_COLUMNS)
      .eq('status', 'scheduled')
      .gt('end_time', new Date().toISOString())
      .order('start_time', { ascending: true })
      .limit(limit)
    if (error) fail('Failed to load workshops', error)
    return ((data ?? []) as unknown as Row[]).map(mapWorkshop)
  }

  async findAllWorkshops(): Promise<WorkshopRecord[]> {
    const { data, error } = await this.clientFactory()
      .from('workshops')
      .select(WORKSHOP_COLUMNS)
      .order('start_time', { ascending: false })
      .limit(500)
    if (error) fail('Failed to load workshops', error)
    return ((data ?? []) as unknown as Row[]).map(mapWorkshop)
  }

  async findWorkshopById(id: string): Promise<WorkshopRecord | null> {
    const { data, error } = await this.clientFactory()
      .from('workshops')
      .select(WORKSHOP_COLUMNS)
      .eq('id', id)
      .maybeSingle()
    if (error) fail('Failed to load workshop', error)
    return data ? mapWorkshop(data as unknown as Row) : null
  }

  async createWorkshop(input: WorkshopInput): Promise<WorkshopRecord> {
    const { data, error } = await this.clientFactory()
      .from('workshops')
      .insert({ ...toWorkshopRow(input), status: 'scheduled' })
      .select(WORKSHOP_COLUMNS)
      .single()
    if (error) fail('Failed to create workshop', error)
    return mapWorkshop(data as unknown as Row)
  }

  async updateWorkshop(id: string, input: WorkshopInput): Promise<WorkshopRecord | null> {
    const { data, error } = await this.clientFactory()
      .from('workshops')
      .update(toWorkshopRow(input))
      .eq('id', id)
      .select(WORKSHOP_COLUMNS)
      .maybeSingle()
    if (error) fail('Failed to update workshop', error)
    return data ? mapWorkshop(data as unknown as Row) : null
  }

  async setRegistrationOpen(id: string, open: boolean): Promise<WorkshopRecord | null> {
    const { data, error } = await this.clientFactory()
      .from('workshops')
      .update({ registration_open: open })
      .eq('id', id)
      .select(WORKSHOP_COLUMNS)
      .maybeSingle()
    if (error) fail('Failed to update workshop registration state', error)
    return data ? mapWorkshop(data as unknown as Row) : null
  }

  async cancelWorkshop(id: string, reason: string | null): Promise<{ refundCount: number; notifiedCount: number }> {
    const { data, error } = await this.clientFactory().rpc('cancel_workshop', {
      p_workshop_id: id,
      p_reason: reason,
    })
    if (error) fail('Failed to cancel workshop', error)
    const result = (data ?? {}) as Row
    return { refundCount: num(result.refundCount), notifiedCount: num(result.notifiedCount) }
  }

  async deleteWorkshop(id: string): Promise<boolean> {
    const { data, error } = await this.clientFactory().rpc('delete_workshop_if_unused', {
      p_workshop_id: id,
    })
    if (error) fail('Failed to delete workshop', error)
    return data === true
  }

  async queueWorkshopUpdateEmails(id: string): Promise<number> {
    const { data, error } = await this.clientFactory().rpc('queue_workshop_update_emails', {
      p_workshop_id: id,
    })
    if (error) fail('Failed to queue workshop update emails', error)
    return num(data)
  }

  /** Seat and status counters per workshop. Expired holds do not take a seat. */
  async countRegistrations(workshopIds: string[]): Promise<Map<string, RegistrationCounts>> {
    const counts = new Map<string, RegistrationCounts>()
    for (const id of workshopIds) {
      counts.set(id, { seatsTaken: 0, confirmed: 0, pendingPayment: 0, refundPending: 0 })
    }
    if (workshopIds.length === 0) return counts

    const { data, error } = await this.clientFactory()
      .from('workshop_registrations')
      .select('workshop_id,status,expires_at')
      .in('workshop_id', workshopIds)
      .in('status', ['confirmed', 'attended', 'pending_payment', 'refund_pending'])
    if (error) fail('Failed to count workshop registrations', error)

    const now = Date.now()
    for (const row of (data ?? []) as Row[]) {
      const entry = counts.get(str(row.workshop_id))
      if (!entry) continue
      const status = str(row.status)
      if (status === 'confirmed' || status === 'attended') {
        entry.confirmed += 1
        entry.seatsTaken += 1
      } else if (status === 'pending_payment') {
        const expiresAt = optStr(row.expires_at)
        if (expiresAt && Date.parse(expiresAt) > now) {
          entry.pendingPayment += 1
          entry.seatsTaken += 1
        }
      } else if (status === 'refund_pending') {
        entry.refundPending += 1
      }
    }
    return counts
  }

  /* ---------------------------- Registrations ---------------------------- */

  async createRegistration(input: {
    id: string
    workshopId: string
    studentId: string | null
    fullName: string
    email: string
    phoneNumber: string | null
    transferContent: string
    expiresAt: string
  }): Promise<{ registration: WorkshopRegistrationRecord; reused: boolean }> {
    const { data, error } = await this.clientFactory().rpc('create_workshop_registration', {
      p_registration_id: input.id,
      p_workshop_id: input.workshopId,
      p_student_id: input.studentId,
      p_full_name: input.fullName,
      p_email: input.email,
      p_phone_number: input.phoneNumber,
      p_transfer_content: input.transferContent,
      p_expires_at: input.expiresAt,
    })
    if (error) fail('Failed to create workshop registration', error)
    const result = (data ?? {}) as Row
    return {
      registration: mapRegistration(result.registration as Row),
      reused: result.reused === true,
    }
  }

  async findRegistrationById(id: string): Promise<WorkshopRegistrationRecord | null> {
    const { data, error } = await this.clientFactory()
      .from('workshop_registrations')
      .select(REGISTRATION_COLUMNS)
      .eq('id', id)
      .maybeSingle()
    if (error) fail('Failed to load workshop registration', error)
    return data ? mapRegistration(data as unknown as Row) : null
  }

  async findRegistrationsByTransferContent(codes: string[]): Promise<WorkshopRegistrationRecord[]> {
    if (codes.length === 0) return []
    const { data, error } = await this.clientFactory()
      .from('workshop_registrations')
      .select(REGISTRATION_COLUMNS)
      .in('transfer_content', codes)
    if (error) fail('Failed to look up workshop registration by transfer content', error)
    return ((data ?? []) as unknown as Row[]).map(mapRegistration)
  }

  async markRegistrationExpired(id: string): Promise<void> {
    const { error } = await this.clientFactory()
      .from('workshop_registrations')
      .update({ status: 'expired' })
      .eq('id', id)
      .eq('status', 'pending_payment')
      .lte('expires_at', new Date().toISOString())
    if (error) fail('Failed to expire workshop registration', error)
  }

  /**
   * Customer abandoned the payment screen: give the seat back now instead of
   * waiting for the hold to time out. Only an unpaid hold is touched; a late
   * transfer is still handled by confirm_workshop_registration_payment
   * (confirmed if seats remain, refund otherwise).
   */
  async releasePendingRegistration(id: string): Promise<boolean> {
    const { data, error } = await this.clientFactory()
      .from('workshop_registrations')
      .update({ status: 'expired', expires_at: new Date().toISOString() })
      .eq('id', id)
      .eq('status', 'pending_payment')
      .select('id')
    if (error) fail('Failed to release workshop registration', error)
    return (data ?? []).length > 0
  }

  /** Admin view: only registrations that were actually paid (or free and confirmed). */
  async listRegistrationsForWorkshop(workshopId: string): Promise<WorkshopRegistrationRecord[]> {
    const { data, error } = await this.clientFactory()
      .from('workshop_registrations')
      .select(REGISTRATION_COLUMNS)
      .eq('workshop_id', workshopId)
      .not('status', 'in', '(pending_payment,expired)')
      .order('registered_at', { ascending: false })
      .limit(2000)
    if (error) fail('Failed to load workshop registrations', error)
    return ((data ?? []) as unknown as Row[]).map(mapRegistration)
  }

  async listRegistrationsForUser(studentId: string, email: string | null): Promise<WorkshopRegistrationRecord[]> {
    const client = this.clientFactory()
    // Guest registrations made with the account's email also belong to the user.
    const safeEmail = email && !/[,()"\\]/.test(email) ? email.toLowerCase() : null
    const filter = safeEmail
      ? `student_id.eq.${studentId},email.eq."${safeEmail}"`
      : `student_id.eq.${studentId}`
    const { data, error } = await client
      .from('workshop_registrations')
      .select(REGISTRATION_COLUMNS)
      .or(filter)
      .neq('status', 'expired')
      .order('registered_at', { ascending: false })
      .limit(200)
    if (error) fail('Failed to load your workshop registrations', error)
    return ((data ?? []) as unknown as Row[]).map(mapRegistration)
  }

  async findWorkshopsByIds(ids: string[]): Promise<WorkshopRecord[]> {
    if (ids.length === 0) return []
    const { data, error } = await this.clientFactory()
      .from('workshops')
      .select(WORKSHOP_COLUMNS)
      .in('id', ids)
    if (error) fail('Failed to load workshops', error)
    return ((data ?? []) as unknown as Row[]).map(mapWorkshop)
  }

  async confirmPayment(
    registrationId: string,
    providerTransactionId: string,
    amount: number
  ): Promise<ConfirmWorkshopPaymentResult> {
    const { data, error } = await this.clientFactory().rpc('confirm_workshop_registration_payment', {
      p_registration_id: registrationId,
      p_provider_transaction_id: providerTransactionId,
      p_amount: amount,
    })
    if (error) fail('Failed to confirm workshop payment', error)
    const result = (data ?? {}) as Row
    return {
      outcome: str(result.outcome) as ConfirmWorkshopPaymentResult['outcome'],
      reason: optStr(result.reason) as WorkshopRefundReason | null,
      refundId: optStr(result.refundId),
      registration: mapRegistration(result.registration as Row),
    }
  }

  async findProfile(userId: string): Promise<{ fullName: string; email: string; phoneNumber: string | null } | null> {
    const { data, error } = await this.clientFactory()
      .from('profiles')
      .select('full_name,email,phone_number')
      .eq('id', userId)
      .maybeSingle()
    if (error) fail('Failed to load profile', error)
    if (!data) return null
    const row = data as Row
    return {
      fullName: str(row.full_name),
      email: str(row.email),
      phoneNumber: optStr(row.phone_number),
    }
  }

  /* ------------------------------- Refunds ------------------------------- */

  async listRefunds(status: WorkshopRefundStatus | 'open' | 'all'): Promise<WorkshopRefundRecord[]> {
    let query = this.clientFactory()
      .from('workshop_refunds')
      .select(REFUND_COLUMNS)
      .order('created_at', { ascending: false })
      .limit(500)
    if (status === 'open') query = query.in('status', ['awaiting_info', 'ready'])
    else if (status !== 'all') query = query.eq('status', status)
    const { data, error } = await query
    if (error) fail('Failed to load workshop refunds', error)
    return ((data ?? []) as unknown as Row[]).map(mapRefund)
  }

  async findRefundById(id: string): Promise<WorkshopRefundRecord | null> {
    const { data, error } = await this.clientFactory()
      .from('workshop_refunds')
      .select(REFUND_COLUMNS)
      .eq('id', id)
      .maybeSingle()
    if (error) fail('Failed to load workshop refund', error)
    return data ? mapRefund(data as unknown as Row) : null
  }

  async updateRefundBankInfo(
    id: string,
    info: { bankCode: string; bankName: string; accountNumber: string; accountName: string }
  ): Promise<WorkshopRefundRecord | null> {
    const { data, error } = await this.clientFactory()
      .from('workshop_refunds')
      .update({
        bank_code: info.bankCode,
        bank_name: info.bankName,
        account_number: info.accountNumber,
        account_name: info.accountName,
        info_submitted_at: new Date().toISOString(),
        status: 'ready',
      })
      .eq('id', id)
      .in('status', ['awaiting_info', 'ready'])
      .select(REFUND_COLUMNS)
      .maybeSingle()
    if (error) fail('Failed to save refund bank information', error)
    return data ? mapRefund(data as unknown as Row) : null
  }

  async completeRefund(input: {
    refundId: string
    adminId: string
    reference: string | null
    note: string | null
  }): Promise<void> {
    const { error } = await this.clientFactory().rpc('complete_workshop_refund', {
      p_refund_id: input.refundId,
      p_admin_id: input.adminId,
      p_reference: input.reference,
      p_note: input.note,
    })
    if (error) fail('Failed to complete workshop refund', error)
  }

  /* ------------------------------ Guest OTP ------------------------------ */

  async findGuestOtp(email: string): Promise<GuestOtpRecord | null> {
    const { data, error } = await this.clientFactory()
      .from('workshop_guest_otps')
      .select('email,otp_hash,expires_at,attempt_count,last_sent_at,consumed_at')
      .eq('email', email)
      .maybeSingle()
    if (error) fail('Failed to load guest OTP', error)
    if (!data) return null
    const row = data as Row
    return {
      email: str(row.email),
      otpHash: str(row.otp_hash),
      expiresAt: str(row.expires_at),
      attemptCount: num(row.attempt_count),
      lastSentAt: str(row.last_sent_at),
      consumedAt: optStr(row.consumed_at),
    }
  }

  async saveGuestOtp(email: string, otpHash: string, expiresAt: string): Promise<void> {
    const { error } = await this.clientFactory()
      .from('workshop_guest_otps')
      .upsert({
        email,
        otp_hash: otpHash,
        expires_at: expiresAt,
        attempt_count: 0,
        last_sent_at: new Date().toISOString(),
        consumed_at: null,
      }, { onConflict: 'email' })
    if (error) fail('Failed to save guest OTP', error)
  }

  async deleteGuestOtp(email: string): Promise<void> {
    const { error } = await this.clientFactory().from('workshop_guest_otps').delete().eq('email', email)
    if (error) fail('Failed to delete guest OTP', error)
  }

  /** Atomically bumps the attempt counter; returns false if another request won the race. */
  async incrementGuestOtpAttempt(email: string, currentAttempts: number): Promise<boolean> {
    const { data, error } = await this.clientFactory()
      .from('workshop_guest_otps')
      .update({ attempt_count: currentAttempts + 1 })
      .eq('email', email)
      .eq('attempt_count', currentAttempts)
      .is('consumed_at', null)
      .select('email')
      .maybeSingle()
    if (error) fail('Failed to record guest OTP attempt', error)
    return data !== null
  }

  async consumeGuestOtp(email: string): Promise<boolean> {
    const { data, error } = await this.clientFactory()
      .from('workshop_guest_otps')
      .update({ consumed_at: new Date().toISOString() })
      .eq('email', email)
      .is('consumed_at', null)
      .select('email')
      .maybeSingle()
    if (error) fail('Failed to consume guest OTP', error)
    return data !== null
  }

  /* --------------------------- Email (manual) ---------------------------- */

  async queueEmail(registrationId: string, kind: 'registration_confirmed' | 'refund_info_request', refundId: string | null = null): Promise<void> {
    const { error } = await this.clientFactory()
      .from('workshop_email_outbox')
      .insert({ registration_id: registrationId, refund_id: refundId, kind })
    if (error) fail('Failed to queue workshop email', error)
  }
}

export const workshopRepository = new WorkshopRepository()
