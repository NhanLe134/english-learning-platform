import { createHmac, timingSafeEqual } from 'node:crypto'
import { uploadImageBufferToCloudinary } from '../../config/cloudinary.js'
import { env } from '../../config/env.js'
import { extractGoogleDriveFileId } from '../lessons/lessons.service.js'
import { ExerciseRequestError } from './exercises.errors.js'
import { ExercisesRepository, UUID_PATTERN } from './exercises.repository.js'
import type {
  AuthenticatedExerciseUser,
  CourseExerciseAdminDetail,
  CourseExerciseStudentDetail,
  CourseExerciseSummary,
  ExerciseAnswerSubmission,
  ExerciseQuestionInput,
  ExerciseQuestionStudentView,
  ExerciseStatus,
  SaveCourseExerciseInput,
  SubmitCourseExerciseQuestionResult,
  SubmitCourseExerciseResult,
} from './exercises.types.js'

const TITLE_MAX_LENGTH = 200
const DESCRIPTION_MAX_LENGTH = 2000
const OPTION_MAX_LENGTH = 500
const ACCEPTED_ANSWER_MAX_LENGTH = 200
const MAX_TIME_LIMIT_MINUTES = 600
const DEFAULT_EXERCISE_MAX_SCORE = 10
const AUDIO_STREAM_TOKEN_TTL_SECONDS = 15 * 60
const MAX_UPLOAD_IMAGE_BYTES = 8 * 1024 * 1024
const ALLOWED_IMAGE_MIME_TYPES = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/gif',
])

interface ExerciseAudioStreamTokenPayload {
  scope: 'preview' | 'question'
  driveFileId: string
  userId: string
  exerciseId?: string
  questionId?: string
  exp: number
}

function normalizeMediaUrl(
  raw: unknown,
  kind: 'image' | 'audio',
  label: string
): string | undefined {
  if (raw === undefined || raw === null) return undefined
  if (typeof raw !== 'string') {
    throw new ExerciseRequestError(`${label} không hợp lệ.`, 400)
  }
  const trimmed = raw.trim()
  if (!trimmed) return undefined
  const isHttp = /^https?:\/\/\S+$/i.test(trimmed)
  const isDataUrl =
    kind === 'image'
      ? /^data:image\/[a-z0-9.+-]+;base64,/i.test(trimmed)
      : /^data:audio\/[a-z0-9.+-]+;base64,/i.test(trimmed)
  if (!isHttp && !isDataUrl) {
    throw new ExerciseRequestError(
      `${label} phải là đường dẫn http(s) hoặc tệp ${kind === 'image' ? 'hình ảnh' : 'âm thanh'} hợp lệ.`,
      400
    )
  }
  return trimmed
}

/**
 * Chia đều tổng điểm (làm tròn 2 chữ số thập phân) cho từng câu hỏi,
 * đảm bảo tổng điểm các câu luôn khớp chính xác với tổng điểm đã thiết lập.
 */
function splitTotalScoreEvenly(totalScore: number, count: number): number[] {
  if (count <= 0) return []
  const totalCents = Math.round(totalScore * 100)
  const baseCents = Math.floor(totalCents / count)
  const remainder = totalCents - baseCents * count
  return Array.from({ length: count }, (_, idx) => {
    const extra = idx >= count - remainder ? 1 : 0
    return (baseCents + extra) / 100
  })
}

function normalizeBlankAnswer(value: string, caseSensitive: boolean): string {
  const collapsed = value.trim().replace(/\s+/g, ' ')
  return caseSensitive ? collapsed : collapsed.toLowerCase()
}

function deterministicShuffle<T>(items: T[], seedStr: string): T[] {
  if (items.length <= 1) return [...items]
  let hash = 2166136261
  for (let i = 0; i < seedStr.length; i += 1) {
    hash ^= seedStr.charCodeAt(i)
    hash = Math.imul(hash, 16777619)
  }
  const copy = [...items]
  for (let i = copy.length - 1; i > 0; i -= 1) {
    hash ^= hash << 13
    hash ^= hash >>> 17
    hash ^= hash << 5
    const j = Math.abs(hash) % (i + 1)
    const tmp = copy[i]!
    copy[i] = copy[j]!
    copy[j] = tmp
  }
  // Ensure shuffled order differs from original when length >= 2
  const sameOrder = copy.every((item, idx) => item === items[idx])
  if (sameOrder && copy.length >= 2) {
    const first = copy[0]!
    copy[0] = copy[1]!
    copy[1] = first
  }
  return copy
}

