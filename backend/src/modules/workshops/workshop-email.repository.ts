import { createSupabaseClient } from '../../config/supabase.js'
import {
  REFUND_COLUMNS,
  REGISTRATION_COLUMNS,
  WORKSHOP_COLUMNS,
  mapRefund,
  mapRegistration,
  mapWorkshop,
} from './workshop.repository.js'
import type { WorkshopEmailJob, WorkshopEmailKind } from './workshop.types.js'

type Row = Record<string, unknown>

const MAX_ATTEMPTS = 8
const RETRY_DELAYS_MINUTES = [1, 5, 15, 60, 360, 720, 1440]

/** Durable outbox for workshop emails; same retry policy as payment confirmations. */
export class WorkshopEmailRepository {
  constructor(private readonly clientFactory = createSupabaseClient) {}

  async findDueJobIds(limit = 50): Promise<string[]> {
    const { data, error } = await this.clientFactory()
      .from('workshop_email_outbox')
      .select('id')
      .in('status', ['pending', 'failed'])
      .lte('next_attempt_at', new Date().toISOString())
      .order('next_attempt_at', { ascending: true })
      .limit(limit)
    if (error) throw new Error(`Unable to list workshop emails: ${error.message}`, { cause: error })
    return ((data ?? []) as Row[]).map((row) => String(row.id))
  }

  async findPendingJobIdsForRegistrations(registrationIds: string[]): Promise<string[]> {
    if (registrationIds.length === 0) return []
    const { data, error } = await this.clientFactory()
      .from('workshop_email_outbox')
      .select('id')
      .in('registration_id', registrationIds)
      .eq('status', 'pending')
      .limit(500)
    if (error) throw new Error(`Unable to list workshop emails: ${error.message}`, { cause: error })
    return ((data ?? []) as Row[]).map((row) => String(row.id))
  }

  async findPendingJobIdsForWorkshop(workshopId: string): Promise<string[]> {
    const { data, error } = await this.clientFactory()
      .from('workshop_email_outbox')
      .select('id,registration:workshop_registrations!workshop_email_outbox_registration_id_fkey!inner(workshop_id)')
      .eq('registration.workshop_id', workshopId)
      .eq('status', 'pending')
      .limit(2000)
    if (error) throw new Error(`Unable to list workshop emails: ${error.message}`, { cause: error })
    return ((data ?? []) as Row[]).map((row) => String(row.id))
  }

  async recoverStaleJobs(): Promise<void> {
    const now = Date.now()
    const staleCutoff = new Date(now - 10 * 60 * 1000).toISOString()
    const { data, error } = await this.clientFactory()
      .from('workshop_email_outbox')
      .select('id,first_attempt_at,attempt_count')
      .eq('status', 'sending')
      .lt('locked_at', staleCutoff)
      .limit(100)
    if (error) throw new Error(`Unable to recover workshop emails: ${error.message}`, { cause: error })

    for (const row of (data ?? []) as Row[]) {
      const firstAttemptAt = typeof row.first_attempt_at === 'string' ? row.first_attempt_at : ''
      // Resend idempotency keys are honoured for 24 hours.
      const outsideIdempotencyWindow = !firstAttemptAt || now - Date.parse(firstAttemptAt) >= 23 * 60 * 60 * 1000
      const outOfRetries = Number(row.attempt_count) >= MAX_ATTEMPTS
      const update = outsideIdempotencyWindow || outOfRetries
        ? { status: 'needs_review', locked_at: null, last_error: 'Delivery outcome is uncertain; verify before retrying.' }
        : { status: 'failed', locked_at: null, next_attempt_at: new Date(now).toISOString(), last_error: 'Interrupted attempt will be retried.' }
      const { error: updateError } = await this.clientFactory()
        .from('workshop_email_outbox')
        .update(update)
        .eq('id', row.id)
        .eq('status', 'sending')
        .eq('attempt_count', row.attempt_count)
      if (updateError) throw new Error(`Unable to recover workshop email: ${updateError.message}`, { cause: updateError })
    }
  }

