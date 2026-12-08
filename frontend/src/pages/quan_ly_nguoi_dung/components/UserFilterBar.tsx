import React, { useEffect, useRef } from 'react'
import { Search } from 'lucide-react'
import { chip } from '../../quan_ly_workshop/ui'
import type { UserFilterState, UserRole, UserStatusFilter } from '../types'

interface UserFilterBarProps {
  filters: UserFilterState
  onFilterChange: (updates: Partial<UserFilterState>) => void
}

const ROLE_TABS: Array<[UserFilterState['role'], string]> = [
  ['ALL', 'Tất cả'],
  ['STUDENT', 'Học viên'],
  ['TEACHER', 'Giáo viên'],
  ['ADMIN', 'Admin'],
]

const STATUS_CHIPS: Array<[UserStatusFilter, string]> = [
  ['ALL', 'Tất cả trạng thái'],
  ['open', 'Đang mở'],
  ['closed', 'Đã đóng'],
]

export const UserFilterBar: React.FC<UserFilterBarProps> = ({ filters, onFilterChange }) => {
  const searchInputRef = useRef<HTMLInputElement>(null)

  // Ctrl/Cmd + K focuses the search box
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault()
        searchInputRef.current?.focus()
      }
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [])

  return (
    <>
      {/* Role tabs */}
      <div className="mt-6 flex gap-6 border-b border-slate-200" role="tablist" aria-label="Lọc theo vai trò">
        {ROLE_TABS.map(([value, label]) => (
          <button
            key={value}
            type="button"
            role="tab"
            aria-selected={filters.role === value}
            onClick={() => onFilterChange({ role: value as 'ALL' | UserRole, page: 1 })}
            className={`-mb-px border-b-2 pb-2.5 text-[13px] font-semibold transition-colors duration-150 cursor-pointer ${
              filters.role === value ? 'border-brand-600 text-ink-900' : 'border-transparent text-slate-500 hover:text-slate-900'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {/* Search + status */}
      <section aria-label="Tìm kiếm và lọc người dùng" className="mt-5 flex flex-wrap items-center justify-between gap-3">
        <label className="flex h-9 w-full max-w-sm items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 focus-within:border-brand-500">
          <Search size={15} className="shrink-0 text-ink-400" aria-hidden="true" />
          <input
            ref={searchInputRef}
            type="search"
            value={filters.search}
            onChange={(e) => onFilterChange({ search: e.target.value, page: 1 })}
            placeholder="Tìm theo tên, email, số điện thoại, nickname…"
            className="h-full w-full border-none bg-transparent text-xs text-ink-900 placeholder:text-ink-400 focus:outline-none"
          />
          <kbd className="hidden shrink-0 rounded border border-slate-200 px-1.5 text-[10px] font-semibold text-ink-400 sm:inline">Ctrl K</kbd>
        </label>
        <div className="flex items-center gap-1">
          {STATUS_CHIPS.map(([value, label]) => (
            <button
              key={value}
              type="button"
              onClick={() => onFilterChange({ status: value, page: 1 })}
              className={chip(filters.status === value)}
            >
              {label}
            </button>
          ))}
        </div>
      </section>
    </>
  )
}
