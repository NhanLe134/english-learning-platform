import React from 'react'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import type { PaginationInfo } from '../types'

interface UserPaginationProps {
  pagination: PaginationInfo
  onPageChange: (newPage: number) => void
}

function pageItems(page: number, totalPages: number): Array<number | 'gap'> {
  if (totalPages <= 5) return Array.from({ length: totalPages }, (_, i) => i + 1)
  if (page <= 3) return [1, 2, 3, 4, 'gap', totalPages]
  if (page >= totalPages - 2) return [1, 'gap', totalPages - 3, totalPages - 2, totalPages - 1, totalPages]
  return [1, 'gap', page - 1, page, page + 1, 'gap', totalPages]
}

const navBtn =
  'inline-flex size-8 items-center justify-center rounded-lg text-slate-500 transition-colors hover:bg-slate-100 hover:text-ink-900 disabled:pointer-events-none disabled:opacity-40 cursor-pointer'

export const UserPagination: React.FC<UserPaginationProps> = ({ pagination, onPageChange }) => {
  const { page, limit, total, totalPages } = pagination
  const start = total === 0 ? 0 : (page - 1) * limit + 1
  const end = Math.min(page * limit, total)

  return (
    <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
      <span className="text-xs text-ink-500">
        Hiển thị <strong className="font-semibold text-ink-900">{start}–{end}</strong> trên{' '}
        <strong className="font-semibold text-ink-900">{total.toLocaleString('vi-VN')}</strong> người dùng
      </span>

      {totalPages > 1 && (
        <nav className="flex items-center gap-1" aria-label="Phân trang">
          <button type="button" className={navBtn} onClick={() => onPageChange(page - 1)} disabled={page <= 1} aria-label="Trang trước">
            <ChevronLeft size={16} />
          </button>
          {pageItems(page, totalPages).map((item, index) =>
            item === 'gap' ? (
              <span key={`gap-${index}`} className="px-1 text-xs text-ink-400">…</span>
            ) : (
              <button
                key={item}
                type="button"
                onClick={() => onPageChange(item)}
                aria-current={item === page ? 'page' : undefined}
                className={`inline-flex h-8 min-w-8 items-center justify-center rounded-lg px-2 text-[12px] font-semibold transition-colors cursor-pointer ${
                  item === page ? 'bg-ink-900 text-white shadow-sm' : 'text-slate-600 hover:bg-slate-100 hover:text-ink-900'
                }`}
              >
                {item}
              </button>
            ),
          )}
          <button type="button" className={navBtn} onClick={() => onPageChange(page + 1)} disabled={page >= totalPages} aria-label="Trang sau">
            <ChevronRight size={16} />
          </button>
        </nav>
      )}
    </div>
  )
}
