import type {
  CourseExerciseDetail,
  CourseExerciseSummary,
  ExerciseQuestion as ApiExerciseQuestion,
  ExerciseSection,
  ExerciseSubmissionAnswer,
  SubmitExerciseResult,
} from '../quan_ly_bai_tap/types'
import { blankPattern } from '../quan_ly_bai_tap/fillBlank'

export type CourseExerciseQuestionType =
  | 'multiple_choice'
  | 'fill_blank'
  | 'matching'
  | 'word_order'
  | 'speaking'
  | 'writing'

interface BaseExerciseQuestion {
  id: string
  type: CourseExerciseQuestionType
  prompt: string
  hint: string
  points: number
  audioText?: string
  audioLabel?: string
}

export interface MultipleChoiceOption {
  id: string
  index: number
  label: string
  text: string
}

export interface MultipleChoiceQuestion extends BaseExerciseQuestion {
  type: 'multiple_choice'
  imageUrl?: string
  audioUrl?: string
  multiSelect: boolean
  options: MultipleChoiceOption[]
  /** Thuộc phần Listening/Reading nào (nếu có) */
  sectionId?: string
}

export interface FillBlankPart {
  kind: 'text' | 'blank'
  text?: string
  blankId?: string
  placeholder?: string
}

export interface FillBlankQuestion extends BaseExerciseQuestion {
  type: 'fill_blank'
  parts: FillBlankPart[]
  blankIds: string[]
  vocabularyHints: string[]
  audioUrl?: string
  sectionId?: string
}

export interface MatchingItem {
  id: string
  code: string
  text: string
  subtext?: string
  imageUrl?: string
  audioUrl?: string
  audioText?: string
}

export interface MatchingQuestion extends BaseExerciseQuestion {
  type: 'matching'
  leftColumnTitle: string
  rightColumnTitle: string
  leftItems: MatchingItem[]
  rightItems: MatchingItem[]
}

export interface WordToken {
  id: string
  text: string
}

export interface WordOrderQuestion extends BaseExerciseQuestion {
  type: 'word_order'
  tokens: WordToken[]
  imageUrl?: string
  audioUrl?: string
}

export interface SpeakingQuestion extends BaseExerciseQuestion {
  type: 'speaking'
  imageUrl?: string
  sampleAudioUrl?: string
  speakingText?: string
  gradingKeywords?: string[]
  promptNote?: string
}

export interface WritingQuestion extends BaseExerciseQuestion {
  type: 'writing'
  imageUrl?: string
  wordLimitMin?: number
  wordLimitMax?: number
}

export type CourseExerciseQuestion =
  | MultipleChoiceQuestion
  | FillBlankQuestion
  | MatchingQuestion
  | WordOrderQuestion
  | SpeakingQuestion
  | WritingQuestion

export type QuestionAnswerValue =
  | string[] // multiple_choice (selected option ids) or word_order (selected token ids)
  | Record<string, string> // fill_blank, matching, listening/reading sub-answers (subId -> json), writing (text), speaking (audioUrl)

export type ExerciseAnswersMap = Record<string, QuestionAnswerValue>

export interface ExerciseDraftState {
  answers: ExerciseAnswersMap
  updatedAt: string
}

export interface CourseExerciseSet {
  id: string
  number: number
  title: string
  subtitle: string
  description: string
  maxScore: number
  completed?: boolean
  timeLimitMinutes?: number | null
  dueDate?: string | null
  audioUrl?: string | null
  readingPassage?: string | null
  sections: ExerciseSection[]
  questions: CourseExerciseQuestion[]
}

export type SubmittedReview =
  | { type: 'word_order'; question: WordOrderQuestion; ordered: string[]; correct?: string[] }
  | { type: 'matching'; question: MatchingQuestion; pairs: Record<string, string>; correct?: Record<string, string> }
  | { type: 'speaking'; question: SpeakingQuestion; audioUrl?: string; transcript?: string }

export interface GradedQuestionResult {
  review?: SubmittedReview
  questionId: string
  questionNumber: number
  type: CourseExerciseQuestionType
  prompt: string
  isCorrect: boolean
  pendingReview?: boolean
  earnedPoints: number
  maxPoints: number
  hint: string
  /** Đáp án đúng tiếng Anh (hiển thị khi xem lại bài sau khi nộp) */
  correctAnswerEn?: string
  /** Bản dịch tiếng Việt của đáp án đúng */
  correctAnswerVn?: string
  /** Audio của câu hỏi để nghe lại khi xem lại bài (Listening) */
  audioUrl?: string
  /** Số từ bài viết (writing) */
  wordCount?: number
}

