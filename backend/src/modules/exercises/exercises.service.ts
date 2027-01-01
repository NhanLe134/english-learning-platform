import { createHmac, timingSafeEqual } from 'node:crypto'
import { uploadImageBufferToCloudinary } from '../../config/cloudinary.js'
import { env } from '../../config/env.js'
import { deriveStudentStatus } from '../grading/grading.service.js'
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
  ExerciseSectionInput,
  ExerciseStatus,
  ReadingHighlightRange,
  SaveCourseExerciseInput,
  StudentAttemptHistory,
  SubmitCourseExerciseQuestionResult,
  SubmitCourseExerciseResult,
} from './exercises.types.js'

const TITLE_MAX_LENGTH = 200
const DESCRIPTION_MAX_LENGTH = 2000
const OPTION_MAX_LENGTH = 500
const ACCEPTED_ANSWER_MAX_LENGTH = 200
const MAX_TIME_LIMIT_MINUTES = 600
const MAX_WORD_LIMIT = 2000
const READING_PASSAGE_MAX_LENGTH = 20000
const MAX_SECTIONS = 20
const MAX_SECTION_POSITION = 1000
const MAX_HIGHLIGHT_RANGES = 300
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
  scope: 'preview' | 'question' | 'exercise'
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

function normalizeSpeech(text: string): string {
  return text.toLowerCase().replace(/’/g, "'").replace(/[^a-z0-9']+/g, ' ').trim()
}

function parseSpeakingKeywords(raw: unknown): string[] {
  if (raw == null) return []
  if (!Array.isArray(raw)) throw new ExerciseRequestError('Danh sách từ khóa không hợp lệ.', 400)
  const unique = new Map<string, string>()
  for (const value of raw) {
    const label = typeof value === 'string' ? value.trim() : ''
    const key = normalizeSpeech(label)
    if (!/[a-z0-9]/.test(key)) throw new ExerciseRequestError('Vui lòng nhập từ khóa tiếng Anh.', 400)
    if (!unique.has(key)) unique.set(key, label)
  }
  return [...unique.values()]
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
        ...(question.correct_answer_translation
          ? { correct_answer_translation: question.correct_answer_translation }
          : {}),
        ...(question.section_id ? { section_id: question.section_id } : {}),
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
        ...(question.audio_url ? { audio_url: question.audio_url } : {}),
        ...(question.section_id ? { section_id: question.section_id } : {}),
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
        ...(question.speaking_text ? { speaking_text: question.speaking_text } : {}),
        ...(question.grading_keywords?.length ? { grading_keywords: question.grading_keywords } : {}),
        ...(question.prompt_note ? { prompt_note: question.prompt_note } : {}),
      }
    }
    if (question.question_type === 'writing') {
      return {
        id: question.id,
        sort_order: question.sort_order,
        question_type: 'writing',
        content: question.content,
        points: question.points,
        ...(question.image_url ? { image_url: question.image_url } : {}),
        ...(question.word_limit_min !== undefined
          ? { word_limit_min: question.word_limit_min }
          : {}),
        ...(question.word_limit_max !== undefined
          ? { word_limit_max: question.word_limit_max }
          : {}),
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
    due_date: detail.due_date,
    audio_url: detail.audio_url,
    reading_passage: detail.reading_passage,
    sections: detail.sections,
    max_score: detail.max_score,
    status: detail.status,
    question_count: detail.question_count,
    multiple_choice_count: detail.multiple_choice_count,
    fill_blank_count: detail.fill_blank_count,
    speaking_count: detail.speaking_count,
    writing_count: detail.writing_count,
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
        ...(typeof item.correct_answer_translation === 'string' &&
        item.correct_answer_translation.trim()
          ? { correct_answer_translation: item.correct_answer_translation.trim() }
          : {}),
        ...(typeof item.section_id === 'string' && item.section_id.trim()
          ? { section_id: item.section_id.trim() }
          : {}),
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

        // Bản dịch tiếng Việt song song với danh sách đáp án (hiển thị khi học viên xem lại bài).
        const rawTranslations = Array.isArray(blankObj.translations) ? blankObj.translations : []
        const translations = rawTranslations
          .map((t) => (typeof t === 'string' ? t.trim() : ''))
          .slice(0, acceptedAnswers.length)
        while (translations.length < acceptedAnswers.length) translations.push('')
        const hasTranslations = translations.some((t) => t)

        const blankAudioUrl = normalizeMediaUrl(
          blankObj.audio_url,
          'audio',
          `Câu hỏi ${index + 1} (âm thanh)`
        )

        return {
          accepted_answers: acceptedAnswers,
          ...(hasTranslations ? { translations } : {}),
          ...(blankAudioUrl ? { audio_url: blankAudioUrl } : {}),
        }
      })

      const audioUrl = normalizeMediaUrl(
        item.audio_url,
        'audio',
        `Câu hỏi ${index + 1} (âm thanh)`
      )

      return {
        question_type: 'fill_blank',
        content,
        points,
        blanks,
        case_sensitive: Boolean(item.case_sensitive),
        ...(audioUrl ? { audio_url: audioUrl } : {}),
        ...(typeof item.section_id === 'string' && item.section_id.trim()
          ? { section_id: item.section_id.trim() }
          : {}),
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
      const speakingText = typeof item.speaking_text === 'string' ? item.speaking_text.trim() : ''
      const keywords = parseSpeakingKeywords(item.grading_keywords)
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
        ...(speakingText ? { speaking_text: speakingText } : {}),
        ...(keywords.length ? { grading_keywords: keywords } : {}),
        ...(promptNote ? { prompt_note: promptNote } : {}),
      }
    }

    if (questionType === 'writing') {
      const imageUrl = normalizeMediaUrl(
        item.image_url,
        'image',
        `Câu hỏi ${index + 1} (hình ảnh đính kèm)`
      )

      let wordLimitMin: number | undefined
      if (item.word_limit_min !== undefined && item.word_limit_min !== null && item.word_limit_min !== '') {
        const parsed = Number(item.word_limit_min)
        if (!Number.isInteger(parsed) || parsed < 1 || parsed > MAX_WORD_LIMIT) {
          throw new ExerciseRequestError(
            `Câu hỏi ${index + 1}: số từ tối thiểu phải là số nguyên từ 1 đến ${MAX_WORD_LIMIT}.`,
            400
          )
        }
        wordLimitMin = parsed
      }

      let wordLimitMax: number | undefined
      if (item.word_limit_max !== undefined && item.word_limit_max !== null && item.word_limit_max !== '') {
        const parsed = Number(item.word_limit_max)
        if (!Number.isInteger(parsed) || parsed < 1 || parsed > MAX_WORD_LIMIT) {
          throw new ExerciseRequestError(
            `Câu hỏi ${index + 1}: số từ tối đa phải là số nguyên từ 1 đến ${MAX_WORD_LIMIT}.`,
            400
          )
        }
        wordLimitMax = parsed
      }

      if (
        wordLimitMin !== undefined &&
        wordLimitMax !== undefined &&
        wordLimitMax < wordLimitMin
      ) {
        throw new ExerciseRequestError(
          `Câu hỏi ${index + 1}: số từ tối đa phải lớn hơn hoặc bằng số từ tối thiểu.`,
          400
        )
      }

      return {
        question_type: 'writing',
        content,
        points,
        ...(imageUrl ? { image_url: imageUrl } : {}),
        ...(wordLimitMin !== undefined ? { word_limit_min: wordLimitMin } : {}),
        ...(wordLimitMax !== undefined ? { word_limit_max: wordLimitMax } : {}),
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

    let dueDate: string | null = null
    if (body.due_date !== undefined && body.due_date !== null && body.due_date !== '') {
      if (typeof body.due_date !== 'string') {
        throw new ExerciseRequestError('Hạn nộp bài không hợp lệ.', 400)
      }
      const parsedDate = new Date(body.due_date)
      if (Number.isNaN(parsedDate.getTime())) {
        throw new ExerciseRequestError('Hạn nộp bài không hợp lệ. Vui lòng chọn ngày giờ đúng định dạng.', 400)
      }
      dueDate = parsedDate.toISOString()
    }

    let exerciseAudioUrl: string | undefined
    if (body.audio_url !== undefined && body.audio_url !== null && body.audio_url !== '') {
      exerciseAudioUrl = normalizeMediaUrl(body.audio_url, 'audio', 'Âm thanh của bài tập')
    }

    let readingPassage: string | null = null
    if (body.reading_passage !== undefined && body.reading_passage !== null && body.reading_passage !== '') {
      if (typeof body.reading_passage !== 'string') {
        throw new ExerciseRequestError('Nội dung bài đọc không hợp lệ.', 400)
      }
      readingPassage = body.reading_passage.trim()
      if (readingPassage.length > READING_PASSAGE_MAX_LENGTH) {
        throw new ExerciseRequestError(
          `Nội dung bài đọc tối đa ${READING_PASSAGE_MAX_LENGTH} ký tự.`,
          400
        )
      }
    }

    // Các phần Listening/Reading của bài tập (cho phép nhiều phần)
    let sections: ExerciseSectionInput[] | undefined
    if (body.sections !== undefined && body.sections !== null) {
      if (!Array.isArray(body.sections)) {
        throw new ExerciseRequestError('Danh sách phần của bài tập không hợp lệ.', 400)
      }
      if (body.sections.length > MAX_SECTIONS) {
        throw new ExerciseRequestError(
          `Một bài tập tối đa ${MAX_SECTIONS} phần Listening/Reading.`,
          400
        )
      }
      const seenSectionIds = new Set<string>()
      sections = body.sections.map((rawSection, secIdx) => {
        const obj =
          rawSection && typeof rawSection === 'object' ? (rawSection as Record<string, unknown>) : {}
        const kind = obj.kind
        if (kind !== 'listening' && kind !== 'reading') {
          throw new ExerciseRequestError(
            `Phần ${secIdx + 1}: loại phần phải là 'listening' hoặc 'reading'.`,
            400
          )
        }
        const rawId = typeof obj.id === 'string' ? obj.id.trim() : ''
        const id = rawId || `sec-${Date.now().toString(36)}-${secIdx}`
        if (seenSectionIds.has(id)) {
          throw new ExerciseRequestError(`Phần ${secIdx + 1}: mã phần bị trùng lặp.`, 400)
        }
        seenSectionIds.add(id)
        const title =
          typeof obj.title === 'string' && obj.title.trim() ? obj.title.trim() : undefined
        const audioUrl =
          kind === 'listening'
            ? normalizeMediaUrl(obj.audio_url, 'audio', `Phần ${secIdx + 1} (âm thanh)`)
            : undefined
        let passage: string | undefined
        if (kind === 'reading' && obj.reading_passage !== undefined && obj.reading_passage !== null && obj.reading_passage !== '') {
          if (typeof obj.reading_passage !== 'string') {
            throw new ExerciseRequestError(`Phần ${secIdx + 1}: nội dung bài đọc không hợp lệ.`, 400)
          }
          passage = obj.reading_passage.trim()
          if (passage.length > READING_PASSAGE_MAX_LENGTH) {
            throw new ExerciseRequestError(
              `Phần ${secIdx + 1}: nội dung bài đọc tối đa ${READING_PASSAGE_MAX_LENGTH} ký tự.`,
              400
            )
          }
        }
        if (kind === 'listening' && !audioUrl) {
          throw new ExerciseRequestError(
            `Phần Listening ${secIdx + 1}: vui lòng tải file audio lên hoặc dán link Google Drive.`,
            400
          )
        }
        if (kind === 'reading' && !passage) {
          throw new ExerciseRequestError(
            `Phần Reading ${secIdx + 1}: vui lòng nhập nội dung bài đọc.`,
            400
          )
        }
        let position: number | undefined
        if (obj.position !== undefined && obj.position !== null) {
          if (
            typeof obj.position !== 'number' ||
            !Number.isInteger(obj.position) ||
            obj.position < 0 ||
            obj.position > MAX_SECTION_POSITION
          ) {
            throw new ExerciseRequestError(`Phần ${secIdx + 1}: vị trí của phần không hợp lệ.`, 400)
          }
          position = obj.position
        }
        return {
          id,
          kind,
          ...(title ? { title } : {}),
          ...(audioUrl ? { audio_url: audioUrl } : {}),
          ...(passage ? { reading_passage: passage } : {}),
          ...(position !== undefined ? { position } : {}),
        }
      })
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
      due_date: dueDate,
      ...(exerciseAudioUrl ? { audio_url: exerciseAudioUrl } : {}),
      reading_passage: readingPassage,
      ...(sections ? { sections } : {}),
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

  /**
   * Lịch sử nộp bài của học viên trong khóa học: lượt nộp mới nhất cho từng bài tập
   * cùng trạng thái chấm (chờ chấm / đã chấm / yêu cầu làm lại / nộp trễ).
   */
  async getStudentAttemptHistory(
    courseIdentifier: string,
    user: AuthenticatedExerciseUser
  ): Promise<StudentAttemptHistory[]> {
    if (user.role !== 'STUDENT') {
      throw new ExerciseRequestError('Chức năng này chỉ dành cho học viên.', 403)
    }
    const { courseId } = await this.assertCourseAccess(courseIdentifier, user)
    const rows = await this.repo.listStudentAttemptHistory(courseId, user.id)
    return rows.map((row) => {
      const studentStatus = deriveStudentStatus(
        { status: row.attempt_status, submitted_at: row.submitted_at || null },
        row.manual_submissions,
        row.due_date
      )
      const reviews = row.manual_submissions.filter((s) => s.review !== null)
      const teacherScore =
        reviews.length > 0 && reviews[0]?.review ? reviews[0].review.score : null
      const feedbackParts = reviews
        .map((s) => s.review?.feedback.trim() ?? '')
        .filter(Boolean)
      return {
        exercise_id: row.exercise_id,
        attempt_id: row.attempt_id,
        submitted_at: row.submitted_at,
        attempt_status: row.attempt_status,
        auto_score: row.auto_score,
        student_status: studentStatus,
        teacher_score: teacherScore,
        teacher_feedback: feedbackParts.length > 0 ? feedbackParts.join('\n\n') : null,
        manual_submissions: row.manual_submissions,
      }
    })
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
    let partialCredit = 0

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
          ...(question.correct_answer_translation
            ? { correct_answer_translation: question.correct_answer_translation }
            : {}),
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
          accepted_answer_translations_per_blank: question.blanks.map((b) =>
            (b.translations ?? []).length > 0
              ? b.accepted_answers.map((_, idx) => b.translations?.[idx] ?? '')
              : b.accepted_answers.map(() => '')
          ),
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

        const correctPairs = question.pairs.filter(
          (pair) => submittedPairs[pair.id] === pair.right_id
        ).length
        const credit = question.pairs.length ? correctPairs / question.pairs.length : 0
        const isCorrect = credit === 1
        const questionEarned = Math.round((maxPoints * credit * 100) / totalQuestions) / 100
        if (isCorrect) correctCount += 1
        else partialCredit += credit

        storedAnswerPayloads.set(question.id, { matching_pairs: submittedPairs })
        results.push({
          question_id: question.id,
          question_type: 'matching',
          is_correct: isCorrect,
          correct_pairs: Object.fromEntries(question.pairs.map(pair => [pair.id, pair.right_id])),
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

        const keywords = question.grading_keywords ?? []
        const spoken = normalizeSpeech(transcript)
        if (audioUrl && spoken && keywords.length) {
          const matched = keywords.filter(word => (' ' + spoken + ' ').includes(' ' + normalizeSpeech(word) + ' ')).length
          const credit = matched / keywords.length
          const earnedPoints = Math.round((maxPoints * credit * 100) / totalQuestions) / 100
          const isCorrect = matched === keywords.length
          if (isCorrect) correctCount += 1
          else partialCredit += credit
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
      } else if (question.question_type === 'writing') {
        const rawText = typeof given?.text_content === 'string' ? given.text_content : ''
        const wordCount = rawText.trim() ? rawText.trim().split(/\s+/).filter(Boolean).length : 0
        storedAnswerPayloads.set(question.id, { text_content: rawText })

        // Bài viết do giáo viên chấm thủ công: luôn ở trạng thái chờ chấm.
        results.push({
          question_id: question.id,
          question_type: 'writing',
          is_correct: false,
          pending_review: true,
          earned_points: 0,
          max_points: perQuestionPoints,
          word_count: wordCount,
        })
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
          correct_tokens: question.correct_tokens,
          earned_points: questionEarned,
          max_points: perQuestionPoints,
        })
      }
    }

    // Keep fractional credit unrounded until the final score is calculated.
    const scoreRatio = totalQuestions > 0 ? (correctCount + partialCredit) / totalQuestions : 0
    const earnedPoints = Math.round(scoreRatio * maxPoints * 100) / 100
    const scorePercent = Math.round(scoreRatio * 100)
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

  /**
   * Highlight bài đọc của học viên: đọc / lưu (upsert theo student + exercise).
   * Highlight lưu dạng dict theo section (phần Reading): { [sectionId]: ranges[] };
   * khóa 'default' dùng cho bài đọc kiểu cũ (exercises.reading_passage).
   */
  async getStudentReadingHighlights(
    exerciseId: string,
    user: AuthenticatedExerciseUser
  ): Promise<{ highlights: Record<string, ReadingHighlightRange[]> }> {
    const validId = this.assertUuid(exerciseId, 'Mã bài tập')
    const detail = await this.repo.findById(validId)
    if (!detail) {
      throw new ExerciseRequestError('Không tìm thấy bài tập.', 404)
    }
    await this.assertCourseAccess(detail.course_id, user)
    if (user.role !== 'STUDENT') {
      throw new ExerciseRequestError('Chỉ học viên mới có highlight bài đọc.', 403)
    }
    const highlights = await this.repo.getReadingHighlights(validId, user.id)
    return { highlights: highlights as unknown as Record<string, ReadingHighlightRange[]> }
  }

  async saveStudentReadingHighlights(
    exerciseId: string,
    user: AuthenticatedExerciseUser,
    rawBody: unknown
  ): Promise<{ saved: number }> {
    const validId = this.assertUuid(exerciseId, 'Mã bài tập')
    const detail = await this.repo.findById(validId)
    if (!detail) {
      throw new ExerciseRequestError('Không tìm thấy bài tập.', 404)
    }
    await this.assertCourseAccess(detail.course_id, user)
    if (user.role !== 'STUDENT') {
      throw new ExerciseRequestError('Chỉ học viên mới có highlight bài đọc.', 403)
    }

    const body = rawBody && typeof rawBody === 'object' ? (rawBody as Record<string, unknown>) : {}
    const rawHighlights = body.highlights
    if (!rawHighlights || typeof rawHighlights !== 'object' || Array.isArray(rawHighlights)) {
      throw new ExerciseRequestError('Danh sách highlight không hợp lệ.', 400)
    }

    const readingSections = new Map<string, number>()
    for (const section of detail.sections ?? []) {
      if (section.kind === 'reading') {
        readingSections.set(section.id, (section.reading_passage ?? '').length)
      }
    }
    // Bài đọc kiểu cũ (reading_passage ở mức bài tập) dùng khóa 'default'
    if (detail.reading_passage) {
      readingSections.set('default', detail.reading_passage.length)
    }

    const parsed: Record<string, ReadingHighlightRange[]> = {}
    let saved = 0
    for (const [sectionId, rawRanges] of Object.entries(
      rawHighlights as Record<string, unknown>
    )) {
      if (!readingSections.has(sectionId)) {
        throw new ExerciseRequestError(
          'Vùng highlight không khớp với phần bài đọc nào của bài tập này.',
          400
        )
      }
      if (!Array.isArray(rawRanges)) {
        throw new ExerciseRequestError('Danh sách highlight không hợp lệ.', 400)
      }
      if (rawRanges.length > MAX_HIGHLIGHT_RANGES) {
        throw new ExerciseRequestError(
          `Tối đa ${MAX_HIGHLIGHT_RANGES} vùng highlight cho mỗi bài đọc.`,
          400
        )
      }
      const passageLength = readingSections.get(sectionId) ?? 0
      parsed[sectionId] = rawRanges.map((raw) => {
        const item = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {}
        const start = Number(item.start)
        const end = Number(item.end)
        if (!Number.isInteger(start) || !Number.isInteger(end) || start < 0 || end <= start) {
          throw new ExerciseRequestError('Vị trí highlight không hợp lệ.', 400)
        }
        if (end > passageLength) {
          throw new ExerciseRequestError('Vị trí highlight vượt quá nội dung bài đọc.', 400)
        }
        const color =
          typeof item.color === 'string' && /^#[0-9a-f]{6}$/i.test(item.color.trim())
            ? item.color.trim()
            : undefined
        return {
          start,
          end,
          ...(color ? { color } : {}),
        }
      })
      saved += parsed[sectionId]!.length
    }

    await this.repo.saveReadingHighlights(
      validId,
      user.id,
      parsed as unknown as Record<string, unknown>[]
    )
    return { saved }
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
      (payload.scope !== 'preview' && payload.scope !== 'question' && payload.scope !== 'exercise') ||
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
    if (verified.scope !== 'preview' && verified.scope !== 'exercise') {
      throw new ExerciseRequestError('Token xem trước âm thanh không hợp lệ.', 401)
    }
    return {
      driveFileId: verified.driveFileId,
      downloadUrl: this.buildDriveDownloadUrl(verified.driveFileId),
    }
  }

  /**
   * Cấp đường dẫn phát audio ở mức bài tập cho học viên.
   * Link Google Drive sẽ được phát gián tiếp qua backend proxy (signed token),
   * link thường (Cloudinary) trả về URL trực tiếp.
   */
  async createExerciseAudioStreamToken(
    exerciseId: string,
    user: AuthenticatedExerciseUser
  ): Promise<{ stream_url: string; expires_in_seconds: number | null }> {
    const validExerciseId = this.assertUuid(exerciseId, 'Mã bài tập')
    const detail = await this.repo.findById(validExerciseId)
    if (!detail) {
      throw new ExerciseRequestError('Không tìm thấy bài tập.', 404)
    }

    await this.assertCourseAccess(detail.course_id, user)
    if (user.role === 'STUDENT' && detail.status !== 'published') {
      throw new ExerciseRequestError('Bài tập này chưa được công khai.', 403)
    }

    const rawAudioUrl = detail.audio_url
    if (!rawAudioUrl) {
      throw new ExerciseRequestError('Bài tập này chưa có tệp âm thanh.', 404)
    }

    const driveFileId = extractGoogleDriveFileId(rawAudioUrl)
    if (!driveFileId) {
      return { stream_url: rawAudioUrl, expires_in_seconds: null }
    }

    const exp = Math.floor(Date.now() / 1000) + AUDIO_STREAM_TOKEN_TTL_SECONDS
    const token = this.signAudioStreamToken({
      scope: 'exercise',
      driveFileId,
      userId: user.id,
      exerciseId: validExerciseId,
      exp,
    })
    return {
      stream_url: `/api/exercises/audio-preview?token=${encodeURIComponent(token)}`,
      expires_in_seconds: AUDIO_STREAM_TOKEN_TTL_SECONDS,
    }
  }

  /**
   * Cấp đường dẫn phát audio của một phần Listening trong bài tập.
   * Link Drive phát gián tiếp qua backend proxy (signed token), link thường trả về URL trực tiếp.
   */
  async createSectionAudioStreamToken(
    exerciseId: string,
    sectionId: string,
    user: AuthenticatedExerciseUser
  ): Promise<{ stream_url: string; expires_in_seconds: number | null }> {
    const validExerciseId = this.assertUuid(exerciseId, 'Mã bài tập')
    const detail = await this.repo.findById(validExerciseId)
    if (!detail) {
      throw new ExerciseRequestError('Không tìm thấy bài tập.', 404)
    }

    await this.assertCourseAccess(detail.course_id, user)
    if (user.role === 'STUDENT' && detail.status !== 'published') {
      throw new ExerciseRequestError('Bài tập này chưa được công khai.', 403)
    }

    const section = (detail.sections ?? []).find((s) => s.id === sectionId)
    if (!section || section.kind !== 'listening' || !section.audio_url) {
      throw new ExerciseRequestError('Phần Listening này chưa có tệp âm thanh.', 404)
    }

    const driveFileId = extractGoogleDriveFileId(section.audio_url)
    if (!driveFileId) {
      return { stream_url: section.audio_url, expires_in_seconds: null }
    }

    const exp = Math.floor(Date.now() / 1000) + AUDIO_STREAM_TOKEN_TTL_SECONDS
    const token = this.signAudioStreamToken({
      scope: 'exercise',
      driveFileId,
      userId: user.id,
      exerciseId: validExerciseId,
      exp,
    })
    return {
      stream_url: `/api/exercises/audio-preview?token=${encodeURIComponent(token)}`,
      expires_in_seconds: AUDIO_STREAM_TOKEN_TTL_SECONDS,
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
      (question.question_type === 'multiple_choice' ||
        question.question_type === 'reorder' ||
        question.question_type === 'fill_blank')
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
