import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  AlertCircle,
  Bell,
  CheckCircle2,
  ClipboardCheck,
  LoaderCircle,
  RefreshCw,
  RotateCcw,
  X,
} from 'lucide-react'
import { useAuth } from '../../auth/auth-context'
import { courseApi } from '../../courses/services/courseApi'
import type { Course } from '../../courses/types'
import { Sidebar } from '../../quan_ly_nguoi_dung/components/Sidebar'
import { TopHeader } from '../../quan_ly_nguoi_dung/components/TopHeader'
import { isTeacherManagementArea } from '../../quan_ly_nguoi_dung/managementArea'
import '../../quan_ly_nguoi_dung/quan_ly_nguoi_dung.css'
import { btnPrimary, btnSecondary, chip, labelClass } from '../../quan_ly_workshop/ui'
import { DriveAwareAudioPlayer } from '../components/DriveAwareAudioPlayer'
import { exerciseApi } from '../services/exerciseApi'
import type { CourseExerciseSummary } from '../types'
import {
  gradingApi,
  type ExerciseGradingOverview,
  type GradingQueueItem,
  type StudentExerciseStatus,
  type StudentOverviewRow,
  type StudentSubmissionDetail,
} from './gradingApi'

// Style dùng chung với trang Quản lý workshop
const selectClass =
  'h-9 w-full rounded-lg border border-slate-300 bg-white px-3 text-xs text-ink-900 focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-100'

const tableHeadClass =
  'border-y border-slate-200 bg-slate-50/70 text-[11px] font-semibold uppercase tracking-wide text-ink-500'

const tableBodyClass = 'divide-y divide-slate-100 border-b border-slate-200'

const STATUS_LABELS: Record<'all' | StudentExerciseStatus, string> = {
  all: 'Tất cả',
  not_submitted: 'Chưa nộp bài',
  submitted: 'Đã nộp bài',
  pending_review: 'Đang chờ chấm',
  graded: 'Đã chấm điểm',
  late: 'Nộp trễ',
  revision_requested: 'Yêu cầu làm lại',
}

const STATUS_BADGE: Record<StudentExerciseStatus, string> = {
  not_submitted: 'bg-slate-100 text-slate-600',
  submitted: 'bg-blue-50 text-blue-700',
  pending_review: 'bg-amber-50 text-amber-700',
  graded: 'bg-emerald-50 text-emerald-700',
  late: 'bg-orange-50 text-orange-700',
  revision_requested: 'bg-rose-50 text-rose-700',
}

// Trạng thái bài nộp (submissions.status) hiển thị tiếng Việt
const SUBMISSION_STATUS_LABELS: Record<string, string> = {
  draft: 'Nháp',
  pending_review: 'Chờ chấm',
  graded: 'Đã chấm',
  revision_requested: 'Yêu cầu làm lại',
}

function readGradingQueryParams(): { courseId: string; exerciseId: string } {
  const params = new URLSearchParams(window.location.search)
  return {
    courseId: params.get('courseId') ?? '',
    exerciseId: params.get('exerciseId') ?? '',
  }
}

