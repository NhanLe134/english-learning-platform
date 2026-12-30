/**
 * Khu vực quản trị dùng chung giữa Admin (/admin/...) và Giảng viên (/teacher/...).
 * Các trang Khóa học, Bài giảng, Bài tập, Chấm bài được dùng lại cho giảng viên;
 * mọi liên kết nội bộ đi qua `managementPath` để giữ đúng khu vực đang đứng.
 */

/** Đang ở khu vực giảng viên (/teacher/...) hay không */
export function isTeacherManagementArea(): boolean {
  return window.location.pathname.startsWith('/teacher')
}

/**
 * Đổi một đường dẫn quản trị `/admin/...` sang `/teacher/...` khi đang ở khu vực giảng viên.
 * Ở khu vực admin, đường dẫn được giữ nguyên.
 */
export function managementPath(adminPath: string): string {
  if (!isTeacherManagementArea()) return adminPath
  if (adminPath === '/admin' || adminPath.startsWith('/admin/dashboard')) return '/teacher/courses'
  return adminPath.replace(/^\/admin(?=\/|\?|$)/, '/teacher')
}
