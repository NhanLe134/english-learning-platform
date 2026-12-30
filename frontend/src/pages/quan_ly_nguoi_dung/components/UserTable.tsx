import React from 'react'
import { BadgeCheck, GraduationCap, Pencil, ShieldCheck, Trash2, UserRound, Users } from 'lucide-react'
import { btnIcon } from '../../quan_ly_workshop/ui'
import { isUserOpen, type UserProfile, type UserRole } from '../types'
import type { ConfirmActionType } from './ConfirmActionModal'

interface UserTableProps {
  users: UserProfile[]
  loading?: boolean
  onActionClick: (user: UserProfile, action: ConfirmActionType) => void
  onEditClick?: (user: UserProfile) => void
}

const ROLE_BADGE: Record<UserRole, { label: string; className: string; icon: React.ReactNode }> = {
  STUDENT: { label: 'Học viên', className: 'bg-sky-50 text-sky-700 ring-sky-200', icon: <UserRound size={12} /> },
  TEACHER: { label: 'Giáo viên', className: 'bg-violet-50 text-violet-700 ring-violet-200', icon: <GraduationCap size={12} /> },
  ADMIN: { label: 'Admin', className: 'bg-brand-50 text-brand-700 ring-brand-200', icon: <ShieldCheck size={12} /> },
}

function fallbackAvatar(name: string): string {
  return `https://ui-avatars.com/api/?name=${encodeURIComponent(name)}&background=F60005&color=fff&size=100`
}

function formatDateTime(value: string): { date: string; time: string } {
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return { date: value, time: '' }
  const pad = (n: number) => String(n).padStart(2, '0')
  return {
    date: `${pad(date.getDate())}/${pad(date.getMonth() + 1)}/${date.getFullYear()}`,
    time: `${pad(date.getHours())}:${pad(date.getMinutes())}`,
  }
}

const COLUMNS = 6

