import { useEffect, useState } from 'react'
import { createClient } from '@supabase/supabase-js'
import { authApi, getErrorMessage } from './auth-api'
import { getTeacherLandingPath, useAuth } from './auth-context'
import { sepayApi } from '../checkout/sepayApi'
import { translateErrorMessageToVietnamese } from './vietnamese-messages'

const SUPABASE_URL = import.meta.env.VITE_SUPABASE_URL || ''
const SUPABASE_ANON_KEY = import.meta.env.VITE_SUPABASE_ANON_KEY || ''

let googleSessionExchangeInFlight: Promise<import('./auth-api').AuthSession> | undefined

function completeGoogleLoginOnce(token?: string): Promise<import('./auth-api').AuthSession> {
  if (!googleSessionExchangeInFlight) {
    googleSessionExchangeInFlight = authApi.completeGoogleLogin(token).catch((error) => {
      googleSessionExchangeInFlight = undefined
      throw error
    })
  }
  return googleSessionExchangeInFlight
}

export function OAuthCallbackPage() {
  const { setSession } = useAuth()
  const [error, setError] = useState<string | null>(null)
  const isRegistration = new URLSearchParams(window.location.search).get('flow') === 'register'

  useEffect(() => {
    let active = true

    async function handleCallback() {
      try {
        const provider = new URLSearchParams(window.location.search).get('provider')
        if (provider === 'google') {
          const urlToken = new URLSearchParams(window.location.search).get('token')
          const appSession = await completeGoogleLoginOnce(urlToken ?? undefined)
          if (!active) return
          setSession(appSession)
          let paymentOrderId = new URLSearchParams(window.location.search).get('paymentOrderId')
          if (!paymentOrderId) {
            try { paymentOrderId = sessionStorage.getItem('your-voice-pending-payment-order-id') } catch { /* Optional redirect context. */ }
          }
          try { sessionStorage.removeItem('your-voice-pending-payment-order-id') } catch { /* Optional redirect context. */ }
          if (paymentOrderId && appSession.user.role === 'STUDENT') {
            const order = await sepayApi.getOrderStatus(paymentOrderId, appSession.accessToken)
            if (order.status !== 'paid' || !order.courseDetails?.slug) {
              throw new Error('Không tìm thấy giao dịch thanh toán thành công cho tài khoản này.')
            }
            if (order.enrollmentExists !== true) {
              window.location.replace(`/checkout/success?orderId=${encodeURIComponent(paymentOrderId)}`)
              return
            }
            window.location.replace(`/student/courses/${encodeURIComponent(order.courseDetails.slug)}`)
            return
          }
          window.location.replace(
            appSession.user.role === 'ADMIN'
              ? '/admin/dashboard'
              : appSession.user.role === 'TEACHER'
                ? getTeacherLandingPath(appSession.user.status)
                : '/my-courses'
          )
          return
        }

        if (!SUPABASE_URL || !SUPABASE_ANON_KEY) {
          throw new Error('Hệ thống đăng nhập Google hiện chưa được cấu hình.')
        }

        const supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY)
        const { data, error: sessionError } = await supabase.auth.getSession()

        if (sessionError || !data.session?.access_token) {
          throw new Error(
            translateErrorMessageToVietnamese(
              sessionError?.message,
              'Không tìm thấy phiên xác thực Google.'
            )
          )
        }

        if (isRegistration) {
          await authApi.googleIdentity({
            supabaseToken: data.session.access_token,
          })
          if (!active) return
          const requestedReturnTo = new URLSearchParams(window.location.search).get('returnTo')
          const returnUrl = requestedReturnTo?.startsWith('/register')
            ? new URL(requestedReturnTo, window.location.origin)
            : new URL('/register', window.location.origin)
          window.location.replace(`${returnUrl.pathname}${returnUrl.search}${returnUrl.hash}`)
          return
        }

        const appSession = await authApi.loginWithGoogle({
          supabaseToken: data.session.access_token,
        })

        if (!active) return
        setSession(appSession)

        if (appSession.user.role === 'ADMIN') {
          window.location.replace('/admin/dashboard')
        } else if (appSession.user.role === 'TEACHER') {
          window.location.replace(getTeacherLandingPath(appSession.user.status))
        } else {
          window.location.replace('/my-courses')
        }
      } catch (err) {
        if (!active) return
        setError(getErrorMessage(err))
      }
    }

    void handleCallback()
    return () => {
      active = false
    }
  }, [isRegistration, setSession])

  if (error) {
    return (
      <main className="auth-route-status" role="alert" style={{ textAlign: 'center', padding: '48px 16px' }}>
        <p style={{ color: 'var(--color-brand-700)', marginBottom: '16px', fontWeight: 600 }}>{error}</p>
        <a href={isRegistration ? '/register' : '/login'} style={{ color: 'var(--color-brand-600)', textDecoration: 'underline', fontWeight: 700 }}>
          {isRegistration ? 'Quay lại trang Đăng ký' : 'Quay lại trang Đăng nhập'}
        </a>
      </main>
    )
  }

  return (
    <main className="auth-route-status" role="status" style={{ textAlign: 'center', padding: '48px 16px' }}>
      {isRegistration ? 'Đang lấy thông tin từ Google…' : 'Đang hoàn tất đăng nhập bằng Google…'}
    </main>
  )
}