function toStudentDetail(detail: CourseExerciseAdminDetail): CourseExerciseStudentDetail {
  const questions: ExerciseQuestionStudentView[] = detail.questions.map((question) => {
    if (question.question_type === 'multiple_choice') {
      return {
        id: question.id,
        sort_order: question.sort_order,
        question_type: 'multiple_choice',
        content: question.content,
        points: question.points,
        ...(question.image_url ? { image_url: question.image_url } : {}),
        ...(question.audio_url ? { audio_url: question.audio_url } : {}),
        options: question.options,
        allow_multiple: question.allow_multiple,
      }
    }
    if (question.question_type === 'fill_blank') {
      return {
        id: question.id,
        sort_order: question.sort_order,
        question_type: 'fill_blank',
        content: question.content,
        points: question.points,
        blank_count: question.blanks.length,
        case_sensitive: question.case_sensitive,
      }
    }
    if (question.question_type === 'matching') {
      const leftItems = question.pairs.map((p) => ({
        id: p.id,
        text: p.left,
        ...(p.left_image_url ? { image_url: p.left_image_url } : {}),
        ...(p.left_audio_url ? { audio_url: p.left_audio_url } : {}),
      }))
      const rightItems = deterministicShuffle(
        question.pairs.map((p) => ({
          id: p.right_id,
          text: p.right,
          ...(p.right_image_url ? { image_url: p.right_image_url } : {}),
          ...(p.right_audio_url ? { audio_url: p.right_audio_url } : {}),
        })),
        `${question.id}-matching`
      )
      return {
        id: question.id,
        sort_order: question.sort_order,
        question_type: 'matching',
        content: question.content,
        points: question.points,
        left_items: leftItems,
        right_items: rightItems,
      }
    }
    if (question.question_type === 'speaking') {
      return {
        id: question.id,
        sort_order: question.sort_order,
        question_type: 'speaking',
        content: question.content,
        points: question.points,
        ...(question.image_url ? { image_url: question.image_url } : {}),
        ...(question.sample_audio_url ? { sample_audio_url: question.sample_audio_url } : {}),
        ...(question.prompt_note ? { prompt_note: question.prompt_note } : {}),
      }
    }
    const tokensWithId = question.correct_tokens.map((text, idx) => ({
      id: `${question.id}-tok-${idx}`,
      text,
    }))
    return {
      id: question.id,
      sort_order: question.sort_order,
      question_type: 'reorder',
      content: question.content,
      points: question.points,
      split_mode: question.split_mode,
      tokens: deterministicShuffle(tokensWithId, `${question.id}-reorder`),
      ...(question.image_url ? { image_url: question.image_url } : {}),
      ...(question.audio_url ? { audio_url: question.audio_url } : {}),
    }
  })

  return {
    id: detail.id,
    course_id: detail.course_id,
    title: detail.title,
    description: detail.description,
    time_limit_minutes: detail.time_limit_minutes,
    max_score: detail.max_score,
    status: detail.status,
    question_count: detail.question_count,
    multiple_choice_count: detail.multiple_choice_count,
    fill_blank_count: detail.fill_blank_count,
    created_at: detail.created_at,
    updated_at: detail.updated_at,
    questions,
  }
}

export class ExercisesService {
  constructor(private readonly repo: ExercisesRepository = new ExercisesRepository()) {}

  private assertUuid(value: string, label: string): string {
    const trimmed = typeof value === 'string' ? value.trim() : ''
    if (!UUID_PATTERN.test(trimmed)) {
      throw new ExerciseRequestError(`${label} không hợp lệ.`, 400)
    }
    return trimmed
  }

  private async assertCourseAccess(
    courseIdentifier: string,
    user: AuthenticatedExerciseUser
  ): Promise<{ courseId: string; courseTitle: string; courseTeacherId: string }> {
    const trimmed = typeof courseIdentifier === 'string' ? courseIdentifier.trim() : ''
    if (!trimmed) {
      throw new ExerciseRequestError('Thiếu mã khóa học.', 400)
    }
    const access = await this.repo.findCourseAccess(trimmed, user)
    if (!access.exists) {
      throw new ExerciseRequestError('Không tìm thấy khóa học.', 404)
    }
    if (!access.allowed) {
      if (user.role === 'STUDENT') {
        throw new ExerciseRequestError(
          'Học viên chưa đăng ký hoặc chưa hoàn tất thanh toán khóa học này.',
          403
        )
      }
      throw new ExerciseRequestError('Bạn chưa được phân công phụ trách khóa học này.', 403)
    }
    return {
      courseId: access.courseId,
      courseTitle: access.courseTitle,
      courseTeacherId: access.courseTeacherId,
    }
  }

