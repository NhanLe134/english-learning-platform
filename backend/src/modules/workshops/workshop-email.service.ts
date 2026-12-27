import { env } from '../../config/env.js'
import { createResendClient, isResendConfigured } from '../../config/resend.js'
import { workshopEmailRepository, type WorkshopEmailRepository } from './workshop-email.repository.js'
import { renderWorkshopEmail } from './workshop-email.js'
import { signWorkshopToken } from './workshop.helpers.js'
import type { WorkshopEmailJob } from './workshop.types.js'

interface EmailSendResult {
  accepted: boolean
  failureMessage?: string
}

type WorkshopEmailSender = (job: WorkshopEmailJob, idempotencyKey: string) => Promise<EmailSendResult>

export function buildRefundFormUrl(refundId: string): string {
  const url = new URL('/workshops/refund', env.frontendUrl)
  url.searchParams.set('id', refundId)
  url.searchParams.set('token', signWorkshopToken('refund', refundId))
  return url.toString()
}

async function sendWithResend(job: WorkshopEmailJob, idempotencyKey: string): Promise<EmailSendResult> {
  if (!isResendConfigured(job.registration.email) || !env.emailFrom) {
    return { accepted: false, failureMessage: 'The recipient Resend API key or EMAIL_FROM is missing.' }
  }
  const email = renderWorkshopEmail(job, {
    refundFormUrl: job.refund ? buildRefundFormUrl(job.refund.id) : null,
  })
  const { error } = await createResendClient(job.registration.email).emails.send({
    from: env.emailFrom,
    to: job.registration.email,
    subject: email.subject,
    html: email.html,
  }, { idempotencyKey })
  return error
    ? { accepted: false, failureMessage: `Resend rejected the email (${error.name}, HTTP ${error.statusCode ?? 'unknown'}): ${error.message}` }
    : { accepted: true }
}

export class WorkshopEmailService {
  private processingDueJobs = false

  constructor(
    private readonly repository: WorkshopEmailRepository = workshopEmailRepository,
    private readonly sender: WorkshopEmailSender = sendWithResend,
  ) {}

  /** Sends right away; anything that fails stays in the outbox for the retry worker. */
  async sendPendingForRegistrations(registrationIds: string[]): Promise<void> {
    try {
      const ids = await this.repository.findPendingJobIdsForRegistrations(registrationIds)
      for (const id of ids) await this.sendOne(id)
    } catch (error) {
      console.error('[WorkshopEmail] Immediate send failed', {
        name: error instanceof Error ? error.name : 'UnknownError',
        message: error instanceof Error ? error.message : String(error),
      })
    }
  }

  async sendPendingForWorkshop(workshopId: string): Promise<void> {
    try {
      const ids = await this.repository.findPendingJobIdsForWorkshop(workshopId)
      for (const id of ids) await this.sendOne(id)
    } catch (error) {
      console.error('[WorkshopEmail] Immediate send failed', {
        name: error instanceof Error ? error.name : 'UnknownError',
        message: error instanceof Error ? error.message : String(error),
      })
    }
  }

  async processDueJobs(): Promise<void> {
    if (this.processingDueJobs) return
    this.processingDueJobs = true
    try {
      await this.repository.recoverStaleJobs()
      const ids = await this.repository.findDueJobIds()
      for (const id of ids) await this.sendOne(id)
    } catch (error) {
      console.error('[WorkshopEmail] Retry worker failed', {
        name: error instanceof Error ? error.name : 'UnknownError',
        message: error instanceof Error ? error.message : String(error),
      })
    } finally {
      this.processingDueJobs = false
    }
  }

  private async sendOne(jobId: string): Promise<void> {
    let job: WorkshopEmailJob | null
    try {
      job = await this.repository.claim(jobId)
    } catch (error) {
      console.error('[WorkshopEmail] Unable to claim email job', {
        jobId,
        name: error instanceof Error ? error.name : 'UnknownError',
      })
      return
    }
    if (!job) return

    let result: EmailSendResult
    try {
      result = await this.sender(job, `workshop-email/${job.id}`)
    } catch (error) {
      // The provider may have accepted the email: keep the lock so recovery
      // retries with the same idempotency key.
      try {
        await this.repository.recordUncertainFailure(job.id, job.attemptCount)
      } catch {
        // Recovery will still pick the job up after the lock goes stale.
      }
      console.warn('[WorkshopEmail] Delivery result is uncertain', {
        jobId: job.id,
        name: error instanceof Error ? error.name : 'UnknownError',
      })
      return
    }

    try {
      if (result.accepted) {
        await this.repository.markSent(job.id, job.attemptCount)
      } else {
        await this.repository.markFailed(job.id, job.attemptCount, result.failureMessage ?? 'Email was not accepted.')
        console.warn('[WorkshopEmail] Email was not accepted', { jobId: job.id, kind: job.kind, reason: result.failureMessage })
      }
    } catch (error) {
      console.error('[WorkshopEmail] Could not record delivery state', {
        jobId: job.id,
        name: error instanceof Error ? error.name : 'UnknownError',
      })
    }
  }
}

export const workshopEmailService = new WorkshopEmailService()
