import React, { useCallback, useEffect, useState } from 'react'
import {
  Layers,
  Bell,
  LogOut,
  Settings,
  Menu,
  X,
  BookOpen,
  Users,
  FileText,
  Compass,
} from 'lucide-react'
import type { StudentProfile } from '../student-courses-data'
import { getRoleHomePath, useAuth } from '../../auth/auth-context'
import { formatUserRoleVietnamese } from '../../auth/vietnamese-messages'
import { notificationApi, type NotificationItem } from '../../../services/notificationApi'

export type StudentNavActivePage = 'my-courses' | 'other-courses' | 'ebook' | 'workshop'

interface StudentHeaderProps {
  student?: StudentProfile
  onLogout?: () => void
  activePage?: StudentNavActivePage
}

function studentNotificationLink(item: NotificationItem) {
  if (!item.link || !item.link.startsWith('/')) return null
  const url = new URL(item.link, window.location.origin)
  if (url.origin !== window.location.origin) return null

  // Older exercise notifications stored only /<course-slug>/exercises.
  const legacy = url.pathname.match(/^\/([^/]+)\/exercises\/?$/)
  if (legacy && ['grading_completed', 'revision_requested', 'exercise_reminder'].includes(item.type)) {
    url.pathname = `/student/courses/${legacy[1]}/exercises`
    const separator = item.title.indexOf(':')
    if (!url.searchParams.has('exerciseId') && separator >= 0) {
      url.searchParams.set('exerciseTitle', item.title.slice(separator + 1).trim())
    }
  }
  return url.href
}

function formatNotificationTime(iso: string): string {
  const diffMs = Date.now() - new Date(iso).getTime()
  const minutes = Math.floor(diffMs / 60_000)
  if (minutes < 1) return 'Vừa xong'
  if (minutes < 60) return `${minutes} phút trước`
  const hours = Math.floor(minutes / 60)
  if (hours < 24) return `${hours} giờ trước`
  const days = Math.floor(hours / 24)
  if (days < 7) return `${days} ngày trước`
  return new Date(iso).toLocaleDateString('vi-VN')
}