  private validateQuestionInput(raw: unknown, index: number): ExerciseQuestionInput {
    if (!raw || typeof raw !== 'object') {
      throw new ExerciseRequestError(`Câu hỏi ${index + 1} không hợp lệ.`, 400)
    }
    const item = raw as Record<string, unknown>
    const questionType = item.question_type
    const content = typeof item.content === 'string' ? item.content.trim() : ''
    if (!content) {
      throw new ExerciseRequestError(`Câu hỏi ${index + 1}: nội dung câu hỏi không được để trống.`, 400)
    }

    const rawPoints = item.points ?? 1
    const points = Number(rawPoints)
    if (!Number.isFinite(points) || points <= 0 || points > 100) {
      throw new ExerciseRequestError(`Câu hỏi ${index + 1}: điểm phải lớn hơn 0 và tối đa 100.`, 400)
    }

    if (questionType === 'multiple_choice') {
      if (!Array.isArray(item.options) || item.options.length < 2) {
        throw new ExerciseRequestError(
          `Câu hỏi ${index + 1}: trắc nghiệm cần ít nhất 2 lựa chọn.`,
          400
        )
      }
      const options = item.options.map((opt, optIdx) => {
        const text = typeof opt === 'string' ? opt.trim() : ''
        if (!text || text.length > OPTION_MAX_LENGTH) {
          throw new ExerciseRequestError(
            `Câu hỏi ${index + 1}: lựa chọn ${optIdx + 1} không được trống và tối đa ${OPTION_MAX_LENGTH} ký tự.`,
            400
          )
        }
        return text
      })

      const allowMultiple = Boolean(item.allow_multiple)
      const rawCorrect = Array.isArray(item.correct_indices) ? item.correct_indices : []
      const correctIndices = [
        ...new Set(
          rawCorrect
            .map((val) => Number(val))
            .filter((val) => Number.isInteger(val) && val >= 0 && val < options.length)
        ),
      ].sort((a, b) => a - b)

      if (correctIndices.length === 0) {
        throw new ExerciseRequestError(
          `Câu hỏi ${index + 1}: vui lòng chọn ít nhất 1 đáp án đúng.`,
          400
        )
      }
      if (!allowMultiple && correctIndices.length > 1) {
        throw new ExerciseRequestError(
          `Câu hỏi ${index + 1}: chế độ chọn 1 đáp án chỉ được phép có 1 đáp án đúng.`,
          400
        )
      }

      const imageUrl = normalizeMediaUrl(
        item.image_url,
        'image',
        `Câu hỏi ${index + 1} (hình ảnh)`
      )
      const audioUrl = normalizeMediaUrl(
        item.audio_url,
        'audio',
        `Câu hỏi ${index + 1} (âm thanh)`
      )

      return {
        question_type: 'multiple_choice',
        content,
        points,
        ...(imageUrl ? { image_url: imageUrl } : {}),
        ...(audioUrl ? { audio_url: audioUrl } : {}),
        allow_multiple: allowMultiple,
        options,
        correct_indices: correctIndices,
      }
    }

    if (questionType === 'fill_blank') {
      if (!Array.isArray(item.blanks) || item.blanks.length === 0) {
        throw new ExerciseRequestError(
          `Câu hỏi ${index + 1}: câu điền từ phải có ít nhất 1 ô trống và đáp án đúng.`,
          400
        )
      }

      const blanks = item.blanks.map((rawBlank, blankIdx) => {
        const blankObj =
          rawBlank && typeof rawBlank === 'object' ? (rawBlank as Record<string, unknown>) : {}
        const rawAnswers = Array.isArray(blankObj.accepted_answers) ? blankObj.accepted_answers : []
        const seen = new Set<string>()
        const acceptedAnswers: string[] = []
        for (const ans of rawAnswers) {
          const text = typeof ans === 'string' ? ans.trim() : ''
          if (!text) continue
          if (text.length > ACCEPTED_ANSWER_MAX_LENGTH) {
            throw new ExerciseRequestError(
              `Câu hỏi ${index + 1} (ô trống ${blankIdx + 1}): đáp án tối đa ${ACCEPTED_ANSWER_MAX_LENGTH} ký tự.`,
              400
            )
          }
          const key = text.toLowerCase()
          if (!seen.has(key)) {
            seen.add(key)
            acceptedAnswers.push(text)
          }
        }
        if (acceptedAnswers.length === 0) {
          throw new ExerciseRequestError(
            `Câu hỏi ${index + 1} (ô trống ${blankIdx + 1}): vui lòng nhập ít nhất 1 đáp án đúng.`,
            400
          )
        }
        return { accepted_answers: acceptedAnswers }
      })

      return {
        question_type: 'fill_blank',
        content,
        points,
        blanks,
        case_sensitive: Boolean(item.case_sensitive),
      }
    }

    if (questionType === 'matching') {
      if (!Array.isArray(item.pairs) || item.pairs.length < 2) {
        throw new ExerciseRequestError(
          `Câu hỏi ${index + 1}: dạng nối cặp cần ít nhất 2 cặp từ/câu.`,
          400
        )
      }
      const pairs = item.pairs.map((rawPair, pairIdx) => {
        const pairObj =
          rawPair && typeof rawPair === 'object' ? (rawPair as Record<string, unknown>) : {}
        const left = typeof pairObj.left === 'string' ? pairObj.left.trim() : ''
        const right = typeof pairObj.right === 'string' ? pairObj.right.trim() : ''
        const leftImageUrl = normalizeMediaUrl(
          pairObj.left_image_url,
          'image',
          `Câu hỏi ${index + 1} - cặp ${pairIdx + 1} (ảnh cột trái)`
        )
        const leftAudioUrl = normalizeMediaUrl(
          pairObj.left_audio_url,
          'audio',
          `Câu hỏi ${index + 1} - cặp ${pairIdx + 1} (âm thanh cột trái)`
        )
        const rightImageUrl = normalizeMediaUrl(
          pairObj.right_image_url,
          'image',
          `Câu hỏi ${index + 1} - cặp ${pairIdx + 1} (ảnh cột phải)`
        )
        const rightAudioUrl = normalizeMediaUrl(
          pairObj.right_audio_url,
          'audio',
          `Câu hỏi ${index + 1} - cặp ${pairIdx + 1} (âm thanh cột phải)`
        )
        const hasLeft = Boolean(left || leftImageUrl || leftAudioUrl)
        const hasRight = Boolean(right || rightImageUrl || rightAudioUrl)
        if (!hasLeft || !hasRight) {
          throw new ExerciseRequestError(
            `Câu hỏi ${index + 1}: cặp ${pairIdx + 1} cần có ít nhất văn bản, hình ảnh hoặc âm thanh ở cả cột trái và cột phải.`,
            400
          )
        }
        return {
          id: typeof pairObj.id === 'string' ? pairObj.id.trim() : undefined,
          right_id: typeof pairObj.right_id === 'string' ? pairObj.right_id.trim() : undefined,
          left,
          right,
          ...(leftImageUrl ? { left_image_url: leftImageUrl } : {}),
          ...(leftAudioUrl ? { left_audio_url: leftAudioUrl } : {}),
          ...(rightImageUrl ? { right_image_url: rightImageUrl } : {}),
          ...(rightAudioUrl ? { right_audio_url: rightAudioUrl } : {}),
        }
      })

      return {
        question_type: 'matching',
        content,
        points,
        pairs,
      }
    }

    if (questionType === 'reorder') {
      const sentence = typeof item.sentence === 'string' ? item.sentence.trim() : ''
      const splitMode = item.split_mode === 'phrase' ? 'phrase' : 'word'
      const rawTokens = Array.isArray(item.correct_tokens)
        ? item.correct_tokens.map((t) => String(t).trim()).filter(Boolean)
        : sentence
            .split(
              splitMode === 'phrase'
                ? /\s{2,}/.test(sentence)
                  ? /\s{2,}/
                  : /[/|]+/
                : /\s+/
            )
            .map((t) => t.trim())
            .filter(Boolean)

      if (rawTokens.length < 2) {
        throw new ExerciseRequestError(
          `Câu hỏi ${index + 1}: dạng sắp xếp câu cần ít nhất 2 ${
            splitMode === 'phrase' ? 'cụm từ' : 'từ'
          }.`,
          400
        )
      }

      const imageUrl = normalizeMediaUrl(
        item.image_url,
        'image',
        `Câu hỏi ${index + 1} (hình ảnh)`
      )
      const audioUrl = normalizeMediaUrl(
        item.audio_url,
        'audio',
        `Câu hỏi ${index + 1} (âm thanh)`
      )

      return {
        question_type: 'reorder',
        content,
        points,
        sentence: sentence || rawTokens.join(' '),
        split_mode: splitMode,
        correct_tokens: rawTokens,
        ...(imageUrl ? { image_url: imageUrl } : {}),
        ...(audioUrl ? { audio_url: audioUrl } : {}),
      }
    }

    if (questionType === 'speaking') {
      const imageUrl = normalizeMediaUrl(
        item.image_url,
        'image',
        `Câu hỏi ${index + 1} (ảnh đề bài nói)`
      )
      const sampleAudioUrl = normalizeMediaUrl(
        item.sample_audio_url,
        'audio',
        `Câu hỏi ${index + 1} (audio mẫu)`
      )
      const promptNote =
        typeof item.prompt_note === 'string' && item.prompt_note.trim()
          ? item.prompt_note.trim()
          : undefined

      return {
        question_type: 'speaking',
        content,
        points,
        ...(imageUrl ? { image_url: imageUrl } : {}),
        ...(sampleAudioUrl ? { sample_audio_url: sampleAudioUrl } : {}),
        ...(promptNote ? { prompt_note: promptNote } : {}),
      }
    }

    throw new ExerciseRequestError(
      `Câu hỏi ${index + 1}: dạng câu hỏi không được hỗ trợ.`,
      400
    )
  }

