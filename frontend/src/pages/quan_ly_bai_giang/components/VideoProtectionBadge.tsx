import { LoaderCircle, ShieldAlert, ShieldCheck, ShieldOff } from 'lucide-react'
import type { LessonVideoProtectionStatus } from '../../them_bai_giang/services/lessonApi'

const BADGES: Record<
  LessonVideoProtectionStatus | 'none',
  { label: string; className: string; title: string }
> = {
  pending: {
    label: 'Chờ mã hoá',
    className: 'border-sky-200 bg-sky-50 text-sky-700',
    title: 'Video đang chờ được cắt và mã hoá. Trong lúc chờ, học viên vẫn xem theo cách cũ.',
  },
  processing: {
    label: 'Đang mã hoá…',
    className: 'border-sky-200 bg-sky-50 text-sky-700',
    title: 'Máy chủ đang cắt và mã hoá video. Trong lúc chờ, học viên vẫn xem theo cách cũ.',
  },
  ready: {
    label: 'Đã bảo vệ',
    className: 'border-emerald-200 bg-emerald-50 text-emerald-700',
    title: 'Video đã được mã hoá: link lấy từ F12 không dùng lại được.',
  },
  failed: {
    label: 'Lỗi mã hoá',
    className: 'border-red-200 bg-red-50 text-red-700',
    title: 'Mã hoá video thất bại. Mở bài giảng để xem lý do và bấm "Xử lý lại".',
  },
  none: {
    label: 'Chưa bảo vệ',
    className: 'border-slate-200 bg-slate-50 text-ink-500',
    title: 'Video Google Drive này chưa được mã hoá. Mở bài giảng và bấm "Xử lý lại".',
  },
}

/** Nhãn trạng thái bảo vệ (mã hoá) video Google Drive của bài giảng */
export function VideoProtectionBadge({ status }: { status: LessonVideoProtectionStatus | 'none' }) {
  const badge = BADGES[status]
  const Icon =
    status === 'ready' ? ShieldCheck : status === 'failed' ? ShieldAlert : status === 'none' ? ShieldOff : LoaderCircle
  return (
    <span
      title={badge.title}
      className={`inline-flex shrink-0 items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-semibold ${badge.className}`}
    >
      <Icon className={`size-3 ${status === 'processing' || status === 'pending' ? 'animate-spin' : ''}`} aria-hidden />
      {badge.label}
    </span>
  )
}
