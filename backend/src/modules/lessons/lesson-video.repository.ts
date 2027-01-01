import { createSupabaseClient } from '../../config/supabase.js'
import type {
  LessonVideoAsset,
  LessonVideoAssetStatus,
  LessonVideoAssetSummary,
  LessonVideoSegment,
} from './lesson-video.types.js'

const ASSET_COLUMNS =
  'lesson_id, source_drive_file_id, status, error_message, attempts, encryption_key, encryption_iv, drive_folder_id, segments, target_duration, duration_seconds, started_at, completed_at, updated_at'

function mapAsset(row: Record<string, unknown>): LessonVideoAsset {
  const rawSegments = Array.isArray(row.segments) ? row.segments : []
  const segments: LessonVideoSegment[] = rawSegments
    .map((item) => item as { id?: unknown; d?: unknown })
    .filter((item) => typeof item.id === 'string' && typeof item.d === 'number')
    .map((item) => ({ id: item.id as string, d: item.d as number }))
  return {
    lesson_id: String(row.lesson_id),
    source_drive_file_id: String(row.source_drive_file_id),
    status: row.status as LessonVideoAssetStatus,
    error_message: (row.error_message as string | null) ?? null,
    attempts: Number(row.attempts ?? 0),
    encryption_key: (row.encryption_key as string | null) ?? null,
    encryption_iv: (row.encryption_iv as string | null) ?? null,
    drive_folder_id: (row.drive_folder_id as string | null) ?? null,
    segments,
    target_duration: row.target_duration === null ? null : Number(row.target_duration),
    duration_seconds: row.duration_seconds === null ? null : Number(row.duration_seconds),
    started_at: (row.started_at as string | null) ?? null,
    completed_at: (row.completed_at as string | null) ?? null,
    updated_at: String(row.updated_at),
  }
}

export class LessonVideoRepository {
  constructor(
    private readonly clientFactory: typeof createSupabaseClient = createSupabaseClient
  ) {}

  async findByLessonId(lessonId: string): Promise<LessonVideoAsset | null> {
    const { data, error } = await this.clientFactory()
      .from('lesson_video_assets')
      .select(ASSET_COLUMNS)
      .eq('lesson_id', lessonId)
      .maybeSingle()
    if (error) {
      console.error('[LessonVideoRepository] findByLessonId failed', { code: error.code })
      return null
    }
    return data ? mapAsset(data as Record<string, unknown>) : null
  }

  /** Trạng thái bảo vệ video của các bài trong một khóa (không gồm chìa khóa / danh sách đoạn) */
  async listSummariesForCourse(courseId: string): Promise<LessonVideoAssetSummary[]> {
    const { data, error } = await this.clientFactory()
      .from('lesson_video_assets')
      .select('lesson_id, status, error_message, updated_at, lessons!inner(course_id)')
      .eq('lessons.course_id', courseId)
    if (error) {
      console.error('[LessonVideoRepository] listSummariesForCourse failed', { code: error.code })
      return []
    }
    return (data ?? []).map((row) => ({
      lesson_id: String(row.lesson_id),
      status: row.status as LessonVideoAssetStatus,
      error_message: (row.error_message as string | null) ?? null,
      updated_at: String(row.updated_at),
    }))
  }

  /** Tạo mới hoặc đưa về trạng thái chờ xử lý (khi đổi video / xử lý lại) */
  async upsertPending(lessonId: string, sourceDriveFileId: string): Promise<void> {
    const { error } = await this.clientFactory()
      .from('lesson_video_assets')
      .upsert(
        {
          lesson_id: lessonId,
          source_drive_file_id: sourceDriveFileId,
          status: 'pending',
          error_message: null,
          attempts: 0,
          encryption_key: null,
          encryption_iv: null,
          drive_folder_id: null,
          segments: [],
          target_duration: null,
          duration_seconds: null,
          started_at: null,
          completed_at: null,
          updated_at: new Date().toISOString(),
        },
        { onConflict: 'lesson_id' }
      )
    if (error) {
      throw new Error(`Không lưu được trạng thái xử lý video (${error.code ?? 'unknown'}).`)
    }
  }

  async deleteByLessonId(lessonId: string): Promise<void> {
    const { error } = await this.clientFactory()
      .from('lesson_video_assets')
      .delete()
      .eq('lesson_id', lessonId)
    if (error) {
      throw new Error(`Không xóa được dữ liệu video đã bảo vệ (${error.code ?? 'unknown'}).`)
    }
  }

