import { useEffect, useState } from 'react'
import type { FormEvent } from 'react'
import { Eye, EyeOff, GraduationCap, LogOut, ShieldAlert } from 'lucide-react'
import { getTeacherLandingPath, useAuth } from '../auth/auth-context'
import { authApi } from '../auth/auth-api'

const AUTH_SESSION_STORAGE_KEY = 'your-voice-auth-session'

/** Ô nhập mật khẩu có nút con mắt để hiện/ẩn */
function PasswordField({
  label,
  value,
  onChange,
  autoComplete,
  minLength,
}: {
  label: string
  value: string
  onChange: (value: string) => void
  autoComplete: string
  minLength?: number
}) {
  const [visible, setVisible] = useState(false)
  return (
    <label className="grid gap-1 text-sm font-medium text-slate-700">
      {label}
      <span className="relative">
        <input
          className="w-full rounded-lg border border-slate-300 py-2 pl-3 pr-10"
          type={visible ? 'text' : 'password'}
          autoComplete={autoComplete}
          minLength={minLength}
          maxLength={72}
          value={value}
          onChange={(event) => onChange(event.target.value)}
          required
        />
        <button
          type="button"
          onClick={() => setVisible((current) => !current)}
          className="absolute inset-y-0 right-0 flex w-10 items-center justify-center text-slate-500 hover:text-slate-800"
          aria-label={visible ? 'Ẩn mật khẩu' : 'Hiện mật khẩu'}
          title={visible ? 'Ẩn mật khẩu' : 'Hiện mật khẩu'}
        >
          {visible ? <EyeOff size={17} aria-hidden="true" /> : <Eye size={17} aria-hidden="true" />}
        </button>
      </span>
    </label>
  )
}

