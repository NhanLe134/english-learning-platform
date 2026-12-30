import { BookOpen, ClipboardCheck, FilePenLine, GraduationCap, LayoutDashboard, LogOut, UserRound } from 'lucide-react'
import { useAuth } from '../auth/auth-context'
import './teacher.css'

const links = [
  ['dashboard', 'Tổng quan', LayoutDashboard],
  ['lessons', 'Quản lý bài giảng', BookOpen],
  ['exercises', 'Quản lý bài tập', FilePenLine],
  ['grading', 'Chấm bài', ClipboardCheck],
  ['account', 'Tài khoản', UserRound],
] as const

export function TeacherSidebar() {
  const { logout, user } = useAuth()
  return <aside className="teacher-nav">
    <a className="teacher-logo" href="/teacher/dashboard">
      <GraduationCap size={34} color="#c8102e" />
      <span>Your English Voice<small>Khu vực giáo viên</small></span>
    </a>
    <nav aria-label="Giáo viên">
      {links.map(([path, label, Icon]) => <a key={path} href={'/teacher/' + path}
        aria-current={location.pathname.split('/')[2] === path ? 'page' : undefined}>
        <Icon size={19} />{label}
      </a>)}
    </nav>
    <div className="teacher-signout">
      <span className="truncate text-sm font-semibold">{user?.fullName}</span>
      <button type="button" onClick={() => void logout().catch(() => {})}><LogOut size={17} />Đăng xuất</button>
    </div>
  </aside>
}
