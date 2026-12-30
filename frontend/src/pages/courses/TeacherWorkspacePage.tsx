import { useEffect, useState } from 'react'
import type { FormEvent } from 'react'
import { BookOpen, ClipboardCheck, FilePenLine, LibraryBig, Search } from 'lucide-react'
import { useAuth } from '../auth/auth-context'
import { courseApi } from './services/courseApi'
import type { Course } from './types'
import { gradingApi } from '../quan_ly_bai_tap/cham_bai/gradingApi'
import { TeacherSidebar } from './TeacherSidebar'
import { authApi } from '../auth/auth-api'
import { TeacherPasswordField } from '../auth/TeacherPasswordField'


export function TeacherWorkspacePage() {
  return <div className="user-management-page-container">
    <TeacherSidebar />
    <main className="min-w-0 flex-1 bg-slate-50 px-4 py-7 sm:p-8 lg:p-10">
      <div className="mx-auto max-w-6xl">
        {location.pathname === '/teacher/account' ? <Account /> : <TeachingCourses />}
      </div>
    </main>
  </div>
}

function TeachingCourses() {
  const { accessToken, refreshSession, user } = useAuth()
  const [courses, setCourses] = useState<Course[] | null>(null)
  const [pending, setPending] = useState<number | null>(null)
  const [error, setError] = useState('')
  const [search, setSearch] = useState('')
  const [retry, setRetry] = useState(0)
  const overview = location.pathname === '/teacher/dashboard'
  const lessons = location.pathname === '/teacher/lessons'
  useEffect(() => {
    if (!accessToken) return
    let active = true
    const refresh = async () => (await refreshSession()).accessToken
    courseApi.teaching(accessToken, refresh).then(({ courses }) => {
      if (active) setCourses(courses)
      if (active && overview) {
        gradingApi.getQueue(accessToken, refresh).then(queue => {
          if (active) setPending(queue.filter(row => row.status === 'pending_review').length)
        }).catch(() => { if (active) setPending(null) })
      }
    }).catch(err => { if (active) setError(err instanceof Error ? err.message : 'Không thể tải khóa học.') })
    return () => { active = false }
  }, [accessToken, refreshSession, overview, retry])

  const filtered = courses?.filter(course => course.title.toLowerCase().includes(search.trim().toLowerCase()))
  const metrics = [
    ['Khóa học', courses?.length, LibraryBig, '#1d4ed8', '#courses'],
    ['Bài giảng', courses?.reduce((sum, c) => sum + (c.lesson_count ?? 0), 0), BookOpen, '#047857', '/teacher/lessons'],
    ['Bài tập', courses?.reduce((sum, c) => sum + (c.exercise_count ?? 0), 0), FilePenLine, '#7c3aed', '/teacher/exercises'],
    ['Chờ chấm', pending, ClipboardCheck, '#be123c', '/teacher/grading'],
  ] as const
  return <>
    <h1 className="text-2xl font-bold tracking-tight text-slate-900 sm:text-3xl">
      {overview ? 'Xin chào, ' + (user?.fullName || 'Giáo viên') : lessons ? 'Quản lý bài giảng' : 'Quản lý bài tập'}
    </h1>
    <p className="mt-2 text-sm text-slate-600">{overview ? 'Tổng quan các khóa học bạn phụ trách.' : 'Chọn một khóa học để xem và cập nhật nội dung.'}</p>
    {overview && <div className="mt-7 grid grid-cols-2 gap-3 xl:grid-cols-4">
      {metrics.map(([label, count, Icon, color, href]) => <a href={href} key={label}
        className="rounded-2xl border border-slate-200 bg-white p-4 no-underline shadow-sm transition hover:border-rose-300 sm:p-5">
        <div className="flex items-center justify-between gap-1 text-sm font-medium text-slate-600">{label}<Icon size={20} color={color} /></div>
        <strong className="mt-3 block text-3xl text-slate-900">{count ?? '—'}</strong>
      </a>)}
    </div>}
    <div id="courses" className="mb-5 mt-10 flex flex-wrap items-center justify-between gap-4">
      <h2 className="text-xl font-bold text-slate-900">Khóa học của tôi</h2>
      <label className="flex w-full items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm text-slate-500 focus-within:border-rose-400 sm:w-72">
        <Search size={17} /><input type="search" aria-label="Tìm khóa học" placeholder="Tìm khóa học" value={search}
          onChange={event => setSearch(event.target.value)} className="min-w-0 flex-1 outline-none" />
      </label>
    </div>
    {error ? <p role="alert">{error} <button className="text-rose-700 underline" onClick={() => { setError(''); setRetry(retry + 1) }}>Thử lại</button></p>
      : !filtered ? <p role="status">Đang tải khóa học…</p>
      : !filtered.length ? <p>{courses?.length ? 'Không tìm thấy khóa học phù hợp.' : 'Bạn chưa được phân công khóa học nào.'}</p>
      : <div className="grid gap-5 lg:grid-cols-2">
        {filtered.map(course => <article key={course.id} className="flex flex-col gap-5 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="flex items-center gap-4">
            {course.thumbnail_url ? <img className="h-16 w-20 rounded-xl object-cover" src={course.thumbnail_url} alt="" /> :
              <span className="grid size-14 shrink-0 place-items-center rounded-xl bg-rose-50 text-rose-700"><BookOpen /></span>}
            <div className="min-w-0">
              <p className="text-xs font-medium text-slate-500">{course.category} · {{ published: 'Công khai', draft: 'Bản nháp', archived: 'Lưu trữ' }[course.status]}</p>
              <h3 className="mt-1 break-words text-lg font-bold text-slate-900">{course.title}</h3>
              <p className="mt-1 text-sm text-slate-500">{course.lesson_count} bài giảng · {course.exercise_count} bài tập</p>
            </div>
          </div>
          <div className="mt-auto flex flex-wrap gap-2 text-center text-sm font-semibold">
            {(overview || lessons) && <a className="flex-1 rounded-xl bg-rose-700 px-3 py-3 text-white no-underline hover:bg-rose-800" href={'/teacher/lessons?courseId=' + course.id}>Bài giảng</a>}
            {(overview || !lessons) && <a className="flex-1 rounded-xl bg-rose-50 px-3 py-3 text-rose-800 no-underline hover:bg-rose-100" href={'/teacher/exercises?courseId=' + course.id}>Bài tập</a>}
          </div>
        </article>)}
      </div>}
  </>
}