export interface GradedExerciseSummary {
  totalQuestions: number
  correctCount: number
  earnedPoints: number
  maxPoints: number
  scorePercent: number
  results: GradedQuestionResult[]
  submittedAt: string
}

export const COURSE_EXERCISE_TYPE_LABELS: Record<CourseExerciseQuestionType, string> = {
  multiple_choice: 'Trắc nghiệm',
  fill_blank: 'Điền từ',
  matching: 'Nối từ / câu',
  word_order: 'Sắp xếp từ thành câu',
  speaking: 'Luyện nói (Speaking)',
  writing: 'Viết (Writing)',
}

function optionLetter(index: number): string {
  const letters = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'
  return letters[index] ?? String(index + 1)
}

function parseFillBlankParts(content: string, blankCount: number): {
  parts: FillBlankPart[]
  blankIds: string[]
} {
  const placeholderRegex = blankPattern()
  const segments = content.split(placeholderRegex)
  const detectedBlanks = segments.length - 1

  if (detectedBlanks > 0) {
    const parts: FillBlankPart[] = []
    const blankIds: string[] = []
    segments.forEach((seg, idx) => {
      if (seg) parts.push({ kind: 'text', text: seg })
      if (idx < detectedBlanks) {
        const blankId = `b${idx + 1}`
        blankIds.push(blankId)
        parts.push({ kind: 'blank', blankId })
      }
    })
    return { parts, blankIds }
  }

  const count = Math.max(1, blankCount)
  const parts: FillBlankPart[] = [{ kind: 'text', text: `${content} ` }]
  const blankIds: string[] = []
  for (let i = 0; i < count; i += 1) {
    const blankId = `b${i + 1}`
    blankIds.push(blankId)
    parts.push({ kind: 'blank', blankId, placeholder: `Nhập đáp án ${i + 1}...` })
  }
  return { parts, blankIds }
}

