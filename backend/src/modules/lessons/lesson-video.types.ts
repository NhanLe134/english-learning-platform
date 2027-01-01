export type LessonVideoAssetStatus = 'pending' | 'processing' | 'ready' | 'failed'

/** Một đoạn video đã khóa: id file trên Google Drive + thời lượng (giây) */
export interface LessonVideoSegment {
  id: string
  d: number
}

export interface LessonVideoAsset {
  lesson_id: string
  source_drive_file_id: string
  status: LessonVideoAssetStatus
  error_message: string | null
  attempts: number
  encryption_key: string | null
  encryption_iv: string | null
  drive_folder_id: string | null
  segments: LessonVideoSegment[]
  target_duration: number | null
  duration_seconds: number | null
  started_at: string | null
  completed_at: string | null
  updated_at: string
}

/** Thông tin trạng thái trả cho admin/giảng viên (không chứa chìa khóa, không chứa danh sách đoạn) */
export interface LessonVideoAssetSummary {
  lesson_id: string
  status: LessonVideoAssetStatus
  error_message: string | null
  updated_at: string
}
