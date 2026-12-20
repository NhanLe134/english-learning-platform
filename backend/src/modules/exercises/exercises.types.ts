export type ExerciseStatus = 'draft' | 'published' | 'archived'
export type CourseExerciseQuestionType =
  | 'multiple_choice'
  | 'fill_blank'
  | 'matching'
  | 'reorder'
  | 'speaking'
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
}

export interface FillBlankItem {
  accepted_answers: string[]
}

export interface FillBlankQuestionData {
  id: string
  sort_order: number
  question_type: 'fill_blank'
  content: string
  points: number
  blanks: FillBlankItem[]
  case_sensitive: boolean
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
  prompt_note?: string
}

export type ExerciseQuestionAdminView =
  | MultipleChoiceQuestionData
  | FillBlankQuestionData
  | MatchingQuestionData
  | ReorderQuestionData
  | SpeakingQuestionData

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
}

export interface FillBlankQuestionStudentView {
  id: string
  sort_order: number
  question_type: 'fill_blank'
  content: string
  points: number
  blank_count: number
  case_sensitive: boolean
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
  prompt_note?: string
}

export type ExerciseQuestionStudentView =
  | MultipleChoiceQuestionStudentView
  | FillBlankQuestionStudentView
  | MatchingQuestionStudentView
  | ReorderQuestionStudentView
  | SpeakingQuestionStudentView

export interface CourseExerciseSummary {
  id: string
  course_id: string
  title: string
  description: string | null
  time_limit_minutes: number | null
  max_score: number
  status: ExerciseStatus
  question_count: number
  multiple_choice_count: number
  fill_blank_count: number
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
}

export interface FillBlankQuestionInput {
  question_type: 'fill_blank'
  content: string
  points?: number
  blanks: Array<{ accepted_answers: string[] }>
  case_sensitive?: boolean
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
  prompt_note?: string
}

export type ExerciseQuestionInput =
  | MultipleChoiceQuestionInput
  | FillBlankQuestionInput
  | MatchingQuestionInput
  | ReorderQuestionInput
  | SpeakingQuestionInput

export interface SaveCourseExerciseInput {
  title: string
  description?: string | null
  time_limit_minutes?: number | null
  max_score?: number
  status?: ExerciseStatus
  questions: ExerciseQuestionInput[]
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
  audio_url: string
}

export type ExerciseAnswerSubmission =
  | MultipleChoiceAnswerSubmission
  | FillBlankAnswerSubmission
  | MatchingAnswerSubmission
  | ReorderAnswerSubmission
  | SpeakingAnswerSubmission

export interface SubmitCourseExerciseQuestionResult {
  question_id: string
  question_type: CourseExerciseQuestionType
  is_correct: boolean
  pending_review?: boolean
  earned_points: number
  max_points: number
  correct_indices?: number[]
  accepted_answers_per_blank?: string[][]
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