  private validateExerciseInput(rawBody: unknown): SaveCourseExerciseInput {
    if (!rawBody || typeof rawBody !== 'object') {
      throw new ExerciseRequestError('Dữ liệu bài tập không hợp lệ.', 400)
    }
    const body = rawBody as Record<string, unknown>

    const title = typeof body.title === 'string' ? body.title.trim() : ''
    if (!title || title.length > TITLE_MAX_LENGTH) {
      throw new ExerciseRequestError(
        `Tên bài tập là bắt buộc và tối đa ${TITLE_MAX_LENGTH} ký tự.`,
        400
      )
    }

    let description: string | null = null
    if (typeof body.description === 'string' && body.description.trim()) {
      description = body.description.trim()
      if (description.length > DESCRIPTION_MAX_LENGTH) {
        throw new ExerciseRequestError(
          `Mô tả bài tập tối đa ${DESCRIPTION_MAX_LENGTH} ký tự.`,
          400
        )
      }
    }

    let timeLimitMinutes: number | null = null
    if (body.time_limit_minutes !== undefined && body.time_limit_minutes !== null && body.time_limit_minutes !== '') {
      const parsedLimit = Number(body.time_limit_minutes)
      if (!Number.isInteger(parsedLimit) || parsedLimit < 1 || parsedLimit > MAX_TIME_LIMIT_MINUTES) {
        throw new ExerciseRequestError(
          `Thời gian làm bài phải là số nguyên từ 1 đến ${MAX_TIME_LIMIT_MINUTES} phút.`,
          400
        )
      }
      timeLimitMinutes = parsedLimit
    }

    const rawStatus = body.status ?? 'published'
    const allowedStatuses: ExerciseStatus[] = ['draft', 'published', 'archived']
    if (typeof rawStatus !== 'string' || !allowedStatuses.includes(rawStatus as ExerciseStatus)) {
      throw new ExerciseRequestError('Trạng thái bài tập không hợp lệ.', 400)
    }

    if (!Array.isArray(body.questions) || body.questions.length === 0) {
      throw new ExerciseRequestError('Bài tập phải có ít nhất 1 câu hỏi.', 400)
    }

    // Thang điểm bài tập luôn cố định 10 điểm và chia đều cho toàn bộ câu hỏi.
    const maxScore = DEFAULT_EXERCISE_MAX_SCORE

    const validatedQuestions = body.questions.map((q, idx) => this.validateQuestionInput(q, idx))
    const distributedPoints = splitTotalScoreEvenly(maxScore, validatedQuestions.length)
    const questions = validatedQuestions.map((q, idx) => ({
      ...q,
      points: distributedPoints[idx] ?? 1,
    }))

    return {
      title,
      description,
      time_limit_minutes: timeLimitMinutes,
      max_score: maxScore,
      status: rawStatus as ExerciseStatus,
      questions,
    }
  }

