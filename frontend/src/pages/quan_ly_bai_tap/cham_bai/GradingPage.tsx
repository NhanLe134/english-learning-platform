import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  AlertCircle,
  Bell,
  CheckCircle2,
  ClipboardCheck,
  LoaderCircle,
  RotateCcw,
  X,
} from 'lucide-react'
import { useAuth } from '../../auth/auth-context'
import { courseApi } from '../../courses/services/courseApi'
import type { Course } from '../../courses/types'
import { Sidebar } from '../../quan_ly_nguoi_dung/components/Sidebar'
import { TopHeader } from '../../quan_ly_nguoi_dung/components/TopHeader'
import { DriveAwareAudioPlayer } from '../components/DriveAwareAudioPlayer'
import { exerciseApi } from '../services/exerciseApi'
import type { CourseExerciseSummary } from '../types'
import {
  gradingApi,
  type ExerciseGradingOverview,
  type StudentExerciseStatus,
  type StudentOverviewRow,
  type StudentSubmissionDetail,
} from './gradingApi'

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

export function GradingPage() {
  const { accessToken, refreshSession } = useAuth()
  const [courses, setCourses] = useState<Course[]>([])
  const [selectedCourseId, setSelectedCourseId] = useState('')
  const [exercises, setExercises] = useState<CourseExerciseSummary[]>([])
  const [selectedExerciseId, setSelectedExerciseId] = useState('')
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

  const refreshToken = useCallback(async () => (await refreshSession()).accessToken, [refreshSession])

  useEffect(() => {
    if (!accessToken) return
    courseApi
      .list(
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
        refreshToken
      )
      .then((res) => {
        setCourses(res.courses)
        if (res.courses[0]) {
          setSelectedCourseId((prev) => prev || res.courses[0]!.id)
        }
      })
      .catch(() => {})
  }, [accessToken, refreshToken])

  useEffect(() => {
    if (!accessToken || !selectedCourseId) return
    exerciseApi
      .listByCourse(selectedCourseId, accessToken, refreshToken)
      .then((list) => {
        setExercises(list)
        setSelectedExerciseId(list[0]?.id ?? '')
      })
      .catch(() => setExercises([]))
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
    if (!Number.isFinite(numericScore) || numericScore < 0 || numericScore > 100) {
      setFeedbackBanner({ type: 'error', text: 'Điểm số phải nằm trong khoảng 0 – 100.' })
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

  return (
    <div className="min-h-screen bg-[#F7F8FA] text-[#17181C] flex">
      <Sidebar activeTab="bao_cao_thong_ke" />
      <div className="flex min-w-0 flex-1 flex-col">
        <TopHeader />
        <main className="mx-auto w-full max-w-6xl space-y-5 p-6">
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div>
              <h1 className="text-xl font-extrabold text-[#17181C]">
                Chấm bài &amp; Thống kê nộp bài
              </h1>
              <p className="mt-0.5 text-xs text-[#6B7076]">
                Chấm bài luận Writing, nghe &amp; nhận xét file ghi âm Speaking, theo dõi 6 trạng
                thái nộp bài và gửi nhắc nhở học viên.
              </p>
            </div>
            {notSubmittedIds.length > 0 && (
              <button
                type="button"
                onClick={() => void handleRemind(notSubmittedIds)}
                className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-xl bg-[#C8102E] px-4 text-xs font-bold text-white hover:bg-[#A60D26]"
              >
                <Bell className="size-3.5" />
                Nhắc nhở tất cả chưa nộp ({notSubmittedIds.length})
              </button>
            )}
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

          {/* Course & Exercise selectors */}
          <div className="grid grid-cols-1 gap-3 rounded-2xl border border-[#E5E7EB] bg-white p-4 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-bold text-[#3D4046]">Chọn khóa học</label>
              <select
                value={selectedCourseId}
                onChange={(e) => setSelectedCourseId(e.target.value)}
                className="h-10 w-full rounded-xl border border-[#E5E7EB] bg-[#F9FAFB] px-3 text-xs font-semibold outline-none focus:border-[#C8102E]"
              >
                {courses.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.title}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-bold text-[#3D4046]">Chọn bài tập</label>
              <select
                value={selectedExerciseId}
                onChange={(e) => setSelectedExerciseId(e.target.value)}
                className="h-10 w-full rounded-xl border border-[#E5E7EB] bg-[#F9FAFB] px-3 text-xs font-semibold outline-none focus:border-[#C8102E]"
              >
                {exercises.length === 0 ? (
                  <option value="">Khóa học chưa có bài tập</option>
                ) : (
                  exercises.map((ex) => (
                    <option key={ex.id} value={ex.id}>
                      {ex.title}
                    </option>
                  ))
                )}
              </select>
            </div>
          </div>

          {loading ? (
            <div className="flex items-center justify-center gap-2 py-12 text-xs text-[#6B7076]">
              <LoaderCircle className="size-4 animate-spin" />
              Đang tải dữ liệu thống kê…
            </div>
          ) : overview ? (
            <>
              {/* Summary Stats */}
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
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
                  tone="text-[#C8102E]"
                />
              </div>

              {/* 6-Status Filter Pills */}
              <div className="flex flex-wrap gap-2">
                {(Object.keys(STATUS_LABELS) as Array<'all' | StudentExerciseStatus>).map((key) => (
                  <button
                    key={key}
                    type="button"
                    onClick={() => setStatusFilter(key)}
                    className={`cursor-pointer rounded-full border px-3 py-1.5 text-xs font-semibold transition-colors ${
                      statusFilter === key
                        ? 'border-[#C8102E] bg-[#C8102E] text-white'
                        : 'border-[#E5E7EB] bg-white text-[#3D4046] hover:border-[#C8102E]'
                    }`}
                  >
                    {STATUS_LABELS[key]}
                  </button>
                ))}
              </div>

              {/* Student Table */}
              <div className="overflow-x-auto rounded-2xl border border-[#E5E7EB] bg-white">
                <table className="w-full min-w-[680px] text-left text-xs">
                  <thead className="border-b border-[#E5E7EB] bg-[#F9FAFB] text-[#6B7076]">
                    <tr>
                      <th className="px-4 py-3 font-bold">Học viên</th>
                      <th className="px-4 py-3 font-bold">Trạng thái</th>
                      <th className="px-4 py-3 font-bold">Điểm</th>
                      <th className="px-4 py-3 font-bold">Nộp gần nhất</th>
                      <th className="px-4 py-3 text-right font-bold">Thao tác</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#F3F4F6]">
                    {filteredStudents.length === 0 ? (
                      <tr>
                        <td colSpan={5} className="px-4 py-8 text-center text-[#9CA3AF]">
                          Không có học viên nào ở trạng thái này.
                        </td>
                      </tr>
                    ) : (
                      filteredStudents.map((st) => (
                        <tr key={st.student_id} className="hover:bg-[#F9FAFB]">
                          <td className="px-4 py-3">
                            <p className="font-bold text-[#17181C]">{st.full_name}</p>
                            <p className="text-[11px] text-[#6B7076]">{st.email}</p>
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
                          <td className="px-4 py-3 text-[#6B7076]">
                            {st.submitted_at
                              ? new Date(st.submitted_at).toLocaleString('vi-VN')
                              : '—'}
                          </td>
                          <td className="px-4 py-3 text-right">
                            {st.submissions.length > 0 ? (
                              <button
                                type="button"
                                onClick={() => openStudentReview(st)}
                                className="inline-flex h-8 cursor-pointer items-center gap-1 rounded-lg bg-[#C8102E] px-3 text-[11px] font-bold text-white hover:bg-[#A60D26]"
                              >
                                <ClipboardCheck className="size-3.5" />
                                Chấm bài ({st.submissions.length})
                              </button>
                            ) : st.status === 'not_submitted' ? (
                              <button
                                type="button"
                                onClick={() => void handleRemind([st.student_id])}
                                className="inline-flex h-8 cursor-pointer items-center gap-1 rounded-lg border border-[#E5E7EB] bg-white px-3 text-[11px] font-semibold text-[#3D4046] hover:border-[#C8102E] hover:text-[#C8102E]"
                              >
                                <Bell className="size-3" />
                                Nhắc nhở
                              </button>
                            ) : (
                              <span className="text-[11px] text-[#9CA3AF]">Tự động chấm</span>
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
                        Trạng thái: {sub.status}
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
                          Điểm (0–100)
                        </label>
                        <input
                          type="number"
                          min={0}
                          max={100}
                          step="0.5"
                          value={draft.score}
                          onChange={(e) =>
                            setReviewDrafts((prev) => ({
                              ...prev,
                              [sub.id]: { ...draft, score: e.target.value },
                            }))
                          }
                          className="h-9 w-full rounded-lg border border-[#E5E7EB] bg-white px-3 text-xs font-bold outline-none focus:border-[#C8102E]"
                        />
                      </div>
                      <div>
                        <label className="mb-1 block text-[11px] font-bold text-[#3D4046]">
                          Nhận xét / Lời phê
                        </label>
                        <textarea
                          rows={2}
                          value={draft.feedback}
                          onChange={(e) =>
                            setReviewDrafts((prev) => ({
                              ...prev,
                              [sub.id]: { ...draft, feedback: e.target.value },
                            }))
                          }
                          placeholder="Nhập nhận xét chi tiết cho học viên..."
                          className="w-full rounded-lg border border-[#E5E7EB] bg-white px-3 py-2 text-xs outline-none focus:border-[#C8102E]"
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

function StatCard({
  label,
  value,
  tone = 'text-[#17181C]',
}: {
  label: string
  value: string
  tone?: string
}) {
  return (
    <div className="rounded-2xl border border-[#E5E7EB] bg-white p-4">
      <p className="text-[11px] font-semibold text-[#6B7076]">{label}</p>
      <p className={`mt-1 text-lg font-extrabold ${tone}`}>{value}</p>
    </div>
  )
}
