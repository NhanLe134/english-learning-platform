import { useState } from 'react'
import { AlertCircle, ImagePlus, Loader2, X } from 'lucide-react'
import type { AdminWorkshop, AdminWorkshopApi, WorkshopFormValues } from '../../workshops/workshopApi'
import { btnIcon, btnPrimary, btnSecondary, inputClass, labelClass, textareaClass } from '../ui'

interface WorkshopFormModalProps {
  api: AdminWorkshopApi
  workshop: AdminWorkshop | null
  onClose: () => void
  onSaved: (message: string) => void
}


/** ISO → value for <input type="datetime-local"> in the admin's local time. */
function toLocalInput(iso: string | null | undefined): string {
  if (!iso) return ''
  const date = new Date(iso)
  const offset = date.getTimezoneOffset() * 60_000
  return new Date(date.getTime() - offset).toISOString().slice(0, 16)
}

function fromLocalInput(value: string): string {
  return value ? new Date(value).toISOString() : ''
}

export function WorkshopFormModal({ api, workshop, onClose, onSaved }: WorkshopFormModalProps) {
  const [title, setTitle] = useState(workshop?.title ?? '')
  const [description, setDescription] = useState(workshop?.description ?? '')
  const [category, setCategory] = useState(workshop?.category ?? '')
  const [thumbnailUrl, setThumbnailUrl] = useState(workshop?.thumbnailUrl ?? '')
  const [speakerName, setSpeakerName] = useState(workshop?.speakerName ?? '')
  const [speakerTitle, setSpeakerTitle] = useState(workshop?.speakerTitle ?? '')
  const [startTime, setStartTime] = useState(toLocalInput(workshop?.startTime))
  const [endTime, setEndTime] = useState(toLocalInput(workshop?.endTime))
  const [isFree, setIsFree] = useState(workshop ? workshop.price === 0 : true)
  const [price, setPrice] = useState(workshop && workshop.price > 0 ? String(workshop.price) : '')
  const [unlimitedSeats, setUnlimitedSeats] = useState(workshop ? workshop.maxParticipants === null : true)
  const [maxParticipants, setMaxParticipants] = useState(
    workshop?.maxParticipants ? String(workshop.maxParticipants) : '',
  )
  const [zoomUrl, setZoomUrl] = useState(workshop?.zoomUrl ?? '')
  const [zoomPasscode, setZoomPasscode] = useState(workshop?.zoomPasscode ?? '')
  const [registrationOpen, setRegistrationOpen] = useState(workshop?.registrationOpen ?? true)
  const [saving, setSaving] = useState(false)
  const [uploading, setUploading] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const hasAttendees = (workshop?.confirmedCount ?? 0) > 0
  const zoomChanged = workshop !== null && (zoomUrl.trim() || null) !== workshop.zoomUrl

  async function handleUpload(file: File | undefined) {
    if (!file) return
    setError(null)
    setUploading(true)
    try {
      const { url } = await api.uploadImage(file)
      setThumbnailUrl(url)
    } catch (uploadError) {
      setError(uploadError instanceof Error ? uploadError.message : 'Tải ảnh thất bại.')
    } finally {
      setUploading(false)
    }
  }

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault()
    setError(null)
    const values: WorkshopFormValues = {
      title: title.trim(),
      description: description.trim() || null,
      category: category.trim() || null,
      thumbnailUrl: thumbnailUrl.trim() || null,
      speakerName: speakerName.trim(),
      speakerTitle: speakerTitle.trim() || null,
      startTime: fromLocalInput(startTime),
      endTime: fromLocalInput(endTime),
      price: isFree ? 0 : Number(price),
      maxParticipants: unlimitedSeats ? null : Number(maxParticipants),
      zoomUrl: zoomUrl.trim() || null,
      zoomPasscode: zoomPasscode.trim() || null,
      registrationOpen,
    }
    if (!isFree && (!Number.isInteger(values.price) || values.price < 1000)) {
      setError('Giá workshop có phí phải là số nguyên từ 1.000đ trở lên.')
      return
    }
    if (!unlimitedSeats && (!Number.isInteger(values.maxParticipants) || (values.maxParticipants ?? 0) < 1)) {
      setError('Số chỗ tối đa phải là số nguyên dương.')
      return
    }

    setSaving(true)
    try {
      if (workshop) {
        const result = await api.update(workshop.id, values)
        onSaved(
          result.notifiedCount > 0
            ? `Đã lưu và gửi email thông tin mới tới ${result.notifiedCount} người đã đăng ký.`
            : 'Đã lưu thay đổi.',
        )
      } else {
        await api.create(values)
        onSaved('Đã tạo workshop. Workshop sẽ hiển thị trên trang chủ và trang Workshop.')
      }
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : 'Không lưu được workshop.')
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-slate-900/40 backdrop-blur-[2px]" role="dialog" aria-modal="true" aria-labelledby="workshop-form-title">
      <form onSubmit={handleSubmit} className="flex h-full w-full max-w-2xl flex-col bg-white shadow-2xl">
        <header className="flex items-center justify-between border-b border-slate-200 px-6 py-4">
          <h2 id="workshop-form-title" className="text-lg font-bold text-ink-900">
            {workshop ? 'Chỉnh sửa workshop' : 'Tạo workshop mới'}
          </h2>
          <button type="button" onClick={onClose} className={btnIcon} aria-label="Đóng">
            <X size={15} />
          </button>
        </header>

        <div className="flex-1 space-y-5 overflow-y-auto px-6 py-5">
          <div>
            <label className={labelClass} htmlFor="wf-title">Tên workshop *</label>
            <input id="wf-title" required minLength={3} maxLength={200} value={title} onChange={(e) => setTitle(e.target.value)} className={inputClass} />
          </div>
          <div>
            <label className={labelClass} htmlFor="wf-desc">Mô tả</label>
            <textarea id="wf-desc" rows={4} maxLength={5000} value={description} onChange={(e) => setDescription(e.target.value)} className={textareaClass} />
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label className={labelClass} htmlFor="wf-category">Chủ đề</label>
              <input id="wf-category" maxLength={100} placeholder="VD: Chiến lược IELTS" value={category} onChange={(e) => setCategory(e.target.value)} className={inputClass} />
            </div>
            <div>
              <span className={labelClass}>Ảnh bìa</span>
              <div className="mt-1 flex items-center gap-3">
                {thumbnailUrl ? (
                  <img src={thumbnailUrl} alt="" className="h-10 w-16 rounded-md object-cover" />
                ) : (
                  <span className="flex h-10 w-16 items-center justify-center rounded-md bg-slate-100 text-ink-400">
                    <ImagePlus className="size-4" />
                  </span>
                )}
                <label className={btnSecondary}>
                  {uploading ? 'Đang tải…' : 'Chọn ảnh'}
                  <input type="file" accept="image/jpeg,image/png,image/webp,image/gif" className="hidden" disabled={uploading} onChange={(e) => void handleUpload(e.target.files?.[0])} />
                </label>
                {thumbnailUrl && (
                  <button type="button" onClick={() => setThumbnailUrl('')} className="text-[12px] font-semibold text-ink-500 hover:text-brand-600">Xóa ảnh</button>
                )}
              </div>
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label className={labelClass} htmlFor="wf-speaker">Diễn giả *</label>
              <input id="wf-speaker" required maxLength={150} placeholder="VD: Cô Trang Nguyễn" value={speakerName} onChange={(e) => setSpeakerName(e.target.value)} className={inputClass} />
            </div>
            <div>
              <label className={labelClass} htmlFor="wf-speaker-title">Giới thiệu diễn giả</label>
              <input id="wf-speaker-title" maxLength={200} placeholder="VD: Thạc sĩ ULIS, IELTS 8.5" value={speakerTitle} onChange={(e) => setSpeakerTitle(e.target.value)} className={inputClass} />
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label className={labelClass} htmlFor="wf-start">Bắt đầu *</label>
              <input id="wf-start" type="datetime-local" required value={startTime} onChange={(e) => setStartTime(e.target.value)} className={inputClass} />
            </div>
            <div>
              <label className={labelClass} htmlFor="wf-end">Kết thúc *</label>
              <input id="wf-end" type="datetime-local" required value={endTime} onChange={(e) => setEndTime(e.target.value)} className={inputClass} />
            </div>
          </div>

          <fieldset className="rounded-lg border border-slate-200 p-4">
            <legend className="px-1 text-xs font-bold text-ink-900">Học phí</legend>
            <div className="flex flex-wrap items-center gap-4 text-sm">
              <label className="flex items-center gap-2">
                <input className="accent-brand-600" type="radio" name="wf-pricing" checked={isFree} onChange={() => setIsFree(true)} />
                Miễn phí
              </label>
              <label className="flex items-center gap-2">
                <input className="accent-brand-600" type="radio" name="wf-pricing" checked={!isFree} onChange={() => setIsFree(false)} />
                Có phí
              </label>
              {!isFree && (
                <span className="flex items-center gap-2">
                  <input type="number" min={1000} step={1000} required value={price} onChange={(e) => setPrice(e.target.value)} className="h-8 w-36 rounded-lg border border-slate-300 px-3 text-sm focus:border-brand-500 focus:outline-none" aria-label="Giá (VNĐ)" />
                  <span className="text-xs text-ink-500">VNĐ — thanh toán chuyển khoản SePay</span>
                </span>
              )}
            </div>
          </fieldset>

          <fieldset className="rounded-lg border border-slate-200 p-4">
            <legend className="px-1 text-xs font-bold text-ink-900">Số chỗ</legend>
            <div className="flex flex-wrap items-center gap-4 text-sm">
              <label className="flex items-center gap-2">
                <input className="accent-brand-600" type="radio" name="wf-seats" checked={unlimitedSeats} onChange={() => setUnlimitedSeats(true)} />
                Không giới hạn
              </label>
              <label className="flex items-center gap-2">
                <input className="accent-brand-600" type="radio" name="wf-seats" checked={!unlimitedSeats} onChange={() => setUnlimitedSeats(false)} />
                Giới hạn
              </label>
              {!unlimitedSeats && (
                <input type="number" min={Math.max(1, workshop?.seatsTaken ?? 1)} required value={maxParticipants} onChange={(e) => setMaxParticipants(e.target.value)} className="h-8 w-28 rounded-lg border border-slate-300 px-3 text-sm focus:border-brand-500 focus:outline-none" aria-label="Số chỗ tối đa" />
              )}
            </div>
            {workshop && workshop.seatsTaken > 0 && (
              <p className="mt-2 text-xs text-ink-500">Đang có {workshop.seatsTaken} chỗ đã được giữ/xác nhận.</p>
            )}
          </fieldset>

          <fieldset className="rounded-lg border border-slate-200 p-4">
            <legend className="px-1 text-xs font-bold text-ink-900">Phòng học trực tuyến</legend>
            <div className="grid gap-4 sm:grid-cols-[1fr_180px]">
              <div>
                <label className={labelClass} htmlFor="wf-zoom">Link tham gia workshop</label>
                <input id="wf-zoom" type="url" placeholder="https://meet.google.com/... hoặc https://zoom.us/j/..." value={zoomUrl} onChange={(e) => setZoomUrl(e.target.value)} className={inputClass} />
              </div>
              <div>
                <label className={labelClass} htmlFor="wf-passcode">Mật khẩu (nếu có)</label>
                <input id="wf-passcode" maxLength={50} value={zoomPasscode} onChange={(e) => setZoomPasscode(e.target.value)} className={inputClass} />
              </div>
            </div>
            <p className="mt-2 text-xs text-ink-500">
              Link chỉ gửi qua email cho người đã đăng ký thành công, không hiển thị công khai.
              {!zoomUrl.trim() && ' Nếu để trống, email xác nhận sẽ báo link được gửi sau.'}
            </p>
            {hasAttendees && zoomChanged && (
              <p className="mt-2 rounded-lg bg-amber-50 p-2 text-xs font-semibold text-amber-800">
                Đã có {workshop?.confirmedCount} người đăng ký — khi lưu, hệ thống sẽ gửi email link tham gia mới cho họ.
              </p>
            )}
          </fieldset>

          <label className="flex items-center gap-3 text-sm font-semibold text-ink-900">
            <input type="checkbox" checked={registrationOpen} onChange={(e) => setRegistrationOpen(e.target.checked)} className="size-4 accent-brand-600" />
            Đang nhận đăng ký
          </label>

          {error && (
            <p className="flex items-start gap-2 rounded-lg bg-red-50 p-3 text-sm text-red-700">
              <AlertCircle className="mt-0.5 size-4 shrink-0" />
              {error}
            </p>
          )}
        </div>

        <footer className="flex justify-end gap-2 border-t border-slate-200 bg-slate-50/60 px-6 py-3">
          <button type="button" onClick={onClose} className={btnSecondary}>
            Hủy
          </button>
          <button type="submit" disabled={saving || uploading} className={btnPrimary}>
            {saving && <Loader2 size={13} className="animate-spin" />}
            {workshop ? 'Lưu thay đổi' : 'Tạo workshop'}
          </button>
        </footer>
      </form>
    </div>
  )
}