export const UserTable: React.FC<UserTableProps> = ({ users, loading, onActionClick, onEditClick }) => {
  return (
    <div className="mt-4 overflow-x-auto">
      <table className="w-full min-w-[920px] text-left text-sm">
        <thead className="border-y border-slate-200 bg-slate-50/70 text-[11px] font-semibold uppercase tracking-wide text-ink-500">
          <tr>
            <th className="px-5 py-3">Người dùng</th>
            <th className="px-4 py-3">Liên hệ</th>
            <th className="whitespace-nowrap px-4 py-3">Vai trò</th>
            <th className="whitespace-nowrap px-4 py-3">Ngày tạo</th>
            <th className="whitespace-nowrap px-4 py-3">Trạng thái</th>
            <th className="px-5 py-3 text-right">Thao tác</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100 border-b border-slate-200">
          {loading ? (
            Array.from({ length: 5 }, (_, index) => (
              <tr key={index}>
                <td colSpan={COLUMNS} className="px-5 py-3">
                  <div className="h-10 animate-pulse rounded-lg bg-slate-100" />
                </td>
              </tr>
            ))
          ) : users.length === 0 ? (
            <tr>
              <td colSpan={COLUMNS} className="px-5 py-16">
                <div className="flex flex-col items-center gap-2 text-center">
                  <Users size={30} className="text-ink-400" />
                  <strong className="text-sm font-semibold text-ink-900">Không tìm thấy người dùng phù hợp</strong>
                  <span className="text-xs text-ink-500">Thử đổi từ khóa tìm kiếm hoặc bộ lọc.</span>
                </div>
              </td>
            </tr>
          ) : (
            users.map((user) => {
              const { date, time } = formatDateTime(user.created_at)
              const open = isUserOpen(user.status)
              const role = ROLE_BADGE[user.role] ?? ROLE_BADGE.STUDENT
              const awaitingFirstPurchase = user.role === 'STUDENT' && user.status === 'pending'
              const awaitingFirstLogin = user.role === 'TEACHER' && user.status === 'pending'

              return (
                <tr key={user.id} className={`transition-colors hover:bg-slate-50/70 ${open ? '' : 'bg-slate-50/40'}`}>
                  {/* User */}
                  <td className="px-5 py-3">
                    <div className="flex items-center gap-3">
                      <img
                        src={user.avatar_url?.trim() || fallbackAvatar(user.full_name)}
                        alt=""
                        referrerPolicy="no-referrer"
                        onError={(e) => {
                          const img = e.currentTarget
                          if (img.dataset.fallbackApplied === '1') return
                          img.dataset.fallbackApplied = '1'
                          img.src = fallbackAvatar(user.full_name)
                        }}
                        className={`size-9 shrink-0 rounded-full object-cover ring-2 ring-white shadow-sm ${open ? '' : 'grayscale opacity-60'}`}
                      />
                      <div className="min-w-0">
                        <div className="flex items-center gap-1">
                          <span className={`truncate font-semibold ${open ? 'text-ink-900' : 'text-ink-500'}`}>{user.full_name}</span>
                          {user.is_verified && (
                            <BadgeCheck size={15} className="shrink-0 text-sky-500" aria-label="Email đã xác minh" />
                          )}
                        </div>
                        {awaitingFirstPurchase ? (
                          <span
                            className="text-[11px] text-ink-400"
                            title="Học viên sẽ đăng nhập được sau khi thanh toán khoá học đầu tiên"
                          >
                            Chưa mua khoá học
                          </span>
                        ) : awaitingFirstLogin ? (
                          <span
                            className="text-[11px] text-ink-400"
                            title="Giảng viên chưa đăng nhập lần đầu và đổi mật khẩu được cấp"
                          >
                            Chưa đăng nhập lần đầu
                          </span>
                        ) : user.nickname ? (
                          <span className="block truncate text-[11px] text-ink-400">@{user.nickname}</span>
                        ) : null}
                      </div>
                    </div>
                  </td>

                  {/* Contact */}
                  <td className="px-4 py-3">
                    <div className="text-[13px] text-ink-700">{user.email}</div>
                    {user.phone_number && <div className="text-[11px] text-ink-400">{user.phone_number}</div>}
                  </td>

                  {/* Role */}
                  <td className="whitespace-nowrap px-4 py-3">
                    <span className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-semibold ring-1 ${role.className}`}>
                      {role.icon}
                      {role.label}
                    </span>
                  </td>

                  {/* Created */}
                  <td className="whitespace-nowrap px-4 py-3">
                    <div className="text-[13px] text-ink-700">{date}</div>
                    {time && <div className="text-[11px] text-ink-400">{time}</div>}
                  </td>

                  {/* Status: open / closed */}
                  <td className="whitespace-nowrap px-4 py-3">
                    <label className="inline-flex items-center gap-2">
                      <button
                        type="button"
                        role="switch"
                        aria-checked={open}
                        aria-label={open ? `Đóng tài khoản ${user.full_name}` : `Mở tài khoản ${user.full_name}`}
                        onClick={() => onActionClick(user, open ? 'lock' : 'unlock')}
                        className={`relative inline-flex h-5 w-9 shrink-0 cursor-pointer items-center rounded-full transition-colors duration-200 ${open ? 'bg-emerald-500' : 'bg-slate-300'}`}
                      >
                        <span className={`inline-block size-4 rounded-full bg-white shadow transition-transform duration-200 ${open ? 'translate-x-[18px]' : 'translate-x-0.5'}`} />
                      </button>
                      <span className={`text-xs font-medium ${open ? 'text-emerald-700' : 'text-slate-500'}`}>
                        {open ? 'Mở' : 'Đóng'}
                      </span>
                    </label>
                  </td>

                  {/* Actions */}
                  <td className="px-5 py-3">
                    <div className="flex items-center justify-end gap-1.5">
                      {onEditClick && (
                        <button type="button" className={btnIcon} title="Xem & chỉnh sửa hồ sơ" aria-label="Chỉnh sửa" onClick={() => onEditClick(user)}>
                          <Pencil size={14} />
                        </button>
                      )}
                      <button
                        type="button"
                        className={`${btnIcon} hover:border-rose-200 hover:bg-rose-50 hover:text-rose-600`}
                        title={user.role === 'TEACHER' ? 'Vô hiệu hóa tài khoản giáo viên' : 'Xóa người dùng vĩnh viễn'}
                        aria-label="Xóa"
                        onClick={() => onActionClick(user, 'delete')}
                      >
                        <Trash2 size={14} />
                      </button>
                    </div>
                  </td>
                </tr>
              )
            })
          )}
        </tbody>
      </table>
    </div>
  )
}
