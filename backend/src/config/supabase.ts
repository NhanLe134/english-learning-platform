import { createClient } from '@supabase/supabase-js'
import { env } from './env.js'

const MAX_RETRIES = 2
const BASE_RETRY_DELAY_MS = 250
const REQUEST_TIMEOUT_MS = 15_000

const RETRYABLE_ERROR_CODES = new Set([
  'ECONNRESET',
  'ECONNREFUSED',
  'ETIMEDOUT',
  'EAI_AGAIN',
  'ENOTFOUND',
  'EPIPE',
  'UND_ERR_CONNECT_TIMEOUT',
  'UND_ERR_SOCKET',
  'UND_ERR_HEADERS_TIMEOUT',
])

function getNetworkErrorCode(error: unknown): string | undefined {
  if (!error || typeof error !== 'object') return undefined
  const err = error as { code?: unknown; cause?: unknown }
  if (typeof err.code === 'string') return err.code
  if (err.cause && typeof err.cause === 'object') {
    const cause = err.cause as { code?: unknown }
    if (typeof cause.code === 'string') return cause.code
  }
  return undefined
}

function isRetryableNetworkError(error: unknown): boolean {
  if (error instanceof TypeError && error.message.toLowerCase().includes('fetch failed')) {
    return true
  }
  const code = getNetworkErrorCode(error)
  return Boolean(code && RETRYABLE_ERROR_CODES.has(code))
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

export async function resilientSupabaseFetch(
  input: Parameters<typeof fetch>[0],
  init?: Parameters<typeof fetch>[1]
): Promise<Response> {
  let lastError: unknown
  for (let attempt = 0; attempt <= MAX_RETRIES; attempt += 1) {
    try {
      const hasCallerSignal = Boolean(init?.signal)
      const signal = hasCallerSignal ? init?.signal : AbortSignal.timeout(REQUEST_TIMEOUT_MS)
      return await fetch(input, { ...init, signal })
    } catch (error) {
      lastError = error
      const canRetry = attempt < MAX_RETRIES && isRetryableNetworkError(error)
      if (!canRetry) {
        const code = getNetworkErrorCode(error)
        console.error('[SupabaseFetch] Request failed', {
          attempt: attempt + 1,
          code: code ?? 'UNKNOWN',
          message: error instanceof Error ? error.message : String(error),
        })
        throw error
      }
      await sleep(BASE_RETRY_DELAY_MS * Math.pow(3, attempt))
    }
  }
  throw lastError
}

export function createSupabaseClient() {
  if (!env.supabaseUrl || !env.supabaseServiceRoleKey) {
    throw new Error('SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are required')
  }

  return createClient(env.supabaseUrl, env.supabaseServiceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { fetch: resilientSupabaseFetch },
  })
}

export function createSupabasePublicClient() {
  if (!env.supabaseUrl || !env.supabasePublicKey) {
    throw new Error(
      'SUPABASE_URL and SUPABASE_PUBLISHABLE_KEY (or SUPABASE_ANON_KEY) are required'
    )
  }

  return createClient(env.supabaseUrl, env.supabasePublicKey, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { fetch: resilientSupabaseFetch },
  })
}