export function TeacherDashboardPage() {
  const { user, logout, accessToken } = useAuth()
  // Lần đăng nhập đầu tiên (tài khoản do admin tạo, status "pending"): bắt buộc đổi mật khẩu
  const isFirstLogin = user?.status === 'pending'
  const homeHref = getTeacherLandingPath(user?.status)
  const [message, setMessage] = useState('Đang tải tài khoản…')

  const [currentPassword, setCurrentPassword] = useState('')
  const [newPassword, setNewPassword] = useState('')
  const [passwordMessage, setPasswordMessage] = useState('')
  const [passwordError, setPasswordError] = useState('')
  const [changingPassword, setChangingPassword] = useState(false)

  const handleChangePassword = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    setPasswordMessage('')
    setPasswordError('')
    if (newPassword.length < 8 || new TextEncoder().encode(newPassword).length > 72) {
      setPasswordError('Mật khẩu mới cần từ 8 ký tự và tối đa 72 byte.')
      return
    }
    if (newPassword === currentPassword) {
      setPasswordError('Mật khẩu mới phải khác mật khẩu hiện tại.')
      return
    }
    try {
      setChangingPassword(true)
      await authApi.changePassword(currentPassword, newPassword, accessToken ?? undefined)
      setCurrentPassword('')
      setNewPassword('')
      setPasswordMessage('Đổi mật khẩu thành công. Đang chuyển về trang đăng nhập…')
      // Đăng xuất rồi về trang đăng nhập để giảng viên đăng nhập lại bằng mật khẩu mới.
      // Xóa phiên trực tiếp (không qua state) để App không tự chuyển sang trang /login chung.
      try {
        await authApi.logout(accessToken ?? undefined)
      } catch {
        // Phiên trên máy vẫn bị xóa bên dưới dù máy chủ báo lỗi
      }
      try {
        localStorage.removeItem(AUTH_SESSION_STORAGE_KEY)
      } catch {
        // Bỏ qua nếu trình duyệt chặn localStorage
      }
      window.setTimeout(() => window.location.replace('/teacher/login?passwordChanged=1'), 1200)
    } catch (error) {
      setPasswordError(error instanceof Error ? error.message : 'Không đổi được mật khẩu.')
      setChangingPassword(false)
    }
  }

  useEffect(() => {
    const session = (() => {
      try { return JSON.parse(localStorage.getItem(AUTH_SESSION_STORAGE_KEY) ?? 'null') as { accessToken?: string } | null }
      catch { return null }
    })()
    const apiBase = import.meta.env.VITE_API_URL || import.meta.env.VITE_API_BASE_URL || 'http://localhost:5000/api'
    fetch(`${apiBase}/teachers/me`, { headers: { Authorization: `Bearer ${session?.accessToken ?? ''}` } })
      .then(async (response) => {
        if (!response.ok) throw new Error('Phiên đăng nhập không còn quyền giáo viên.')
        setMessage('Tài khoản giáo viên đã sẵn sàng.')
      })
      .catch((reason: unknown) => setMessage(reason instanceof Error ? reason.message : 'Không tải được tài khoản.'))
  }, [])

  return <main className="min-h-screen bg-slate-50">
    <header className="sticky top-0 z-20 border-b border-slate-200 bg-white/95 shadow-sm backdrop-blur">
      <div className="mx-auto flex min-h-16 max-w-7xl items-center justify-between gap-4 px-5 sm:px-8">
        <a href={homeHref} className="flex min-w-0 items-center gap-3 text-slate-900 no-underline">
          <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-red-600 text-white">
            <GraduationCap size={22} aria-hidden="true" />
          </span>
          <span className="min-w-0">
            <span className="block truncate text-sm font-extrabold tracking-tight sm:text-base">Your English Voice</span>
            <span className="block text-xs font-medium text-slate-500">Khu vực giáo viên</span>
          </span>
        </a>
        <div className="flex shrink-0 items-center gap-3 sm:gap-5">
          <div className="hidden text-right sm:block">
            <p className="max-w-56 truncate text-sm font-semibold text-slate-800">{user?.fullName || 'Giáo viên'}</p>
            <p className="max-w-56 truncate text-xs text-slate-500">{user?.email}</p>
          </div>
          <button type="button" className="inline-flex items-center gap-2 rounded-lg border border-slate-300 px-3 py-2 text-sm font-semibold text-slate-700 transition hover:border-red-300 hover:bg-red-50 hover:text-red-700" onClick={async () => {
            try {
              await logout()
            } catch {
              // The local session is cleared even when the logout request fails.
            }
          }}>
            <LogOut size={16} aria-hidden="true" />
            <span>Đăng xuất</span>
          </button>
        </div>
      </div>
    </header>
    <div className="mx-auto max-w-5xl px-5 py-8 sm:px-8 sm:py-10">
      <div className="mb-6">
        <p className="text-sm font-semibold uppercase tracking-wide text-red-600">Tài khoản giảng viên</p>
        <h1 className="mt-1 text-2xl font-bold text-slate-900">Xin chào, {user?.fullName || 'Giáo viên'}</h1>
      </div>
      {isFirstLogin && (
        <div className="flex items-start gap-3 rounded-2xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900" role="status">
          <ShieldAlert size={20} className="mt-0.5 shrink-0 text-amber-600" aria-hidden="true" />
          <p>
            Đây là lần đăng nhập đầu tiên của bạn. Vui lòng <strong>đổi mật khẩu</strong> do quản trị viên cấp
            để tiếp tục. Sau khi đổi, bạn sẽ được chuyển về trang đăng nhập để đăng nhập lại bằng mật khẩu mới.
          </p>
        </div>
      )}
      <section className="mt-6 rounded-2xl border border-slate-200 bg-white p-6">
        <h2 className="text-lg font-semibold">Tài khoản của bạn</h2>
        <p className="mt-2 text-slate-600">{message}</p>
        <p className="mt-4 text-sm text-slate-500">{user?.email}</p>
      </section>
      <section className="mt-6 rounded-2xl border border-slate-200 bg-white p-6">
        <h2 className="text-lg font-semibold">Đổi mật khẩu</h2>
        <form className="mt-4 grid max-w-xl gap-4" onSubmit={handleChangePassword}>
          <PasswordField
            label={isFirstLogin ? 'Mật khẩu được cấp' : 'Mật khẩu hiện tại'}
            value={currentPassword}
            onChange={setCurrentPassword}
            autoComplete="current-password"
          />
          <PasswordField
            label="Mật khẩu mới"
            value={newPassword}
            onChange={setNewPassword}
            autoComplete="new-password"
            minLength={8}
          />
          {passwordError && <p className="text-sm text-red-700" role="alert">{passwordError}</p>}
          {passwordMessage && <p className="text-sm text-green-700" role="status">{passwordMessage}</p>}
          <button className="w-fit rounded-lg bg-red-600 px-4 py-2 text-sm font-semibold text-white disabled:opacity-60" type="submit" disabled={changingPassword}>
            {changingPassword ? 'Đang đổi…' : 'Đổi mật khẩu'}
          </button>
        </form>
      </section>
    </div>
  </main>
}
