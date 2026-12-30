import { createContext, useContext } from 'react'
import type { AuthSession, AuthUser } from './auth-api'

export function getRoleHomePath(role: AuthUser['role'] | null | undefined): string {
  switch (role) {
    case 'ADMIN':
      return '/admin/dashboard'
    case 'TEACHER':
      return '/teacher/courses'
    case 'STUDENT':
      return '/my-courses'
    default:
      return '/'
  }
}

/**
 * Trang đầu tiên của giảng viên sau khi đăng nhập:
 * - Tài khoản mới do admin tạo (status "pending") phải đổi mật khẩu trước → /teacher/dashboard
 * - Tài khoản đã kích hoạt → /teacher/courses
 */
export function getTeacherLandingPath(status: AuthUser['status'] | null | undefined): string {
  return status === 'pending' ? '/teacher/dashboard' : '/teacher/courses'
}

export interface AuthContextValue {
  accessToken: string | null
  user: AuthUser | null
  isInitializing: boolean
  initializationError: string | null
  setSession: (session: AuthSession) => void
  refreshSession: () => Promise<AuthSession>
  clearSession: () => void
  reportError: (message: string) => void
  logout: () => Promise<void>
}

export const AuthContext = createContext<AuthContextValue | null>(null)

export function useAuth(): AuthContextValue {
  const context = useContext(AuthContext)
  if (!context) throw new Error('useAuth must be used inside AuthProvider')
  return context
}
