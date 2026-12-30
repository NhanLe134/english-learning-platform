export type ImplementedQuestionType =
  | 'multiple_choice'
  | 'fill_blank'
  | 'matching'
  | 'sentence_order'
  | 'speaking'
  | 'writing'
export type AllExerciseQuestionType = ImplementedQuestionType

export type SentenceSplitMode = 'word' | 'phrase'
export type AdminExerciseStatus = 'draft' | 'published'

export interface MultipleChoiceQuestionDraft {
  id: string
  type: 'multiple_choice'
  label: string
  imageUrl?: string
  audioUrl?: string
  allowMultiple: boolean
  options: string[]
  correctIndices: number[]
  /** Bản dịch tiếng Việt của đáp án đúng (hiển thị khi học viên xem lại bài) */
  correctAnswerTranslation?: string
}

export interface FillBlankDraftItem {
  acceptedAnswers: string[]
  /** Bản dịch tiếng Việt tương ứng từng đáp án */
  translations?: string[]
}

export interface FillBlankQuestionDraft {
  id: string
  type: 'fill_blank'
  label: string
  caseSensitive: boolean
  blanks: FillBlankDraftItem[]
  audioUrl?: string
}

export interface MatchingPairItem {
  id: string
  left: string
  right: string
  leftImageUrl?: string
  leftAudioUrl?: string
  rightImageUrl?: string
  rightAudioUrl?: string
}

export interface MatchingQuestionDraft {
  id: string
  type: 'matching'
  label: string
  pairs: MatchingPairItem[]
}

export interface SentenceOrderQuestionDraft {
  id: string
  type: 'sentence_order'
  label: string
  sentence: string
  splitMode: SentenceSplitMode
  shuffledTokens: string[]
  imageUrl?: string
  audioUrl?: string
}

export interface SpeakingQuestionDraft {
  id: string
  type: 'speaking'
  label: string
  imageUrl?: string
  sampleAudioUrl?: string
  speakingText: string
  keywordInput: string
  promptNote: string
}

export interface WritingQuestionDraft {
  id: string
  type: 'writing'
  label: string
  imageUrl?: string
  wordLimitMin: string
  wordLimitMax: string
}

export type ExerciseQuestionDraft =
  | MultipleChoiceQuestionDraft
  | FillBlankQuestionDraft
  | MatchingQuestionDraft
  | SentenceOrderQuestionDraft
  | SpeakingQuestionDraft
  | WritingQuestionDraft

export interface SavedAdminExercise {
  id: string
  courseId: string
  courseName: string
  title: string
  status: AdminExerciseStatus
  questions: ExerciseQuestionDraft[]
  updatedAt: string
}