  /**
   * Nhận một việc cần xử lý: bài đang chờ, hoặc bài "đang xử lý" bị treo quá lâu
   * (backend khởi động lại giữa chừng). Đánh dấu processing + tăng số lần thử.
   */
  async claimNextJob(staleBefore: string, maxAttempts: number): Promise<LessonVideoAsset | null> {
    const client = this.clientFactory()
    const { data, error } = await client
      .from('lesson_video_assets')
      .select(ASSET_COLUMNS)
      .or(`status.eq.pending,and(status.eq.processing,updated_at.lt."${staleBefore}")`)
      .lt('attempts', maxAttempts)
      .order('updated_at', { ascending: true })
      .limit(1)
    if (error) {
      console.error('[LessonVideoRepository] claimNextJob query failed', { code: error.code })
      return null
    }
    const candidate = data?.[0] ? mapAsset(data[0] as Record<string, unknown>) : null
    if (!candidate) return null

    const now = new Date().toISOString()
    // Cập nhật có điều kiện theo updated_at cũ để tránh hai tiến trình cùng nhận một việc
    const { data: claimed, error: claimError } = await client
      .from('lesson_video_assets')
      .update({
        status: 'processing',
        attempts: candidate.attempts + 1,
        error_message: null,
        started_at: now,
        updated_at: now,
      })
      .eq('lesson_id', candidate.lesson_id)
      .eq('updated_at', candidate.updated_at)
      .select(ASSET_COLUMNS)
      .maybeSingle()
    if (claimError || !claimed) return null
    return mapAsset(claimed as Record<string, unknown>)
  }

  /** Đánh dấu các bài đã hết lượt thử mà vẫn treo ở "đang xử lý" thành lỗi */
  async failExhaustedJobs(staleBefore: string, maxAttempts: number): Promise<void> {
    await this.clientFactory()
      .from('lesson_video_assets')
      .update({
        status: 'failed',
        error_message: 'Xử lý video bị gián đoạn nhiều lần. Vui lòng bấm "Xử lý lại".',
        updated_at: new Date().toISOString(),
      })
      .eq('status', 'processing')
      .lt('updated_at', staleBefore)
      .gte('attempts', maxAttempts)
  }

  /** Cập nhật dấu thời gian trong lúc xử lý để không bị coi là treo */
  async touch(lessonId: string): Promise<void> {
    await this.clientFactory()
      .from('lesson_video_assets')
      .update({ updated_at: new Date().toISOString() })
      .eq('lesson_id', lessonId)
      .eq('status', 'processing')
  }

  async markReady(
    lessonId: string,
    sourceDriveFileId: string,
    result: {
      encryption_key: string
      encryption_iv: string
      drive_folder_id: string
      segments: LessonVideoSegment[]
      target_duration: number
      duration_seconds: number
    }
  ): Promise<boolean> {
    const now = new Date().toISOString()
    const { data, error } = await this.clientFactory()
      .from('lesson_video_assets')
      .update({
        ...result,
        status: 'ready',
        error_message: null,
        completed_at: now,
        updated_at: now,
      })
      .eq('lesson_id', lessonId)
      // Nếu video nguồn đã bị đổi trong lúc xử lý thì bỏ kết quả cũ
      .eq('source_drive_file_id', sourceDriveFileId)
      .eq('status', 'processing')
      .select('lesson_id')
      .maybeSingle()
    if (error) {
      throw new Error(`Không lưu được kết quả xử lý video (${error.code ?? 'unknown'}).`)
    }
    return Boolean(data)
  }

  async markFailedOrRetry(
    lessonId: string,
    sourceDriveFileId: string,
    message: string,
    retry: boolean
  ): Promise<void> {
    await this.clientFactory()
      .from('lesson_video_assets')
      .update({
        status: retry ? 'pending' : 'failed',
        error_message: message.slice(0, 500),
        updated_at: new Date().toISOString(),
      })
      .eq('lesson_id', lessonId)
      .eq('source_drive_file_id', sourceDriveFileId)
      .eq('status', 'processing')
  }

  /** Các bài giảng đang dùng link Google Drive (để "Xử lý lại tất cả") */
  async listLessonsWithVideoUrl(): Promise<Array<{ id: string; video_url: string | null }>> {
    const { data, error } = await this.clientFactory()
      .from('lessons')
      .select('id, video_url')
      .not('video_url', 'is', null)
    if (error) {
      throw new Error(`Không tải được danh sách bài giảng (${error.code ?? 'unknown'}).`)
    }
    return (data ?? []) as Array<{ id: string; video_url: string | null }>
  }

  async listDriveFolderIds(): Promise<Array<{ lesson_id: string; drive_folder_id: string | null }>> {
    const { data, error } = await this.clientFactory()
      .from('lesson_video_assets')
      .select('lesson_id, drive_folder_id')
    if (error) return []
    return (data ?? []) as Array<{ lesson_id: string; drive_folder_id: string | null }>
  }
}

export const lessonVideoRepository = new LessonVideoRepository()
