import { createHmac, timingSafeEqual } from 'node:crypto'
import { env } from '../../config/env.js'
import { LessonRequestError } from './lessons.errors.js'
import { LessonsRepository, UUID_PATTERN } from './lessons.repository.js'
import { buildClientPlaylist, lessonVideoService, type LessonVideoService } from './lesson-video.service.js'
import type { LessonVideoAssetSummary } from './lesson-video.types.js'
import type {
  AuthenticatedUser,
  LessonItem,
  LessonProgressItem,
  LessonTopic,
} from './lessons.types.js'

export interface VideoCheckResult {
  accessible: boolean
  provider: 'youtube' | 'drive' | 'other'
  title?: string
  message: string
  /**
   * true khi KHÔNG xác nhận được (lỗi mạng, mã phản hồi bất thường, nguồn ngoài YouTube/Drive):
   * giao diện chỉ cảnh báo chứ không chặn xuất bản. Vắng mặt/false = kết quả chắc chắn.
   */
  checkFailed?: boolean
}

const FETCH_TIMEOUT_MS = 8000
const STREAM_TOKEN_TTL_SECONDS = 15 * 60
/** Vé xem video đã khóa (HLS) ngắn hơn: trình phát tự xin vé mới trước khi hết hạn */
const HLS_TOKEN_TTL_SECONDS = 5 * 60
const DRIVE_FILE_ID_PATTERN = /^[a-zA-Z0-9_-]{10,120}$/

interface VideoStreamTokenPayload {
  lessonId: string
  userId: string
  role: AuthenticatedUser['role']
  exp: number
}

/** Lấy YouTube video ID từ các dạng link phổ biến, null nếu không parse được */
function extractYouTubeId(url: URL): string | null {
  if (url.hostname === 'youtu.be') return url.pathname.slice(1) || null
  if (url.searchParams.get('v')) return url.searchParams.get('v')
  const shorts = url.pathname.match(/\/(shorts|embed|live)\/([^/?]+)/)
  if (shorts?.[2]) return shorts[2]
  return null
}

/** Lấy Drive file ID từ link chia sẻ, null nếu không parse được */
function extractDriveId(url: URL): string | null {
  const host = url.hostname.toLowerCase()
  if (
    host !== 'drive.google.com' &&
    !host.endsWith('.drive.google.com') &&
    host !== 'drive.usercontent.google.com'
  ) {
    return null
  }
  const fileMatch = url.pathname.match(/\/file\/d\/([^/]+)/)
  const rawId = fileMatch?.[1] ?? url.searchParams.get('id') ?? null
  return rawId && DRIVE_FILE_ID_PATTERN.test(rawId) ? rawId : null
}

export function extractGoogleDriveFileId(rawUrl: string | null | undefined): string | null {
  if (!rawUrl || typeof rawUrl !== 'string') return null
  const trimmed = rawUrl.trim()
  if (!trimmed) return null
  try {
    const parsed = new URL(trimmed.startsWith('http://') || trimmed.startsWith('https://') ? trimmed : `https://${trimmed}`)
    return extractDriveId(parsed)
  } catch {
    return null
  }
}

const LESSON_TITLE_MAX = 200
const DESCRIPTION_MAX = 2000

export class LessonsService {
  private readonly repo: LessonsRepository
  private readonly videoService: LessonVideoService

  constructor(
    repo: LessonsRepository = new LessonsRepository(),
    videoService: LessonVideoService = lessonVideoService
  ) {
    this.repo = repo
    this.videoService = videoService
  }

  /** Đồng bộ video đã khóa sau khi tạo/sửa bài (chạy nền, lỗi không làm hỏng thao tác chính) */
  private syncProtectedVideo(lessonId: string, videoUrl: string | null | undefined): void {
    void this.videoService
      .syncLessonVideo(lessonId, extractGoogleDriveFileId(videoUrl))
      .catch((error: unknown) => {
        console.error('[LessonsService] syncProtectedVideo failed', {
          lessonId,
          message: error instanceof Error ? error.message : String(error),
        })
      })
  }

  private async assertCourseAccess(
    courseIdentifier: string,
    user: AuthenticatedUser
  ): Promise<{ courseId: string; courseTitle: string }> {
    const trimmed = typeof courseIdentifier === 'string' ? courseIdentifier.trim() : ''
    if (!trimmed) {
      throw new LessonRequestError('Course identifier is required.', 400)
    }
    const access = await this.repo.findCourseAccess(trimmed, user)
    if (!access.exists) {
      throw new LessonRequestError('Course not found.', 404)
    }
    if (!access.allowed) {
      if (user.role === 'STUDENT') {
        throw new LessonRequestError(
          'Học viên chưa đăng ký hoặc chưa hoàn tất thanh toán khóa học này.',
          403
        )
      }
      throw new LessonRequestError(
        'Bạn chưa được phân công phụ trách khóa học này.',
        403
      )
    }
    return { courseId: access.courseId, courseTitle: access.courseTitle }
  }

