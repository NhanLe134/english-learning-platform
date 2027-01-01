import { useCallback, useEffect, useState, type ChangeEvent, type FormEvent } from 'react'
import {
  AlertCircle,
  BookOpen,
  CheckCircle2,
  Edit3,
  Image as ImageIcon,
  LoaderCircle,
  Plus,
  Trash2,
  X,
} from 'lucide-react'
import { useAuth } from '../auth/auth-context'
import { uploadImageFile } from '../../services/uploadApi'
import { Sidebar } from '../quan_ly_nguoi_dung/components/Sidebar'
import { ConfirmModal } from '../daily-word/components/ConfirmModal'
import { TopHeader } from '../quan_ly_nguoi_dung/components/TopHeader'
import {
  ebookApi,
  type AdminEbookOrderDetail,
  type EbookRecord,
  type EbookStatus,
} from './ebookApi'
import {
  btnPrimary,
  btnSecondary,
  inputClass,
  labelClass,
  modalOverlay,
  textareaClass,
} from '../quan_ly_workshop/ui'
import '../quan_ly_nguoi_dung/quan_ly_nguoi_dung.css'

const purchaseTimeFormatter = new Intl.DateTimeFormat('vi-VN', {
  day: '2-digit',
  month: '2-digit',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  hour12: false,
  timeZone: 'Asia/Ho_Chi_Minh',
})

/** Purchase time as "HH:mm dd/MM/yyyy" (Vietnam time, no seconds). */
function formatPurchaseTime(value: string | null): string {
  if (!value) return '—'
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? '—' : purchaseTimeFormatter.format(date)
}