  async listExercisesForCourse(
    courseIdentifier: string,
    user: AuthenticatedExerciseUser
  ): Promise<CourseExerciseSummary[]> {
    const { courseId } = await this.assertCourseAccess(courseIdentifier, user)
    const includeUnpublished = user.role === 'ADMIN' || user.role === 'TEACHER'
    return this.repo.listByCourse(
      courseId,
      includeUnpublished,
      user.role === 'STUDENT' ? user.id : undefined
    )
  }

  async getExerciseDetail(
    exerciseId: string,
    user: AuthenticatedExerciseUser
  ): Promise<CourseExerciseAdminDetail | CourseExerciseStudentDetail> {
    const validId = this.assertUuid(exerciseId, 'Mã bài tập')
    const detail = await this.repo.findById(validId)
    if (!detail) {
      throw new ExerciseRequestError('Không tìm thấy bài tập.', 404)
    }

    await this.assertCourseAccess(detail.course_id, user)

    if (user.role === 'STUDENT') {
      if (detail.status !== 'published') {
        throw new ExerciseRequestError('Bài tập này chưa được công khai.', 403)
      }
      return toStudentDetail(detail)
    }

    return detail
  }

  async createCourseExercise(
    courseIdentifier: string,
    user: AuthenticatedExerciseUser,
    rawBody: unknown
  ): Promise<CourseExerciseAdminDetail> {
    if (user.role === 'STUDENT') {
      throw new ExerciseRequestError('Bạn không có quyền tạo bài tập.', 403)
    }
    const { courseId, courseTeacherId } = await this.assertCourseAccess(courseIdentifier, user)
    const input = this.validateExerciseInput(rawBody)
    const ownerProfileId = await this.repo.resolveOwnerProfileId(user.id, courseTeacherId)
    return this.repo.createForCourse(courseId, ownerProfileId, input)
  }

  async updateCourseExercise(
    exerciseId: string,
    user: AuthenticatedExerciseUser,
    rawBody: unknown
  ): Promise<CourseExerciseAdminDetail> {
    if (user.role === 'STUDENT') {
      throw new ExerciseRequestError('Bạn không có quyền sửa bài tập.', 403)
    }
    const validId = this.assertUuid(exerciseId, 'Mã bài tập')
    const existing = await this.repo.findById(validId)
    if (!existing) {
      throw new ExerciseRequestError('Không tìm thấy bài tập.', 404)
    }
    await this.assertCourseAccess(existing.course_id, user)

    const input = this.validateExerciseInput(rawBody)
    const updated = await this.repo.updateExercise(validId, input)
    if (!updated) {
      throw new ExerciseRequestError('Không tìm thấy bài tập.', 404)
    }
    return updated
  }

  async deleteCourseExercise(
    exerciseId: string,
    user: AuthenticatedExerciseUser
  ): Promise<void> {
    if (user.role === 'STUDENT') {
      throw new ExerciseRequestError('Bạn không có quyền xóa bài tập.', 403)
    }
    const validId = this.assertUuid(exerciseId, 'Mã bài tập')
    const existing = await this.repo.findById(validId)
    if (!existing) {
      throw new ExerciseRequestError('Không tìm thấy bài tập.', 404)
    }
    await this.assertCourseAccess(existing.course_id, user)

    const deleted = await this.repo.deleteExercise(validId)
    if (!deleted) {
      throw new ExerciseRequestError('Không tìm thấy bài tập.', 404)
    }
  }

