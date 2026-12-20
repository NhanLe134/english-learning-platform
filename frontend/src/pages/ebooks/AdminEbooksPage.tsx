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
import { TopHeader } from '../quan_ly_nguoi_dung/components/TopHeader'
import {
  ebookApi,
  type AdminEbookOrderDetail,
  type EbookRecord,
  type EbookStatus,
} from './ebookApi'

export function AdminEbooksPage() {
  const { accessToken, refreshSession } = useAuth()
  const [tab, setTab] = useState<'ebooks' | 'orders'>('ebooks')
  const [ebooks, setEbooks] = useState<EbookRecord[]>([])
  const [orders, setOrders] = useState<AdminEbookOrderDetail[]>([])
  const [loading, setLoading] = useState(false)
  const [banner, setBanner] = useState<{ type: 'success' | 'error'; text: string } | null>(null)

  const [editing, setEditing] = useState<EbookRecord | null | 'new'>(null)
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

  const handleDelete = async (item: EbookRecord) => {
    if (!window.confirm(`Bạn có chắc muốn xóa Ebook "${item.title}"?`)) return
    try {
      await ebookApi.deleteAdmin(item.id, accessToken, refreshToken)
      setBanner({ type: 'success', text: 'Đã xóa Ebook.' })
      await loadData()
    } catch (err) {
      setBanner({
        type: 'error',
        text: err instanceof Error ? err.message : 'Không xóa được Ebook.',
      })
    }
  }

  const handleConfirmOrder = async (order: AdminEbookOrderDetail) => {
    try {
      const res = await ebookApi.confirmOrderAdmin(order.id, accessToken, refreshToken)
      setBanner({
        type: 'success',
        text: `Đã xác nhận đơn hàng & cấp quyền vĩnh viễn${res.email_sent ? ' (đã gửi email cho học viên).' : '.'}`,
      })
      await loadData()
    } catch (err) {
      setBanner({
        type: 'error',
        text: err instanceof Error ? err.message : 'Không xác nhận được đơn hàng.',
      })
    }
  }

  return (
    <div className="flex min-h-screen bg-[#F7F8FA] text-[#17181C]">
      <Sidebar activeTab="quan_ly_ebook" />
      <div className="flex min-w-0 flex-1 flex-col">
        <TopHeader />
        <main className="mx-auto w-full max-w-6xl space-y-5 p-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h1 className="text-xl font-extrabold">Quản lý Ebook</h1>
              <p className="text-xs text-[#6B7076]">
                Thêm, sửa, xóa Ebook miễn phí / có phí và xác nhận đơn mua Ebook.
              </p>
            </div>
            <button
              type="button"
              onClick={openCreate}
              className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-xl bg-[#C8102E] px-4 text-xs font-bold text-white hover:bg-[#A60D26]"
            >
              <Plus className="size-4" />
              Thêm Ebook
            </button>
          </div>

          {banner && (
            <div
              className={`flex items-center justify-between rounded-xl border px-4 py-2.5 text-xs font-medium ${
                banner.type === 'success'
                  ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                  : 'border-rose-200 bg-rose-50 text-rose-700'
              }`}
            >
              <span className="flex items-center gap-2">
                {banner.type === 'success' ? (
                  <CheckCircle2 className="size-4" />
                ) : (
                  <AlertCircle className="size-4" />
                )}
                {banner.text}
              </span>
              <button type="button" onClick={() => setBanner(null)} className="cursor-pointer">
                <X className="size-4" />
              </button>
            </div>
          )}

          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => setTab('ebooks')}
              className={`cursor-pointer rounded-xl border px-4 py-2 text-xs font-bold ${
                tab === 'ebooks'
                  ? 'border-[#C8102E] bg-[#C8102E] text-white'
                  : 'border-[#E5E7EB] bg-white text-[#3D4046]'
              }`}
            >
              Danh sách Ebook ({ebooks.length})
            </button>
            <button
              type="button"
              onClick={() => setTab('orders')}
              className={`cursor-pointer rounded-xl border px-4 py-2 text-xs font-bold ${
                tab === 'orders'
                  ? 'border-[#C8102E] bg-[#C8102E] text-white'
                  : 'border-[#E5E7EB] bg-white text-[#3D4046]'
              }`}
            >
              Đơn hàng Ebook ({orders.length})
            </button>
          </div>

          {loading ? (
            <div className="flex items-center justify-center gap-2 py-12 text-xs text-[#6B7076]">
              <LoaderCircle className="size-4 animate-spin" /> Đang tải…
            </div>
          ) : tab === 'ebooks' ? (
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              {ebooks.map((item) => (
                <article
                  key={item.id}
                  className="flex gap-4 rounded-2xl border border-[#E5E7EB] bg-white p-4"
                >
                  <div className="flex h-28 w-20 shrink-0 items-center justify-center overflow-hidden rounded-lg bg-slate-100">
                    {item.cover_url ? (
                      <img
                        src={item.cover_url}
                        alt={item.title}
                        className="h-full w-full object-cover"
                      />
                    ) : (
                      <BookOpen className="size-6 text-slate-400" />
                    )}
                  </div>
                  <div className="min-w-0 flex-1 space-y-1.5">
                    <div className="flex items-start justify-between gap-2">
                      <h3 className="truncate text-sm font-extrabold">{item.title}</h3>
                      <span className="shrink-0 rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-bold uppercase text-slate-600">
                        {item.status}
                      </span>
                    </div>
                    <p className="line-clamp-2 text-xs text-[#6B7076]">
                      {item.description || 'Chưa có mô tả.'}
                    </p>
                    <p className="text-xs font-bold text-[#C8102E]">
                      {item.price === 0 ? 'Miễn phí' : `${item.price.toLocaleString('vi-VN')}đ`}
                    </p>
                    <div className="flex items-center gap-2 pt-1">
                      <button
                        type="button"
                        onClick={() => openEdit(item)}
                        className="inline-flex h-7 cursor-pointer items-center gap-1 rounded-lg border border-[#E5E7EB] px-2.5 text-[11px] font-semibold hover:border-[#C8102E] hover:text-[#C8102E]"
                      >
                        <Edit3 className="size-3" /> Sửa
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleDelete(item)}
                        className="inline-flex h-7 cursor-pointer items-center gap-1 rounded-lg border border-[#E5E7EB] px-2.5 text-[11px] font-semibold text-rose-600 hover:bg-rose-50"
                      >
                        <Trash2 className="size-3" /> Xóa
                      </button>
                    </div>
                  </div>
                </article>
              ))}
              {ebooks.length === 0 && (
                <p className="col-span-full py-10 text-center text-xs text-[#9CA3AF]">
                  Chưa có Ebook nào. Nhấn &quot;Thêm Ebook&quot; để bắt đầu.
                </p>
              )}
            </div>
          ) : (
            <div className="overflow-x-auto rounded-2xl border border-[#E5E7EB] bg-white">
              <table className="w-full min-w-[640px] text-left text-xs">
                <thead className="border-b border-[#E5E7EB] bg-[#F9FAFB] text-[#6B7076]">
                  <tr>
                    <th className="px-4 py-3 font-bold">Học viên</th>
                    <th className="px-4 py-3 font-bold">Ebook</th>
                    <th className="px-4 py-3 font-bold">Số tiền</th>
                    <th className="px-4 py-3 font-bold">Trạng thái</th>
                    <th className="px-4 py-3 text-right font-bold">Thao tác</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#F3F4F6]">
                  {orders.map((order) => (
                    <tr key={order.id}>
                      <td className="px-4 py-3">
                        <p className="font-bold">{order.student_name}</p>
                        <p className="text-[11px] text-[#6B7076]">{order.student_email}</p>
                      </td>
                      <td className="px-4 py-3 font-semibold">{order.ebook_title}</td>
                      <td className="px-4 py-3 font-bold">
                        {order.amount === 0
                          ? 'Miễn phí'
                          : `${order.amount.toLocaleString('vi-VN')}đ`}
                      </td>
                      <td className="px-4 py-3">
                        <span
                          className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold ${
                            order.status === 'paid'
                              ? 'bg-emerald-50 text-emerald-700'
                              : 'bg-amber-50 text-amber-700'
                          }`}
                        >
                          {order.status === 'paid' ? 'Đã thanh toán' : 'Chờ xác nhận'}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-right">
                        {order.status !== 'paid' && (
                          <button
                            type="button"
                            onClick={() => void handleConfirmOrder(order)}
                            className="inline-flex h-8 cursor-pointer items-center gap-1 rounded-lg bg-[#C8102E] px-3 text-[11px] font-bold text-white hover:bg-[#A60D26]"
                          >
                            Xác nhận &amp; Cấp quyền
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </main>
      </div>

      {editing && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
          <form
            onSubmit={(e) => void handleSave(e)}
            className="w-full max-w-lg space-y-3.5 rounded-2xl bg-white p-6 shadow-2xl"
          >
            <div className="flex items-center justify-between">
              <h2 className="text-base font-extrabold">
                {editing === 'new' ? 'Thêm Ebook mới' : 'Chỉnh sửa Ebook'}
              </h2>
              <button
                type="button"
                onClick={() => setEditing(null)}
                className="cursor-pointer rounded p-1 hover:bg-slate-100"
              >
                <X className="size-4" />
              </button>
            </div>

            <div>
              <label className="mb-1 block text-xs font-bold">Tên Ebook *</label>
              <input
                type="text"
                required
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                className="h-9 w-full rounded-lg border border-[#E5E7EB] px-3 text-xs outline-none focus:border-[#C8102E]"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-bold">Mô tả</label>
              <textarea
                rows={3}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                className="w-full rounded-lg border border-[#E5E7EB] px-3 py-2 text-xs outline-none focus:border-[#C8102E]"
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="mb-1 block text-xs font-bold">Giá (0 = Miễn phí)</label>
                <input
                  type="number"
                  min={0}
                  value={price}
                  onChange={(e) => setPrice(e.target.value)}
                  className="h-9 w-full rounded-lg border border-[#E5E7EB] px-3 text-xs outline-none focus:border-[#C8102E]"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-bold">Trạng thái</label>
                <select
                  value={status}
                  onChange={(e) => setStatus(e.target.value as EbookStatus)}
                  className="h-9 w-full rounded-lg border border-[#E5E7EB] px-3 text-xs outline-none focus:border-[#C8102E]"
                >
                  <option value="published">Công khai (published)</option>
                  <option value="draft">Nháp (draft)</option>
                  <option value="hidden">Ẩn (hidden)</option>
                </select>
              </div>
            </div>

            <div>
              <div className="mb-1 flex items-center justify-between">
                <label className="text-xs font-bold">URL ảnh bìa</label>
                <label className="inline-flex cursor-pointer items-center gap-1 text-[11px] font-semibold text-[#C8102E]">
                  {uploadingCover ? (
                    <LoaderCircle className="size-3 animate-spin" />
                  ) : (
                    <ImageIcon className="size-3" />
                  )}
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
                className="h-9 w-full rounded-lg border border-[#E5E7EB] px-3 text-xs outline-none focus:border-[#C8102E]"
              />
            </div>

            <div>
              <div className="mb-1 flex items-center justify-between">
                <label className="text-xs font-bold">File Ebook (PDF lưu Supabase Storage / URL)</label>
                <label className="inline-flex cursor-pointer items-center gap-1 text-[11px] font-semibold text-[#C8102E]">
                  {uploadingPdf ? (
                    <LoaderCircle className="size-3 animate-spin" />
                  ) : (
                    <Plus className="size-3" />
                  )}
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
                className="h-9 w-full rounded-lg border border-[#E5E7EB] px-3 text-xs outline-none focus:border-[#C8102E]"
              />
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setEditing(null)}
                className="h-9 cursor-pointer rounded-lg border border-[#E5E7EB] px-4 text-xs font-semibold"
              >
                Hủy
              </button>
              <button
                type="submit"
                disabled={saving}
                className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-lg bg-[#C8102E] px-4 text-xs font-bold text-white hover:bg-[#A60D26] disabled:opacity-50"
              >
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