export function AdminEbooksPage() {
  const { accessToken, refreshSession } = useAuth()
  const [tab, setTab] = useState<'ebooks' | 'orders'>('ebooks')
  const [ebooks, setEbooks] = useState<EbookRecord[]>([])
  const [orders, setOrders] = useState<AdminEbookOrderDetail[]>([])
  const [loading, setLoading] = useState(false)
  const [banner, setBanner] = useState<{ type: 'success' | 'error'; text: string } | null>(null)

  const [editing, setEditing] = useState<EbookRecord | null | 'new'>(null)
  const [deleteTarget, setDeleteTarget] = useState<EbookRecord | null>(null)
  const [deleting, setDeleting] = useState(false)
  const [deleteError, setDeleteError] = useState('')
  const [title, setTitle] = useState('')
  const [description, setDescription] = useState('')
  const [coverUrl, setCoverUrl] = useState('')
  const [fileUrl, setFileUrl] = useState('')
  const [price, setPrice] = useState('0')
  const [status, setStatus] = useState<EbookStatus>('published')
  const [uploadingCover, setUploadingCover] = useState(false)
  const [uploadingPdf, setUploadingPdf] = useState(false)
  const [saving, setSaving] = useState(false)

  const refreshToken = useCallback(async () => (await refreshSession()).accessToken, [refreshSession])

  const loadData = useCallback(async () => {
    if (!accessToken) return
    setLoading(true)
    try {
      const [list, orderList] = await Promise.all([
        ebookApi.listAdmin(accessToken, refreshToken),
        ebookApi.listAdminOrders(accessToken, refreshToken),
      ])
      setEbooks(list)
      setOrders(orderList)
    } catch (err) {
      setBanner({
        type: 'error',
        text: err instanceof Error ? err.message : 'Không tải được dữ liệu Ebook.',
      })
    } finally {
      setLoading(false)
    }
  }, [accessToken, refreshToken])

  useEffect(() => {
    void loadData()
  }, [loadData])

  const openCreate = () => {
    setEditing('new')
    setTitle('')
    setDescription('')
    setCoverUrl('')
    setFileUrl('')
    setPrice('0')
    setStatus('published')
  }

  const openEdit = (item: EbookRecord) => {
    setEditing(item)
    setTitle(item.title)
    setDescription(item.description ?? '')
    setCoverUrl(item.cover_url ?? '')
    setFileUrl(item.file_url ?? '')
    setPrice(String(item.price))
    setStatus(item.status)
  }

  const handleCoverUpload = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    setUploadingCover(true)
    setBanner(null)
    try {
      const uploaded = await uploadImageFile(file, accessToken, refreshToken, 'ebooks')
      setCoverUrl(uploaded.url)
    } catch (err) {
      setBanner({
        type: 'error',
        text: err instanceof Error ? err.message : 'Không tải được ảnh bìa lên Cloudinary.',
      })
    } finally {
      setUploadingCover(false)
    }
  }

  const handlePdfUpload = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    setUploadingPdf(true)
    setBanner(null)
    try {
      const uploaded = await ebookApi.uploadEbookPdf(file, accessToken, refreshToken)
      setFileUrl(uploaded.file_url)
      setBanner({ type: 'success', text: `Đã tải file PDF lên Supabase Storage (${uploaded.storage_path}).` })
    } catch (err) {
      setBanner({
        type: 'error',
        text: err instanceof Error ? err.message : 'Không tải được file PDF lên Supabase Storage.',
      })
    } finally {
      setUploadingPdf(false)
    }
  }

  const handleSave = async (e: FormEvent) => {
    e.preventDefault()
    if (!title.trim()) {
      setBanner({ type: 'error', text: 'Vui lòng nhập tên Ebook.' })
      return
    }
    setSaving(true)
    setBanner(null)
    try {
      const payload = {
        title: title.trim(),
        description: description.trim() || null,
        cover_url: coverUrl.trim() || null,
        file_url: fileUrl.trim() || null,
        price: Math.max(0, Number(price) || 0),
        status,
      }
      if (editing === 'new') {
        await ebookApi.createAdmin(payload, accessToken, refreshToken)
        setBanner({ type: 'success', text: 'Đã thêm Ebook mới.' })
      } else if (editing) {
        await ebookApi.updateAdmin(editing.id, payload, accessToken, refreshToken)
        setBanner({ type: 'success', text: 'Đã cập nhật Ebook.' })
      }
      setEditing(null)
      await loadData()
    } catch (err) {
      setBanner({
        type: 'error',
        text: err instanceof Error ? err.message : 'Không lưu được Ebook.',
      })
    } finally {
      setSaving(false)
    }
  }

  const handleDelete = async () => {
    if (!deleteTarget || deleting) return
    setDeleting(true)
    setDeleteError('')
    try {
      await ebookApi.deleteAdmin(deleteTarget.id, accessToken, refreshToken)
      setDeleteTarget(null)
      setBanner({ type: 'success', text: 'Đã xóa Ebook.' })
      await loadData()
    } catch (err) {
      setDeleteError(err instanceof Error ? err.message : 'Không xóa được Ebook.')
    } finally {
      setDeleting(false)
    }
  }



  return (
    <div className="user-management-page-container">
      <Sidebar activeTab="quan_ly_ebook" />

      <div className="user-management-main-wrapper">
        <TopHeader currentPage="Quản lý Ebook" />

        <main className="min-h-screen bg-white px-8 py-8">
          {/* Tiêu đề + hành động chính */}
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div>
              <h1 className="text-2xl font-bold text-ink-900">Quản lý Ebook</h1>
              
            </div>
            <button type="button" onClick={openCreate} className={btnPrimary}>
              <Plus size={14} />
              Thêm Ebook
            </button>
          </div>

          {banner && (
            <div
              role={banner.type === 'error' ? 'alert' : 'status'}
              className={`mt-5 flex items-center justify-between rounded-lg border px-4 py-3 text-xs font-medium ${
                banner.type === 'success'
                  ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                  : 'border-rose-200 bg-rose-50 text-rose-700'
              }`}
            >
              <span className="flex items-center gap-2">
                {banner.type === 'success' ? <CheckCircle2 size={15} /> : <AlertCircle size={15} />}
                {banner.text}
              </span>
              <button type="button" onClick={() => setBanner(null)} className="cursor-pointer" aria-label="Đóng thông báo">
                <X size={15} />
              </button>
            </div>
          )}

          {/* Tabs */}
          <div className="mt-6 flex gap-6 border-b border-slate-200">
            {([
              ['ebooks', `Danh sách Ebook (${ebooks.length})`],
              ['orders', `Đơn hàng Ebook `],
            ] as const).map(([value, label]) => (
              <button
                key={value}
                type="button"
                onClick={() => setTab(value)}
                className={`-mb-px inline-flex items-center gap-2 border-b-2 pb-2.5 text-[13px] font-semibold transition-colors duration-150 cursor-pointer ${
                  tab === value ? 'border-brand-600 text-ink-900' : 'border-transparent text-slate-500 hover:text-slate-900'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          {loading ? (
            <div className="flex items-center justify-center gap-2 py-12 text-xs text-ink-500">
              <LoaderCircle className="size-4 animate-spin" /> Đang tải…
            </div>
          ) : tab === 'ebooks' ? (
            <div className="mt-5 grid grid-cols-1 gap-4 md:grid-cols-2">
              {ebooks.map((item) => (
                <article key={item.id} className="flex gap-4 rounded-xl border border-slate-200 bg-white p-4">
                  <div className="flex h-28 w-20 shrink-0 items-center justify-center overflow-hidden rounded-lg bg-slate-100">
                    {item.cover_url ? (
                      <img src={item.cover_url} alt={item.title} className="h-full w-full object-cover" />
                    ) : (
                      <BookOpen className="size-6 text-slate-400" />
                    )}
                  </div>
                  <div className="min-w-0 flex-1 space-y-1.5">
                    <div className="flex items-start justify-between gap-2">
                      <h3 className="truncate text-sm font-semibold text-ink-900">{item.title}</h3>
                      <span className="shrink-0 rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-bold uppercase text-slate-600">
                        {item.status}
                      </span>
                    </div>
                    <p className="line-clamp-2 text-xs text-ink-500">{item.description || 'Chưa có mô tả.'}</p>
                    <p className="text-[13px] font-bold text-brand-600">
                      {item.price === 0 ? 'Miễn phí' : `${item.price.toLocaleString('vi-VN')}đ`}
                    </p>
                    <div className="flex items-center gap-2 pt-1">
                      <button type="button" onClick={() => openEdit(item)} className={btnSecondary}>
                        <Edit3 size={13} /> Sửa
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setDeleteError('')
                          setDeleteTarget(item)
                        }}
                        className={`${btnSecondary} hover:border-rose-200 hover:bg-rose-50 hover:text-rose-600`}
                      >
                        <Trash2 size={13} /> Xóa
                      </button>
                    </div>
                  </div>
                </article>
              ))}
              {ebooks.length === 0 && (
                <p className="col-span-full py-10 text-center text-xs text-ink-400">
                  Chưa có Ebook nào. Nhấn &quot;Thêm Ebook&quot; để bắt đầu.
                </p>
              )}
            </div>
          ) : (
            <div className="mt-4 overflow-x-auto">
              <table className="w-full min-w-[640px] text-left text-sm">
                <thead className="border-y border-slate-200 bg-slate-50/70 text-[11px] font-semibold uppercase tracking-wide text-ink-500">
                  <tr>
                    <th className="px-5 py-3">Người mua</th>
                    <th className="px-4 py-3">Ebook</th>
                    <th className="px-4 py-3">Số tiền</th>
                    <th className="px-4 py-3">Trạng thái</th>
                    <th className="px-4 py-3">Thời gian</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 border-b border-slate-200">
                  {orders.map((order) => (
                    <tr key={order.id} className="transition-colors hover:bg-slate-50/60">
                      <td className="px-5 py-4">
                        <p className="font-semibold text-ink-900">{order.student_name}</p>
                        <p className="text-xs text-ink-500">{order.student_email}</p>
                      </td>
                      <td className="px-4 py-4 text-xs font-medium text-ink-900">{order.ebook_title}</td>
                      <td className="px-4 py-4 text-[13px] font-bold text-ink-900">
                        {order.amount === 0 ? 'Miễn phí' : `${order.amount.toLocaleString('vi-VN')}đ`}
                      </td>
                      <td className="px-4 py-4">
                        <span
                          className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold ${
                            order.status === 'paid' ? 'bg-emerald-50 text-emerald-700' : 'bg-amber-50 text-amber-700'
                          }`}
                        >
                          {order.status === 'paid' ? 'Đã thanh toán' : 'Chờ xác nhận'}
                        </span>
                      </td>
                      <td className="whitespace-nowrap px-4 py-4 text-xs text-ink-700">
                        {formatPurchaseTime(order.paid_at)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </main>
      </div>

      {deleteTarget && (
        <dialog
          ref={dialog => { if (dialog && !dialog.open) dialog.showModal() }}
          aria-label="Xác nhận xóa Ebook"
          className="bg-transparent p-0 break-words backdrop:bg-transparent"
          onCancel={event => {
            event.preventDefault()
            if (!deleting) setDeleteTarget(null)
          }}
        >
          <ConfirmModal
            open
            danger
            title="Xác nhận xóa Ebook"
            message={`Bạn có chắc muốn xóa Ebook “${deleteTarget.title}”? Các đơn hàng liên quan cũng sẽ bị xóa. Thao tác này không thể hoàn tác.`}
            confirmLabel="Xóa Ebook"
            loading={deleting}
            error={deleteError}
            onCancel={() => setDeleteTarget(null)}
            onConfirm={() => void handleDelete()}
          />
        </dialog>
      )}

      {editing && (
        <div className={modalOverlay} role="dialog" aria-modal="true" aria-labelledby="ebook-form-title">
          <form onSubmit={(e) => void handleSave(e)} className="max-h-[90vh] w-full max-w-3xl space-y-3.5 overflow-y-auto rounded-xl border border-slate-200 bg-white p-6 shadow-2xl">
            <div className="flex items-center justify-between">
              <h2 id="ebook-form-title" className="text-base font-bold text-ink-900">
                {editing === 'new' ? 'Thêm Ebook mới' : 'Chỉnh sửa Ebook'}
              </h2>
              <button
                type="button"
                onClick={() => setEditing(null)}
                className="cursor-pointer rounded p-1 hover:bg-slate-100"
                aria-label="Đóng"
              >
                <X className="size-4" />
              </button>
            </div>

            <div>
              <label className={labelClass}>Tên Ebook *</label>
              <input type="text" required value={title} onChange={(e) => setTitle(e.target.value)} className={inputClass} />
            </div>

            <div>
              <label className={labelClass}>Mô tả</label>
              <textarea rows={3} value={description} onChange={(e) => setDescription(e.target.value)} className={textareaClass} />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className={labelClass}>Giá (0 = Miễn phí)</label>
                <input type="number" min={0} value={price} onChange={(e) => setPrice(e.target.value)} className={inputClass} />
              </div>
              <div>
                <label className={labelClass}>Trạng thái</label>
                <select value={status} onChange={(e) => setStatus(e.target.value as EbookStatus)} className={inputClass}>
                  <option value="published">Công khai </option>
                  <option value="draft">Nháp </option>
                  <option value="hidden">Ẩn </option>
                </select>
              </div>
            </div>

            <div>
              <div className="mb-1 flex items-center justify-between">
                <label className="text-[12px] font-semibold text-ink-700">URL ảnh bìa</label>
                <label className="inline-flex cursor-pointer items-center gap-1 text-[11px] font-semibold text-brand-600 hover:text-brand-700">
                  {uploadingCover ? <LoaderCircle className="size-3 animate-spin" /> : <ImageIcon className="size-3" />}
                  Tải ảnh từ máy
                  <input
                    type="file"
                    accept="image/jpeg,image/png,image/webp,image/gif"
                    className="hidden"
                    onChange={(e) => void handleCoverUpload(e)}
                  />
                </label>
              </div>
              <input
                type="url"
                value={coverUrl}
                onChange={(e) => setCoverUrl(e.target.value)}
                placeholder="https://..."
                className={inputClass}
              />
            </div>

            <div>
              <div className="mb-1 flex items-center justify-between">
                <label className="text-[12px] font-semibold text-ink-700">File Ebook</label>
                <label className="inline-flex cursor-pointer items-center gap-1 text-[11px] font-semibold text-brand-600 hover:text-brand-700">
                  {uploadingPdf ? <LoaderCircle className="size-3 animate-spin" /> : <Plus className="size-3" />}
                  {uploadingPdf ? 'Đang tải PDF...' : 'Tải file PDF (tối đa 50MB)'}
                  <input
                    type="file"
                    accept="application/pdf,.pdf"
                    disabled={uploadingPdf}
                    className="hidden"
                    onChange={(e) => void handlePdfUpload(e)}
                  />
                </label>
              </div>
              <input
                type="text"
                value={fileUrl}
                onChange={(e) => setFileUrl(e.target.value)}
                placeholder="supabase://ebooks/... hoặc https://..."
                className={inputClass}
              />
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setEditing(null)} className={btnSecondary}>
                Hủy
              </button>
              <button type="submit" disabled={saving} className={btnPrimary}>
                {saving && <LoaderCircle className="size-3.5 animate-spin" />}
                Lưu Ebook
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  )
}