function mapApiQuestion(q: ApiExerciseQuestion): CourseExerciseQuestion | null {
  if (q.question_type === 'multiple_choice') {
    return {
      id: q.id,
      type: 'multiple_choice',
      prompt: q.content,
      points: Number(q.points) || 10,
      ...(q.image_url ? { imageUrl: q.image_url } : {}),
      ...(q.audio_url ? { audioUrl: q.audio_url } : {}),
      ...(q.section_id ? { sectionId: q.section_id } : {}),
      multiSelect: Boolean(q.allow_multiple),
      options: (q.options ?? []).map((text, idx) => ({
        id: String(idx),
        index: idx,
        label: optionLetter(idx),
        text,
      })),
      hint: 'Gợi ý: Hãy đọc kỹ ngữ cảnh câu hỏi và loại trừ các phương án chưa phù hợp.',
    }
  }

  if (q.question_type === 'fill_blank') {
    const count = q.blank_count ?? q.blanks?.length ?? 1
    const { parts, blankIds } = parseFillBlankParts(q.content, count)
    return {
      id: q.id,
      type: 'fill_blank',
      prompt: 'Điền từ thích hợp vào chỗ trống:',
      points: Number(q.points) || 10,
      parts,
      blankIds,
      vocabularyHints: [],
      ...(q.audio_url ? { audioUrl: q.audio_url } : {}),
      ...(q.section_id ? { sectionId: q.section_id } : {}),
      hint: 'Gợi ý: Kiểm tra chính tả, loại từ và ngữ pháp phù hợp với ngữ cảnh của câu.',
    }
  }

  if (q.question_type === 'matching') {
    const leftItems = (
      q.left_items ??
      q.pairs?.map((p) => ({
        id: p.id,
        text: p.left,
        image_url: p.left_image_url,
        audio_url: p.left_audio_url,
      })) ??
      []
    ).map((item, idx) => ({
      id: item.id,
      code: `A${idx + 1}`,
      text: item.text,
      imageUrl: item.image_url,
      audioUrl: item.audio_url,
    }))
    const rightItems = (
      q.right_items ??
      q.pairs?.map((p) => ({
        id: p.right_id,
        text: p.right,
        image_url: p.right_image_url,
        audio_url: p.right_audio_url,
      })) ??
      []
    ).map((item, idx) => ({
      id: item.id,
      code: `B${idx + 1}`,
      text: item.text,
      imageUrl: item.image_url,
      audioUrl: item.audio_url,
    }))
    return {
      id: q.id,
      type: 'matching',
      prompt: q.content || 'Nối cặp từ/câu tương ứng giữa hai cột:',
      points: Number(q.points) || 10,
      leftColumnTitle: 'Cột A',
      rightColumnTitle: 'Cột B',
      leftItems,
      rightItems,
      hint: 'Gợi ý: Đối chiếu lại nghĩa và ngữ cảnh tương ứng của từng mục ở Cột A với Cột B.',
    }
  }

  if (q.question_type === 'reorder') {
    const tokens = (
      q.tokens ??
      (q.correct_tokens ?? []).map((text, idx) => ({ id: `${q.id}-tok-${idx}`, text }))
    ).map((t) => ({
      id: t.id,
      text: t.text,
    }))
    return {
      id: q.id,
      type: 'word_order',
      prompt: q.content || 'Sắp xếp các từ/cụm từ sau thành câu tiếng Anh hoàn chỉnh:',
      points: Number(q.points) || 10,
      tokens,
      imageUrl: q.image_url,
      audioUrl: q.audio_url,
      hint: 'Gợi ý: Xác định chủ ngữ, động từ chính và trật tự từ chuẩn trong câu tiếng Anh.',
    }
  }

  if (q.question_type === 'speaking') {
    return {
      id: q.id,
      type: 'speaking',
      prompt: q.content || 'Ghi âm câu trả lời của bạn:',
      points: Number(q.points) || 10,
      imageUrl: q.image_url,
      sampleAudioUrl: q.sample_audio_url,
      speakingText: q.speaking_text,
      gradingKeywords: q.grading_keywords,
      promptNote: q.prompt_note,
      hint: q.grading_keywords?.length
        ? 'Sau khi dừng ghi âm, bạn sẽ thấy lời nói đã nhận diện. Các từ khớp được tô xanh.'
        : 'Nhấn Bắt đầu ghi âm và có thể thu lại không giới hạn số lần trước khi nộp.',
    }
  }

  if (q.question_type === 'writing') {
    return {
      id: q.id,
      type: 'writing',
      prompt: q.content || 'Viết bài tiếng Anh theo đề bài:',
      points: Number(q.points) || 10,
      imageUrl: q.image_url,
      wordLimitMin: q.word_limit_min,
      wordLimitMax: q.word_limit_max,
      hint: 'Viết bài hoàn chỉnh bằng tiếng Anh. Giáo viên sẽ chấm điểm và nhận xét bài của bạn.',
    }
  }

  return null
}

/**
 * Danh sách phần Listening/Reading của bài tập.
 * Bài cũ (chỉ có audio_url / reading_passage ở mức bài tập) được chuyển thành 1 phần tương ứng
 * để phía học viên render thống nhất theo sections.
 */
function mapExerciseSections(summary: CourseExerciseSummary): ExerciseSection[] {
  const fromApi = summary.sections ?? []
  if (fromApi.length > 0) return fromApi
  const legacy: ExerciseSection[] = []
  if (summary.audio_url) {
    legacy.push({
      id: 'legacy-listening',
      kind: 'listening',
      title: 'Phần Listening',
      audio_url: summary.audio_url,
    })
  }
  if (summary.reading_passage) {
    legacy.push({
      id: 'legacy-reading',
      kind: 'reading',
      title: 'Phần Reading',
      reading_passage: summary.reading_passage,
    })
  }
  return legacy
}

export function mapApiExerciseSummary(summary: CourseExerciseSummary, index: number): CourseExerciseSet {
  return {
    id: summary.id,
    number: index + 1,
    title: summary.title,
    subtitle: `${summary.question_count} câu hỏi • 10 điểm`,
    description: summary.description || 'Hoàn thành tất cả các câu hỏi dưới đây và nhấn Nộp bài để xem kết quả.',
    maxScore: 10,
    completed: Boolean(summary.completed),
    timeLimitMinutes: summary.time_limit_minutes,
    dueDate: summary.due_date,
    audioUrl: summary.audio_url ?? null,
    readingPassage: summary.reading_passage ?? null,
    sections: mapExerciseSections(summary),
    questions: [],
  }
}