  /** Locks the job for this worker and loads everything needed to render it. */
  async claim(jobId: string): Promise<WorkshopEmailJob | null> {
    const client = this.clientFactory()
    const { data: current, error: readError } = await client
      .from('workshop_email_outbox')
      .select('id,status,attempt_count,first_attempt_at,next_attempt_at')
      .eq('id', jobId)
      .maybeSingle()
    if (readError) throw new Error(`Unable to read workshop email: ${readError.message}`, { cause: readError })
    if (!current) return null
    const currentRow = current as Row
    if (!['pending', 'failed'].includes(String(currentRow.status))) return null

    const now = new Date()
    if (Date.parse(String(currentRow.next_attempt_at)) > now.getTime()) return null
    const attemptCount = Number(currentRow.attempt_count)
    const firstAttemptAt = typeof currentRow.first_attempt_at === 'string' ? currentRow.first_attempt_at : now.toISOString()

    const { data, error } = await client
      .from('workshop_email_outbox')
      .update({
        status: 'sending',
        attempt_count: attemptCount + 1,
        first_attempt_at: firstAttemptAt,
        locked_at: now.toISOString(),
        last_error: null,
      })
      .eq('id', jobId)
      .eq('status', String(currentRow.status))
      .eq('attempt_count', attemptCount)
      .select(
        `id,kind,attempt_count,registration:workshop_registrations!workshop_email_outbox_registration_id_fkey(${REGISTRATION_COLUMNS},` +
        `workshop:workshops!workshop_registrations_workshop_id_fkey(${WORKSHOP_COLUMNS})),` +
        `refund:workshop_refunds!workshop_email_outbox_refund_id_fkey(${REFUND_COLUMNS})`
      )
      .maybeSingle()
    if (error) throw new Error(`Unable to claim workshop email: ${error.message}`, { cause: error })
    if (!data) return null

    const row = data as unknown as Row
    const registrationRow = (Array.isArray(row.registration) ? row.registration[0] : row.registration) as Row | null
    const workshopRow = registrationRow
      ? (Array.isArray(registrationRow.workshop) ? registrationRow.workshop[0] : registrationRow.workshop) as Row | null
      : null
    const refundRow = (Array.isArray(row.refund) ? row.refund[0] : row.refund) as Row | null
    if (!registrationRow || !workshopRow) {
      await this.markFailed(jobId, attemptCount + 1, 'Registration or workshop no longer exists.')
      return null
    }

    return {
      id: String(row.id),
      kind: String(row.kind) as WorkshopEmailKind,
      attemptCount: Number(row.attempt_count),
      registration: mapRegistration(registrationRow),
      workshop: mapWorkshop(workshopRow),
      refund: refundRow ? mapRefund(refundRow) : null,
    }
  }

  async markSent(jobId: string, attemptCount: number): Promise<void> {
    const { data, error } = await this.clientFactory()
      .from('workshop_email_outbox')
      .update({ status: 'sent', sent_at: new Date().toISOString(), locked_at: null, last_error: null })
      .eq('id', jobId)
      .eq('status', 'sending')
      .eq('attempt_count', attemptCount)
      .select('id')
      .maybeSingle()
    if (error) throw new Error(`Unable to record workshop email delivery: ${error.message}`, { cause: error })
    if (!data) throw new Error('Workshop email job was no longer owned by this worker.')
  }

  async markFailed(jobId: string, attemptCount: number, message: string): Promise<void> {
    const delayMinutes = RETRY_DELAYS_MINUTES[Math.min(attemptCount - 1, RETRY_DELAYS_MINUTES.length - 1)] ?? 1440
    const { error } = await this.clientFactory()
      .from('workshop_email_outbox')
      .update({
        status: attemptCount >= MAX_ATTEMPTS ? 'needs_review' : 'failed',
        next_attempt_at: new Date(Date.now() + delayMinutes * 60 * 1000).toISOString(),
        locked_at: null,
        last_error: message.slice(0, 500),
      })
      .eq('id', jobId)
      .eq('status', 'sending')
      .eq('attempt_count', attemptCount)
    if (error) throw new Error(`Unable to record workshop email failure: ${error.message}`, { cause: error })
  }

  async recordUncertainFailure(jobId: string, attemptCount: number): Promise<void> {
    const { error } = await this.clientFactory()
      .from('workshop_email_outbox')
      .update({ last_error: 'Email provider outcome is uncertain; retry will reuse the idempotency key.' })
      .eq('id', jobId)
      .eq('status', 'sending')
      .eq('attempt_count', attemptCount)
    if (error) throw new Error(`Unable to record workshop email result: ${error.message}`, { cause: error })
  }
}

export const workshopEmailRepository = new WorkshopEmailRepository()
