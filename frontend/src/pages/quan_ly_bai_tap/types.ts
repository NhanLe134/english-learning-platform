export type ExerciseStatus = 'draft' | 'published' | 'archived'
export type CourseExerciseQuestionType =
  | 'multiple_choice'
  | 'fill_blank'
  | 'matching'
  | 'reorder'
  | 'speaking'
  | 'writing'
export type ReorderSplitMode = 'word' | 'phrase'

export type ExerciseSectionKind = 'listening' | 'reading'

/** Một phần Listening (kèm audio) hoặc Reading (kèm bài đọc) trong bài tập */
export interface ExerciseSection {
  id: string
  kind: ExerciseSectionKind
  title?: string
  audio_url?: string
  reading_passage?: string
  /** Số câu hỏi tự do đứng trước phần này; không có = 0 (đầu bài, dữ liệu cũ). */
  position?: number
}

export interface MultipleChoiceQuestion {
  id: string
  sort_order: number
  question_type: 'multiple_choice'
  content: string
  points: number
  image_url?: string
  audio_url?: string
  options: string[]
  allow_multiple: boolean
  correct_indices?: number[]
  correct_answer_translation?: string
  section_id?: string
}

export interface FillBlankItem {
  accepted_answers: string[]
  translations?: string[]
}

export interface FillBlankQuestion {
  id: string
  sort_order: number
  question_type: 'fill_blank'
  content: string
  points: number
  blanks?: FillBlankItem[]
  blank_count?: number
  case_sensitive: boolean
  audio_url?: string
  section_id?: string
}

export interface MatchingPairItem {
  id: string
  right_id: string
  left: string
  right: string
  left_image_url?: string
  left_audio_url?: string
  right_image_url?: string
  right_audio_url?: string
}

export interface MatchingQuestion {
  id: string
  sort_order: number
  question_type: 'matching'
  content: string
  points: number
  /** Admin view */
  pairs?: MatchingPairItem[]
  /** Student view */
  left_items?: Array<{ id: string; text: string; image_url?: string; audio_url?: string }>
  right_items?: Array<{ id: string; text: string; image_url?: string; audio_url?: string }>
}

export interface ReorderQuestion {
  id: string
  sort_order: number
  question_type: 'reorder'
  content: string
  points: number
  split_mode: ReorderSplitMode
  /** Admin view */
  sentence?: string
  correct_tokens?: string[]
  /** Student view */
  tokens?: Array<{ id: string; text: string }>
  image_url?: string
  audio_url?: string
}

export interface SpeakingQuestion {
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

export interface WritingQuestion {
  id: string
  sort_order: number
  question_type: 'writing'
  content: string
  points: number
  image_url?: string
  word_limit_min?: number
  word_limit_max?: number
}

export type ExerciseQuestion =
  | MultipleChoiceQuestion
  | FillBlankQuestion
  | MatchingQuestion
  | ReorderQuestion
  | SpeakingQuestion
  | WritingQuestion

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
  speaking_count?: number
  writing_count?: number
  completed?: boolean
  created_at: string
  updated_at: string
}

export interface CourseExerciseDetail extends CourseExerciseSummary {
  questions: ExerciseQuestion[]
}

export interface MultipleChoiceQuestionInput {
  question_type: 'multiple_choice'
  content: string
  points: number
  image_url?: string
  audio_url?: string
  allow_multiple: boolean
  options: string[]
  correct_indices: number[]
  correct_answer_translation?: string
}

export interface FillBlankQuestionInput {
  question_type: 'fill_blank'
  content: string
  points: number
  blanks: Array<{ accepted_answers: string[]; translations?: string[] }>
  case_sensitive: boolean
  audio_url?: string
}

export interface MatchingQuestionInput {
  question_type: 'matching'
  content: string
  points: number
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
  points: number
  sentence: string
  split_mode: ReorderSplitMode
  correct_tokens: string[]
  image_url?: string
  audio_url?: string
}

export interface SpeakingQuestionInput {
  question_type: 'speaking'
  content: string
  points: number
  image_url?: string
  sample_audio_url?: string
  speaking_text?: string
  grading_keywords?: string[]
  prompt_note?: string
}

export interface WritingQuestionInput {
  question_type: 'writing'
  content: string
  points: number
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
  description: string | null
  time_limit_minutes: number | null
  due_date: string | null
  audio_url?: string | null
  reading_passage?: string | null
  sections?: ExerciseSection[]
  max_score: number
  status: ExerciseStatus
  questions: ExerciseQuestionInput[]
}

export interface ReadingHighlightRange {
  start: number
  end: number
  color?: string
}

export interface ExerciseSubmissionAnswer {
  question_id: string
  selected_indices?: number[]
  blank_answers?: string[]
  matching_pairs?: Record<string, string>
  transcript?: string
  ordered_tokens?: string[]
  audio_url?: string
  text_content?: string
}

/** Bài nộp Writing/Speaking trong 1 lượt làm bài (kèm nhận xét giáo viên nếu đã chấm) */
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

export type StudentExerciseAttemptStatus =
  | 'not_submitted'
  | 'submitted'
  | 'pending_review'
  | 'graded'
  | 'late'
  | 'revision_requested'

/** Lượt nộp mới nhất của học viên cho 1 bài tập (lịch sử tải từ server) */
export interface StudentAttemptHistory {
  exercise_id: string
  attempt_id: string
  submitted_at: string
  attempt_status: string
  auto_score: number | null
  student_status: StudentExerciseAttemptStatus
  teacher_score: number | null
  teacher_feedback: string | null
  manual_submissions: StudentManualSubmissionView[]
}

export interface ExerciseQuestionGradeResult {
  question_id: string
  question_type: CourseExerciseQuestionType
  is_correct: boolean
  pending_review?: boolean
  earned_points: number
  max_points: number
  correct_pairs?: Record<string, string>
  correct_tokens?: string[]
  correct_indices?: number[]
  accepted_answers_per_blank?: string[][]
  accepted_answer_translations_per_blank?: string[][]
  correct_answer_translation?: string
  word_count?: number
}

export interface SubmitExerciseResult {
  exercise_id: string
  total_questions: number
  correct_count: number
  earned_points: number
  max_points: number
  score_percent: number
  passed: boolean
  attempt_saved: boolean
  results: ExerciseQuestionGradeResult[]
}