  private validateTitle(value: unknown, field: string, max: number): string {
    const title = typeof value === 'string' ? value.trim() : ''
    if (!title || title.length > max) {
      throw new LessonRequestError(`${field} is required and must be at most ${max} characters.`, 400)
    }
    return title
  }

  private validateDescription(value: unknown): string | null {
    if (typeof value !== 'string' || !value.trim()) return null
    const description = value.trim()
    if (description.length > DESCRIPTION_MAX) {
      throw new LessonRequestError(`Description must be at most ${DESCRIPTION_MAX} characters.`, 400)
    }
    return description
  }

  private validateVideoUrl(value: unknown): string {
    const url = typeof value === 'string' ? value.trim() : ''
    if (!url) {
      throw new LessonRequestError('Video URL is required (YouTube or Google Drive link).', 400)
    }
    try {
      const parsed = new URL(url)
      if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
        throw new Error('invalid protocol')
      }
      return parsed.toString()
    } catch {
      throw new LessonRequestError('Video URL must be a valid YouTube or Google Drive HTTP(S) link.', 400)
    }
  }

  private validateStatus(value: unknown): 'draft' | 'published' {
    if (value === undefined || value === null || value === '') return 'draft'
    if (value === 'draft' || value === 'published') return value
    throw new LessonRequestError('Status must be draft or published.', 400)
  }

  /** Danh sách chủ đề + bài giảng của một khóa (Admin/Teacher thấy cả draft; Student chỉ thấy published) */
  async getTopicsForCourse(courseIdentifier: string, user: AuthenticatedUser): Promise<LessonTopic[]> {
    const access = await this.assertCourseAccess(courseIdentifier, user)
    const publishedOnly = user.role === 'STUDENT'
    const studentId = user.role === 'STUDENT' ? user.id : undefined
    return this.repo.findTopicsWithLessons(access.courseId, publishedOnly, studentId)
  }

  /** Chi tiết một bài giảng kèm tài liệu đính kèm */
  async getLesson(lessonId: string, user: AuthenticatedUser): Promise<LessonItem> {
    if (!UUID_PATTERN.test(lessonId)) {
      throw new LessonRequestError('Lesson ID must be a valid UUID.', 400)
    }
    const studentId = user.role === 'STUDENT' ? user.id : undefined
    const result = await this.repo.findLessonWithCourse(lessonId, studentId)
    if (!result) {
      throw new LessonRequestError('Lesson not found.', 404)
    }
    await this.assertCourseAccess(result.courseId, user)
    if (user.role === 'STUDENT' && result.lesson.status !== 'published') {
      throw new LessonRequestError('Lesson not found.', 404)
    }
    if (user.role === 'STUDENT') {
      const isDrive = Boolean(extractGoogleDriveFileId(result.lesson.video_url))
      return {
        ...result.lesson,
        video_url: undefined,
        video_provider: isDrive ? 'drive' : result.lesson.video_provider ?? null,
        ...(isDrive ? { video_token: undefined } : {}),
      }
    }
    return result.lesson
  }

  /** Cập nhật tiến độ xem video bài giảng */
  async updateLessonProgress(
    lessonId: string,
    user: AuthenticatedUser,
    value: unknown
  ): Promise<LessonProgressItem> {
    if (!UUID_PATTERN.test(lessonId)) {
      throw new LessonRequestError('Lesson ID must be a valid UUID.', 400)
    }
    const result = await this.repo.findLessonWithCourse(lessonId)
    if (!result) {
      throw new LessonRequestError('Lesson not found.', 404)
    }
    await this.assertCourseAccess(result.courseId, user)
    if (user.role === 'STUDENT' && result.lesson.status !== 'published') {
      throw new LessonRequestError('Lesson not found.', 404)
    }

    if (!value || typeof value !== 'object') {
      throw new LessonRequestError('Progress details are required.', 400)
    }
    const body = value as Record<string, unknown>
    const lastPosition = Number(body.last_position_seconds ?? 0)
    if (!Number.isFinite(lastPosition) || lastPosition < 0) {
      throw new LessonRequestError('last_position_seconds must be a non-negative number.', 400)
    }
    const flooredPosition = Math.floor(lastPosition)

    const existing = await this.repo.findLessonProgress(lessonId, user.id)

    let validDuration: number | undefined
    if ('duration_seconds' in body && body.duration_seconds !== undefined && body.duration_seconds !== null && body.duration_seconds !== '') {
      const dur = Number(body.duration_seconds)
      if (Number.isFinite(dur) && dur > 0) {
        validDuration = Math.round(dur)
        if (!result.lesson.duration_seconds || result.lesson.duration_seconds <= 0) {
          await this.repo.updateLessonDuration(lessonId, validDuration).catch(() => {})
        }
      }
    }
    const effectiveDuration =
      result.lesson.duration_seconds && result.lesson.duration_seconds > 0
        ? result.lesson.duration_seconds
        : (validDuration ?? 0)

    if ('is_completed' in body && body.is_completed !== undefined && typeof body.is_completed !== 'boolean') {
      throw new LessonRequestError('is_completed must be a boolean.', 400)
    }
    const isReset = body.reset_progress === true
    const isCompleted = isReset ? false : Boolean(existing?.is_completed) || body.is_completed === true

    let incomingPercent: number
    if ('progress_percent' in body && body.progress_percent !== undefined) {
      const pct = Number(body.progress_percent)
      if (!Number.isFinite(pct) || pct < 0 || pct > 100) {
        throw new LessonRequestError('progress_percent must be a number between 0 and 100.', 400)
      }
      incomingPercent = pct
    } else if (isReset) {
      incomingPercent = 0
    } else if (effectiveDuration > 0) {
      incomingPercent = Math.min(99, Math.round((flooredPosition / effectiveDuration) * 100))
    } else {
      incomingPercent = Number(existing?.progress_percent ?? 0)
    }

    const progressPercent = isCompleted
      ? 100
      : isReset
      ? Math.min(99, Math.max(0, incomingPercent))
      : Math.min(99, Math.max(Number(existing?.progress_percent ?? 0), incomingPercent))

    return this.repo.upsertLessonProgress({
      lesson_id: lessonId,
      student_id: user.id,
      last_position_seconds: flooredPosition,
      progress_percent: progressPercent,
      is_completed: isCompleted,
    })
  }

  /** Tạo bài giảng mới KHÔNG chia chủ đề — topic_id = null, gắn thẳng vào khóa */
  async createLessonInCourse(
    courseId: string,
    user: AuthenticatedUser,
    value: unknown
  ): Promise<{ lesson: LessonItem; quizSaved: boolean }> {
    await this.assertCourseAccess(courseId, user)
    if (!value || typeof value !== 'object') {
      throw new LessonRequestError('Lesson details are required.', 400)
    }
    const body = value as Record<string, unknown>
    const title = this.validateTitle(body.title, 'Lesson title', LESSON_TITLE_MAX)
    const description = this.validateDescription(body.description)
    const videoUrl = this.validateVideoUrl(body.video_url)
    const status = this.validateStatus(body.status)

    // Quiz tùy chọn gửi kèm — validate TOÀN BỘ trước khi tạo lesson để lỗi
    // validate không bao giờ tạo dở bài giảng trong DB
    const quiz = this.parseQuizPayload(body.quiz)

    const sortOrder = await this.repo.nextLessonSortOrder(courseId)
    const lesson = await this.repo.insertLesson({
      course_id: courseId,
      topic_id: null,
      title,
      description,
      video_url: videoUrl,
      status,
      sort_order: sortOrder,
    })

    if (quiz) {
      try {
        await this.repo.replaceQuizForLesson(
          lesson.id,
          user.id,
          courseId,
          quiz.title,
          quiz.questions
        )
      } catch (err) {
        // Supabase REST không có transaction — nếu tạo quiz lỗi sau khi đã tạo
        // lesson thì xóa lesson vừa tạo để không để lại bài giảng dở dang
        await this.repo.deleteLesson(lesson.id).catch(() => {})
        throw err
      }
    }

    this.syncProtectedVideo(lesson.id, videoUrl)
    return { lesson, quizSaved: Boolean(quiz) }
  }

  /** Xóa bài giảng (kiểm tra quyền trên khóa chứa bài giảng) */
  async deleteLesson(lessonId: string, user: AuthenticatedUser): Promise<boolean> {
    if (!UUID_PATTERN.test(lessonId)) {
      throw new LessonRequestError('Lesson ID must be a valid UUID.', 400)
    }
    const lesson = await this.repo.findLessonById(lessonId)
    if (!lesson) {
      throw new LessonRequestError('Lesson not found.', 404)
    }
    await this.assertCourseAccess(lesson.course_id, user)
    // Dọn các đoạn video đã khóa trên Drive (bảng lesson_video_assets tự xóa theo CASCADE)
    await this.videoService.removeForLesson(lessonId).catch(() => {})
    return this.repo.deleteLesson(lessonId)
  }

  /** Cập nhật bài giảng (tiêu đề, mô tả, video_url, trạng thái, thứ tự hiển thị) */
  async updateLesson(
    lessonId: string,
    user: AuthenticatedUser,
    value: unknown
  ): Promise<{ lesson: LessonItem }> {
    if (!UUID_PATTERN.test(lessonId)) {
      throw new LessonRequestError('Lesson ID must be a valid UUID.', 400)
    }
    const lesson = await this.repo.findLessonById(lessonId)
    if (!lesson) {
      throw new LessonRequestError('Lesson not found.', 404)
    }
    await this.assertCourseAccess(lesson.course_id, user)

    if (!value || typeof value !== 'object') {
      throw new LessonRequestError('Lesson update payload is required.', 400)
    }
    const body = value as Record<string, unknown>

    const payload: Parameters<LessonsRepository['updateLesson']>[1] = {}
    if ('title' in body) payload.title = this.validateTitle(body.title, 'Lesson title', LESSON_TITLE_MAX)
    if ('description' in body) payload.description = this.validateDescription(body.description)
    if ('video_url' in body) payload.video_url = this.validateVideoUrl(body.video_url)
    if ('status' in body) payload.status = this.validateStatus(body.status)

    if ('sort_order' in body) {
      const sortOrder = Number(body.sort_order)
      if (!Number.isSafeInteger(sortOrder) || sortOrder < 1) {
        throw new LessonRequestError('Sort order must be a positive whole number.', 400)
      }
      payload.sort_order = sortOrder
    }

    if (Object.keys(payload).length === 0) {
      return { lesson }
    }

    const updated = await this.repo.updateLesson(lessonId, payload)
    if ('video_url' in payload) {
      this.syncProtectedVideo(lessonId, payload.video_url)
    }
    return { lesson: updated }
  }

  /**
   * Lấy quiz của bài giảng. Học viên: ĐÁP ÁN ĐÚNG bị che (chấm điểm server-side).
   * Admin/Teacher: trả đầy đủ đáp án để chỉnh sửa.
   */
  async getQuizForLesson(
    lessonId: string,
    user: AuthenticatedUser
  ): Promise<{
    title: string
    questions: Array<{
      id: string
      content: string
      options: string[]
      correct_index?: number
    }>
  } | null> {
    if (!UUID_PATTERN.test(lessonId)) {
      throw new LessonRequestError('Lesson ID must be a valid UUID.', 400)
    }
    const lesson = await this.repo.findLessonById(lessonId)
    if (!lesson) {
      throw new LessonRequestError('Lesson not found.', 404)
    }
    await this.assertCourseAccess(lesson.course_id, user)

    const quiz = await this.repo.findExerciseByLesson(lessonId)
    if (!quiz) return null

    const isStudent = user.role === 'STUDENT'
    return {
      title: quiz.title,
      questions: quiz.questions
        .slice()
        .sort((a, b) => a.sort_order - b.sort_order)
        .map((q) => ({
          id: q.id,
          content: q.content,
          options: q.options,
          ...(isStudent ? {} : { correct_index: q.correct_index ?? 0 }),
        })),
    }
  }

  /**
   * Validate payload quiz (từ PUT /lessons/:id/quiz hoặc trường quiz trong
   * payload tạo lesson). value null/undefined → null (không có quiz).
   * Trả về { title, questions } đã làm sạch nếu có quiz.
   */
  private parseQuizPayload(
    value: unknown,
    fallbackTitle = ''
  ): { title: string; questions: Array<{ content: string; options: string[]; correct_index: number }> } | null {
    if (value === undefined || value === null) return null
    if (typeof value !== 'object' || Array.isArray(value)) {
      throw new LessonRequestError('Quiz payload must be an object.', 400)
    }
    const body = value as Record<string, unknown>
    const title =
      typeof body.title === 'string' && body.title.trim()
        ? body.title.trim()
        : fallbackTitle || 'Quiz kiểm tra'

    const rawQuestions = Array.isArray(body.questions) ? body.questions : []
    if (rawQuestions.length === 0) {
      throw new LessonRequestError('Quiz phải có ít nhất một câu hỏi.', 400)
    }

    const questions = rawQuestions.map((q: any, index: number) => {
      const content = typeof q?.content === 'string' ? q.content.trim() : ''
      if (!content) throw new LessonRequestError(`Câu hỏi ${index + 1}: nội dung không được để trống.`, 400)
      const options = Array.isArray(q?.options) ? q.options.map((o: unknown) => String(o ?? '').trim()) : []
      if (options.length < 2 || options.some((o: unknown) => !o)) {
        throw new LessonRequestError(`Câu hỏi ${index + 1}: phải có ít nhất 2 đáp án, không để trống.`, 400)
      }
      const correctIndex = Number(q?.correct_index)
      if (!Number.isSafeInteger(correctIndex) || correctIndex < 0 || correctIndex >= options.length) {
        throw new LessonRequestError(`Câu hỏi ${index + 1}: đáp án đúng không hợp lệ.`, 400)
      }
      return { content, options, correct_index: correctIndex }
    })

    return { title, questions }
  }

  /**
   * Lưu/tạo quiz cho bài giảng (chỉ định đáp án đúng qua correct_index 0-3)
   */
  async saveQuizForLesson(
    lessonId: string,
    user: AuthenticatedUser,
    value: unknown
  ): Promise<{ title: string; total_questions: number }> {
    if (!UUID_PATTERN.test(lessonId)) {
      throw new LessonRequestError('Lesson ID must be a valid UUID.', 400)
    }
    const lesson = await this.repo.findLessonById(lessonId)
    if (!lesson) {
      throw new LessonRequestError('Lesson not found.', 404)
    }
    await this.assertCourseAccess(lesson.course_id, user)

    if (value === undefined || value === null) {
      throw new LessonRequestError('Quiz payload is required.', 400)
    }
    const quiz = this.parseQuizPayload(value, `Quiz: ${lesson.title}`)
    if (!quiz) {
      throw new LessonRequestError('Quiz payload is required.', 400)
    }

    await this.repo.replaceQuizForLesson(lessonId, user.id, lesson.course_id, quiz.title, quiz.questions)
    return { title: quiz.title, total_questions: quiz.questions.length }
  }

  /**
   * Học viên nộp bài quiz — chấm điểm server-side, lưu attempt + câu trả lời
   */
  async submitQuiz(
    lessonId: string,
    user: AuthenticatedUser,
    value: unknown
  ): Promise<{
    total: number
    correct_count: number
    passed: boolean
    score_percent: number
    results: Array<{ question_id: string; is_correct: boolean; correct_index: number }>
  }> {
    if (!UUID_PATTERN.test(lessonId)) {
      throw new LessonRequestError('Lesson ID must be a valid UUID.', 400)
    }
    const lesson = await this.repo.findLessonById(lessonId)
    if (!lesson) {
      throw new LessonRequestError('Lesson not found.', 404)
    }
    await this.assertCourseAccess(lesson.course_id, user)

    if (!value || typeof value !== 'object' || !Array.isArray((value as any).answers)) {
      throw new LessonRequestError('Answers array is required.', 400)
    }
    const answers = (value as { answers: unknown }).answers as Array<{
      question_id: string
      selected_index: number
    }>
    for (const answer of answers) {
      if (!answer || typeof answer.question_id !== 'string' || !Number.isSafeInteger(answer.selected_index)) {
        throw new LessonRequestError('Answers format is invalid.', 400)
      }
    }

    const exercise = await this.repo.findExerciseByLesson(lessonId)
    if (!exercise) {
      throw new LessonRequestError('Bài giảng này chưa có quiz.', 404)
    }
    const knownIds = new Set(exercise.questions.map((q) => q.id))
    for (const answer of answers) {
      if (!knownIds.has(answer.question_id)) {
        throw new LessonRequestError('Câu trả lời chứa câu hỏi không thuộc quiz này.', 400)
      }
    }

    return this.repo.submitQuizAttempt(lessonId, exercise.id, user.id, answers)
  }

  /**
   * Kiểm tra video có PHÁT ĐƯỢC cho học viên hay không (gọi khi bấm "Kiểm tra"):
   * - YouTube: hỏi oEmbed của YouTube — video Riêng tư (Private)/không tồn tại
   *   sẽ bị từ chối (401/404), video Công khai hoặc Unlisted trả về kèm tiêu đề.
   * - Google Drive: thử tải thử file không đăng nhập — file "Bất kỳ ai có liên kết"
   *   trả 200; file "Hạn chế" bị đẩy sang trang đăng nhập Google.
   */
  async kiemTraVideo(value: { url?: unknown }): Promise<VideoCheckResult> {
    const rawUrl = typeof value?.url === 'string' ? value.url.trim() : ''
    if (!rawUrl) {
      throw new LessonRequestError('Video URL is required.', 400)
    }
    let url: URL
    try {
      url = new URL(rawUrl)
      if (url.protocol !== 'https:' && url.protocol !== 'http:') throw new Error()
    } catch {
      throw new LessonRequestError('Video URL must be a valid HTTP(S) link.', 400)
    }

    // Chặn probe vào địa chỉ nội bộ (SSRF)
    if (/^(localhost|127\.|10\.|192\.168\.|169\.254\.|0\.0\.0\.0)/.test(url.hostname)) {
      throw new LessonRequestError('Video URL must be a public link.', 400)
    }

    // ---- YouTube ----
    const youtubeId = extractYouTubeId(url)
    if (youtubeId) {
      const oembedUrl = `https://www.youtube.com/oembed?url=${encodeURIComponent(
        `https://www.youtube.com/watch?v=${youtubeId}`
      )}&format=json`
      try {
        const res = await fetch(oembedUrl, { signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) })
        if (res.ok) {
          const data = (await res.json()) as { title?: string }
          return {
            accessible: true,
            provider: 'youtube',
            title: data.title,
            message: 'Video hợp lệ',
          }
        }
        if (res.status === 401 || res.status === 403) {
          return {
            accessible: false,
            provider: 'youtube',
            message:
              'Video đang ở chế độ RIÊNG TƯ. Hãy đổi sang "Không liệt kê (Unlisted)" hoặc "Công khai".',
          }
        }
        if (res.status === 404) {
          return {
            accessible: false,
            provider: 'youtube',
            message:
              'Video đang ở chế độ Riêng tư (Private), đã bị xóa, hoặc link sai.',
          }
        }
        return {
          accessible: false,
          provider: 'youtube',
          checkFailed: true,
          message: `YouTube trả về mã ${res.status} — không xác nhận được video.`,
        }
      } catch (err) {
        if (err instanceof LessonRequestError) throw err
        return {
          accessible: false,
          provider: 'youtube',
          checkFailed: true,
          message: 'Không kết nối được YouTube để kiểm tra (lỗi mạng). Vui lòng thử lại.',
        }
      }
    }

    // ---- Google Drive ----
    const driveId = extractDriveId(url)
    if (driveId) {
      try {
        const res = await fetch(`https://drive.google.com/uc?export=download&id=${driveId}`, {
          redirect: 'follow',
          signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
        })
        const redirectedToLogin = res.url.includes('accounts.google.com')
        if (res.ok && !redirectedToLogin) {
          return {
            accessible: true,
            provider: 'drive',
            message:
              'File Drive hợp lệ, đang chia sẻ "Bất kỳ ai có liên kết"',
          }
        }
        return {
          accessible: false,
          provider: 'drive',
          message:
            'File Drive đang ở chế độ HẠN CHẾ/Riêng tư. Hãy bật chia sẻ "Bất kỳ ai có liên kết".',
        }
      } catch {
        return {
          accessible: false,
          provider: 'drive',
          checkFailed: true,
          message: 'Không kết nối được Google Drive để kiểm tra (lỗi mạng). Vui lòng thử lại.',
        }
      }
    }

    // ---- Nguồn khác: kiểm tra HTTP cơ bản ----
    try {
      const res = await fetch(url, { method: 'HEAD', signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) })
      return {
        accessible: res.ok,
        provider: 'other',
        checkFailed: !res.ok,
        message: res.ok
          ? 'Liên kết phản hồi OK (không kiểm tra sâu được với nguồn ngoài YouTube/Drive).'
          : `Liên kết trả về mã ${res.status} — có thể học viên không xem được.`,
      }
    } catch {
      return {
        accessible: false,
        provider: 'other',
        checkFailed: true,
        message: 'Không kết nối được liên kết video (lỗi mạng hoặc link sai).',
      }
    }
  }
  private signVideoStreamToken(payload: VideoStreamTokenPayload): string {
    if (!env.authJwtSecret || Buffer.byteLength(env.authJwtSecret, 'utf8') < 32) {
      throw new LessonRequestError('Video stream signing is not configured.', 503)
    }
    const encoded = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url')
    const signature = createHmac('sha256', env.authJwtSecret)
      .update(`lesson-video-stream:${encoded}`)
      .digest('base64url')
    return `${encoded}.${signature}`
  }

  private verifyVideoStreamToken(token: string, expectedLessonId: string): VideoStreamTokenPayload {
    if (!env.authJwtSecret || Buffer.byteLength(env.authJwtSecret, 'utf8') < 32) {
      throw new LessonRequestError('Video stream signing is not configured.', 503)
    }
    const trimmed = token.trim()
    const parts = trimmed.split('.')
    if (parts.length !== 2 || !parts[0] || !parts[1]) {
      throw new LessonRequestError('Invalid or missing video stream token.', 401)
    }
    const [encoded, providedSig] = parts
    const expectedSig = createHmac('sha256', env.authJwtSecret)
      .update(`lesson-video-stream:${encoded}`)
      .digest('base64url')

    const providedBuf = Buffer.from(providedSig, 'utf8')
    const expectedBuf = Buffer.from(expectedSig, 'utf8')
    if (providedBuf.length !== expectedBuf.length || !timingSafeEqual(providedBuf, expectedBuf)) {
      throw new LessonRequestError('Invalid or expired video stream token.', 401)
    }

    let parsed: unknown
    try {
      parsed = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8'))
    } catch {
      throw new LessonRequestError('Invalid video stream token payload.', 401)
    }

    if (!parsed || typeof parsed !== 'object') {
      throw new LessonRequestError('Invalid video stream token payload.', 401)
    }
    const payload = parsed as Partial<VideoStreamTokenPayload>
    const nowSeconds = Math.floor(Date.now() / 1000)
    if (
      typeof payload.lessonId !== 'string' ||
      payload.lessonId !== expectedLessonId ||
      typeof payload.userId !== 'string' ||
      !payload.userId ||
      (payload.role !== 'ADMIN' && payload.role !== 'TEACHER' && payload.role !== 'STUDENT') ||
      typeof payload.exp !== 'number' ||
      !Number.isFinite(payload.exp) ||
      payload.exp <= nowSeconds
    ) {
      throw new LessonRequestError('Invalid or expired video stream token.', 401)
    }

    return {
      lessonId: payload.lessonId,
      userId: payload.userId,
      role: payload.role,
      exp: payload.exp,
    }
  }

  /** Cấp signed stream token ngắn hạn để phát video Google Drive qua HTML5 <video> */
  async createGoogleDriveStreamToken(
    lessonId: string,
    user: AuthenticatedUser,
    options: { preferDirect?: boolean } = {}
  ): Promise<{ token: string; expiresInSeconds: number; hls: boolean }> {
    if (!UUID_PATTERN.test(lessonId)) {
      throw new LessonRequestError('Lesson ID must be a valid UUID.', 400)
    }
    const result = await this.repo.findLessonWithCourse(lessonId)
    if (!result) {
      throw new LessonRequestError('Lesson not found.', 404)
    }
    await this.assertCourseAccess(result.courseId, user)
    if (user.role === 'STUDENT' && result.lesson.status !== 'published') {
      throw new LessonRequestError('Lesson not found.', 404)
    }

    const driveFileId = extractGoogleDriveFileId(result.lesson.video_url)
    if (!driveFileId) {
      throw new LessonRequestError('Bài giảng này không sử dụng liên kết video Google Drive.', 400)
    }

    const readyAsset = options.preferDirect ? null : await this.videoService.findReadyAsset(lessonId)
    const ttl = readyAsset ? HLS_TOKEN_TTL_SECONDS : STREAM_TOKEN_TTL_SECONDS
    const exp = Math.floor(Date.now() / 1000) + ttl
    const token = this.signVideoStreamToken({
      lessonId,
      userId: user.id,
      role: user.role,
      exp,
    })

    return { token, expiresInSeconds: ttl, hls: Boolean(readyAsset) }
  }

  /** Xác thực stream token và trả về URL tải trực tiếp Google Drive để backend proxy Range */
  async resolveGoogleDriveStream(
    lessonId: string,
    token: string
  ): Promise<{ driveFileId: string; downloadUrl: string }> {
    if (!UUID_PATTERN.test(lessonId)) {
      throw new LessonRequestError('Lesson ID must be a valid UUID.', 400)
    }
    const verified = this.verifyVideoStreamToken(token, lessonId)

    const result = await this.repo.findLessonWithCourse(lessonId)
    if (!result) {
      throw new LessonRequestError('Lesson not found.', 404)
    }
    if (verified.role === 'STUDENT' && result.lesson.status !== 'published') {
      throw new LessonRequestError('Lesson not found.', 404)
    }

    const driveFileId = extractGoogleDriveFileId(result.lesson.video_url)
    if (!driveFileId) {
      throw new LessonRequestError('Google Drive video source not found for this lesson.', 404)
    }

    return {
      driveFileId,
      downloadUrl: `https://drive.usercontent.google.com/download?id=${encodeURIComponent(driveFileId)}&export=download&confirm=t`,
    }
  }

  // ============ VIDEO ĐÃ KHÓA (HLS AES-128) ============

  /** Kiểm tra vé xem + trạng thái bài, trả về video đã khóa sẵn sàng phát */
  private async resolveProtectedVideo(lessonId: string, token: string) {
    if (!UUID_PATTERN.test(lessonId)) {
      throw new LessonRequestError('Lesson ID must be a valid UUID.', 400)
    }
    const verified = this.verifyVideoStreamToken(token, lessonId)
    if (verified.role === 'STUDENT') {
      const lesson = await this.repo.findLessonById(lessonId)
      if (!lesson || lesson.status !== 'published') {
        throw new LessonRequestError('Lesson not found.', 404)
      }
    }
    const asset = await this.videoService.findReadyAsset(lessonId)
    if (!asset) {
      throw new LessonRequestError('Video bảo vệ của bài giảng này chưa sẵn sàng.', 404)
    }
    return asset
  }

  /** Danh sách phát HLS cho trình phát (không chứa link Drive hay chìa khóa) */
  async getProtectedPlaylist(lessonId: string, token: string): Promise<string> {
    const asset = await this.resolveProtectedVideo(lessonId, token)
    return buildClientPlaylist(asset)
  }

  /** Chìa khóa AES-128 (16 byte) — chỉ cấp khi vé xem còn hạn */
  async getProtectedKey(lessonId: string, token: string): Promise<Buffer> {
    const asset = await this.resolveProtectedVideo(lessonId, token)
    const key = Buffer.from(asset.encryption_key ?? '', 'hex')
    if (key.length !== 16) {
      throw new LessonRequestError('Video key is unavailable.', 500)
    }
    return key
  }

  /** ID file Drive của một đoạn đã khóa */
  async getProtectedSegmentFileId(lessonId: string, token: string, rawIndex: string): Promise<string> {
    const asset = await this.resolveProtectedVideo(lessonId, token)
    const index = Number(rawIndex)
    const segment = Number.isSafeInteger(index) && index >= 0 ? asset.segments[index] : undefined
    if (!segment) {
      throw new LessonRequestError('Video segment not found.', 404)
    }
    return segment.id
  }

  /** Trạng thái bảo vệ video các bài trong khóa (admin / giảng viên được phân công) */
  async getCourseVideoStatuses(
    courseId: string,
    user: AuthenticatedUser
  ): Promise<{ enabled: boolean; items: LessonVideoAssetSummary[] }> {
    const access = await this.assertCourseAccess(courseId, user)
    if (!this.videoService.isEnabled()) {
      return { enabled: false, items: [] }
    }
    return { enabled: true, items: await this.videoService.listStatusesForCourse(access.courseId) }
  }

  /** Xử lý lại video đã khóa của một bài */
  async reprocessLessonVideo(lessonId: string, user: AuthenticatedUser): Promise<void> {
    if (!UUID_PATTERN.test(lessonId)) {
      throw new LessonRequestError('Lesson ID must be a valid UUID.', 400)
    }
    const lesson = await this.repo.findLessonById(lessonId)
    if (!lesson) {
      throw new LessonRequestError('Lesson not found.', 404)
    }
    await this.assertCourseAccess(lesson.course_id, user)
    const driveFileId = extractGoogleDriveFileId(lesson.video_url)
    if (!driveFileId) {
      throw new LessonRequestError('Chỉ video Google Drive mới được bảo vệ (mã hóa).', 400)
    }
    if (!this.videoService.isEnabled()) {
      throw new LessonRequestError('Chưa cấu hình Google Drive để bảo vệ video.', 503)
    }
    await this.videoService.reprocessLesson(lessonId, driveFileId)
  }

  /** Xử lý lại mọi video Drive (chỉ admin; dùng khi đổi tài khoản Google Drive) */
  async reprocessAllVideos(): Promise<number> {
    if (!this.videoService.isEnabled()) {
      throw new LessonRequestError('Chưa cấu hình Google Drive để bảo vệ video.', 503)
    }
    return this.videoService.reprocessAll((url) => extractGoogleDriveFileId(url))
  }
}

export const lessonsService = new LessonsService()
