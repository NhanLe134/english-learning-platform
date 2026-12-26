const API_BASE_URL = (
  import.meta.env.VITE_API_URL ||
  import.meta.env.VITE_API_BASE_URL ||
  'http://localhost:5000/api'
).replace(/\/+$/, '')

export type StudentExerciseStatus =
  | 'not_submitted'
  | 'submitted'
  | 'pending_review'
  | 'graded'
  | 'late'
  | 'revision_requested'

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
  review: {
    id: string
    teacher_id: string
    score: number
    feedback: string | null
    updated_at: string
  } | null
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

export interface ExerciseGradingOverview {
  exercise: {
    id: string
    course_id: string
    title: string
    max_score: number
    time_limit_minutes: number | null
  }
  stats: {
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
  students: StudentOverviewRow[]
}

/** Một dòng trong hàng chờ chấm (mọi khóa học) */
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

interface ApiResponse<T> {
  success: boolean
  message?: string
  data?: T
}

async function authenticatedRequest<T>(
  path: string,
  init: RequestInit,
  accessToken: string | null,
  refreshAccessToken: () => Promise<string>
): Promise<ApiResponse<T>> {
  if (!accessToken) {
    throw new Error('Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.')
  }
  const send = (token: string) => {
    const headers = new Headers(init.headers)
    headers.set('Authorization', `Bearer ${token}`)
    return fetch(`${API_BASE_URL}/grading${path}`, {
      ...init,
      headers,
      credentials: 'include',
    })
  }
  let response = await send(accessToken)
  if (response.status === 401) {
    response = await send(await refreshAccessToken())
  }
  const result = (await response.json()) as ApiResponse<T>
  if (!response.ok || !result.success) {
    throw new Error(result.message || `Yêu cầu thất bại (HTTP ${response.status}).`)
  }
  return result
}

export const gradingApi = {
  async getQueue(
    accessToken: string | null,
    refreshAccessToken: () => Promise<string>
  ): Promise<GradingQueueItem[]> {
    const res = await authenticatedRequest<GradingQueueItem[]>(
      '/queue',
      { method: 'GET' },
      accessToken,
      refreshAccessToken
    )
    if (!res.data) throw new Error('Không tải được hàng chờ chấm.')
    return res.data
  },

  async getOverview(
    courseId: string,
    exerciseId: string,
    accessToken: string | null,
    refreshAccessToken: () => Promise<string>
  ): Promise<ExerciseGradingOverview> {
    const res = await authenticatedRequest<ExerciseGradingOverview>(
      `/courses/${encodeURIComponent(courseId)}/exercises/${encodeURIComponent(exerciseId)}/overview`,
      { method: 'GET' },
      accessToken,
      refreshAccessToken
    )
    if (!res.data) throw new Error('Không tải được thống kê bài nộp.')
    return res.data
  },

  async reviewSubmission(
    submissionId: string,
    payload: { score: number; feedback: string; action: 'grade' | 'request_revision' },
    accessToken: string | null,
    refreshAccessToken: () => Promise<string>
  ): Promise<{ submission_id: string; status: string; score: number; email_sent: boolean }> {
    const res = await authenticatedRequest<{
      submission_id: string
      status: string
      score: number
      email_sent: boolean
    }>(
      `/submissions/${encodeURIComponent(submissionId)}/review`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      },
      accessToken,
      refreshAccessToken
    )
    if (!res.data) throw new Error('Không lưu được kết quả chấm bài.')
    return res.data
  },

  async remindStudents(
    exerciseId: string,
    studentIds: string[],
    accessToken: string | null,
    refreshAccessToken: () => Promise<string>,
    message?: string
  ): Promise<{ sent_count: number; skipped_count: number; email_configured: boolean }> {
    const res = await authenticatedRequest<{
      sent_count: number
      skipped_count: number
      email_configured: boolean
    }>(
      `/exercises/${encodeURIComponent(exerciseId)}/remind`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ student_ids: studentIds, message }),
      },
      accessToken,
      refreshAccessToken
    )
    if (!res.data) throw new Error('Không gửi được nhắc nhở.')
    return res.data
  },
}
