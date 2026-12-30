export interface CourseTeacher {
  id: string
  full_name: string
  avatar_url: string | null
}

export interface Course {
  id: string
  title: string
  description: string | null
  thumbnail_url: string | null
  status: string
  teacher: CourseTeacher | null
}

export interface CourseCatalogLesson {
  id: string
  title: string
  description: string | null
  duration_seconds: number | null
  thumbnail_url?: string | null
  video_url?: string | null
  sort_order: number
}

export interface CourseCatalogTopic {
  id: string
  title: string
  description: string | null
  sort_order: number
  lessons: CourseCatalogLesson[]
}

export interface CourseCatalogEntry extends Omit<ManagedCourse, 'teacher_id' | 'status'> {
  teacher: CourseTeacher | null
  topics: CourseCatalogTopic[]
}

export type ManagedCourseStatus = 'draft' | 'published' | 'archived'
export type CourseLevel = 'beginner' | 'intermediate' | 'advanced'

export interface ManagedCourse {
  id: string
  title: string
  slug: string
  description: string | null
  category: string
  level: CourseLevel
  target_audience: string
  price: number
  discounted_price: number | null
  total_lessons: number
  thumbnail_url: string | null
  status: ManagedCourseStatus
  teacher_id: string
  /** Danh sách ID giáo viên được phân công (1..n) — teacher_id là giáo viên chính */
  teacher_ids?: string[]
  /** Số bài giảng THẬT tế của khóa (đếm qua topics, không dùng cột total_lessons tĩnh) */
  lesson_count?: number
  /** Số bài tập cấp khóa học (lesson_id IS NULL) */
  exercise_count?: number
  created_at: string
  updated_at: string
}

export interface ManagedCourseInput {
  title: string
  slug: string
  description: string | null
  category: string
  level: CourseLevel
  target_audience: string
  price: number
  discounted_price: number | null
  total_lessons: number
  thumbnail_url: string | null
  status: 'published' | 'archived'
}

export interface CourseListFilters {
  search: string
  category: string
  level: 'all' | CourseLevel
  status: 'all' | ManagedCourseStatus
  sort: 'newest' | 'price_asc' | 'price_desc'
  page: number
  limit: number
  /** Chỉ lấy các khóa có id trong danh sách (dùng cho trang giảng viên) */
  courseIds?: string[]
}

export interface ManagedCoursePage {
  items: ManagedCourse[]
  total: number
  page: number
  limit: number
  totalPages: number
}

export interface EnrolledCourseItem {
  id: string
  course_id: string
  title: string
  slug: string
  category: string
  level: string
  thumbnail_url: string | null
  total_lessons: number
  completed_lessons: number
  progress_percent: number
  status: 'in_progress' | 'completed'
  enrolled_at: string
  last_active: string | null
  teacher: CourseTeacher | null
}

export interface CourseMonthlyStatistics {
  /** Calendar month in Vietnam time, formatted YYYY-MM. */
  month: string
  /** Distinct students with a non-cancelled enrollment created in the month. */
  enrolledStudents: number
  /** Sum of paid course order amounts whose payment landed in the month (VND). */
  revenue: number
}