export function mapApiExerciseDetailToSet(
  detail: CourseExerciseDetail,
  number: number
): CourseExerciseSet {
  const mappedQuestions = detail.questions
    .map(mapApiQuestion)
    .filter((item): item is CourseExerciseQuestion => item !== null)

  return {
    id: detail.id,
    number,
    title: detail.title,
    subtitle: `${mappedQuestions.length} câu hỏi • 10 điểm`,
    description: detail.description || 'Hoàn thành tất cả các câu hỏi dưới đây và nhấn Nộp bài để xem kết quả.',
    maxScore: 10,
    timeLimitMinutes: detail.time_limit_minutes,
    dueDate: detail.due_date,
    audioUrl: detail.audio_url ?? null,
    readingPassage: detail.reading_passage ?? null,
    sections: mapExerciseSections(detail),
    questions: mappedQuestions,
  }
}

export function buildApiSubmissionAnswers(
  questions: CourseExerciseQuestion[],
  answers: ExerciseAnswersMap
): ExerciseSubmissionAnswer[] {
  return questions.map((q) => {
    const raw = answers[q.id]

    if (q.type === 'multiple_choice') {
      const selectedIndices = Array.isArray(raw)
        ? raw.map((id) => Number(id)).filter((n) => Number.isInteger(n))
        : []
      return {
        question_id: q.id,
        selected_indices: selectedIndices,
      }
    }

    if (q.type === 'fill_blank') {
      const map = raw && !Array.isArray(raw) ? raw : {}
      const blankAnswers = q.blankIds.map((blankId) => (map[blankId] ?? '').trim())
      return {
        question_id: q.id,
        blank_answers: blankAnswers,
      }
    }

    if (q.type === 'matching') {
      const pairs = raw && !Array.isArray(raw) ? raw : {}
      return {
        question_id: q.id,
        matching_pairs: pairs,
      }
    }

    if (q.type === 'speaking') {
      const map = raw && !Array.isArray(raw) ? raw : {}
      return {
        question_id: q.id,
        audio_url: map.audioUrl ?? '',
        ...(q.gradingKeywords?.length && map.transcript ? { transcript: map.transcript } : {}),
      }
    }

    if (q.type === 'writing') {
      const map = raw && !Array.isArray(raw) ? raw : {}
      return {
        question_id: q.id,
        text_content: map.textContent ?? '',
      }
    }

    const tokenMap = new Map(q.tokens.map((t) => [t.id, t.text]))
    const orderedTokens = Array.isArray(raw)
      ? raw.map((id) => tokenMap.get(id) ?? '').filter(Boolean)
      : []
    return {
      question_id: q.id,
      ordered_tokens: orderedTokens,
    }
  })
}

export function mapSubmitResultToSummary(
  questions: CourseExerciseQuestion[],
  apiResult: SubmitExerciseResult,
  submitted: ExerciseSubmissionAnswer[]
): GradedExerciseSummary {
  const resultMap = new Map(apiResult.results.map((r) => [r.question_id, r]))
  const answerMap = new Map(submitted.map(answer => [answer.question_id, answer]))
  const results: GradedQuestionResult[] = questions.map((question, idx) => {
    const serverRes = resultMap.get(question.id)
    const answer = answerMap.get(question.id)
    let review: SubmittedReview | undefined
    if (question.type === 'word_order') {
      review = { type: question.type, question, ordered: answer?.ordered_tokens ?? [], correct: serverRes?.correct_tokens }
    } else if (question.type === 'matching') {
      review = { type: question.type, question, pairs: answer?.matching_pairs ?? {}, correct: serverRes?.correct_pairs }
    } else if (question.type === 'speaking') {
      review = { type: question.type, question, audioUrl: answer?.audio_url, transcript: answer?.transcript }
    }

    // Dựng nội dung đáp án đúng (Anh – Việt) để học viên xem lại sau khi nộp
    let correctAnswerEn: string | undefined
    let correctAnswerVn: string | undefined
    if (serverRes) {
      if (question.type === 'multiple_choice' && serverRes.correct_indices) {
        correctAnswerEn = serverRes.correct_indices
          .map((idx) => question.options[idx]?.text ?? '')
          .filter(Boolean)
          .join(', ')
        if (serverRes.correct_answer_translation) {
          correctAnswerVn = serverRes.correct_answer_translation
        }
      } else if (question.type === 'fill_blank' && serverRes.accepted_answers_per_blank) {
        correctAnswerEn = serverRes.accepted_answers_per_blank
          .map((answers) => answers.join(' / '))
          .join(' | ')
        const translations = serverRes.accepted_answer_translations_per_blank
        if (translations && translations.some((t) => t.some((item) => item))) {
          correctAnswerVn = translations
            .map((items) => items.filter(Boolean).join(' / ') || '—')
            .join(' | ')
        }
      }
    }

    return {
      questionId: question.id,
      review,
      questionNumber: idx + 1,
      type: question.type,
      prompt: question.prompt,
      isCorrect: Boolean(serverRes?.is_correct),
      pendingReview: Boolean(serverRes?.pending_review),
      earnedPoints: Number(serverRes?.earned_points ?? 0),
      maxPoints: Number(serverRes?.max_points ?? question.points),
      hint: question.hint,
      ...(correctAnswerEn ? { correctAnswerEn } : {}),
      ...(correctAnswerVn ? { correctAnswerVn } : {}),
      ...('audioUrl' in question && question.audioUrl ? { audioUrl: question.audioUrl } : {}),
      ...(serverRes?.word_count !== undefined ? { wordCount: serverRes.word_count } : {}),
    }
  })

  return {
    totalQuestions: apiResult.total_questions,
    correctCount: apiResult.correct_count,
    earnedPoints: apiResult.earned_points,
    maxPoints: apiResult.max_points,
    scorePercent: apiResult.score_percent,
    results,
    submittedAt: new Date().toISOString(),
  }
}

