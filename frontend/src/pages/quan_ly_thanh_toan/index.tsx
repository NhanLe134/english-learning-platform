import React, { useCallback, useEffect, useRef, useState } from 'react'
import { AlertCircle, CheckCircle2, RefreshCw, AlertTriangle, Download } from 'lucide-react'
import { Sidebar } from '../quan_ly_nguoi_dung/components/Sidebar'
import { TopHeader } from '../quan_ly_nguoi_dung/components/TopHeader'
import { OrderFilterBar } from './components/OrderFilterBar'
import { OrderTable } from './components/OrderTable'
import { OrderPagination } from './components/OrderPagination'
import { OrderDetailModal } from './components/OrderDetailModal'
import { paymentApi } from './services/paymentApi'
import { ebookApi, type AdminEbookOrderDetail } from '../ebooks/ebookApi'
import { createAdminWorkshopApi, type AdminRegistration, type WorkshopRegistrationStatus } from '../workshops/workshopApi'
import { useAuth } from '../auth/auth-context'
import type {
  PaymentFilterState,
  AdminPaymentOrder,
  PaginationInfo,
  PaymentOrderStatus,
} from './types'
import '../quan_ly_nguoi_dung/quan_ly_nguoi_dung.css'
import './quan_ly_thanh_toan.css'

function mapWorkshopStatus(status: WorkshopRegistrationStatus): PaymentOrderStatus {
  switch (status) {
    case 'confirmed':
    case 'attended':
      return 'paid'
    case 'pending_payment':
      return 'pending'
    case 'expired':
      return 'expired'
    case 'cancelled':
      return 'cancelled'
    case 'refund_pending':
    case 'refunded':
      return 'refunded'
  }
}

function mapEbookOrder(o: AdminEbookOrderDetail): AdminPaymentOrder {
  return {
    orderId: o.id,
    studentId: o.student_id ?? '',
    studentName: o.student_name,
    studentEmail: o.student_email,
    studentPhone: null,
    courseId: o.ebook_id,
    courseTitle: `[Ebook] ${o.ebook_title}`,
    courseSlug: null,
    amount: o.amount,
    currency: 'VND',
    status: o.status,
    transferContent: `EBOOK${o.id.slice(0, 8).toUpperCase()}`,
    provider: 'sepay',
    providerTransactionId: null,
    paidAt: o.status === 'paid' ? o.created_at : null,
    createdAt: o.created_at,
    providerOrderId: null,
    expiredAt: null,
    updatedAt: o.created_at,
    enrollmentStatus: o.status === 'paid' ? 'active' : null,
    enrollmentId: null,
    needsAttention: false,
    productType: 'ebook',
  }
}

function mapWorkshopRegistration(r: AdminRegistration, workshopTitle: string): AdminPaymentOrder {
  const status = mapWorkshopStatus(r.status)
  return {
    orderId: r.id,
    studentId: r.studentId ?? '',
    studentName: r.fullName,
    studentEmail: r.email,
    studentPhone: r.phoneNumber,
    courseId: r.workshopId,
    courseTitle: `[Workshop] ${workshopTitle}`,
    courseSlug: null,
    amount: r.amount,
    currency: 'VND',
    status,
    transferContent: r.transferContent ?? '',
    provider: 'sepay',
    providerTransactionId: r.providerTransactionId,
    paidAt: r.paidAt,
    createdAt: r.registeredAt,
    providerOrderId: null,
    expiredAt: r.expiresAt,
    updatedAt: r.paidAt ?? r.registeredAt,
    enrollmentStatus: status === 'paid' ? 'active' : null,
    enrollmentId: null,
    needsAttention: r.status === 'refund_pending',
    productType: 'workshop',
  }
}

