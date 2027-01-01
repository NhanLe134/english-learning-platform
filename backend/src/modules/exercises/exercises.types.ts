export type ExerciseStatus = 'draft' | 'published' | 'archived'
export type CourseExerciseQuestionType =
  | 'multiple_choice'
  | 'fill_blank'
  | 'matching'
  | 'reorder'
  | 'speaking'
  | 'writing'

export type ExerciseSectionKind = 'listening' | 'reading'

/** Một phần Listening (kèm audio) hoặc Reading (kèm bài đọc) trong bài tập. */
export interface ExerciseSection {
  id: string
  kind: ExerciseSectionKind
  title?: string
  audio_url?: string
  reading_passage?: string
  /**
   * Số câu hỏi tự do (không thuộc phần nào) đứng trước phần này trong bài.
   * Không có (dữ liệu cũ) = 0, tức phần nằm ở đầu bài.
   */
  position?: number
}

export interface ExerciseSectionInput {
  id?: string
  kind: ExerciseSectionKind
  title?: string
  audio_url?: string
  reading_passage?: string
  position?: number
}
export type ReorderSplitMode = 'word' | 'phrase'

export interface AuthenticatedExerciseUser {
  id: string
  role: 'STUDENT' | 'TEACHER' | 'ADMIN'
}

export interface MultipleChoiceQuestionData {
  id: string
  sort_order: number
  question_type: 'multiple_choice'
  content: string
  points: number
  image_url?: string
  audio_url?: string
  options: string[]
  allow_multiple: boolean
  correct_indices: number[]
  correct_answer_translation?: string
  section_id?: string
}

export interface FillBlankItem {
  accepted_answers: string[]
  /** Bản dịch tiếng Việt tương ứng từng đáp án (hiển thị khi xem lại bài sau khi nộp). */
  translations?: string[]
}

export interface FillBlankQuestionData {
  id: string
  sort_order: number
  question_type: 'fill_blank'
  content: string
  points: number
  blanks: FillBlankItem[]
  case_sensitive: boolean
  audio_url?: string
  section_id?: string
}

export interface MatchingPairData {
  id: string
  right_id: string
  left: string
  right: string
  left_image_url?: string
  left_audio_url?: string
  right_image_url?: string
  right_audio_url?: string
}

export interface MatchingQuestionData {
  id: string
  sort_order: number
  question_type: 'matching'
  content: string
  points: number
  pairs: MatchingPairData[]
}

export interface ReorderQuestionData {
  id: string
  sort_order: number
  question_type: 'reorder'
  content: string
  points: number
  sentence: string
  split_mode: ReorderSplitMode
  correct_tokens: string[]
  image_url?: string
  audio_url?: string
}

export interface SpeakingQuestionData {
  id: string
  sort_order: number
  question_type: 'speaking'
  content: string
  points: number
  image_url?: string
  sample_audio_url?: string
  speaking_text?: string
  grading_keywords?: string[]
  prompt_note?: string
}

export interface WritingQuestionData {
  id: string
  sort_order: number
  question_type: 'writing'
  content: string
  points: number
  image_url?: string
  word_limit_min?: number
  word_limit_max?: number
}

export type ExerciseQuestionAdminView =
  | MultipleChoiceQuestionData
  | FillBlankQuestionData
  | MatchingQuestionData
  | ReorderQuestionData
  | SpeakingQuestionData
  | WritingQuestionData

export interface MultipleChoiceQuestionStudentView {
  id: string
  sort_order: number
  question_type: 'multiple_choice'
  content: string
  points: number
  image_url?: string
  audio_url?: string
  options: string[]
  allow_multiple: boolean
  correct_answer_translation?: string
  section_id?: string
}

export interface FillBlankQuestionStudentView {
  id: string
  sort_order: number
  question_type: 'fill_blank'
  content: string
  points: number
  blank_count: number
  case_sensitive: boolean
  audio_url?: string
  section_id?: string
}

export interface MatchingQuestionStudentView {
  id: string
  sort_order: number
  question_type: 'matching'
  content: string
  points: number
  left_items: Array<{ id: string; text: string; image_url?: string; audio_url?: string }>
  right_items: Array<{ id: string; text: string; image_url?: string; audio_url?: string }>
}

export interface ReorderQuestionStudentView {
  id: string
  sort_order: number
  question_type: 'reorder'
  content: string
  points: number
  split_mode: ReorderSplitMode
  tokens: Array<{ id: string; text: string }>
  image_url?: string
  audio_url?: string
}

export interface SpeakingQuestionStudentView {
  id: string
  sort_order: number
  question_type: 'speaking'
  content: string
  points: number
  image_url?: string
  sample_audio_url?: string
  speaking_text?: string
  grading_keywords?: string[]
  prompt_note?: string
}

export interface WritingQuestionStudentView {
  id: string
  sort_order: number
  question_type: 'writing'
  content: string
  points: number
  image_url?: string
  word_limit_min?: number
  word_limit_max?: number
}

export type ExerciseQuestionStudentView =
  | MultipleChoiceQuestionStudentView
  | FillBlankQuestionStudentView
  | MatchingQuestionStudentView
  | ReorderQuestionStudentView
  | SpeakingQuestionStudentView
  | WritingQuestionStudentView

export interface CourseExerciseSummary {
  id: string
  course_id: string
  title: string
  description: string | null
  time_limit_minutes: number | null
  due_date: string | null
  audio_url?: string | null
  reading_passage?: string | null
  sections?: ExerciseSection[]
  max_score: number
  status: ExerciseStatus
  question_count: number
  multiple_choice_count: number
  fill_blank_count: number
  speaking_count: number
  writing_count: number
  completed?: boolean
  created_at: string
  updated_at: string
}

