/**
 * Autosave bản nháp form "Thêm/Sửa bài tập" cho giáo viên (localStorage).
 * Để giáo viên refresh/đóng form không bị mất bài đang soạn — tương tự nháp phía học viên.
 */

export interface TeacherFormDraftMeta {
  savedAt: string
}

function buildKey(userId: string | undefined, courseId: string, formId: string): string {
  return `yev_teacher_exercise_draft:${userId || 'anon'}:${courseId || 'no-course'}:${formId || 'new'}`
}

export function readTeacherFormDraft<T>(
  userId: string | undefined,
  courseId: string,
  formId: string
): (Partial<T> & TeacherFormDraftMeta) | null {
  if (typeof window === 'undefined') return null
  try {
    const raw = window.localStorage.getItem(buildKey(userId, courseId, formId))
    if (!raw) return null
    const parsed = JSON.parse(raw) as Partial<T> & TeacherFormDraftMeta
    if (!parsed || typeof parsed !== 'object') return null
    return parsed
  } catch {
    return null
  }
}

export function writeTeacherFormDraft(
  userId: string | undefined,
  courseId: string,
  formId: string,
  data: Record<string, unknown>
): void {
  if (typeof window === 'undefined') return
  try {
    const payload = { ...data, savedAt: new Date().toISOString() }
    window.localStorage.setItem(buildKey(userId, courseId, formId), JSON.stringify(payload))
  } catch {
    // Bỏ qua lỗi storage (hết quota v.v.)
  }
}

export function clearTeacherFormDraft(
  userId: string | undefined,
  courseId: string,
  formId: string
): void {
  if (typeof window === 'undefined') return
  try {
    window.localStorage.removeItem(buildKey(userId, courseId, formId))
  } catch {
    // Bỏ qua
  }
}

export function formatDraftSavedAt(iso: string | undefined): string {
  if (!iso) return ''
  try {
    return new Date(iso).toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' })
  } catch {
    return ''
  }
}