export function createLocalId(prefix: string): string {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`
}

/**
 * Tách câu tiếng Anh chuẩn thành danh sách từ đơn hoặc cụm từ.
 * - `word`: tách theo khoảng trắng.
 * - `phrase`: tách tại các vị trí có từ 2 dấu cách liên tiếp trở lên (cũng hỗ trợ dấu `/` cũ).
 */
export function splitSentenceTokens(sentence: string, mode: SentenceSplitMode): string[] {
  const trimmed = sentence.trim()
  if (!trimmed) return []

  if (mode === 'phrase') {
    if (/\s{2,}/.test(trimmed)) {
      return trimmed
        .split(/\s{2,}/)
        .map((chunk) => chunk.trim())
        .filter(Boolean)
    }
    if (trimmed.includes('/') || trimmed.includes('|')) {
      return trimmed
        .split(/[/|]+/)
        .map((chunk) => chunk.trim())
        .filter(Boolean)
    }
    return [trimmed]
  }

  return trimmed.split(/\s+/).filter(Boolean)
}

/** Xáo trộn mảng token và ưu tiên khác thứ tự gốc nếu có từ 2 phần tử trở lên */
export function shuffleTokens(tokens: string[]): string[] {
  if (tokens.length <= 1) return [...tokens]

  const copy = [...tokens]
  for (let attempt = 0; attempt < 5; attempt += 1) {
    for (let i = copy.length - 1; i > 0; i -= 1) {
      const j = Math.floor(Math.random() * (i + 1))
      const temp = copy[i]!
      copy[i] = copy[j]!
      copy[j] = temp
    }
    const isSameOrder = copy.every((item, idx) => item === tokens[idx])
    if (!isSameOrder) break
  }
  return copy
}

export function createEmptyMultipleChoiceQuestion(): MultipleChoiceQuestionDraft {
  return {
    id: createLocalId('q-mc'),
    type: 'multiple_choice',
    label: '',
    allowMultiple: false,
    options: ['', '', '', ''],
    correctIndices: [0],
  }
}

export function createEmptyFillBlankQuestion(): FillBlankQuestionDraft {
  return {
    id: createLocalId('q-fill'),
    type: 'fill_blank',
    label: '',
    caseSensitive: false,
    blanks: [{ acceptedAnswers: [] }],
  }
}

export function createEmptyMatchingQuestion(): MatchingQuestionDraft {
  return {
    id: createLocalId('q-match'),
    type: 'matching',
    label: 'Nối cặp từ tương ứng',
    pairs: [
      { id: createLocalId('pair'), left: '', right: '' },
      { id: createLocalId('pair'), left: '', right: '' },
    ],
  }
}

export function createEmptySentenceOrderQuestion(): SentenceOrderQuestionDraft {
  return {
    id: createLocalId('q-order'),
    type: 'sentence_order',
    label: 'Sắp xếp câu',
    sentence: '',
    splitMode: 'word',
    shuffledTokens: [],
  }
}

export function parseKeywordInput(input: string) {
  return input.split(/[,;\n]/).map(word => word.trim()).filter(Boolean)
}

export function createEmptySpeakingQuestion(): SpeakingQuestionDraft {
  return {
    id: createLocalId('q-speak'),
    type: 'speaking',
    label: '',
    speakingText: '',
    keywordInput: '',
    promptNote: '',
  }
}

export function createEmptyWritingQuestion(): WritingQuestionDraft {
  return {
    id: createLocalId('q-write'),
    type: 'writing',
    label: '',
    wordLimitMin: '150',
    wordLimitMax: '250',
  }
}

export function validateExerciseBeforeSave(
  title: string,
  questions: ExerciseQuestionDraft[]
): string | null {
  if (!title.trim()) {
    return 'Vui lòng nhập tên bài tập.'
  }
  if (questions.length === 0) {
    return 'Bài tập cần có ít nhất 1 câu hỏi.'
  }

  for (let i = 0; i < questions.length; i += 1) {
    const q = questions[i]!
    const num = i + 1
    if (q.type === 'speaking') {
      if (!q.label.trim()) {
        return `Câu ${num}: vui lòng nhập tên câu hỏi Speaking.`
      }
      continue
    }
    if (q.type === 'writing') {
      if (!q.label.trim()) {
        return `Câu ${num}: vui lòng nhập đề bài viết.`
      }
      const minRaw = q.wordLimitMin.trim()
      const maxRaw = q.wordLimitMax.trim()
      const min = minRaw ? Number(minRaw) : null
      const max = maxRaw ? Number(maxRaw) : null
      if (min !== null && (!Number.isInteger(min) || min < 1)) {
        return `Câu ${num}: số từ tối thiểu phải là số nguyên dương.`
      }
      if (max !== null && (!Number.isInteger(max) || max < 1)) {
        return `Câu ${num}: số từ tối đa phải là số nguyên dương.`
      }
      if (min !== null && max !== null && max < min) {
        return `Câu ${num}: số từ tối đa phải lớn hơn hoặc bằng số từ tối thiểu.`
      }
      continue
    }
    if (q.type === 'multiple_choice') {
      if (!q.label.trim()) {
        return `Câu ${num}: vui lòng nhập nội dung câu hỏi trắc nghiệm.`
      }
      const cleanedOptions = q.options.map((opt) => opt.trim())
      if (cleanedOptions.length < 2 || cleanedOptions.some((opt) => !opt)) {
        return `Câu ${num}: dạng Trắc nghiệm cần ít nhất 2 phương án và không được để trống.`
      }
      const validCorrect = q.correctIndices.filter(
        (idx) => Number.isInteger(idx) && idx >= 0 && idx < cleanedOptions.length
      )
      if (validCorrect.length === 0) {
        return `Câu ${num}: vui lòng chọn ít nhất 1 đáp án đúng.`
      }
      if (!q.allowMultiple && validCorrect.length > 1) {
        return `Câu ${num}: chế độ chọn 1 đáp án chỉ được chọn duy nhất 1 đáp án đúng.`
      }
    } else if (q.type === 'fill_blank') {
      if (!q.label.trim()) {
        return `Câu ${num}: vui lòng nhập nội dung câu điền từ (dùng ___ cho chỗ trống).`
      }
      if (q.blanks.length === 0) {
        return `Câu ${num}: câu điền từ cần ít nhất 1 chỗ trống.`
      }
      const emptyBlankIdx = q.blanks.findIndex(
        (blank) => blank.acceptedAnswers.filter((ans) => ans.trim()).length === 0
      )
      if (emptyBlankIdx >= 0) {
        return `Câu ${num} (chỗ trống ${emptyBlankIdx + 1}): vui lòng thêm ít nhất 1 đáp án đúng.`
      }
    } else if (q.type === 'matching') {
      if (q.pairs.length < 2) {
        return `Câu ${num}: dạng nối cặp cần ít nhất 2 cặp từ/câu.`
      }
      const hasIncomplete = q.pairs.some((p) => {
        const hasLeft = Boolean(p.left.trim() || p.leftImageUrl?.trim() || p.leftAudioUrl?.trim())
        const hasRight = Boolean(
          p.right.trim() || p.rightImageUrl?.trim() || p.rightAudioUrl?.trim()
        )
        return !hasLeft || !hasRight
      })
      if (hasIncomplete) {
        return `Câu ${num}: mỗi vế của cặp nối cần có ít nhất văn bản, hình ảnh hoặc âm thanh.`
      }
    } else {
      const tokens = splitSentenceTokens(q.sentence, q.splitMode)
      if (tokens.length < 2) {
        return `Câu ${num}: vui lòng nhập câu tiếng Anh có ít nhất 2 ${
          q.splitMode === 'phrase' ? 'cụm từ' : 'từ'
        }.`
      }
    }
  }

  return null
}

const STORAGE_KEY = 'yev_admin_created_exercises_v1'

export function readAllSavedAdminExercises(): SavedAdminExercise[] {
  if (typeof window === 'undefined') return []
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY)
    const parsed = raw ? (JSON.parse(raw) as SavedAdminExercise[]) : []
    return Array.isArray(parsed) ? parsed : []
  } catch {
    return []
  }
}

export function readSavedAdminExercisesByCourse(courseId: string): SavedAdminExercise[] {
  if (!courseId) return []
  return readAllSavedAdminExercises().filter((item) => item.courseId === courseId)
}

export function getSavedAdminExerciseById(exerciseId: string): SavedAdminExercise | null {
  if (!exerciseId) return null
  return readAllSavedAdminExercises().find((item) => item.id === exerciseId) ?? null
}

export function deleteSavedAdminExercise(exerciseId: string): void {
  if (typeof window === 'undefined' || !exerciseId) return
  try {
    const list = readAllSavedAdminExercises().filter((item) => item.id !== exerciseId)
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(list))
  } catch {
    // Ignore storage errors
  }
}

export function persistAdminExercise(exercise: SavedAdminExercise): void {
  if (typeof window === 'undefined') return
  try {
    const list = readAllSavedAdminExercises()
    const existingIdx = list.findIndex((item) => item.id === exercise.id)
    if (existingIdx >= 0) {
      list[existingIdx] = exercise
    } else {
      list.unshift(exercise)
    }
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(list))
  } catch {
    // Ignore storage quota errors
  }
}
