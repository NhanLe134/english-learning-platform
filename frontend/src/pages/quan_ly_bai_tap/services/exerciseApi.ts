import type {
  CourseExerciseDetail,
  CourseExerciseSummary,
  ExerciseSubmissionAnswer,
  SaveCourseExerciseInput,
  StudentAttemptHistory,
  SubmitExerciseResult,
} from '../types'
import type { ReadingHighlightRange } from '../types'

const API_BASE_URL = (
  import.meta.env.VITE_API_URL ||
  import.meta.env.VITE_API_BASE_URL ||
  'http://localhost:5000/api'
).replace(/\/+$/, '')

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
    return fetch(`${API_BASE_URL}/exercises${path}`, {
      ...init,
      headers,
      credentials: 'include',
    })
  }

  let response = await send(accessToken)
  if (response.status === 401) {
    response = await send(await refreshAccessToken())
  }

  let result: ApiResponse<T>
  try {
    result = (await response.json()) as ApiResponse<T>
  } catch {
    throw new Error('Máy chủ trả về dữ liệu bài tập không hợp lệ.')
  }

  if (!response.ok || !result.success) {
    throw new Error(result.message || `Yêu cầu thất bại (HTTP ${response.status}).`)
  }
  return result
}

export const exerciseApi = {
  async listByCourse(
    courseId: string,
    accessToken: string | null,
    refreshAccessToken: () => Promise<string>
  ): Promise<CourseExerciseSummary[]> {
    const res = await authenticatedRequest<CourseExerciseSummary[]>(
      `/courses/${encodeURIComponent(courseId)}`,
      { method: 'GET' },
      accessToken,
      refreshAccessToken
    )
    return Array.isArray(res.data) ? res.data : []
  },

  async getMyAttempts(
    courseId: string,
    accessToken: string | null,
    refreshAccessToken: () => Promise<string>
  ): Promise<StudentAttemptHistory[]> {
    const res = await authenticatedRequest<StudentAttemptHistory[]>(
      `/courses/${encodeURIComponent(courseId)}/my-attempts`,
      { method: 'GET' },
      accessToken,
      refreshAccessToken
    )
    return Array.isArray(res.data) ? res.data : []
  },

  async getDetail(
    exerciseId: string,
    accessToken: string | null,
    refreshAccessToken: () => Promise<string>
  ): Promise<CourseExerciseDetail> {
    const res = await authenticatedRequest<CourseExerciseDetail>(
      `/${encodeURIComponent(exerciseId)}`,
      { method: 'GET' },
      accessToken,
      refreshAccessToken
    )
    if (!res.data) throw new Error('Không tìm thấy chi tiết bài tập.')
    return res.data
  },

  async createForCourse(
    courseId: string,
    input: SaveCourseExerciseInput,
    accessToken: string | null,
    refreshAccessToken: () => Promise<string>
  ): Promise<CourseExerciseDetail> {
    const res = await authenticatedRequest<CourseExerciseDetail>(
      `/courses/${encodeURIComponent(courseId)}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(input),
      },
      accessToken,
      refreshAccessToken
    )
    if (!res.data) throw new Error('Máy chủ không trả về bài tập đã tạo.')
    return res.data
  },

  async update(
    exerciseId: string,
    input: SaveCourseExerciseInput,
    accessToken: string | null,
    refreshAccessToken: () => Promise<string>
  ): Promise<CourseExerciseDetail> {
    const res = await authenticatedRequest<CourseExerciseDetail>(
      `/${encodeURIComponent(exerciseId)}`,
      {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(input),
      },
      accessToken,
      refreshAccessToken
    )
    if (!res.data) throw new Error('Máy chủ không trả về bài tập đã cập nhật.')
    return res.data
  },

  async remove(
    exerciseId: string,
    accessToken: string | null,
    refreshAccessToken: () => Promise<string>
  ): Promise<void> {
    await authenticatedRequest<void>(
      `/${encodeURIComponent(exerciseId)}`,
      { method: 'DELETE' },
      accessToken,
      refreshAccessToken
    )
  },

  async submit(
    exerciseId: string,
    answers: ExerciseSubmissionAnswer[],
    accessToken: string | null,
    refreshAccessToken: () => Promise<string>
  ): Promise<SubmitExerciseResult> {
    const res = await authenticatedRequest<SubmitExerciseResult>(
      `/${encodeURIComponent(exerciseId)}/submit`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ answers }),
      },
      accessToken,
      refreshAccessToken
    )
    if (!res.data) throw new Error('Không nhận được kết quả chấm điểm.')
    return res.data
  },

  async uploadImage(
    file: File,
    accessToken: string | null,
    refreshAccessToken: () => Promise<string>
  ): Promise<{ url: string; public_id: string }> {
    const res = await authenticatedRequest<{ url: string; public_id: string }>(
      '/upload-image',
      {
        method: 'POST',
        headers: { 'Content-Type': file.type || 'application/octet-stream' },
        body: file,
      },
      accessToken,
      refreshAccessToken
    )
    if (!res.data?.url) throw new Error('Máy chủ không trả về đường dẫn hình ảnh.')
    return res.data
  },

  async getAudioPreviewUrl(
    audioUrl: string,
    accessToken: string | null,
    refreshAccessToken: () => Promise<string>
  ): Promise<string> {
    const res = await authenticatedRequest<{ token: string; expires_in_seconds: number }>(
      '/audio-preview-token',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ audio_url: audioUrl }),
      },
      accessToken,
      refreshAccessToken
    )
    if (!res.data?.token) throw new Error('Không tạo được token nghe thử âm thanh.')
    return `${API_BASE_URL}/exercises/audio-preview?token=${encodeURIComponent(res.data.token)}`
  },

  async getReadingHighlights(
    exerciseId: string,
    accessToken: string | null,
    refreshAccessToken: () => Promise<string>
  ): Promise<Record<string, ReadingHighlightRange[]>> {
    const res = await authenticatedRequest<{ highlights: Record<string, ReadingHighlightRange[]> }>(
      `/${encodeURIComponent(exerciseId)}/reading-highlights`,
      { method: 'GET' },
      accessToken,
      refreshAccessToken
    )
    return res.data?.highlights && typeof res.data.highlights === 'object'
      ? res.data.highlights
      : {}
  },

  async saveReadingHighlights(
    exerciseId: string,
    highlights: Record<string, ReadingHighlightRange[]>,
    accessToken: string | null,
    refreshAccessToken: () => Promise<string>
  ): Promise<void> {
    await authenticatedRequest<{ saved: number }>(
      `/${encodeURIComponent(exerciseId)}/reading-highlights`,
      {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ highlights }),
      },
      accessToken,
      refreshAccessToken
    )
  },

  async getSectionAudioStreamUrl(
    exerciseId: string,
    sectionId: string,
    accessToken: string | null,
    refreshAccessToken: () => Promise<string>
  ): Promise<string> {
    const res = await authenticatedRequest<{ stream_url: string; expires_in_seconds: number | null }>(
      `/${encodeURIComponent(exerciseId)}/sections/${encodeURIComponent(sectionId)}/audio-stream-token`,
      { method: 'POST' },
      accessToken,
      refreshAccessToken
    )
    const url = res.data?.stream_url
    if (!url) throw new Error('Không tạo được đường dẫn phát âm thanh.')
    // Link Drive trả về đường dẫn tương đối qua backend proxy; link thường là URL trực tiếp.
    return url.startsWith('http') ? url : `${API_BASE_URL.replace(/\/api$/, '')}${url}`
  },

  async getExerciseAudioStreamUrl(
    exerciseId: string,
    accessToken: string | null,
    refreshAccessToken: () => Promise<string>
  ): Promise<string> {
    const res = await authenticatedRequest<{ stream_url: string; expires_in_seconds: number | null }>(
      `/${encodeURIComponent(exerciseId)}/audio-stream-token`,
      { method: 'POST' },
      accessToken,
      refreshAccessToken
    )
    const url = res.data?.stream_url
    if (!url) throw new Error('Không tạo được đường dẫn phát âm thanh.')
    // Link Drive trả về đường dẫn tương đối qua backend proxy; link thường là URL trực tiếp.
    return url.startsWith('http') ? url : `${API_BASE_URL.replace(/\/api$/, '')}${url}`
  },

  async getQuestionAudioStreamUrl(
    exerciseId: string,
    questionId: string,
    accessToken: string | null,
    refreshAccessToken: () => Promise<string>,
    itemId?: string
  ): Promise<string> {
    const res = await authenticatedRequest<{ token: string; expires_in_seconds: number }>(
      `/${encodeURIComponent(exerciseId)}/questions/${encodeURIComponent(questionId)}/audio-stream-token`,
      itemId
        ? {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ item_id: itemId }),
          }
        : { method: 'POST' },
      accessToken,
      refreshAccessToken
    )
    if (!res.data?.token) throw new Error('Không tạo được token phát âm thanh.')
    return `${API_BASE_URL}/exercises/${encodeURIComponent(exerciseId)}/questions/${encodeURIComponent(questionId)}/audio-stream?token=${encodeURIComponent(res.data.token)}`
  },
}
