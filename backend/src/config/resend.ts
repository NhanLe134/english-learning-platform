import { Resend } from 'resend'
import { env } from './env.js'

const RESEND_ACCOUNT_A_EMAIL = 'truongthihonghoa.qnm22@gmail.com'
const RESEND_ACCOUNT_B_EMAIL = 'truongthihonghoa2@gmail.com'

function getResendApiKey(recipient: string): string {
  const normalizedRecipient = recipient.trim().toLowerCase()
  if (normalizedRecipient === RESEND_ACCOUNT_A_EMAIL) return env.resendApiKeyA
  if (normalizedRecipient === RESEND_ACCOUNT_B_EMAIL) return env.resendApiKeyB

  // Preserve existing delivery for every other recipient through account A.
  return env.resendApiKeyA
}

export function isResendConfigured(recipient: string): boolean {
  return Boolean(getResendApiKey(recipient))
}

export function hasResendConfiguration(): boolean {
  return Boolean(env.resendApiKeyA || env.resendApiKeyB)
}

export function createResendClient(recipient: string): Resend {
  const apiKey = getResendApiKey(recipient)
  if (!apiKey) {
    throw new Error('The Resend API key for this recipient is not configured')
  }

  return new Resend(apiKey)
}
