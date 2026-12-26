export type StudentExerciseStatus =
  | 'not_submitted'
  | 'submitted'
  | 'pending_review'
  | 'graded'
  | 'late'
  | 'revision_requested'

export interface GradingTeacherUser {
  id: string
  role: 'ADMIN' | 'TEACHER' | 'STUDENT'
}

export interface SubmissionReviewInfo {
  id: string
  teacher_id: string
  score: number
  feedback: string | null
  updated_at: string
}

export interface StudentSubmissionDetail {
  id: string
  attempt_id: string
  question_id: string
  question_type: string
  question_content: string
  question_image_url?: string
  word_limit_min?: number
  word_limit_max?: number
  text_content: string | null
  file_url: string | null
  word_count: number | null
  status: string
  submitted_at: string | null
  review: SubmissionReviewInfo | null
}

export interface StudentOverviewRow {
  student_id: string
  full_name: string
  email: string
  status: StudentExerciseStatus
  attempt_id: string | null
  attempt_score: number | null
  submitted_at: string | null
  submissions: StudentSubmissionDetail[]
}

export interface ExerciseSubmissionStats {
  total_students: number
  submitted_count: number
  not_submitted_count: number
  submitted_rate: number
  not_submitted_rate: number
  pending_review_count: number
  graded_count: number
  late_count: number
  revision_requested_count: number
  average_score: number | null
  completion_rate: number
}

export interface ExerciseGradingOverview {
  exercise: {
    id: string
    course_id: string
    title: string
    max_score: number
    time_limit_minutes: number | null
    due_date: string | null
  }
  stats: ExerciseSubmissionStats
  students: StudentOverviewRow[]
}

/** Một dòng trong hàng chờ chấm: bài nộp mới nhất của 1 học viên cho 1 bài tập (mọi khóa học) */
export interface GradingQueueItem {
  course_id: string
  course_title: string
  exercise_id: string
  exercise_title: string
  due_date: string | null
  student_id: string
  full_name: string
  email: string
  status: StudentExerciseStatus
  attempt_id: string
  attempt_score: number | null
  submitted_at: string | null
  submissions: StudentSubmissionDetail[]
}

export interface ReviewSubmissionInput {
  score: number
  feedback: string
  action: 'grade' | 'request_revision'
}

export interface ReviewSubmissionResult {
  submission_id: string
  status: 'graded' | 'revision_requested'
  score: number
  feedback: string
  attempt_status: string
  email_sent: boolean
  notification_created: boolean
}

export interface RemindStudentsResult {
  sent_count: number
  skipped_count: number
  email_configured: boolean
}
