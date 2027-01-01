import { lessonApi } from './services/lessonApi'

/**
 * Kết quả kiểm tra link video bài giảng (gọi GET /api/lessons/check-video):
 * - ok:      học viên phát được (YouTube công khai/không liệt kê, Drive "Bất kỳ ai có liên kết")
 * - blocked: chắc chắn KHÔNG phát được (riêng tư, chặn nhúng, đã xóa, Drive hạn chế) → chặn xuất bản
 * - warning: không xác nhận được (lỗi mạng, nguồn khác) → chỉ cảnh báo, không chặn
 */
export interface VideoCheckResult {
  status: 'ok' | 'blocked' | 'warning'
  message: string
}

export async function checkLessonVideo(
  url: string,
  accessToken: string | null,
  refreshAccessToken: () => Promise<string>
): Promise<VideoCheckResult> {
  try {
    const result = await lessonApi.checkVideo(url, accessToken, refreshAccessToken)
    if (result.accessible) return { status: 'ok', message: result.message }
    return { status: result.checkFailed ? 'warning' : 'blocked', message: result.message }
  } catch (error) {
    const reason = error instanceof Error ? error.message : 'lỗi không xác định'
    return { status: 'warning', message: `Chưa kiểm tra được link video (${reason}).` }
  }
}