export const StudentHeader: React.FC<StudentHeaderProps> = ({ student, onLogout, activePage = 'my-courses' }) => {
  const [showNotifications, setShowNotifications] = useState(false)
  const [showProfileMenu, setShowProfileMenu] = useState(false)
  const [failedAvatarUrl, setFailedAvatarUrl] = useState<string | null>(null)
  const [drawerOpen, setDrawerOpen] = useState(false)
  const [showDrawerNotifications, setShowDrawerNotifications] = useState(false)

  const { user, accessToken, refreshSession, logout } = useAuth()
  const homeHref = getRoleHomePath(user?.role)

  const [notifications, setNotifications] = useState<NotificationItem[]>([])
  const [unreadCount, setUnreadCount] = useState(0)
  const [loadingNotifications, setLoadingNotifications] = useState(false)

  const refreshToken = useCallback(async () => (await refreshSession()).accessToken, [refreshSession])

  const loadNotifications = useCallback(async () => {
    if (!accessToken) return
    setLoadingNotifications(true)
    try {
      const result = await notificationApi.list(accessToken, refreshToken)
      setNotifications(result.notifications)
      setUnreadCount(result.unread_count)
    } catch {
      // Không chặn lỗi thông báo — giữ nguyên UI
    } finally {
      setLoadingNotifications(false)
    }
  }, [accessToken, refreshToken])

  // Tải thông báo khi mở trang và làm mới định kỳ mỗi 60 giây
  useEffect(() => {
    if (!accessToken) return
    void loadNotifications()
    const interval = window.setInterval(() => void loadNotifications(), 60_000)
    return () => window.clearInterval(interval)
  }, [accessToken, loadNotifications])

  const handleMarkAllRead = async () => {
    if (!accessToken) return
    try {
      await notificationApi.markAllRead(accessToken, refreshToken)
      setNotifications((prev) => prev.map((item) => ({ ...item, is_read: true })))
      setUnreadCount(0)
    } catch {
      // ignore
    }
  }

  const handleMarkOneRead = async (item: NotificationItem) => {
    if (!accessToken || item.is_read) return
    try {
      await notificationApi.markRead(item.id, accessToken, refreshToken)
      setNotifications((prev) =>
        prev.map((n) => (n.id === item.id ? { ...n, is_read: true } : n))
      )
      setUnreadCount((prev) => Math.max(0, prev - 1))
    } catch {
      // ignore
    }
  }

  const openNotification = async (item: NotificationItem) => {
    const link = studentNotificationLink(item)
    if (link) {
      setShowNotifications(false)
      setDrawerOpen(false)
    }
    await handleMarkOneRead(item)
    if (link) window.location.assign(link)
  }

  const displayName = user?.fullName || student?.name || 'Học viên'
  const displayEmail = user?.email || student?.email || ''
  const displayRole = formatUserRoleVietnamese(user?.role || student?.role)
  const displayAvatar = student?.avatarUrl?.trim() || user?.avatarUrl?.trim() || null
  const showAvatarImage = Boolean(displayAvatar && failedAvatarUrl !== displayAvatar)

  // Close drawer on Escape key and lock background body scroll
  useEffect(() => {
    if (!drawerOpen) return

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setDrawerOpen(false)
      }
    }

    const previousOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    window.addEventListener('keydown', handleKeyDown)

    return () => {
      document.body.style.overflow = previousOverflow
      window.removeEventListener('keydown', handleKeyDown)
    }
  }, [drawerOpen])

  const handleLogoutAction = async () => {
    setDrawerOpen(false)
    setShowProfileMenu(false)
    if (onLogout) {
      onLogout()
    } else {
      try {
        await logout()
      } catch {
        // ignore
      }
      window.location.replace('/login')
    }
  }

  const handleOpenNotifications = () => {
    setShowNotifications((prev) => {
      const next = !prev
      if (next) void loadNotifications()
      return next
    })
    setShowProfileMenu(false)
  }

  return (
    <>
      <header className="student-navbar">
        <div className="student-navbar-container">
          {/* Brand Logo */}
          <a href={homeHref} className="student-navbar-brand">
            <span className="student-navbar-logo-icon">
              <Layers size={18} strokeWidth={2.5} />
            </span>
            <span className="student-navbar-brand-name">Your English Voice</span>
          </a>

          {/* Desktop Center Nav Links */}
          <nav className="student-navbar-links" aria-label="Điều hướng chính">
            <a
              href="/my-courses"
              className={`student-nav-link${activePage === 'my-courses' ? ' active' : ''}`}
              aria-current={activePage === 'my-courses' ? 'page' : undefined}
            >
              {'Khóa học'}
            </a>
            <a
              href="/workshops"
              className={`student-nav-link${activePage === 'workshop' ? ' active' : ''}`}
              aria-current={activePage === 'workshop' ? 'page' : undefined}
            >
              Workshop
            </a>
            <a
              href="/ebooks"
              className={`student-nav-link${activePage === 'ebook' ? ' active' : ''}`}
              aria-current={activePage === 'ebook' ? 'page' : undefined}
            >
              Ebook
            </a>
            <a
              href="/course"
              className={`student-nav-link${activePage === 'other-courses' ? ' active' : ''}`}
              aria-current={activePage === 'other-courses' ? 'page' : undefined}
            >
              {'Các khóa học khác'}
            </a>
          </nav>

          {/* Desktop Right Actions */}
          <div className="student-navbar-actions">
            {/* Notification Bell */}
            <div className="relative">
              <button
                type="button"
                className="student-notification-btn"
                onClick={handleOpenNotifications}
                aria-label="Thông báo"
              >
                <Bell size={17} />
                {unreadCount > 0 && <span className="notification-unread-dot" />}
              </button>

              {/* Notification Dropdown */}
              {showNotifications && (
                <div className="absolute right-0 mt-2 w-80 bg-white rounded-2xl shadow-xl border border-gray-100 p-3 z-50 animate-in fade-in zoom-in-95 duration-150">
                  <div className="flex items-center justify-between pb-2 mb-2 border-b border-gray-100 px-1">
                    <h4 className="text-xs font-bold text-ink-900 uppercase tracking-wider">
                      Thông báo mới
                    </h4>
                    <button
                      type="button"
                      onClick={() => void handleMarkAllRead()}
                      className="text-[11px] text-brand-600 font-semibold cursor-pointer hover:underline"
                    >
                      Đánh dấu đã đọc
                    </button>
                  </div>
                  <div className="flex flex-col gap-1.5">
                    {loadingNotifications && notifications.length === 0 ? (
                      <p className="p-3 text-center text-[11px] text-ink-400">
                        Đang tải thông báo…
                      </p>
                    ) : notifications.length === 0 ? (
                      <p className="p-3 text-center text-[11px] text-ink-400">
                        Chưa có thông báo nào.
                      </p>
                    ) : (
                      notifications.map((n) => (
                        <button
                          type="button"
                          key={n.id}
                          onClick={() => void openNotification(n)}
                          className={`p-2.5 rounded-xl text-left transition-colors ${
                            n.is_read ? 'bg-gray-50' : 'bg-brand-50/70'
                          }`}
                        >
                          <div className="flex items-center justify-between text-xs font-bold text-ink-900">
                            <span>{n.title}</span>
                            <span className="text-[10px] text-ink-400 font-normal">
                              {formatNotificationTime(n.created_at)}
                            </span>
                          </div>
                          {n.body && (
                            <p className="text-[11px] text-ink-500 mt-0.5 leading-snug whitespace-pre-line">
                              {n.body}
                            </p>
                          )}
                        </button>
                      ))
                    )}
                  </div>
                </div>
              )}
            </div>

            {/* User Profile */}
            <div className="relative">
              <div
                className="student-user-profile"
                onClick={() => {
                  setShowProfileMenu(!showProfileMenu)
                  setShowNotifications(false)
                }}
                role="button"
                tabIndex={0}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    setShowProfileMenu(!showProfileMenu)
                  }
                }}
              >
                {showAvatarImage && displayAvatar ? (
                  <img
                    src={displayAvatar}
                    alt={displayName}
                    className="student-avatar-img"
                    referrerPolicy="no-referrer"
                    onError={() => setFailedAvatarUrl(displayAvatar)}
                  />
                ) : (
                  <span className="student-avatar-img student-avatar-fallback" aria-label={displayName}>
                    {displayName.trim().charAt(0).toUpperCase() || '?'}
                  </span>
                )}
                <div className="student-user-info">
                  <span className="student-user-name">{displayName}</span>
                  <span className="student-user-role">{displayRole}</span>
                </div>
              </div>

              {/* Profile Dropdown */}
              {showProfileMenu && (
                <div className="absolute right-0 mt-2 w-56 bg-white rounded-2xl shadow-xl border border-gray-100 p-2 z-50 animate-in fade-in zoom-in-95 duration-150">
                  <div className="px-3 py-2 border-b border-gray-100 mb-1">
                    <p className="text-xs font-bold text-ink-900 truncate">{displayName}</p>
                    <p className="text-[11px] text-ink-500 truncate" title={displayEmail}>{displayEmail}</p>
                  </div>
                  <button
                    type="button"
                    className="w-full flex items-center gap-2 px-3 py-2 text-xs font-medium text-ink-700 hover:bg-gray-50 rounded-lg transition-colors cursor-pointer"
                    onClick={() => setShowProfileMenu(false)}
                  >
                    <Settings size={14} />
                    <span>Cài đặt tài khoản</span>
                  </button>
                  <button
                    type="button"
                    className="w-full flex items-center gap-2 px-3 py-2 text-xs font-bold text-brand-600 hover:bg-brand-50 rounded-lg transition-colors cursor-pointer"
                    onClick={handleLogoutAction}
                  >
                    <LogOut size={14} />
                    <span>Đăng xuất</span>
                  </button>
                </div>
              )}
            </div>
          </div>

          {/* Mobile Hamburger Button */}
          <button
            type="button"
            className="student-hamburger-btn"
            onClick={() => setDrawerOpen(true)}
            aria-label="Mở menu điều hướng"
            aria-expanded={drawerOpen}
            aria-controls="student-mobile-drawer"
          >
            <Menu size={22} />
          </button>
        </div>
      </header>

      {/* Mobile Navigation Drawer Backdrop */}
      <div
        className={`student-drawer-backdrop ${drawerOpen ? 'open' : ''}`}
        onClick={() => setDrawerOpen(false)}
        aria-hidden="true"
      />

      {/* Mobile Navigation Drawer */}
      <aside
        id="student-mobile-drawer"
        className={`student-mobile-drawer ${drawerOpen ? 'open' : ''}`}
        role="dialog"
        aria-modal="true"
        aria-label="Menu điều hướng"
      >
        {/* Drawer Header */}
        <div className="student-drawer-header">
          <div className="student-drawer-header-brand">
            <span className="student-navbar-logo-icon">
              <Layers size={18} strokeWidth={2.5} />
            </span>
            <span className="student-navbar-brand-name">Your English Voice</span>
          </div>
          <button
            type="button"
            className="student-drawer-close-btn"
            onClick={() => setDrawerOpen(false)}
            aria-label="Đóng menu"
          >
            <X size={20} />
          </button>
        </div>

        <div className="student-drawer-body">
          {/* Section A: User Account Profile */}
          <section className="student-drawer-profile-card" aria-label="Thông tin tài khoản">
            <div className="student-drawer-profile-main">
              {showAvatarImage && displayAvatar ? (
                <img
                  src={displayAvatar}
                  alt={displayName}
                  className="student-drawer-avatar"
                  referrerPolicy="no-referrer"
                  onError={() => setFailedAvatarUrl(displayAvatar)}
                />
              ) : (
                <span className="student-drawer-avatar student-drawer-avatar-fallback">
                  {displayName.trim().charAt(0).toUpperCase() || '?'}
                </span>
              )}
              <div className="student-drawer-profile-meta">
                <span className="student-drawer-profile-name">{displayName}</span>
                <span className="student-drawer-role-badge">{displayRole}</span>
                {displayEmail && (
                  <span className="student-drawer-profile-email" title={displayEmail}>
                    {displayEmail}
                  </span>
                )}
              </div>
            </div>
          </section>

          {/* Section B: Navigation Links */}
          <nav className="student-drawer-nav" aria-label="Menu chính">
            <div className="student-drawer-nav-group-title">Menu điều hướng</div>
            <a
              href="/my-courses"
              className={`student-drawer-nav-item ${activePage === 'my-courses' ? 'active' : ''}`}
              onClick={() => setDrawerOpen(false)}
            >
              <BookOpen size={18} className="student-drawer-nav-icon" />
              <span className="student-drawer-nav-label">Khóa học</span>
              {activePage === 'my-courses' && <span className="student-drawer-active-pill" />}
            </a>
            <a
              href="/workshops"
              className={`student-drawer-nav-item ${activePage === 'workshop' ? 'active' : ''}`}
              onClick={() => setDrawerOpen(false)}
            >
              <Users size={18} className="student-drawer-nav-icon" />
              <span className="student-drawer-nav-label">Workshop</span>
              {activePage === 'workshop' && <span className="student-drawer-active-pill" />}
            </a>
            <a
              href="/ebooks"
              className={`student-drawer-nav-item ${activePage === 'ebook' ? 'active' : ''}`}
              onClick={() => setDrawerOpen(false)}
            >
              <FileText size={18} className="student-drawer-nav-icon" />
              <span className="student-drawer-nav-label">Ebook</span>
              {activePage === 'ebook' && <span className="student-drawer-active-pill" />}
            </a>
            <a
              href="/course"
              className={`student-drawer-nav-item ${activePage === 'other-courses' ? 'active' : ''}`}
              onClick={() => setDrawerOpen(false)}
            >
              <Compass size={18} className="student-drawer-nav-icon" />
              <span className="student-drawer-nav-label">Các khóa học khác</span>
              {activePage === 'other-courses' && <span className="student-drawer-active-pill" />}
            </a>
          </nav>

          {/* Section C: Account Actions */}
          <section className="student-drawer-actions" aria-label="Tác vụ tài khoản">
            <div className="student-drawer-nav-group-title">Tài khoản & tiện ích</div>

            {/* Notifications Toggle */}
            <button
              type="button"
              className="student-drawer-action-btn"
              onClick={() => setShowDrawerNotifications(!showDrawerNotifications)}
              aria-expanded={showDrawerNotifications}
            >
              <div className="student-drawer-action-left">
                <Bell size={18} className="student-drawer-action-icon" />
                <span>Thông báo</span>
              </div>
              {unreadCount > 0 && (
                <span className="student-drawer-unread-count">{unreadCount}</span>
              )}
            </button>

            {/* Notifications Drawer Sublist */}
            {showDrawerNotifications && (
              <div className="student-drawer-notifications-panel">
                <div className="student-drawer-notifications-header">
                  <span>Thông báo mới ({unreadCount})</span>
                </div>
                <div className="student-drawer-notifications-list">
                  {notifications.length === 0 ? (
                    <p className="px-3 py-3 text-[11px] text-ink-400">Chưa có thông báo nào.</p>
                  ) : (
                    notifications.map((item) => (
                      <button
                        type="button"
                        key={item.id}
                        className={`student-drawer-notification-item ${
                          item.is_read ? '' : 'unread'
                        }`}
                        onClick={() => void openNotification(item)}
                      >
                        <div className="student-drawer-notification-top">
                          <span className="student-drawer-notification-title">{item.title}</span>
                          <span className="student-drawer-notification-time">
                            {formatNotificationTime(item.created_at)}
                          </span>
                        </div>
                        {item.body && (
                          <p className="student-drawer-notification-msg whitespace-pre-line">
                            {item.body}
                          </p>
                        )}
                      </button>
                    ))
                  )}
                </div>
              </div>
            )}

            {/* Settings */}
            <button
              type="button"
              className="student-drawer-action-btn"
              onClick={() => {
                setDrawerOpen(false)
              }}
            >
              <div className="student-drawer-action-left">
                <Settings size={18} className="student-drawer-action-icon" />
                <span>Cài đặt tài khoản</span>
              </div>
            </button>

            {/* Logout */}
            <button
              type="button"
              className="student-drawer-action-btn student-drawer-logout-btn"
              onClick={handleLogoutAction}
            >
              <div className="student-drawer-action-left">
                <LogOut size={18} className="student-drawer-action-icon" />
                <span>Đăng xuất</span>
              </div>
            </button>
          </section>
        </div>
      </aside>
    </>
  )
}