export const QuanLyThanhToanPage: React.FC = () => {
  const { accessToken, refreshSession } = useAuth()

  // State for filters & pagination
  const [filters, setFilters] = useState<PaymentFilterState>({
    search: '',
    status: 'ALL',
    productType: 'ALL',
    enrollment: 'ALL',
    courseId: undefined,
    dateFrom: '',
    dateTo: '',
    page: 1,
    limit: 20,
    sortBy: 'created_at',
    sortOrder: 'desc',
  })

  // State for order data
  const [orders, setOrders] = useState<AdminPaymentOrder[]>([])
  const [pagination, setPagination] = useState<PaginationInfo>({
    page: 1,
    limit: 20,
    total: 0,
    totalPages: 1,
  })
  const [loading, setLoading] = useState<boolean>(true)
  const [exporting, setExporting] = useState<boolean>(false)
  const [error, setError] = useState<string | null>(null)

  // Selection state
  const [selectedOrderIds, setSelectedOrderIds] = useState<Set<string>>(new Set())

  // State for detail modal
  const [detailModal, setDetailModal] = useState<{
    isOpen: boolean
    order: AdminPaymentOrder | null
    loading: boolean
  }>({
    isOpen: false,
    order: null,
    loading: false,
  })

  // State for toast
  const [toast, setToast] = useState<{ type: 'success' | 'error'; message: string } | null>(null)

  const showToast = (type: 'success' | 'error', message: string) => {
    setToast({ type, message })
    setTimeout(() => setToast(null), 4000)
  }

  // Load orders from backend API (courses + ebooks + workshops)
  const loadOrders = useCallback(async () => {
    try {
      setLoading(true)
      setError(null)
      const refresh = async () => (await refreshSession()).accessToken

      const includeCourse = filters.productType === 'ALL' || filters.productType === 'course'
      const includeEbook = filters.productType === 'ALL' || filters.productType === 'ebook'
      const includeWorkshop = filters.productType === 'ALL' || filters.productType === 'workshop'

      // If filtering only courses, preserve server-side pagination directly
      if (filters.productType === 'course') {
        const ordersResult = await paymentApi.getOrders(filters, accessToken, refresh)
        setOrders(ordersResult.items.map((item) => ({ ...item, productType: 'course' as const })))
        setPagination(ordersResult)
        setSelectedOrderIds(new Set())
        return
      }

      const [courseOrders, ebookOrders, workshopOrders] = await Promise.all([
        includeCourse
          ? paymentApi
              .getOrders({ ...filters, page: 1, limit: 200 }, accessToken, refresh)
              .then((res) => res.items.map((item) => ({ ...item, productType: 'course' as const })))
              .catch(() => [] as AdminPaymentOrder[])
          : Promise.resolve([] as AdminPaymentOrder[]),
        includeEbook
          ? ebookApi
              .listAdminOrders(accessToken, refresh)
              .then((rows) => rows.map(mapEbookOrder))
              .catch(() => [] as AdminPaymentOrder[])
          : Promise.resolve([] as AdminPaymentOrder[]),
        includeWorkshop
          ? (async () => {
              try {
                const wsApi = createAdminWorkshopApi(accessToken, refresh)
                const workshops = await wsApi.list()
                const lists = await Promise.all(
                  workshops.map((w) =>
                    wsApi
                      .registrations(w.id)
                      .then((regs) => regs.map((r) => mapWorkshopRegistration(r, w.title)))
                      .catch(() => [] as AdminPaymentOrder[])
                  )
                )
                return lists.flat()
              } catch {
                return [] as AdminPaymentOrder[]
              }
            })()
          : Promise.resolve([] as AdminPaymentOrder[]),
      ])

      const query = filters.search.trim().toLowerCase()
      const fromTs = filters.dateFrom ? Date.parse(filters.dateFrom) : NaN
      const toTs = filters.dateTo ? Date.parse(filters.dateTo) + 86_400_000 : NaN

      const merged = [...courseOrders, ...ebookOrders, ...workshopOrders].filter((order) => {
        if (filters.status !== 'ALL' && order.status !== filters.status) return false
        if (filters.enrollment === 'has_enrollment' && !order.enrollmentStatus) return false
        if (filters.enrollment === 'missing_enrollment' && order.enrollmentStatus) return false
        if (query) {
          const hay = [
            order.orderId,
            order.studentName,
            order.studentEmail,
            order.courseTitle,
            order.transferContent,
          ]
            .join(' ')
            .toLowerCase()
          if (!hay.includes(query)) return false
        }
        const createdTs = Date.parse(order.createdAt)
        if (Number.isFinite(fromTs) && createdTs < fromTs) return false
        if (Number.isFinite(toTs) && createdTs >= toTs) return false
        return true
      })

      const dir = filters.sortOrder === 'asc' ? 1 : -1
      merged.sort((a, b) => {
        switch (filters.sortBy) {
          case 'amount':
            return (a.amount - b.amount) * dir
          case 'student_name':
            return a.studentName.localeCompare(b.studentName, 'vi') * dir
          case 'course_title':
            return a.courseTitle.localeCompare(b.courseTitle, 'vi') * dir
          case 'paid_at':
            return ((Date.parse(a.paidAt ?? '') || 0) - (Date.parse(b.paidAt ?? '') || 0)) * dir
          case 'created_at':
          default:
            return (Date.parse(a.createdAt) - Date.parse(b.createdAt)) * dir
        }
      })

      const total = merged.length
      const totalPages = Math.max(1, Math.ceil(total / filters.limit))
      const safePage = Math.min(filters.page, totalPages)
      const start = (safePage - 1) * filters.limit
      setOrders(merged.slice(start, start + filters.limit))
      setPagination({ page: safePage, limit: filters.limit, total, totalPages })
      setSelectedOrderIds(new Set())
    } catch (err: unknown) {
      const errMsg = err instanceof Error ? err.message : 'Lỗi kết nối máy chủ'
      setError(errMsg)
      setOrders([])
      setPagination({ page: 1, limit: 20, total: 0, totalPages: 1 })
      setSelectedOrderIds(new Set())
    } finally {
      setLoading(false)
    }
  }, [accessToken, filters, refreshSession])

  // Fetch orders: immediate on page/filter change, debounced only on search input typing
  const isFirstMount = useRef(true)
  const prevSearchRef = useRef(filters.search)

  useEffect(() => {
    if (isFirstMount.current) {
      isFirstMount.current = false
      void loadOrders()
      return
    }

    const searchChanged = prevSearchRef.current !== filters.search
    prevSearchRef.current = filters.search

    if (searchChanged) {
      const timer = setTimeout(() => {
        void loadOrders()
      }, 300)
      return () => clearTimeout(timer)
    }

    void loadOrders()
  }, [loadOrders, filters.search])

  // Handle filter changes
  const handleFilterChange = useCallback((updates: Partial<PaymentFilterState>) => {
    setFilters((prev) => ({ ...prev, ...updates }))
  }, [])

  // Handle page change
  const handlePageChange = useCallback((newPage: number) => {
    setFilters((prev) => ({ ...prev, page: newPage }))
  }, [])

  // Handle page size change
  const handlePageSizeChange = useCallback((newLimit: number) => {
    setFilters((prev) => ({ ...prev, limit: newLimit, page: 1 }))
  }, [])

  // Handle view detail
  const loadOrderDetail = useCallback(async (
    orderId: string,
    fallbackOrder: AdminPaymentOrder | null = null
  ) => {
    if (fallbackOrder && fallbackOrder.productType && fallbackOrder.productType !== 'course') {
      setDetailModal({ isOpen: true, order: fallbackOrder, loading: false })
      return
    }
    setDetailModal({ isOpen: true, order: fallbackOrder, loading: true })
    try {
      const detailedOrder = await paymentApi.getOrderDetail(
        orderId,
        accessToken,
        async () => (await refreshSession()).accessToken
      )
      if (new URLSearchParams(window.location.search).get('orderId') === orderId) {
        setDetailModal({ isOpen: true, order: detailedOrder, loading: false })
      }
    } catch {
      if (new URLSearchParams(window.location.search).get('orderId') === orderId) {
        setDetailModal({ isOpen: true, order: fallbackOrder, loading: false })
      }
    }
  }, [accessToken, refreshSession])

  const handleViewDetail = useCallback((order: AdminPaymentOrder) => {
    const url = new URL(window.location.href)
    url.searchParams.set('orderId', order.orderId)
    window.history.replaceState({}, '', url.toString())
    void loadOrderDetail(order.orderId, order)
  }, [loadOrderDetail])

  const handleCloseDetail = useCallback(() => {
    setDetailModal({ isOpen: false, order: null, loading: false })
    const url = new URL(window.location.href)
    if (url.searchParams.has('orderId')) {
      url.searchParams.delete('orderId')
      window.history.replaceState({}, '', url.toString())
    }
  }, [])

  // Auto-open modal if orderId is in URL query
  const handledInitialOrderIdRef = useRef(false)
  useEffect(() => {
    if (handledInitialOrderIdRef.current || !accessToken) return
    const urlParams = new URLSearchParams(window.location.search)
    const targetOrderId = urlParams.get('orderId')
    if (!targetOrderId) return

    handledInitialOrderIdRef.current = true
    const found = orders.find((o) => o.orderId === targetOrderId)
    if (found) {
      queueMicrotask(() => void loadOrderDetail(targetOrderId, found))
    } else {
      queueMicrotask(() => void loadOrderDetail(targetOrderId))
    }
  }, [accessToken, loadOrderDetail, orders])

  // Handle selection
  const handleSelectAll = useCallback((checked: boolean) => {
    if (checked) {
      setSelectedOrderIds(new Set(orders.map((o) => o.orderId)))
    } else {
      setSelectedOrderIds(new Set())
    }
  }, [orders])

  const handleSelectOrder = useCallback((orderId: string, checked: boolean) => {
    setSelectedOrderIds((prev) => {
      const next = new Set(prev)
      if (checked) next.add(orderId)
      else next.delete(orderId)
      return next
    })
  }, [])

  const handleExportData = async () => {
    try {
      setExporting(true)
      let ordersToExport: AdminPaymentOrder[] = []

      // If specific orders are selected, export those
      if (selectedOrderIds.size > 0) {
        ordersToExport = orders.filter((o) => selectedOrderIds.has(o.orderId))
      } else {
        // Otherwise fetch all matching orders using current filters (up to 1000 items)
        const res = await paymentApi.getOrders(
          { ...filters, page: 1, limit: 1000 },
          accessToken,
          async () => (await refreshSession()).accessToken
        )
        ordersToExport = res.items
      }

      if (ordersToExport.length === 0) {
        showToast('error', 'Không có dữ liệu đơn hàng nào để xuất.')
        return
      }

      paymentApi.exportOrdersToCsv(ordersToExport)
      showToast('success', `Đã xuất thành công ${ordersToExport.length} đơn hàng ra file CSV!`)
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Không thể xuất dữ liệu'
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

  const hasData = orders.length > 0

  return (
    <div className="payment-management-page-container">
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
      <Sidebar activeTab="thanh_toan" onTabChange={navigateAdmin} />

      {/* Main Content Area */}
      <div className="payment-management-main-wrapper">
        {/* Top Header */}
        <TopHeader currentPage="Quản lý thanh toán" />

        {/* Page Content */}
        <main className="payment-management-content">
          {/* API error banner (Trạng thái 2 – Lỗi tải dữ liệu) */}
          {error && (
            <div className="api-error-banner">
              <div className="error-banner-left">
                <AlertTriangle size={20} className="warning-note-icon" />
                <div>
                  <strong>Không tải được danh sách đơn hàng:</strong> {error}
                </div>
              </div>
              <div className="error-banner-actions">
                <button
                  type="button"
                  className="btn-banner-action"
                  onClick={() => {
                    void loadOrders()
                  }}
                  disabled={loading}
                >
                  <RefreshCw size={13} style={{ display: 'inline', marginRight: '4px' }} />
                  Thử lại
                </button>
              </div>
            </div>
          )}

          {/* Page Header */}
          <div className="page-header">
            <div className="page-header-content">
              <h1>Quản lý thanh toán</h1>
              <p>
                Theo dõi đơn hàng, kiểm tra giao dịch và quản lý trạng thái thanh toán khóa học, ebook, workshop.
              </p>
            </div>
            <button
              type="button"
              className="btn-export"
              onClick={() => {
                void handleExportData()
              }}
              disabled={loading || exporting}
            >
              <Download size={16} />
              <span>{exporting ? 'Đang xuất dữ liệu…' : 'Xuất dữ liệu'}</span>
            </button>
          </div>

          {/* Search & Filter Bar */}
          <OrderFilterBar
            filters={filters}
            onFilterChange={handleFilterChange}
          />

          {/* Table Section */}
          <div className="table-section">
            <div className="table-header">
              <h2>Danh sách đơn hàng thanh toán</h2>
            </div>

            {/* Order Data Table */}
            <OrderTable
              orders={orders}
              loading={loading}
              onViewDetail={handleViewDetail}
              onSelectAll={handleSelectAll}
              onSelectOrder={handleSelectOrder}
              selectedOrderIds={selectedOrderIds}
            />
          </div>

          {/* Table Footer: Pagination */}
          {!error && !loading && hasData && (
            <OrderPagination
              pagination={pagination}
              onPageChange={handlePageChange}
              onPageSizeChange={handlePageSizeChange}
            />
          )}
        </main>
      </div>

      {/* Order Detail Modal */}
      <OrderDetailModal
        isOpen={detailModal.isOpen}
        order={detailModal.order}
        loading={detailModal.loading}
        onClose={handleCloseDetail}
      />
    </div>
  )
}

export default QuanLyThanhToanPage