export interface CourseExerciseAdminDetail extends CourseExerciseSummary {
  questions: ExerciseQuestionAdminView[]
}

export interface CourseExerciseStudentDetail extends CourseExerciseSummary {
  questions: ExerciseQuestionStudentView[]
}

export interface MultipleChoiceQuestionInput {
  question_type: 'multiple_choice'
  content: string
  points?: number
  image_url?: string
  audio_url?: string
  allow_multiple?: boolean
  options: string[]
  correct_indices: number[]
  correct_answer_translation?: string
  section_id?: string
}

export interface FillBlankQuestionInput {
  question_type: 'fill_blank'
  content: string
  points?: number
  blanks: Array<{ accepted_answers: string[]; translations?: string[] }>
  case_sensitive?: boolean
  audio_url?: string
  section_id?: string
}

export interface MatchingQuestionInput {
  question_type: 'matching'
  content: string
  points?: number
  pairs: Array<{
    id?: string
    right_id?: string
    left: string
    right: string
    left_image_url?: string
    left_audio_url?: string
    right_image_url?: string
    right_audio_url?: string
  }>
}

export interface ReorderQuestionInput {
  question_type: 'reorder'
  content: string
  points?: number
  sentence: string
  split_mode: ReorderSplitMode
  correct_tokens: string[]
  image_url?: string
  audio_url?: string
}

export interface SpeakingQuestionInput {
  question_type: 'speaking'
  content: string
  points?: number
  image_url?: string
  sample_audio_url?: string
  speaking_text?: string
  grading_keywords?: string[]
  prompt_note?: string
}

export interface WritingQuestionInput {
  question_type: 'writing'
  content: string
  points?: number
  image_url?: string
  word_limit_min?: number
  word_limit_max?: number
}

export type ExerciseQuestionInput =
  | MultipleChoiceQuestionInput
  | FillBlankQuestionInput
  | MatchingQuestionInput
  | ReorderQuestionInput
  | SpeakingQuestionInput
  | WritingQuestionInput

export interface SaveCourseExerciseInput {
  title: string
  description?: string | null
  time_limit_minutes?: number | null
  due_date?: string | null
  audio_url?: string | null
  reading_passage?: string | null
  sections?: ExerciseSectionInput[]
  max_score?: number
  status?: ExerciseStatus
  questions: ExerciseQuestionInput[]
}

/** Một vùng highlight của học viên trên bài đọc (offset theo ký tự trong reading_passage). */
export interface ReadingHighlightRange {
  start: number
  end: number
  color?: string
}

export interface SaveReadingHighlightsInput {
  highlights: ReadingHighlightRange[]
}

export interface MultipleChoiceAnswerSubmission {
  question_id: string
  selected_indices: number[]
}

export interface FillBlankAnswerSubmission {
  question_id: string
  blank_answers: string[]
}

export interface MatchingAnswerSubmission {
  question_id: string
  matching_pairs: Record<string, string>
}

export interface ReorderAnswerSubmission {
  question_id: string
  ordered_tokens: string[]
}

export interface SpeakingAnswerSubmission {
  question_id: string
  transcript?: string
  audio_url: string
}

export interface WritingAnswerSubmission {
  question_id: string
  text_content: string
}

export type ExerciseAnswerSubmission =
  | MultipleChoiceAnswerSubmission
  | FillBlankAnswerSubmission
  | MatchingAnswerSubmission
  | ReorderAnswerSubmission
  | SpeakingAnswerSubmission
  | WritingAnswerSubmission

export interface SubmitCourseExerciseQuestionResult {
  question_id: string
  question_type: CourseExerciseQuestionType
  is_correct: boolean
  pending_review?: boolean
  earned_points: number
  max_points: number
  correct_indices?: number[]
  correct_pairs?: Record<string, string>
  correct_tokens?: string[]
  accepted_answers_per_blank?: string[][]
  accepted_answer_translations_per_blank?: string[][]
  correct_answer_translation?: string
  word_count?: number
}

export interface SubmitCourseExerciseResult {
  exercise_id: string
  total_questions: number
  correct_count: number
  earned_points: number
  max_points: number
  score_percent: number
  passed: boolean
  attempt_saved: boolean
  results: SubmitCourseExerciseQuestionResult[]
}

/** Bài nộp Writing/Speaking của học viên trong 1 lượt làm bài (kèm nhận xét của giáo viên nếu có) */
export interface StudentManualSubmissionView {
  submission_id: string
  question_id: string
  question_type: 'writing' | 'speaking'
  text_content: string | null
  file_url: string | null
  word_count: number | null
  status: string
  review: { score: number; feedback: string } | null
}

/** Dòng lịch sử: lượt nộp mới nhất của học viên cho 1 bài tập */
export interface StudentAttemptHistoryRow {
  exercise_id: string
  attempt_id: string
  submitted_at: string
  attempt_status: string
  auto_score: number | null
  due_date: string | null
  manual_submissions: StudentManualSubmissionView[]
}

export type StudentExerciseAttemptStatus =
  | 'not_submitted'
  | 'submitted'
  | 'pending_review'
  | 'graded'
  | 'late'
  | 'revision_requested'

export interface StudentAttemptHistory extends Omit<StudentAttemptHistoryRow, 'due_date'> {
  student_status: StudentExerciseAttemptStatus
  /** Điểm do giáo viên nhập khi chấm (nếu đã chấm) */
  teacher_score: number | null
  /** Nhận xét của giáo viên (gộp nếu bài có nhiều câu Writing/Speaking) */
  teacher_feedback: string | null
}
