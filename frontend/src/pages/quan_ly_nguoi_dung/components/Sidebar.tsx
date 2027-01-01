import { TeacherSidebar } from '../../courses/TeacherSidebar'
import React, { useContext } from 'react'
import { Users, BookOpen, BarChart3, Layers, CreditCard, CalendarDays, Presentation } from 'lucide-react'
import { AuthContext, getRoleHomePath } from '../../auth/auth-context'
import { isTeacherManagementArea } from '../managementArea'

interface SidebarProps {
  activeTab?: string
  onTabChange?: (tab: string) => void
}

export const Sidebar: React.FC<SidebarProps> = ({
  activeTab = 'quan_ly_nguoi_dung',
  onTabChange,
}) => {
  const auth = useContext(AuthContext)
  if (auth?.user?.role === 'TEACHER') return <TeacherSidebar />
  const homeHref = getRoleHomePath(auth?.user?.role)
  const isTeacher = isTeacherManagementArea()
  type MenuItem = {
    id: string
    label: string
    icon: typeof Users
    href?: string
  }
  // Giảng viên chỉ có 2 chức năng, giới hạn trong các khóa được phân công
  const teacherMenuItems: MenuItem[] = [
    {
      id: 'khoa_hoc_bai_tap',
      label: 'Quản lý khoá học',
      icon: BookOpen,
      href: '/teacher/courses',
    },
    {
      id: 'bao_cao_thong_ke',
      label: 'Chấm bài & Thống kê',
      icon: BarChart3,
      href: '/teacher/grading',
    },
  ]
  const adminMenuItems: MenuItem[] = [
    {
      id: 'quan_ly_nguoi_dung',
      label: 'Quản lý người dùng',
      icon: Users,
      href: '/admin/users',
    },
    {
      id: 'khoa_hoc_bai_tap',
      label: 'Khoá học & Bài tập',
      icon: BookOpen,
      href: '/admin/courses',
    },
    {
      id: 'daily_word',
      label: 'Daily Word & Lịch',
      icon: CalendarDays,
      href: '/admin/daily-word',
    },
    {
      id: 'bao_cao_thong_ke',
      label: 'Chấm bài & Thống kê',
      icon: BarChart3,
      href: '/admin/grading',
    },
    {
      id: 'workshop',
      label: 'Quản lý workshop',
      icon: Presentation,
      href: '/admin/workshops',
    },
    {
      id: 'quan_ly_ebook',
      label: 'Quản lý Ebook',
      icon: BookOpen,
      href: '/admin/ebooks',
    },
    {
      id: 'thanh_toan',
      label: 'Quản lý thanh toán',
      icon: CreditCard,
      href: '/admin/payments',
    },
  ]
  const menuItems = isTeacher ? teacherMenuItems : adminMenuItems

  return (
    <aside className="engmaster-sidebar">
      {/* Brand Logo */}
      <a href={homeHref} className="sidebar-brand" style={{ textDecoration: 'none' }}>
        <div className="brand-logo-icon">
          <Layers size={22} className="logo-svg-icon" />
        </div>
        <span className="brand-title">Your English Voice</span>
      </a>

      {/* Navigation section */}
      <div className="sidebar-nav-section">
        <div className="nav-section-title">{isTeacher ? 'KHU VỰC GIẢNG VIÊN' : 'HỆ THỐNG QUẢN TRỊ'}</div>
        <nav className="nav-items-list">
          {menuItems.map((item) => {
            const Icon = item.icon
            const isActive = activeTab === item.id

            return (
              <button
                key={item.id}
                type="button"
                className={`sidebar-nav-item ${isActive ? 'active' : ''}`}
                aria-current={isActive ? 'page' : undefined}
                onClick={() => {
                  // Mục có đường dẫn riêng: chỉ điều hướng theo đường dẫn đó (không để trang
                  // tự chuyển thêm sang /admin/..., vốn sai với khu vực giảng viên)
                  if (item.href) {
                    window.location.assign(item.href)
                    return
                  }
                  onTabChange?.(item.id)
                }}
              >
                <div className="nav-item-left">
                  <Icon size={18} className="nav-item-icon" />
                  <span className="nav-item-label">{item.label}</span>
                </div>
              </button>
            )
          })}
        </nav>
      </div>
    </aside>
  )
}