  async submitCourseExercise(
    exerciseId: string,
    user: AuthenticatedExerciseUser,
    rawBody: unknown
  ): Promise<SubmitCourseExerciseResult> {
    const validId = this.assertUuid(exerciseId, 'Mã bài tập')
    const exercise = await this.repo.findById(validId)
    if (!exercise) {
      throw new ExerciseRequestError('Không tìm thấy bài tập.', 404)
    }

    await this.assertCourseAccess(exercise.course_id, user)

    if (user.role === 'STUDENT' && exercise.status !== 'published') {
      throw new ExerciseRequestError('Bài tập này chưa được công khai.', 403)
    }

    const body = rawBody && typeof rawBody === 'object' ? (rawBody as Record<string, unknown>) : {}
    if (!Array.isArray(body.answers)) {
      throw new ExerciseRequestError('Vui lòng gửi danh sách câu trả lời (answers).', 400)
    }

    const answersByQuestionId = new Map<string, Record<string, unknown>>()
    for (const rawAns of body.answers) {
      if (!rawAns || typeof rawAns !== 'object') continue
      const item = rawAns as Record<string, unknown>
      if (typeof item.question_id === 'string' && item.question_id.trim()) {
        answersByQuestionId.set(item.question_id.trim(), item)
      }
    }

    const results: SubmitCourseExerciseQuestionResult[] = []
    const storedAnswerPayloads = new Map<string, Record<string, unknown>>()
    const totalQuestions = exercise.questions.length
    const maxPoints = totalQuestions > 0 ? DEFAULT_EXERCISE_MAX_SCORE : 0
    const perQuestionPoints =
      totalQuestions > 0 ? Math.round((DEFAULT_EXERCISE_MAX_SCORE / totalQuestions) * 100) / 100 : 0
    let correctCount = 0

    for (const question of exercise.questions) {
      const given = answersByQuestionId.get(question.id)

      if (question.question_type === 'multiple_choice') {
        const rawIndices = Array.isArray(given?.selected_indices)
          ? given.selected_indices
          : typeof given?.selected_index === 'number'
            ? [given.selected_index]
            : []

        const selectedSorted = [
          ...new Set(
            rawIndices
              .map((idx) => Number(idx))
              .filter((idx) => Number.isInteger(idx) && idx >= 0 && idx < question.options.length)
          ),
        ].sort((a, b) => a - b)

        const expectedSorted = [...question.correct_indices].sort((a, b) => a - b)
        const isCorrect =
          expectedSorted.length > 0 &&
          selectedSorted.length === expectedSorted.length &&
          selectedSorted.every((val, idx) => val === expectedSorted[idx])

        const questionEarned = isCorrect ? perQuestionPoints : 0
        if (isCorrect) correctCount += 1

        storedAnswerPayloads.set(question.id, { selected_indices: selectedSorted })
        results.push({
          question_id: question.id,
          question_type: 'multiple_choice',
          is_correct: isCorrect,
          earned_points: questionEarned,
          max_points: perQuestionPoints,
          correct_indices: expectedSorted,
        })
      } else if (question.question_type === 'fill_blank') {
        const rawBlankAnswers = Array.isArray(given?.blank_answers)
          ? given.blank_answers.map((val) => (typeof val === 'string' ? val : String(val ?? '')))
          : typeof given?.answer_text === 'string'
            ? [given.answer_text]
            : []

        const isCorrect =
          question.blanks.length > 0 &&
          question.blanks.every((blank, blankIdx) => {
            const submittedVal = normalizeBlankAnswer(
              rawBlankAnswers[blankIdx] ?? '',
              question.case_sensitive
            )
            if (!submittedVal) return false
            return blank.accepted_answers.some(
              (accepted) =>
                normalizeBlankAnswer(accepted, question.case_sensitive) === submittedVal
            )
          })

        const questionEarned = isCorrect ? perQuestionPoints : 0
        if (isCorrect) correctCount += 1

        storedAnswerPayloads.set(question.id, { blank_answers: rawBlankAnswers })
        results.push({
          question_id: question.id,
          question_type: 'fill_blank',
          is_correct: isCorrect,
          earned_points: questionEarned,
          max_points: perQuestionPoints,
          accepted_answers_per_blank: question.blanks.map((b) => b.accepted_answers),
        })
      } else if (question.question_type === 'matching') {
        const rawPairs =
          given?.matching_pairs && typeof given.matching_pairs === 'object' && !Array.isArray(given.matching_pairs)
            ? (given.matching_pairs as Record<string, unknown>)
            : {}
        const submittedPairs: Record<string, string> = {}
        for (const [k, v] of Object.entries(rawPairs)) {
          if (typeof v === 'string' && v.trim()) {
            submittedPairs[k] = v.trim()
          }
        }

        const isCorrect =
          question.pairs.length > 0 &&
          question.pairs.every((pair) => submittedPairs[pair.id] === pair.right_id)

        const questionEarned = isCorrect ? perQuestionPoints : 0
        if (isCorrect) correctCount += 1

        storedAnswerPayloads.set(question.id, { matching_pairs: submittedPairs })
        results.push({
          question_id: question.id,
          question_type: 'matching',
          is_correct: isCorrect,
          earned_points: questionEarned,
          max_points: perQuestionPoints,
        })
      } else if (question.question_type === 'speaking') {
        const audioUrl = typeof given?.audio_url === 'string' ? given.audio_url.trim() : ''
        const transcript = typeof given?.transcript === 'string' ? given.transcript.trim() : ''
        storedAnswerPayloads.set(question.id, {
          audio_url: audioUrl,
          ...(transcript ? { transcript } : {}),
        })

        if (transcript) {
          const expectedWords = question.content
            .toLowerCase()
            .replace(/[^a-z0-9'\s]/gi, ' ')
            .split(/\s+/)
            .filter(Boolean)
          const spokenSet = new Set(
            transcript
              .toLowerCase()
              .replace(/[^a-z0-9'\s]/gi, ' ')
              .split(/\s+/)
              .filter(Boolean)
          )
          const matchedCount = expectedWords.filter((w) => spokenSet.has(w)).length
          const scorePercent =
            expectedWords.length > 0 ? Math.round((matchedCount / expectedWords.length) * 100) : 0
          const earnedPoints = Math.round((scorePercent / 100) * perQuestionPoints * 100) / 100
          const isCorrect = scorePercent >= 70
          if (isCorrect) correctCount += 1
          results.push({
            question_id: question.id,
            question_type: 'speaking',
            is_correct: isCorrect,
            pending_review: false,
            earned_points: earnedPoints,
            max_points: perQuestionPoints,
          })
        } else {
          results.push({
            question_id: question.id,
            question_type: 'speaking',
            is_correct: false,
            pending_review: true,
            earned_points: 0,
            max_points: perQuestionPoints,
          })
        }
      } else {
        const rawOrdered = Array.isArray(given?.ordered_tokens)
          ? given.ordered_tokens.map((val) => String(val ?? '').trim()).filter(Boolean)
          : []

        const isCorrect =
          question.correct_tokens.length > 0 &&
          rawOrdered.length === question.correct_tokens.length &&
          question.correct_tokens.every(
            (expected, idx) =>
              normalizeBlankAnswer(expected, false) ===
              normalizeBlankAnswer(rawOrdered[idx] ?? '', false)
          )

        const questionEarned = isCorrect ? perQuestionPoints : 0
        if (isCorrect) correctCount += 1

        storedAnswerPayloads.set(question.id, { ordered_tokens: rawOrdered })
        results.push({
          question_id: question.id,
          question_type: 'reorder',
          is_correct: isCorrect,
          earned_points: questionEarned,
          max_points: perQuestionPoints,
        })
      }
    }

    const earnedPoints =
      totalQuestions > 0
        ? Math.round((correctCount / totalQuestions) * DEFAULT_EXERCISE_MAX_SCORE * 100) / 100
        : 0
    const scorePercent = totalQuestions > 0 ? Math.round((correctCount / totalQuestions) * 100) : 0
    const passed = results.length > 0 && scorePercent >= 60

    let attemptSaved = false
    if (user.role === 'STUDENT') {
      attemptSaved = await this.repo.saveStudentAttempt(
        exercise.id,
        user.id,
        scorePercent,
        results,
        storedAnswerPayloads
      )
    }

    return {
      exercise_id: exercise.id,
      total_questions: exercise.questions.length,
      correct_count: correctCount,
      earned_points: Number(earnedPoints.toFixed(2)),
      max_points: Number(maxPoints.toFixed(2)),
      score_percent: scorePercent,
      passed,
      attempt_saved: attemptSaved,
      results,
    }
  }

  async uploadExerciseImage(
    buffer: Buffer,
    mimeType: string
  ): Promise<{ url: string; public_id: string }> {
    const normalizedType = mimeType.split(';')[0]?.trim().toLowerCase() ?? ''
    if (!ALLOWED_IMAGE_MIME_TYPES.has(normalizedType)) {
      throw new ExerciseRequestError(
        'Chỉ hỗ trợ tải lên hình ảnh định dạng JPG, PNG, WEBP hoặc GIF.',
        400
      )
    }
    if (!Buffer.isBuffer(buffer) || buffer.length === 0) {
      throw new ExerciseRequestError('Vui lòng chọn tệp hình ảnh hợp lệ.', 400)
    }
    if (buffer.length > MAX_UPLOAD_IMAGE_BYTES) {
      throw new ExerciseRequestError('Dung lượng hình ảnh tối đa 8MB.', 400)
    }

    try {
      return await uploadImageBufferToCloudinary(buffer, 'english-learning/exercises')
    } catch (error) {
      throw new ExerciseRequestError(
        error instanceof Error ? error.message : 'Không thể tải hình ảnh lên Cloudinary.',
        502
      )
    }
  }

  private signAudioStreamToken(payload: ExerciseAudioStreamTokenPayload): string {
    if (!env.authJwtSecret || Buffer.byteLength(env.authJwtSecret, 'utf8') < 32) {
      throw new ExerciseRequestError('Audio stream signing is not configured.', 503)
    }
    const encoded = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url')
    const signature = createHmac('sha256', env.authJwtSecret)
      .update(`exercise-audio-stream:${encoded}`)
      .digest('base64url')
    return `${encoded}.${signature}`
  }

  private verifyAudioStreamToken(token: string): ExerciseAudioStreamTokenPayload {
    if (!env.authJwtSecret || Buffer.byteLength(env.authJwtSecret, 'utf8') < 32) {
      throw new ExerciseRequestError('Audio stream signing is not configured.', 503)
    }
    const trimmed = token.trim()
    const parts = trimmed.split('.')
    if (parts.length !== 2 || !parts[0] || !parts[1]) {
      throw new ExerciseRequestError('Token phát âm thanh không hợp lệ.', 401)
    }
    const [encoded, providedSig] = parts
    const expectedSig = createHmac('sha256', env.authJwtSecret)
      .update(`exercise-audio-stream:${encoded}`)
      .digest('base64url')

    const providedBuf = Buffer.from(providedSig, 'utf8')
    const expectedBuf = Buffer.from(expectedSig, 'utf8')
    if (providedBuf.length !== expectedBuf.length || !timingSafeEqual(providedBuf, expectedBuf)) {
      throw new ExerciseRequestError('Token phát âm thanh không hợp lệ hoặc đã hết hạn.', 401)
    }

    let parsed: unknown
    try {
      parsed = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8'))
    } catch {
      throw new ExerciseRequestError('Token phát âm thanh không hợp lệ.', 401)
    }

    if (!parsed || typeof parsed !== 'object') {
      throw new ExerciseRequestError('Token phát âm thanh không hợp lệ.', 401)
    }

    const payload = parsed as Partial<ExerciseAudioStreamTokenPayload>
    const nowSeconds = Math.floor(Date.now() / 1000)
    if (
      (payload.scope !== 'preview' && payload.scope !== 'question') ||
      typeof payload.driveFileId !== 'string' ||
      !payload.driveFileId ||
      typeof payload.userId !== 'string' ||
      !payload.userId ||
      typeof payload.exp !== 'number' ||
      !Number.isFinite(payload.exp) ||
      payload.exp <= nowSeconds
    ) {
      throw new ExerciseRequestError('Token phát âm thanh không hợp lệ hoặc đã hết hạn.', 401)
    }

    return payload as ExerciseAudioStreamTokenPayload
  }

  private buildDriveDownloadUrl(driveFileId: string): string {
    return `https://drive.usercontent.google.com/download?id=${encodeURIComponent(driveFileId)}&export=download&confirm=t`
  }

  createAudioPreviewToken(
    audioUrl: string,
    user: AuthenticatedExerciseUser
  ): { token: string; expiresInSeconds: number } {
    if (user.role === 'STUDENT') {
      throw new ExerciseRequestError('Không có quyền xem trước âm thanh.', 403)
    }
    const driveFileId = extractGoogleDriveFileId(audioUrl)
    if (!driveFileId) {
      throw new ExerciseRequestError(
        'Liên kết Google Drive không hợp lệ. Vui lòng dán link chia sẻ file Google Drive.',
        400
      )
    }
    const exp = Math.floor(Date.now() / 1000) + AUDIO_STREAM_TOKEN_TTL_SECONDS
    const token = this.signAudioStreamToken({
      scope: 'preview',
      driveFileId,
      userId: user.id,
      exp,
    })
    return { token, expiresInSeconds: AUDIO_STREAM_TOKEN_TTL_SECONDS }
  }

  resolveAudioPreviewStream(token: string): { driveFileId: string; downloadUrl: string } {
    const verified = this.verifyAudioStreamToken(token)
    if (verified.scope !== 'preview') {
      throw new ExerciseRequestError('Token xem trước âm thanh không hợp lệ.', 401)
    }
    return {
      driveFileId: verified.driveFileId,
      downloadUrl: this.buildDriveDownloadUrl(verified.driveFileId),
    }
  }

  async createQuestionAudioStreamToken(
    exerciseId: string,
    questionId: string,
    user: AuthenticatedExerciseUser,
    itemId?: string
  ): Promise<{ token: string; expiresInSeconds: number }> {
    const validExerciseId = this.assertUuid(exerciseId, 'Mã bài tập')
    const validQuestionId = this.assertUuid(questionId, 'Mã câu hỏi')
    const detail = await this.repo.findById(validExerciseId)
    if (!detail) {
      throw new ExerciseRequestError('Không tìm thấy bài tập.', 404)
    }

    await this.assertCourseAccess(detail.course_id, user)
    if (user.role === 'STUDENT' && detail.status !== 'published') {
      throw new ExerciseRequestError('Bài tập này chưa được công khai.', 403)
    }

    const question = detail.questions.find((q) => q.id === validQuestionId)
    let rawAudioUrl: string | undefined
    if (
      question &&
      (question.question_type === 'multiple_choice' || question.question_type === 'reorder')
    ) {
      rawAudioUrl = question.audio_url
    } else if (question?.question_type === 'speaking') {
      rawAudioUrl = question.sample_audio_url
    } else if (question?.question_type === 'matching' && itemId) {
      const pair = question.pairs.find((p) => p.id === itemId || p.right_id === itemId)
      rawAudioUrl = pair ? (pair.id === itemId ? pair.left_audio_url : pair.right_audio_url) : undefined
    }

    if (!rawAudioUrl) {
      throw new ExerciseRequestError('Câu hỏi này chưa có tệp âm thanh.', 404)
    }

    const driveFileId = extractGoogleDriveFileId(rawAudioUrl)
    if (!driveFileId) {
      throw new ExerciseRequestError('Câu hỏi này không sử dụng liên kết Google Drive.', 400)
    }

    const exp = Math.floor(Date.now() / 1000) + AUDIO_STREAM_TOKEN_TTL_SECONDS
    const token = this.signAudioStreamToken({
      scope: 'question',
      driveFileId,
      userId: user.id,
      exerciseId: validExerciseId,
      questionId: validQuestionId,
      exp,
    })
    return { token, expiresInSeconds: AUDIO_STREAM_TOKEN_TTL_SECONDS }
  }

  resolveQuestionAudioStream(
    exerciseId: string,
    questionId: string,
    token: string
  ): { driveFileId: string; downloadUrl: string } {
    const validExerciseId = this.assertUuid(exerciseId, 'Mã bài tập')
    const validQuestionId = this.assertUuid(questionId, 'Mã câu hỏi')
    const verified = this.verifyAudioStreamToken(token)
    if (
      verified.scope !== 'question' ||
      verified.exerciseId !== validExerciseId ||
      verified.questionId !== validQuestionId
    ) {
      throw new ExerciseRequestError('Token phát âm thanh không hợp lệ.', 401)
    }
    return {
      driveFileId: verified.driveFileId,
      downloadUrl: this.buildDriveDownloadUrl(verified.driveFileId),
    }
  }
}

export const exercisesService = new ExercisesService()
export type { ExerciseAnswerSubmission }
