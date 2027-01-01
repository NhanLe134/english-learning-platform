import { useState, type FormEvent } from 'react'
import { authApi, getErrorMessage } from './auth-api'
import { useAuth } from './auth-context'
import { TeacherPasswordField } from './TeacherPasswordField'

export function TeacherAccountActionPage({ mode }: { mode: 'activate' | 'reset' }) {
  const { user, logout } = useAuth()
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [done, setDone] = useState(false)
  const token = new URLSearchParams(window.location.search).get('token') ?? ''

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setError('')
    const form = new FormData(event.currentTarget)
    const password = String(form.get('password') ?? '')
    const confirm = String(form.get('confirmPassword') ?? '')
    if (password !== confirm) { setError('Mật khẩu xác nhận không khớp.'); return }
    if (password.length < 8) { setError('Mật khẩu cần có ít nhất 8 ký tự.'); return }
    setBusy(true)
    try {
      if (mode === 'activate') {
        await authApi.activateTeacher(token, password)
        setDone(true)
      } else {
        await authApi.resetTeacherPassword(token, password)
        if (user?.role === 'TEACHER') await logout().catch(() => undefined)
        window.location.replace('/teacher/login?passwordReset=changed')
      }
    } catch (reason) { setError(getErrorMessage(reason)) }
    finally { setBusy(false) }
  }

  return <main className="mx-auto flex min-h-screen max-w-lg items-center px-5 py-12">
    <section className="w-full rounded-2xl border border-gray-200 bg-white p-8 shadow-sm">
      <p className="text-xs font-bold uppercase tracking-wide text-brand-600">Your English Voice · Giáo viên</p>
      <h1 className="mt-3 text-2xl font-extrabold text-ink-900">{mode === 'activate' ? 'Kích hoạt tài khoản' : 'Đặt lại mật khẩu'}</h1>
      {done ? <div className="mt-6 space-y-4">
        <p className="text-sm text-ink-700">Tài khoản đã được kích hoạt.</p>
        <a className="inline-flex rounded-xl bg-brand-600 px-5 py-2.5 text-sm font-bold text-white transition-colors hover:bg-brand-700" href="/teacher/login">Đến đăng nhập</a>
      </div> : !token ? <p className="mt-5 text-sm font-medium text-brand-700">Liên kết thiếu mã xác thực. Hãy yêu cầu quản trị viên gửi liên kết mới.</p> : <form className="mt-6 space-y-4" onSubmit={(event) => void submit(event)}>
        <TeacherPasswordField label="Mật khẩu mới" name="password" autoComplete="new-password" minLength={8} maxLength={72} disabled={busy} required />
        <TeacherPasswordField label="Nhập lại mật khẩu" name="confirmPassword" autoComplete="new-password" minLength={8} maxLength={72} disabled={busy} required />
        {error && <p className="text-sm font-medium text-brand-700" role="alert">{error}</p>}
        <button className="w-full rounded-xl bg-brand-600 px-6 py-3 text-sm font-bold text-white transition-colors hover:bg-brand-700 disabled:opacity-60" type="submit" disabled={busy}>{busy ? 'Đang xử lý…' : mode === 'activate' ? 'Kích hoạt tài khoản' : 'Cập nhật mật khẩu'}</button>
      </form>}
    </section>
  </main>
}