export function isQuestionAnswered(
  question: CourseExerciseQuestion,
  value: QuestionAnswerValue | undefined
): boolean {
  if (!value) return false
  if (question.type === 'multiple_choice') {
    return Array.isArray(value) && value.length > 0
  }
  if (question.type === 'word_order') {
    return Array.isArray(value) && value.length === question.tokens.length
  }
  if (question.type === 'fill_blank') {
    if (Array.isArray(value)) return false
    return (
      question.blankIds.length > 0 &&
      question.blankIds.every((blankId) => (value[blankId] ?? '').trim().length > 0)
    )
  }
  if (question.type === 'matching') {
    if (Array.isArray(value)) return false
    return question.leftItems.every((left) => Boolean(value[left.id]))
  }
  if (question.type === 'speaking') {
    if (Array.isArray(value)) return false
    return Boolean((value.audioUrl ?? '').trim())
  }
  if (question.type === 'writing') {
    if (Array.isArray(value)) return false
    return (value.textContent ?? '').trim().length > 0
  }
  return false
}

export function getExerciseDraftStorageKey(
  userId: string | undefined,
  courseKey: string,
  exerciseId: string
): string {
  return `yev_course_exercise_draft:${userId || 'student'}:${courseKey}:${exerciseId}`
}

export function readExerciseDraft(
  userId: string | undefined,
  courseKey: string,
  exerciseId: string
): ExerciseDraftState | null {
  if (typeof window === 'undefined' || !courseKey || !exerciseId) return null
  try {
    const raw = window.localStorage.getItem(
      getExerciseDraftStorageKey(userId, courseKey, exerciseId)
    )
    if (!raw) return null
    const parsed = JSON.parse(raw) as Partial<ExerciseDraftState>
    if (!parsed || typeof parsed !== 'object' || typeof parsed.answers !== 'object') return null
    return {
      answers: (parsed.answers ?? {}) as ExerciseAnswersMap,
      updatedAt: typeof parsed.updatedAt === 'string' ? parsed.updatedAt : new Date().toISOString(),
    }
  } catch {
    return null
  }
}

export function saveExerciseDraft(
  userId: string | undefined,
  courseKey: string,
  exerciseId: string,
  state: ExerciseDraftState
): void {
  if (typeof window === 'undefined' || !courseKey || !exerciseId) return
  try {
    window.localStorage.setItem(
      getExerciseDraftStorageKey(userId, courseKey, exerciseId),
      JSON.stringify(state)
    )
  } catch {
    // Ignore storage quota errors
  }
}

export function clearExerciseDraft(
  userId: string | undefined,
  courseKey: string,
  exerciseId: string
): void {
  if (typeof window === 'undefined' || !courseKey || !exerciseId) return
  try {
    window.localStorage.removeItem(getExerciseDraftStorageKey(userId, courseKey, exerciseId))
  } catch {
    // Ignore
  }
}
