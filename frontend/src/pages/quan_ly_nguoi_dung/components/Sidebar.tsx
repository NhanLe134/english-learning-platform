import React, { useContext } from 'react'
import { Users, BookOpen, GraduationCap, BarChart3, Layers, CreditCard, CalendarDays, Presentation } from 'lucide-react'
import { AuthContext, getRoleHomePath } from '../../auth/auth-context'

interface SidebarProps {
  activeTab?: string
  onTabChange?: (tab: string) => void
}

export const Sidebar: React.FC<SidebarProps> = ({
  activeTab = 'quan_ly_nguoi_dung',
  onTabChange,
}) => {
  const auth = useContext(AuthContext)
  const homeHref = getRoleHomePath(auth?.user?.role)
  const menuItems: {
    id: string
    label: string
    icon: typeof Users
    badgeDot: boolean
    href?: string
  }[] = [
    {
      id: 'quan_ly_nguoi_dung',
      label: 'Quản lý người dùng',
      icon: Users,
      badgeDot: true,
      href: '/admin/users',
    },
    {
      id: 'khoa_hoc_bai_tap',
      label: 'Khoá học & Bài tập',
      icon: BookOpen,
      badgeDot: false,
      href: '/admin/courses',
    },
    {
      id: 'daily_word',
      label: 'Daily Word & Lịch',
      icon: CalendarDays,
      badgeDot: false,
      href: '/admin/daily-word',
    },
    {
      id: 'lop_hoc_giang_day',
      label: 'Lớp học & Giảng dạy',
      icon: GraduationCap,
      badgeDot: false,
      // Chưa có trang — chưa gắn href
    },
    {
      id: 'bao_cao_thong_ke',
      label: 'Chấm bài & Thống kê',
      icon: BarChart3,
      badgeDot: false,
      href: '/admin/grading',
    },
    {
      id: 'workshop',
      label: 'Quản lý workshop',
      icon: Presentation,
      badgeDot: false,
      href: '/admin/workshops',
    },
    {
      id: 'quan_ly_ebook',
      label: 'Quản lý Ebook',
      icon: BookOpen,
      badgeDot: false,
      href: '/admin/ebooks',
    },
    {
      id: 'thanh_toan',
      label: 'Quản lý thanh toán',
      icon: CreditCard,
      badgeDot: false,
      href: '/admin/payments',
    },
  ]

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
        <div className="nav-section-title">HỆ THỐNG QUẢN TRỊ</div>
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
                  if (item.href) window.location.assign(item.href)
                  onTabChange?.(item.id)
                }}
              >
                <div className="nav-item-left">
                  <Icon size={18} className="nav-item-icon" />
                  <span className="nav-item-label">{item.label}</span>
                </div>
                {item.badgeDot && <span className="nav-item-red-dot" />}
              </button>
            )
          })}
        </nav>
      </div>
    </aside>
  )
}
