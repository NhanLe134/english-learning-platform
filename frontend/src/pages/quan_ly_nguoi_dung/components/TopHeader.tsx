import React, { Fragment, useEffect, useRef, useState } from 'react'
import { ChevronDown, KeyRound, ChevronRight, LogOut } from 'lucide-react'
import { useAuth } from '../../auth/auth-context'

export interface BreadcrumbItem {
  label: string
  href?: string
}

interface TopHeaderProps {
  currentPage?: string
  /**
   * Breadcrumb tùy chỉnh. Khi bỏ trống, hiển thị mặc định "Hệ thống › {currentPage}".
   * Các phần tử có `href` (trừ phần tử cuối) hiển thị như liên kết.
   */
  breadcrumb?: BreadcrumbItem[]
}

export const TopHeader: React.FC<TopHeaderProps> = ({
  currentPage = 'Quản lý người dùng',
  breadcrumb,
}) => {
  const { user, logout, reportError } = useAuth()
  const [loggingOut, setLoggingOut] = useState(false)
  const [profileMenuOpen, setProfileMenuOpen] = useState(false)
  const [failedAvatarUrl, setFailedAvatarUrl] = useState<string | null>(null)
  const profileRef = useRef<HTMLDivElement>(null)
  const email = user?.email ?? ''
  const displayName =
    user?.fullName?.trim() ||
    (email
      ? (email.split('@')[0] ?? '').replace(/[._-]+/g, ' ').replace(/^./, (letter) => letter.toUpperCase())
      : 'Quản trị viên')
  const avatarUrl = user?.avatarUrl?.trim() || null
  const showAvatarImage = Boolean(avatarUrl && failedAvatarUrl !== avatarUrl)

  useEffect(() => {
    if (!profileMenuOpen) return

    const closeOnOutsideClick = (event: PointerEvent) => {
      if (event.target instanceof Node && !profileRef.current?.contains(event.target)) {
        setProfileMenuOpen(false)
      }
    }
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setProfileMenuOpen(false)
    }

    document.addEventListener('pointerdown', closeOnOutsideClick)
    document.addEventListener('keydown', closeOnEscape)
    return () => {
      document.removeEventListener('pointerdown', closeOnOutsideClick)
      document.removeEventListener('keydown', closeOnEscape)
    }
  }, [profileMenuOpen])

  const handleLogout = async () => {
    setLoggingOut(true)
    try {
      await logout()
      window.location.replace('/login')
    } catch (error) {
      reportError(error instanceof Error ? error.message : 'Đăng xuất không thành công.')
    } finally {
      setLoggingOut(false)
    }
  }

  return (
    <header className="engmaster-top-header">
      {/* Breadcrumb navigation */}
      <div className="header-breadcrumb">
        {breadcrumb && breadcrumb.length > 0 ? (
          breadcrumb.map((item, index) => {
            const isLast = index === breadcrumb.length - 1
            return (
              <Fragment key={`${item.label}-${index}`}>
                {index > 0 && <ChevronRight size={14} className="breadcrumb-arrow" />}
                {isLast || !item.href ? (
                  <span className={isLast ? 'breadcrumb-current' : 'breadcrumb-parent'}>
                    {item.label}
                  </span>
                ) : (
                  <a href={item.href} className="breadcrumb-parent">
                    {item.label}
                  </a>
                )}
              </Fragment>
            )
          })
        ) : (
          <>
            <span className="breadcrumb-parent">Hệ thống</span>
            <ChevronRight size={14} className="breadcrumb-arrow" />
            <span className="breadcrumb-current">{currentPage}</span>
          </>
        )}
      </div>

      {/* Header right: Admin Profile */}
      <div className="header-actions">
        <div className="header-profile-menu" ref={profileRef}>
          <button
            type="button"
            className="admin-profile-trigger"
            aria-expanded={profileMenuOpen}
            aria-haspopup="menu"
            aria-label="Mở menu tài khoản"
            onClick={() => setProfileMenuOpen((open) => !open)}
          >
            {showAvatarImage && avatarUrl ? (
              <img
                src={avatarUrl}
                alt={displayName}
                className="admin-avatar"
                referrerPolicy="no-referrer"
                onError={() => setFailedAvatarUrl(avatarUrl)}
              />
            ) : (
              <span className="admin-avatar admin-avatar-initial" aria-hidden="true">
                {displayName.charAt(0).toUpperCase()}
              </span>
            )}
            <span className="admin-info">
              <span className="admin-name">{displayName}</span>
              <span className="admin-role">{user?.role ?? 'ADMIN'}</span>
            </span>
            <ChevronDown size={15} className="profile-menu-chevron" aria-hidden="true" />
          </button>

          {profileMenuOpen && (
            <div className="profile-menu" role="menu" aria-label="Tài khoản">
              <div className="profile-menu-details">
                <span className="profile-menu-name">{displayName}</span>
                <span className="profile-menu-email">{email || 'Chưa có email'}</span>
                <span className="profile-menu-role">{user?.role ?? 'ADMIN'}</span>
              </div>
              {user?.role === 'TEACHER' && (
                <a
                  href="/teacher/dashboard"
                  className="profile-menu-logout"
                  role="menuitem"
                  style={{ color: 'inherit', textDecoration: 'none' }}
                >
                  <KeyRound size={16} />
                  <span>Tài khoản & mật khẩu</span>
                </a>
              )}
              <button
                type="button"
                className="profile-menu-logout"
                role="menuitem"
                onClick={() => void handleLogout()}
                disabled={loggingOut}
              >
                <LogOut size={16} />
                <span>{loggingOut ? 'Đang đăng xuất…' : 'Đăng xuất'}</span>
              </button>
            </div>
          )}
        </div>
      </div>
    </header>
  )
}
