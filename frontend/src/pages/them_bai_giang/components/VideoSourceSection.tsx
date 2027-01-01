import { Link2, LoaderCircle, Video } from 'lucide-react'
import { SectionCard } from './SectionCard'

interface VideoSourceSectionProps {
  videoUrl: string
  onVideoUrlChange: (value: string) => void
  validationError?: string
  /** Thông báo hợp lệ (hiển thị màu xanh) */
  validationSuccess?: string
  /** Cảnh báo không chặn (màu cam) — ví dụ không kiểm tra được do lỗi mạng */
  validationWarning?: string
  /** Đang gọi máy chủ kiểm tra link */
  validating?: boolean
  onValidate: () => void
}

/**
 * Section 2: Nguồn video bài giảng — một ô nhập chung cho link YouTube hoặc
 * Google Drive (hệ thống tự nhận diện nguồn). Chức năng tải video trực tiếp và trình phát mô phỏng
 * sẽ hoàn thiện sau (cần Supabase Storage).
 */
export function VideoSourceSection({
  videoUrl,
  onVideoUrlChange,
  validationError,
  validationSuccess,
  validationWarning,
  validating = false,
  onValidate,
}: VideoSourceSectionProps) {
  return (
    <SectionCard
      icon={Video}
      title={
        <>
          2. Nguồn video bài giảng
          <span className="rounded-sm border border-brand-100 bg-brand-50 px-1.5 py-0.5 text-[10px] font-bold leading-[15px] text-brand-600">
            BẮT BUỘC
          </span>
        </>
      }
      subtitle="Dán liên kết video từ YouTube hoặc Google Drive — học viên xem trực tiếp trong trang khóa học"
    >
      <div className="flex flex-col gap-4">
        <p className="text-xs font-semibold text-ink-900">Link YouTube / Google Drive</p>

        {/* Thanh nhập URL + nút kiểm tra */}
        <div className="flex flex-col gap-2">
          <div className="flex gap-2.5">
            <div className="relative flex-1">
              <Link2
                className="pointer-events-none absolute left-3 top-1/2 size-3.5 -translate-y-1/2 text-ink-400"
                aria-hidden
              />
              <input
                type="url"
                value={videoUrl}
                onChange={(event) => onVideoUrlChange(event.target.value)}
                placeholder="https://www.youtube.com/watch?v=...  hoặc  https://drive.google.com/file/d/.../view"
                className="h-[38px] w-full rounded border border-slate-300 bg-white pl-9 pr-3 font-mono text-xs text-ink-900 placeholder:font-normal placeholder:text-ink-400 focus:border-brand-500 focus:outline-none"
                aria-label="URL video"
              />
            </div>
            <button
              type="button"
              onClick={onValidate}
              disabled={validating}
              className="flex h-[38px] cursor-pointer items-center gap-1.5 whitespace-nowrap rounded border border-slate-200 bg-slate-100 px-4 text-xs font-semibold text-ink-900 transition-colors hover:bg-slate-200 focus-visible:outline-2 focus-visible:outline-brand-500 disabled:cursor-wait disabled:opacity-60"
            >
              {validating && <LoaderCircle size={13} className="animate-spin" />}
              {validating ? 'Đang kiểm tra…' : 'Kiểm tra link'}
            </button>
          </div>
          {validationError ? (
            <p className="text-[11px] font-semibold leading-relaxed text-rose-600">{validationError}</p>
          ) : validationWarning ? (
            <p className="text-[11px] font-semibold leading-relaxed text-amber-700">{validationWarning}</p>
          ) : validationSuccess ? (
            <p className="text-[11px] font-semibold leading-relaxed text-emerald-700">{validationSuccess}</p>
          ) : (
            <p className="text-[11px] leading-relaxed text-ink-400">
              YouTube: đặt video ở chế độ "Không liệt kê (Unlisted)" — Riêng tư (Private) sẽ KHÔNG phát được.
              Google Drive: bật chia sẻ "Bất kỳ ai có liên kết" cho file video.
            </p>
          )}
        </div>
      </div>
    </SectionCard>
  )
}
