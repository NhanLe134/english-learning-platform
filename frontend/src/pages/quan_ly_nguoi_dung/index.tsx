import React, { useState, useEffect, useCallback } from 'react'
import { Plus, CheckCircle2, AlertCircle, Database, Download, RefreshCw } from 'lucide-react'
import { btnPrimary, btnSecondary } from '../quan_ly_workshop/ui'
import { Sidebar } from './components/Sidebar'
import { TopHeader } from './components/TopHeader'
import { UserFilterBar } from './components/UserFilterBar'
import { UserTable } from './components/UserTable'
import { UserPagination } from './components/UserPagination'
import { CreateUserModal } from './components/CreateUserModal'
import { ConfirmActionModal, type ConfirmActionType } from './components/ConfirmActionModal'
import { EditUserModal, type EditUserPayload } from './components/EditUserModal'
import { userApi } from './services/userApi'
import { useAuth } from '../auth/auth-context'
import type { CreateUserInput, PaginationInfo, UserFilterState, UserProfile } from './types'
import './quan_ly_nguoi_dung.css'

export const QuanLyNguoiDungPage: React.FC = () => {
  const { accessToken, refreshSession } = useAuth()
  // State for filters & pagination
  const [filters, setFilters] = useState<UserFilterState>({
    search: '',
    role: 'ALL',
    status: 'ALL',
    page: 1,
    limit: 10,
  })

  // State for user data
  const [users, setUsers] = useState<UserProfile[]>([])
  const [pagination, setPagination] = useState<PaginationInfo>({
    page: 1,
    limit: 10,
    total: 0,
    totalPages: 1,
  })
  const [loading, setLoading] = useState<boolean>(false)
  const [exporting, setExporting] = useState<boolean>(false)

  // State for user-management API failures
  const [supabaseError, setSupabaseError] = useState<string | null>(null)
  const [isSeeding, setIsSeeding] = useState<boolean>(false)

  // State for create modal
  const [isCreateModalOpen, setIsCreateModalOpen] = useState<boolean>(false)

  // State for action confirmation modal (Lock / Unlock / Delete)
  const [confirmModal, setConfirmModal] = useState<{
    isOpen: boolean
    type: ConfirmActionType
    user: UserProfile | null
    loading: boolean
  }>({
    isOpen: false,
    type: 'lock',
    user: null,
    loading: false,
  })
  const [editingTeacher, setEditingTeacher] = useState<UserProfile | null>(null)

  // Lưu chỉnh sửa hồ sơ người dùng (mọi vai trò) qua PATCH /users/:id/profile
  const handleUpdateUser = async (input: EditUserPayload) => {
    if (!editingTeacher) return
    await userApi.updateUserProfile(editingTeacher.id, input, accessToken, async () => (await refreshSession()).accessToken)
    setEditingTeacher(null)
    showToast('success', 'Đã cập nhật hồ sơ người dùng.')
    await loadUsers()
  }

  // State for toast feedback
  const [toast, setToast] = useState<{ type: 'success' | 'error'; message: string } | null>(null)

  const showToast = (type: 'success' | 'error', message: string) => {
    setToast({ type, message })
    setTimeout(() => {
      setToast(null)
    }, 4000)
  }

  // Load user data directly from Supabase via API
  const loadUsers = useCallback(async () => {
    try {
      setLoading(true)
      const res = await userApi.getUsers(
        filters,
        accessToken,
        async () => (await refreshSession()).accessToken
      )
      setUsers(res.data)
      setPagination(res.pagination)
      setSupabaseError(null)
    } catch (err: unknown) {
      const errMsg = err instanceof Error ? err.message : 'Lỗi kết nối máy chủ'
      setSupabaseError(errMsg)
      setUsers([])
    } finally {
      setLoading(false)
    }
  }, [accessToken, filters, refreshSession])

  // Debounced fetch on filter or page change
  useEffect(() => {
    const timer = setTimeout(() => {
      loadUsers()
    }, 200)

    return () => clearTimeout(timer)
  }, [loadUsers])

  // Handle filter changes
  const handleFilterChange = (updates: Partial<UserFilterState>) => {
    setFilters((prev) => ({
      ...prev,
      ...updates,
    }))
  }

  // Handle page change
  const handlePageChange = (newPage: number) => {
    setFilters((prev) => ({
      ...prev,
      page: newPage,
    }))
  }

  // Open confirmation modal for lock/unlock or delete
  const handleOpenActionModal = (user: UserProfile, type: ConfirmActionType) => {
    setConfirmModal({
      isOpen: true,
      type,
      user,
      loading: false,
    })
  }

  // Execute confirmed action (Lock, Unlock, or Delete)
  const handleExecuteAction = async () => {
    const { user, type } = confirmModal
    if (!user) return

    try {
      setConfirmModal((prev) => ({ ...prev, loading: true }))

      if (type === 'lock') {
        await userApi.updateStatus(
          user.id,
          'locked',
          accessToken,
          async () => (await refreshSession()).accessToken,
          user.role
        )
        showToast('success', `Đã đóng tài khoản của ${user.full_name} (${user.email})`)
      } else if (type === 'unlock') {
        if (user.role === 'TEACHER' && user.status === 'pending') {
          await userApi.resendTeacherActivation(user.id, accessToken, async () => (await refreshSession()).accessToken)
          showToast('success', `Đã gửi lại liên kết kích hoạt đến ${user.email}`)
        } else {
          await userApi.updateStatus(user.id, 'active', accessToken, async () => (await refreshSession()).accessToken, user.role)
          showToast('success', `Đã mở tài khoản của ${user.full_name} (${user.email})`)
        }
      } else if (type === 'delete') {
        if (user.role === 'TEACHER') {
          await userApi.updateStatus(user.id, 'deactivated', accessToken, async () => (await refreshSession()).accessToken, user.role)
          showToast('success', `Đã vô hiệu hóa tài khoản ${user.full_name}`)
        } else {
          await userApi.deleteUser(user.id, accessToken, async () => (await refreshSession()).accessToken)
          showToast('success', `Đã xóa vĩnh viễn người dùng ${user.full_name} khỏi Supabase`)
        }
      }

      setConfirmModal({ isOpen: false, type: 'lock', user: null, loading: false })
      await loadUsers()
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Thao tác thất bại'
      showToast('error', msg)
      setConfirmModal((prev) => ({ ...prev, loading: false }))
    }
  }

  // Handle create user submit
  const handleCreateUser = async (data: CreateUserInput) => {
    try {
      const created = await userApi.createUser(
        data,
        accessToken,
        async () => (await refreshSession()).accessToken
      )
      showToast(
        'success',
        created.role === 'TEACHER'
          ? `Đã tạo tài khoản giáo viên. Giáo viên có thể đăng nhập bằng mật khẩu khởi tạo: ${created.email}`
          : `Đã lưu quản trị viên: ${created.full_name} (${created.email})`
      )
      await loadUsers()
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Lỗi khi tạo tài khoản'
      showToast('error', msg)
      throw err
    }
  }

  // Handle seed data into Supabase
  const handleSeedData = async () => {
    try {
      setIsSeeding(true)
      const res = await userApi.seedSupabase(
        accessToken,
        async () => (await refreshSession()).accessToken
      )
      showToast('success', res.message || 'Đã seed dữ liệu mẫu vào Supabase thành công!')
      await loadUsers()
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Lỗi seed dữ liệu Supabase'
      showToast('error', msg)
    } finally {
      setIsSeeding(false)
    }
  }

  // Export all users (not just the filtered page) as Excel
  const handleExportExcel = async () => {
    try {
      setExporting(true)
      await userApi.exportExcel(
        accessToken,
        async () => (await refreshSession()).accessToken
      )
      showToast('success', 'Đã tải xuống file Excel danh sách tất cả người dùng!')
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Không thể xuất file Excel'
      showToast('error', msg)
    } finally {
      setExporting(false)
    }
  }

  const navigateAdmin = (tab: string) => {
    if (tab === 'quan_ly_nguoi_dung') window.location.assign('/admin/users')
    if (tab === 'khoa_hoc_bai_tap') window.location.assign('/admin/courses')
    if (tab === 'thanh_toan') window.location.assign('/admin/payments')
  }

  return (
    <div className="user-management-page-container">
      {/* Toast Notification Container */}
      {toast && (
        <div className="app-toast-container">
          <div className={`app-toast ${toast.type}`}>
            {toast.type === 'success' ? (
              <CheckCircle2 size={18} className="toast-icon-success" />
            ) : (
              <AlertCircle size={18} className="toast-icon-error" />
            )}
            <span>{toast.message}</span>
          </div>
        </div>
      )}

      {/* Left Navigation Sidebar */}
      <Sidebar activeTab="quan_ly_nguoi_dung" onTabChange={navigateAdmin} />

      {/* Main Content Area (Crisp White Background) */}
      <div className="user-management-main-wrapper">
        {/* Top Header */}
        <TopHeader />

        {/* Page Content */}
        <main className="min-h-screen bg-white px-8 py-8">
          {/* Title + main actions */}
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div>
              <h1 className="text-2xl font-bold text-ink-900">Quản lý người dùng</h1>
              <p className="mt-1 text-xs text-ink-500">
                {pagination.total.toLocaleString('vi-VN')} tài khoản · học viên, giáo viên và quản trị viên
              </p>
            </div>
            <div className="flex items-center gap-3">
              <button type="button" onClick={() => void loadUsers()} disabled={loading} className={btnSecondary}>
                <RefreshCw size={14} className={loading ? 'animate-spin' : ''} />
                Tải lại
              </button>
              <button
                type="button"
                onClick={() => void handleExportExcel()}
                disabled={exporting}
                className={btnSecondary}
                title="Xuất tất cả người dùng ra file Excel (.xlsx)"
              >
                <Download size={14} />
                {exporting ? 'Đang xuất…' : 'Xuất Excel'}
              </button>
              <button type="button" onClick={() => setIsCreateModalOpen(true)} className={btnPrimary}>
                <Plus size={14} />
                Thêm giáo viên / Admin
              </button>
            </div>
          </div>

          <UserFilterBar filters={filters} onFilterChange={handleFilterChange} />

          {/* API error */}
          {supabaseError && (
            <div role="alert" className="mt-5 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-xs text-rose-700">
              <span className="flex items-center gap-2">
                <AlertCircle size={15} className="shrink-0" />
                <span><strong>Không tải được danh sách người dùng:</strong> {supabaseError}</span>
              </span>
              <span className="flex items-center gap-3">
                <button type="button" onClick={() => void loadUsers()} disabled={loading} className="font-semibold underline">
                  Thử lại
                </button>
                <button type="button" onClick={() => void handleSeedData()} disabled={isSeeding} className="inline-flex items-center gap-1 font-semibold underline">
                  <Database size={12} />
                  {isSeeding ? 'Đang seed…' : 'Seed dữ liệu'}
                </button>
              </span>
            </div>
          )}

          <UserTable users={users} loading={loading} onActionClick={handleOpenActionModal} onEditClick={setEditingTeacher} />

          <UserPagination pagination={pagination} onPageChange={handlePageChange} />
        </main>
      </div>

      {/* Create User Modal Popup */}
      <CreateUserModal
        isOpen={isCreateModalOpen}
        onClose={() => setIsCreateModalOpen(false)}
        onSubmit={handleCreateUser}
      />

      {/* Confirmation Modal for Lock / Unlock / Delete */}
      <ConfirmActionModal
        isOpen={confirmModal.isOpen}
        type={confirmModal.type}
        user={confirmModal.user}
        loading={confirmModal.loading}
        onClose={() => setConfirmModal((prev) => ({ ...prev, isOpen: false }))}
        onConfirm={handleExecuteAction}
      />
      <EditUserModal key={editingTeacher?.id ?? 'none'} user={editingTeacher} onClose={() => setEditingTeacher(null)} onSave={handleUpdateUser} />
    </div>
  )
}

export default QuanLyNguoiDungPage