function Account() {
  const { user, logout, accessToken } = useAuth()
  const [currentPassword, setCurrentPassword] = useState('')
  const [newPassword, setNewPassword] = useState('')
  const [passwordMessage, setPasswordMessage] = useState('')
  const [passwordError, setPasswordError] = useState('')
  const [changingPassword, setChangingPassword] = useState(false)

  const handleChangePassword = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (changingPassword) return
    setPasswordMessage('')
    setPasswordError('')
    if (newPassword.length < 8 || new TextEncoder().encode(newPassword).length > 72) {
      setPasswordError('Mật khẩu mới cần từ 8 ký tự và tối đa 72 byte.')
      return
    }
    try {
      setChangingPassword(true)
      await authApi.changePassword(currentPassword, newPassword, accessToken ?? undefined)
      setCurrentPassword('')
      setNewPassword('')
      setPasswordMessage('Đổi mật khẩu thành công. Đang chuyển đến trang đăng nhập…')
      // The route guard redirects after logout clears the teacher session.
      window.history.replaceState({ ...window.history.state, teacherPasswordChanged: true }, '')
      await logout().catch(() => {
        // AuthContext clears the local session even if the logout request fails.
      })
    } catch (error) {
      setPasswordError(error instanceof Error ? error.message : 'Không đổi được mật khẩu.')
      setChangingPassword(false)
    }
  }

  return <>
      <h1 className="text-2xl font-bold">Tài khoản giáo viên</h1>
      <section className="mt-6 rounded-2xl border border-slate-200 bg-white p-6">
        <h2 className="text-lg font-semibold">{user?.fullName}</h2>
        <p className="mt-2 text-slate-500">{user?.email}</p>
      </section>
      <section className="mt-6 rounded-2xl border border-slate-200 bg-white p-6">
        <h2 className="text-lg font-semibold">Đổi mật khẩu</h2>
        <form className="mt-4 grid max-w-xl gap-4" onSubmit={handleChangePassword}>
          <TeacherPasswordField
            label="Mật khẩu hiện tại" name="currentPassword" autoComplete="current-password"
            value={currentPassword} onChange={event => setCurrentPassword(event.target.value)}
            disabled={changingPassword} required
          />
          <TeacherPasswordField
            label="Mật khẩu mới" name="newPassword" autoComplete="new-password"
            minLength={8} maxLength={72} value={newPassword} onChange={event => setNewPassword(event.target.value)}
            disabled={changingPassword} required
          />
          {passwordError && <p className="text-sm text-red-700" role="alert">{passwordError}</p>}
          {passwordMessage && <p className="text-sm text-green-700" role="status">{passwordMessage}</p>}
          <button className="w-fit rounded-lg bg-red-600 px-4 py-2 text-sm font-semibold text-white disabled:opacity-60" type="submit" disabled={changingPassword}>
            {changingPassword ? 'Đang đổi…' : 'Đổi mật khẩu'}
          </button>
        </form>
      </section>
  </>
}