export function GradingPage() {
  const { accessToken, refreshSession, user } = useAuth()
  const isTeacher = user?.role === 'TEACHER'
  const initialQuery = readGradingQueryParams()
  const [courses, setCourses] = useState<Course[]>([])
  const [selectedCourseId, setSelectedCourseId] = useState(initialQuery.courseId)
  const [exercises, setExercises] = useState<CourseExerciseSummary[]>([])
  // Khóa học mà danh sách `exercises` hiện tại thuộc về (tránh dùng danh sách cũ khi vừa đổi khóa)
  const [exercisesCourseId, setExercisesCourseId] = useState('')
  const [courseRows, setCourseRows] = useState<CourseExerciseStatsRow[]>([])
  // Khóa học mà `courseRows` đang mô tả; khác khóa đang chọn nghĩa là đang tải
  const [courseRowsCourseId, setCourseRowsCourseId] = useState('')
  const [selectedExerciseId, setSelectedExerciseId] = useState(initialQuery.exerciseId)
  const [overview, setOverview] = useState<ExerciseGradingOverview | null>(null)
  const [statusFilter, setStatusFilter] = useState<'all' | StudentExerciseStatus>('all')
  const [loading, setLoading] = useState(false)
  const [feedbackBanner, setFeedbackBanner] = useState<{
    type: 'success' | 'error'
    text: string
  } | null>(null)

  const [activeStudent, setActiveStudent] = useState<StudentOverviewRow | null>(null)
  const [reviewDrafts, setReviewDrafts] = useState<
    Record<string, { score: string; feedback: string; saving?: boolean }>
  >({})

  // Tab chính: hàng chờ chấm tổng hợp (mặc định) / thống kê theo bài
  const [activeTab, setActiveTab] = useState<'queue' | 'stats'>('queue')
  const [queue, setQueue] = useState<GradingQueueItem[]>([])
  const [queueLoading, setQueueLoading] = useState(false)
  const [queueCourseFilter, setQueueCourseFilter] = useState('all')
  const [queueExerciseFilter, setQueueExerciseFilter] = useState('all')
  const [queueStatusFilter, setQueueStatusFilter] = useState<StudentExerciseStatus | 'all'>(
    'pending_review'
  )
  const [queueSearch, setQueueSearch] = useState('')

  const refreshToken = useCallback(async () => (await refreshSession()).accessToken, [refreshSession])

  const loadQueue = useCallback(async () => {
    if (!accessToken) return
    setQueueLoading(true)
    try {
      setQueue(await gradingApi.getQueue(accessToken, refreshToken))
    } catch (err) {
      setFeedbackBanner({
        type: 'error',
        text: err instanceof Error ? err.message : 'Không tải được hàng chờ chấm.',
      })
    } finally {
      setQueueLoading(false)
    }
  }, [accessToken, refreshToken])

  useEffect(() => {
    void loadQueue()
  }, [loadQueue])

  useEffect(() => {
    if (!accessToken) return
    const request = isTeacher ? courseApi.teaching(accessToken, refreshToken) : courseApi.list(
        {
          page: 1,
          limit: 50,
          status: 'all',
          level: 'all',
          sort: 'newest',
          search: '',
          category: '',
        },
        accessToken,
        refreshToken,
        isTeacherManagementArea() ? 'teacher' : 'admin'
      )
    request.then((res) => {
        setCourses(res.courses)
        if (res.courses[0]) {
          setSelectedCourseId((prev) => prev || res.courses[0]!.id)
        }
      })
      .catch(() => setFeedbackBanner({ type: 'error', text: 'Không thể tải khóa học.' }))
  }, [accessToken, refreshToken, isTeacher])

  useEffect(() => {
    if (!accessToken || !selectedCourseId) return
    exerciseApi
      .listByCourse(selectedCourseId, accessToken, refreshToken)
      .then((list) => {
        // Trang này chỉ chấm Speaking (nghe + nhận xét) và Writing (điểm + nhận xét),
        // nên dropdown chỉ hiện bài có câu hỏi dạng đó
        const manualList = list.filter(
          (ex) => (ex.speaking_count ?? 0) > 0 || (ex.writing_count ?? 0) > 0
        )
        setExercises(manualList)
        setExercisesCourseId(selectedCourseId)
        // Mặc định xem cả khóa ("Tất cả bài tập"); giữ bài đang chọn nếu vẫn thuộc khóa này
        setSelectedExerciseId((prev) => {
          if (prev && manualList.some((ex) => ex.id === prev)) return prev
          return ''
        })
      })
      .catch(() => {
        setExercises([])
        setExercisesCourseId(selectedCourseId)
      })
  }, [accessToken, refreshToken, selectedCourseId])

  const loadOverview = useCallback(async () => {
    if (!accessToken || !selectedCourseId || !selectedExerciseId) {
      setOverview(null)
      return
    }
    setLoading(true)
    setFeedbackBanner(null)
    try {
      const data = await gradingApi.getOverview(
        selectedCourseId,
        selectedExerciseId,
        accessToken,
        refreshToken
      )
      setOverview(data)
    } catch (err) {
      setFeedbackBanner({
        type: 'error',
        text: err instanceof Error ? err.message : 'Không tải được thống kê bài nộp.',
      })
    } finally {
      setLoading(false)
    }
  }, [accessToken, refreshToken, selectedCourseId, selectedExerciseId])

  useEffect(() => {
    void loadOverview()
  }, [loadOverview])

  // Thống kê cả khóa: lấy số liệu từng bài tập cần chấm tay của khóa đang chọn
  useEffect(() => {
    if (
      activeTab !== 'stats' ||
      !accessToken ||
      !selectedCourseId ||
      selectedExerciseId ||
      exercisesCourseId !== selectedCourseId
    ) {
      return
    }
    let cancelled = false
    void Promise.allSettled(
      exercises.map((ex) =>
        gradingApi.getOverview(selectedCourseId, ex.id, accessToken, refreshToken)
      )
    ).then((results) => {
      if (cancelled) return
      setCourseRows(
        exercises.map((ex, index) => {
          const result = results[index]
          return {
            exercise: ex,
            stats: result?.status === 'fulfilled' ? result.value.stats : null,
          }
        })
      )
      setCourseRowsCourseId(selectedCourseId)
    })
    return () => {
      cancelled = true
    }
  }, [
    activeTab,
    accessToken,
    refreshToken,
    selectedCourseId,
    selectedExerciseId,
    exercises,
    exercisesCourseId,
  ])

  const courseSummary = useMemo(() => summarizeCourseRows(courseRows), [courseRows])
  const courseRowsLoading =
    exercisesCourseId !== selectedCourseId || courseRowsCourseId !== selectedCourseId

  const filteredStudents = useMemo(() => {
    if (!overview) return []
    if (statusFilter === 'all') return overview.students
    return overview.students.filter((s) => s.status === statusFilter)
  }, [overview, statusFilter])

  const openStudentReview = (student: StudentOverviewRow) => {
    setActiveStudent(student)
    const nextDrafts: Record<string, { score: string; feedback: string }> = {}
    for (const sub of student.submissions) {
      nextDrafts[sub.id] = {
        score: sub.review ? String(sub.review.score) : '8',
        feedback: sub.review?.feedback ?? '',
      }
    }
    setReviewDrafts(nextDrafts)
  }

  const handleReviewSubmit = async (
    sub: StudentSubmissionDetail,
    action: 'grade' | 'request_revision'
  ) => {
    const draft = reviewDrafts[sub.id] ?? { score: '0', feedback: '' }
    const numericScore = Number(draft.score)
    if (!Number.isFinite(numericScore) || numericScore < 0 || numericScore > 10) {
      setFeedbackBanner({ type: 'error', text: 'Điểm số phải nằm trong khoảng 0 – 10.' })
      return
    }
    setReviewDrafts((prev) => ({
      ...prev,
      [sub.id]: { ...draft, saving: true },
    }))
    try {
      const res = await gradingApi.reviewSubmission(
        sub.id,
        { score: numericScore, feedback: draft.feedback, action },
        accessToken,
        refreshToken
      )
      setFeedbackBanner({
        type: 'success',
        text:
          action === 'request_revision'
            ? `Đã gửi yêu cầu làm lại${res.email_sent ? ' (đã gửi email cho học viên).' : '.'}`
            : `Đã chấm điểm ${res.score}${res.email_sent ? ' (đã gửi email thông báo).' : '.'}`,
      })
      await loadOverview()
      await loadQueue()
      setActiveStudent(null)
    } catch (err) {
      setFeedbackBanner({
        type: 'error',
        text: err instanceof Error ? err.message : 'Không thể lưu đánh giá.',
      })
    } finally {
      setReviewDrafts((prev) => ({
        ...prev,
        [sub.id]: { ...draft, saving: false },
      }))
    }
  }

  const handleRemind = async (studentIds: string[]) => {
    if (!selectedExerciseId || studentIds.length === 0) return
    try {
      const res = await gradingApi.remindStudents(
        selectedExerciseId,
        studentIds,
        accessToken,
        refreshToken
      )
      setFeedbackBanner({
        type: 'success',
        text: res.email_configured
          ? `Đã gửi nhắc nhở tới ${res.sent_count} học viên (bỏ qua ${res.skipped_count}).`
          : 'Chưa cấu hình Resend email trên backend nên chưa thể gửi email nhắc nhở.',
      })
    } catch (err) {
      setFeedbackBanner({
        type: 'error',
        text: err instanceof Error ? err.message : 'Gửi nhắc nhở thất bại.',
      })
    }
  }

  const notSubmittedIds = useMemo(
    () =>
      overview?.students
        .filter((s) => s.status === 'not_submitted')
        .map((s) => s.student_id) ?? [],
    [overview]
  )

  // Danh sách khóa học / bài tập xuất hiện trong hàng chờ (cho các dropdown lọc độc lập)
  const queueCourses = useMemo(() => {
    const map = new Map<string, string>()
    for (const item of queue) {
      if (!map.has(item.course_id)) map.set(item.course_id, item.course_title || 'Không tên')
    }
    return [...map.entries()].map(([id, title]) => ({ id, title }))
  }, [queue])

  const queueExercises = useMemo(() => {
    const map = new Map<string, { title: string; courseTitle: string }>()
    for (const item of queue) {
      if (!map.has(item.exercise_id)) {
        map.set(item.exercise_id, {
          title: item.exercise_title,
          courseTitle: item.course_title || '',
        })
      }
    }
    return [...map.entries()].map(([id, value]) => ({ id, ...value }))
  }, [queue])

  const filteredQueue = useMemo(() => {
    const keyword = queueSearch.trim().toLowerCase()
    return queue.filter((item) => {
      if (queueCourseFilter !== 'all' && item.course_id !== queueCourseFilter) return false
      if (queueExerciseFilter !== 'all' && item.exercise_id !== queueExerciseFilter) return false
      if (queueStatusFilter !== 'all' && item.status !== queueStatusFilter) return false
      if (keyword) {
        const haystack = `${item.full_name} ${item.email}`.toLowerCase()
        if (!haystack.includes(keyword)) return false
      }
      return true
    })
  }, [queue, queueCourseFilter, queueExerciseFilter, queueStatusFilter, queueSearch])

  const pendingQueueCount = useMemo(
    () => queue.filter((item) => item.status === 'pending_review').length,
    [queue]
  )

  // Bấm "Chấm ngay" trên hàng chờ: mở form chấm với đúng học viên/bài này (không cần chọn khóa/bài)
  const openFromQueue = (item: GradingQueueItem) => {
    const row: StudentOverviewRow = {
      student_id: item.student_id,
      full_name: item.full_name,
      email: item.email,
      status: item.status,
      attempt_id: item.attempt_id,
      attempt_score: item.attempt_score,
      submitted_at: item.submitted_at,
      submissions: item.submissions,
    }
    setActiveStudent(row)
    openStudentReview(row)
  }

  const formatDateTime = (value: string | null) =>
    value ? new Date(value).toLocaleString('vi-VN') : '—'

  return (
    <div className="user-management-page-container">
      <Sidebar activeTab="bao_cao_thong_ke" />
      <div className="user-management-main-wrapper">
        <TopHeader currentPage="Chấm bài & Thống kê" />
        <main className="min-h-screen bg-white px-8 py-8">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div>
              <h1 className="text-2xl font-bold text-ink-900">
                Chấm bài &amp; Thống kê nộp bài
              </h1>
              <p className="mt-0.5 text-xs text-slate-500">
                Chấm bài luận Writing, nghe &amp; nhận xét file ghi âm Speaking
              </p>
            </div>
            <div className="flex items-center gap-3">
              <button type="button" onClick={() => void loadQueue()} className={btnSecondary}>
                <RefreshCw size={14} />
                Tải lại
              </button>
              {notSubmittedIds.length > 0 && (
                <button
                  type="button"
                  onClick={() => void handleRemind(notSubmittedIds)}
                  className={btnPrimary}
                >
                  <Bell className="size-3.5" />
                  Nhắc nhở tất cả chưa nộp ({notSubmittedIds.length})
                </button>
              )}
            </div>
          </div>

          {feedbackBanner && (
            <div
              className={`flex items-center justify-between gap-2 rounded-xl border px-4 py-2.5 text-xs font-medium ${
                feedbackBanner.type === 'success'
                  ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                  : 'border-rose-200 bg-rose-50 text-rose-700'
              }`}
            >
              <span className="flex items-center gap-2">
                {feedbackBanner.type === 'success' ? (
                  <CheckCircle2 className="size-4" />
                ) : (
                  <AlertCircle className="size-4" />
                )}
                {feedbackBanner.text}
              </span>
              <button
                type="button"
                onClick={() => setFeedbackBanner(null)}
                className="cursor-pointer"
              >
                <X className="size-4" />
              </button>
            </div>
          )}

          {/* Tabs kiểu gạch chân giống trang Quản lý workshop */}
          <div className="mt-6 flex gap-6 border-b border-slate-200">
            <button
              type="button"
              onClick={() => setActiveTab('queue')}
              className={`-mb-px inline-flex cursor-pointer items-center gap-2 border-b-2 pb-2.5 text-[13px] font-semibold transition-colors duration-150 ${
                activeTab === 'queue'
                  ? 'border-brand-600 text-ink-900'
                  : 'border-transparent text-slate-500 hover:text-slate-900'
              }`}
            >
              Hàng chờ chấm
              {pendingQueueCount > 0 && (
                <span
                  className="flex size-4 items-center justify-center rounded-full bg-rose-600 text-[11px] font-black leading-none text-white shadow-[0_0_0_3px_rgba(225,29,72,0.15)]"
                  title={`${pendingQueueCount} bài đang chờ chấm`}
                >
                  {pendingQueueCount}
                </span>
              )}
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('stats')}
              className={`-mb-px inline-flex cursor-pointer items-center gap-2 border-b-2 pb-2.5 text-[13px] font-semibold transition-colors duration-150 ${
                activeTab === 'stats'
                  ? 'border-brand-600 text-ink-900'
                  : 'border-transparent text-slate-500 hover:text-slate-900'
              }`}
            >
              Thống kê theo bài
            </button>
          </div>

          {activeTab === 'queue' && (
            <div className="mt-5 space-y-4">
              {/* Một hàng lọc duy nhất: khóa học / bài tập / trạng thái / tìm — mỗi dropdown độc lập */}
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
                <div>
                  <label className={labelClass}>Khóa học</label>
                  <select
                    value={queueCourseFilter}
                    onChange={(e) => setQueueCourseFilter(e.target.value)}
                    className={selectClass}
                  >
                    <option value="all">Tất cả khóa học</option>
                    {queueCourses.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.title}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className={labelClass}>Bài tập</label>
                  <select
                    value={queueExerciseFilter}
                    onChange={(e) => setQueueExerciseFilter(e.target.value)}
                    className={selectClass}
                  >
                    <option value="all">Tất cả bài tập</option>
                    {queueExercises.map((ex) => (
                      <option key={ex.id} value={ex.id}>
                        {ex.title}
                        {ex.courseTitle ? ` — ${ex.courseTitle}` : ''}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className={labelClass}>Trạng thái</label>
                  <select
                    value={queueStatusFilter}
                    onChange={(e) =>
                      setQueueStatusFilter(e.target.value as StudentExerciseStatus | 'all')
                    }
                    className={selectClass}
                  >
                    <option value="pending_review">Chờ chấm</option>
                    <option value="late">Nộp trễ</option>
                    <option value="revision_requested">Yêu cầu làm lại</option>
                    <option value="graded">Đã chấm</option>
                    <option value="all">Tất cả trạng thái</option>
                    <option value="submitted">Đã nộp bài</option>
                  </select>
                </div>
                <div>
                  <label className={labelClass}>Tìm học viên</label>
                  <input
                    type="text"
                    value={queueSearch}
                    onChange={(e) => setQueueSearch(e.target.value)}
                    placeholder="Tên học viên…"
                    className={selectClass}
                  />
                </div>
              </div>

              {/* Danh sách hàng chờ: nhìn + bấm Chấm ngay */}
              {queueLoading ? (
                <div className="flex items-center justify-center gap-2 py-10 text-xs text-[#6B7076]">
                  <LoaderCircle className="size-4 animate-spin" />
                  Đang tải hàng chờ chấm…
                </div>
              ) : filteredQueue.length === 0 ? (
                <div className="rounded-2xl border border-dashed border-[#E5E7EB] bg-white px-4 py-10 text-center text-xs text-[#6B7076]">
                  Không có bài nào khớp bộ lọc. 🎉
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[900px] text-left text-sm">
                    <thead className={tableHeadClass}>
                      <tr>
                        <th className="px-4 py-3">Học viên</th>
                        <th className="px-4 py-3">Bài tập</th>
                        <th className="px-4 py-3">Khóa học</th>
                        <th className="px-4 py-3">Trạng thái</th>
                        <th className="px-4 py-3">Nộp lúc</th>
                        <th className="px-4 py-3 text-right">Thao tác</th>
                      </tr>
                    </thead>
                    <tbody className={tableBodyClass}>
                      {filteredQueue.map((item) => (
                        <tr key={item.attempt_id}>
                          <td className="px-4 py-3 font-bold text-ink-900">
                            {item.full_name || item.email}
                          </td>
                          <td className="px-4 py-3 font-semibold text-slate-700">
                            {item.exercise_title}
                          </td>
                          <td className="px-4 py-3 text-slate-500">{item.course_title}</td>
                          <td className="px-4 py-3">
                            <span
                              className={`rounded-full px-2 py-0.5 text-[10.5px] font-bold ${
                                STATUS_BADGE[item.status]
                              }`}
                            >
                              {STATUS_LABELS[item.status]}
                            </span>
                          </td>
                          <td className="px-4 py-3 text-slate-500">
                            {formatDateTime(item.submitted_at)}
                            {item.status === 'graded' && item.attempt_score !== null && (
                              <span className="block font-semibold text-emerald-700">
                                Đã chấm: {item.attempt_score} điểm
                              </span>
                            )}
                          </td>
                          <td className="px-4 py-3 text-right">
                            <button
                              type="button"
                              onClick={() => openFromQueue(item)}
                              className={btnPrimary}
                            >
                              <ClipboardCheck className="size-3.5" />
                              Chấm ngay
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}

          {activeTab === 'stats' && (
          <>
          {/* Course & Exercise selectors */}
          <div className="mt-5 grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className={labelClass}>Chọn khóa học</label>
              <select
                value={selectedCourseId}
                onChange={(e) => setSelectedCourseId(e.target.value)}
                className={selectClass}
              >
                {courses.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.title}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className={labelClass}>Chọn bài tập</label>
              <select
                value={selectedExerciseId}
                onChange={(e) => setSelectedExerciseId(e.target.value)}
                className={selectClass}
              >
                {exercises.length === 0 ? (
                  <option value="">Khóa học chưa có bài tập cần chấm</option>
                ) : (
                  <>
                    <option value="">Tất cả bài tập</option>
                    {exercises.map((ex) => (
                      <option key={ex.id} value={ex.id}>
                        {ex.title}
                      </option>
                    ))}
                  </>
                )}
              </select>
            </div>
          </div>

          {!selectedExerciseId ? (
            exercises.length === 0 ? null : courseRowsLoading ? (
              <div className="flex items-center justify-center gap-2 py-12 text-xs text-slate-500">
                <LoaderCircle className="size-4 animate-spin" />
                Đang tải thống kê khóa học…
              </div>
            ) : (
              <>
                <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-5">
                  <StatCard label="Tổng học viên" value={String(courseSummary.totalStudents)} />
                  <StatCard label="Bài tập" value={String(courseRows.length)} />
                  <StatCard
                    label="Đang chờ chấm"
                    value={String(courseSummary.pendingReview)}
                    tone="text-amber-700"
                  />
                  <StatCard
                    label="Điểm trung bình"
                    value={courseSummary.averageScore !== null ? String(courseSummary.averageScore) : '—'}
                    tone="text-emerald-700"
                  />
                  <StatCard
                    label="Tỷ lệ hoàn thành"
                    value={courseSummary.completionRate !== null ? `${courseSummary.completionRate}%` : '—'}
                    tone="text-brand-600"
                  />
                </div>

                <div className="mt-4 overflow-x-auto">
                  <table className="w-full min-w-[680px] text-left text-sm">
                    <thead className={tableHeadClass}>
                      <tr>
                        <th className="px-4 py-3">Bài tập</th>
                        <th className="px-4 py-3">Đã nộp</th>
                        <th className="px-4 py-3">Đang chờ chấm</th>
                        <th className="px-4 py-3">Điểm TB</th>
                        <th className="px-4 py-3">Hoàn thành</th>
                        <th className="px-4 py-3 text-right">Thao tác</th>
                      </tr>
                    </thead>
                    <tbody className={tableBodyClass}>
                      {courseRows.map(({ exercise, stats }) => (
                        <tr
                          key={exercise.id}
                          onClick={() => setSelectedExerciseId(exercise.id)}
                          className="cursor-pointer hover:bg-slate-50"
                        >
                          <td className="px-4 py-3 font-bold text-ink-900">{exercise.title}</td>
                          {stats ? (
                            <>
                              <td className="px-4 py-3">
                                {stats.submitted_count}/{stats.total_students}
                              </td>
                              <td className="px-4 py-3">
                                {stats.pending_review_count > 0 ? (
                                  <span className="inline-flex rounded-full bg-amber-50 px-2.5 py-0.5 text-[11px] font-bold text-amber-700">
                                    {stats.pending_review_count}
                                  </span>
                                ) : (
                                  <span className="text-slate-400">0</span>
                                )}
                              </td>
                              <td className="px-4 py-3 font-bold">
                                {stats.average_score !== null ? stats.average_score : '—'}
                              </td>
                              <td className="px-4 py-3">{stats.completion_rate}%</td>
                            </>
                          ) : (
                            <td colSpan={4} className="px-4 py-3 text-xs text-rose-600">
                              Không tải được số liệu bài này
                            </td>
                          )}
                          <td className="px-4 py-3 text-right">
                            <span className="text-xs font-bold text-brand-600">Xem chi tiết ›</span>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </>
            )
          ) : loading ? (
            <div className="flex items-center justify-center gap-2 py-12 text-xs text-slate-500">
              <LoaderCircle className="size-4 animate-spin" />
              Đang tải dữ liệu thống kê…
            </div>
          ) : overview ? (
            <>
              {/* Summary Stats */}
              <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-5">
                <StatCard label="Tổng học viên" value={String(overview.stats.total_students)} />
                <StatCard
                  label="Đã nộp bài"
                  value={`${overview.stats.submitted_count} (${overview.stats.submitted_rate}%)`}
                  tone="text-blue-700"
                />
                <StatCard
                  label="Chưa nộp bài"
                  value={`${overview.stats.not_submitted_count} (${overview.stats.not_submitted_rate}%)`}
                  tone="text-slate-700"
                />
                <StatCard
                  label="Điểm trung bình"
                  value={
                    overview.stats.average_score !== null
                      ? String(overview.stats.average_score)
                      : '—'
                  }
                  tone="text-emerald-700"
                />
                <StatCard
                  label="Tỷ lệ hoàn thành"
                  value={`${overview.stats.completion_rate}%`}
                  tone="text-brand-600"
                />
              </div>

              {/* 6-Status Filter Pills */}
              <div className="mt-4 flex flex-wrap gap-1">
                {(Object.keys(STATUS_LABELS) as Array<'all' | StudentExerciseStatus>).map((key) => (
                  <button
                    key={key}
                    type="button"
                    onClick={() => setStatusFilter(key)}
                    className={chip(statusFilter === key)}
                  >
                    {STATUS_LABELS[key]}
                  </button>
                ))}
              </div>

              {/* Student Table */}
              <div className="mt-4 overflow-x-auto">
                <table className="w-full min-w-[680px] text-left text-sm">
                  <thead className={tableHeadClass}>
                    <tr>
                      <th className="px-4 py-3">Học viên</th>
                      <th className="px-4 py-3">Trạng thái</th>
                      <th className="px-4 py-3">Điểm</th>
                      <th className="px-4 py-3">Nộp gần nhất</th>
                      <th className="px-4 py-3 text-right">Thao tác</th>
                    </tr>
                  </thead>
                  <tbody className={tableBodyClass}>
                    {filteredStudents.length === 0 ? (
                      <tr>
                        <td colSpan={5} className="px-4 py-8 text-center text-slate-400">
                          Không có học viên nào ở trạng thái này.
                        </td>
                      </tr>
                    ) : (
                      filteredStudents.map((st) => (
                        <tr key={st.student_id} className="hover:bg-slate-50">
                          <td className="px-4 py-3">
                            <p className="font-bold text-ink-900">{st.full_name}</p>
                            <p className="text-[11px] text-slate-500">{st.email}</p>
                          </td>
                          <td className="px-4 py-3">
                            <span
                              className={`inline-flex rounded-full px-2.5 py-0.5 text-[11px] font-bold ${STATUS_BADGE[st.status]}`}
                            >
                              {STATUS_LABELS[st.status]}
                            </span>
                          </td>
                          <td className="px-4 py-3 font-bold">
                            {st.attempt_score !== null ? st.attempt_score : '—'}
                          </td>
                          <td className="px-4 py-3 text-slate-500">
                            {st.submitted_at
                              ? new Date(st.submitted_at).toLocaleString('vi-VN')
                              : '—'}
                          </td>
                          <td className="px-4 py-3 text-right">
                            {st.submissions.length > 0 ? (
                              <button
                                type="button"
                                onClick={() => openStudentReview(st)}
                                className={btnPrimary}
                              >
                                <ClipboardCheck className="size-3.5" />
                                Chấm bài ({st.submissions.length})
                              </button>
                            ) : st.status === 'not_submitted' ? (
                              <button
                                type="button"
                                onClick={() => void handleRemind([st.student_id])}
                                className={btnSecondary}
                              >
                                <Bell className="size-3" />
                                Nhắc nhở
                              </button>
                            ) : (
                              <span className="text-[11px] text-slate-400">Tự động chấm</span>
                            )}
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </>
          ) : null}
            </>
          )}
        </main>
      </div>

      {/* Review Drawer */}
      {activeStudent && (
        <div className="fixed inset-0 z-50 flex justify-end bg-black/40">
          <div className="flex h-full w-full max-w-2xl flex-col bg-white shadow-2xl">
            <div className="flex items-center justify-between border-b border-[#E5E7EB] px-5 py-4">
              <div>
                <h2 className="text-base font-extrabold text-[#17181C]">
                  Chấm bài: {activeStudent.full_name}
                </h2>
                <p className="text-xs text-[#6B7076]">{activeStudent.email}</p>
              </div>
              <button
                type="button"
                onClick={() => setActiveStudent(null)}
                className="cursor-pointer rounded-lg p-1.5 text-[#6B7076] hover:bg-slate-100"
              >
                <X className="size-5" />
              </button>
            </div>

            <div className="flex-1 space-y-5 overflow-y-auto p-5">
              {activeStudent.submissions.map((sub, idx) => {
                const draft = reviewDrafts[sub.id] ?? { score: '0', feedback: '' }
                return (
                  <div
                    key={sub.id}
                    className="space-y-3 rounded-2xl border border-[#E5E7EB] bg-[#F9FAFB] p-4"
                  >
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-extrabold uppercase text-[#C8102E]">
                        {idx + 1}. {sub.question_type === 'speaking' ? 'Speaking (Nói)' : 'Writing (Viết)'}
                      </span>
                      <span className="text-[11px] font-semibold text-[#6B7076]">
                        Trạng thái: {SUBMISSION_STATUS_LABELS[sub.status] ?? sub.status}
                      </span>
                    </div>

                    <p className="text-sm font-bold text-[#17181C]">{sub.question_content}</p>

                    {sub.question_image_url && (
                      <img
                        src={sub.question_image_url}
                        alt="Ảnh đề bài"
                        className="max-h-40 rounded-lg border border-slate-200 object-contain"
                      />
                    )}

                    {sub.question_type === 'writing' ? (
                      <div className="space-y-1.5">
                        <div className="flex items-center justify-between text-[11px] font-semibold text-[#6B7076]">
                          <span>Bài viết của học viên</span>
                          <span>
                            {sub.word_count ?? 0} từ
                            {sub.word_limit_min !== undefined && sub.word_limit_max !== undefined
                              ? ` (yêu cầu ${sub.word_limit_min}–${sub.word_limit_max})`
                              : ''}
                          </span>
                        </div>
                        <div className="max-h-56 overflow-y-auto whitespace-pre-wrap rounded-xl border border-[#E5E7EB] bg-white p-3 text-sm leading-relaxed text-[#17181C]">
                          {sub.text_content || '(Học viên chưa nhập nội dung)'}
                        </div>
                      </div>
                    ) : (
                      <div className="space-y-1.5">
                        <span className="text-[11px] font-semibold text-[#6B7076]">
                          Bản ghi âm Speaking của học viên:
                        </span>
                        {sub.file_url ? (
                          <div className="rounded-xl border border-[#E5E7EB] bg-white p-2.5">
                            <DriveAwareAudioPlayer
                              audioUrl={sub.file_url}
                              className="h-9 w-full"
                            />
                          </div>
                        ) : (
                          <p className="text-xs text-rose-600">(Không có file ghi âm)</p>
                        )}
                      </div>
                    )}

                    <div className="grid grid-cols-1 gap-3 pt-2 sm:grid-cols-[120px_1fr]">
                      <div>
                        <label className="mb-1 block text-[11px] font-bold text-[#3D4046]">
                          Điểm (0–10)
                        </label>
                        <input
                          type="number"
                          min={0}
                          max={10}
                          step="0.5"
                          value={draft.score}
                          onChange={(e) =>
                            setReviewDrafts((prev) => ({
                              ...prev,
                              [sub.id]: { ...draft, score: e.target.value },
                            }))
                          }
                          className="h-[50px] w-full rounded-lg border border-[#E5E7EB] bg-white px-3 text-xs font-bold outline-none focus:border-[#C8102E]"
                        />
                      </div>
                      <div>
                        <label className="mb-1 block text-[11px] font-bold text-[#3D4046]">
                          Nhận xét / Lời phê
                        </label>
                        <textarea
                          value={draft.feedback}
                          onChange={(e) =>
                            setReviewDrafts((prev) => ({
                              ...prev,
                              [sub.id]: { ...draft, feedback: e.target.value },
                            }))
                          }
                          placeholder="Nhập nhận xét chi tiết cho học viên..."
                          className="h-[50px] w-full resize-y rounded-lg border border-[#E5E7EB] bg-white px-3 py-2 text-xs outline-none focus:border-[#C8102E]"
                        />
                      </div>
                    </div>

                    <div className="flex flex-wrap justify-end gap-2 pt-1">
                      <button
                        type="button"
                        disabled={draft.saving}
                        onClick={() => void handleReviewSubmit(sub, 'request_revision')}
                        className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-lg border border-amber-300 bg-amber-50 px-3 text-xs font-bold text-amber-800 hover:bg-amber-100 disabled:opacity-50"
                      >
                        <RotateCcw className="size-3.5" />
                        Yêu cầu làm lại
                      </button>
                      <button
                        type="button"
                        disabled={draft.saving}
                        onClick={() => void handleReviewSubmit(sub, 'grade')}
                        className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-lg bg-[#C8102E] px-4 text-xs font-bold text-white hover:bg-[#A60D26] disabled:opacity-50"
                      >
                        {draft.saving ? (
                          <LoaderCircle className="size-3.5 animate-spin" />
                        ) : (
                          <CheckCircle2 className="size-3.5" />
                        )}
                        Hoàn tất chấm
                      </button>
                    </div>
                  </div>
                )
              })}
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

interface CourseExerciseStatsRow {
  exercise: CourseExerciseSummary
  stats: ExerciseGradingOverview['stats'] | null
}

/** Số liệu tổng của cả khóa, gộp từ thống kê từng bài tập */
function summarizeCourseRows(rows: CourseExerciseStatsRow[]) {
  const loaded = rows.flatMap((row) => (row.stats ? [row.stats] : []))
  const scores = loaded.flatMap((s) => (s.average_score !== null ? [s.average_score] : []))
  const average = (values: number[]) =>
    values.length > 0
      ? Math.round((values.reduce((acc, v) => acc + v, 0) / values.length) * 100) / 100
      : null
  return {
    totalStudents: loaded.reduce((acc, s) => Math.max(acc, s.total_students), 0),
    pendingReview: loaded.reduce((acc, s) => acc + s.pending_review_count, 0),
    averageScore: average(scores),
    completionRate: (() => {
      const rate = average(loaded.map((s) => s.completion_rate))
      return rate === null ? null : Math.round(rate)
    })(),
  }
}

function StatCard({
  label,
  value,
  tone = 'text-ink-900',
}: {
  label: string
  value: string
  tone?: string
}) {
  return (
    <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-4">
      <p className="text-[11px] font-semibold uppercase tracking-wide text-ink-500">{label}</p>
      <p className={`mt-1 text-lg font-extrabold ${tone}`}>{value}</p>
    </div>
  )
}
